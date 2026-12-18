import { chromium } from "playwright-core"
import { browserLaunchEnv } from "./browserEnv.js"
import type { RunRecord, Task, TaskMode, TrialResult } from "@oac/shared"
import type { Config } from "./config.js"
import type { Store } from "./db.js"
import type { EventBus } from "./events.js"
import { HttpClient } from "./http.js"
import type { ScriptRegistry } from "./scripts/registry.js"
import type { BrowserSession, ScriptContext, ScriptResult } from "./scripts/types.js"

interface QueueItem {
  task: Task
  run: RunRecord
}

/** 一次执行所需的最小描述，真实任务与试运行共用。 */
interface ExecutionSpec {
  scriptId: string
  mode: TaskMode
  params: Record<string, unknown>
  secretId: string | null
  timeoutMs: number
  targetValue?: string
  targetKeyword?: string
}

interface GoalValue {
  achievedValue: string
  goalAchieved: boolean
}

/**
 * 判定「实现后的目标值」。优先信任脚本通过 ctx.goal 上报的值；
 * 没有上报时，用任务的目标关键字在消息/日志中兜底匹配。
 */
function usableKeyword(keyword: string): string {
  const value = keyword.trim()
  if (!value || value.length > 24) return ""
  if (/[。！？；，,;!?]|或者|或|例如/.test(value)) return ""
  return value
}

function resolveGoal(
  reportedGoal: string,
  targetValue: string,
  targetKeyword: string,
  message: string,
  logs: string
): GoalValue {
  const achieved = reportedGoal.trim()
  const value = targetValue.trim()
  // 兼容旧任务：误把整句描述存成 success marker 时，不再把它当关键词去硬匹配。
  const keyword = usableKeyword(targetKeyword)
  if (achieved) {
    const haystack = [achieved, message, logs].join("\n")
    const keywordMatched = keyword ? haystack.includes(keyword) : true
    if (!value) return { achievedValue: achieved, goalAchieved: keywordMatched }
    if (!keyword) {
      const numericTarget = /\d/.test(value)
      return {
        achievedValue: achieved,
        goalAchieved: numericTarget ? achieved.includes(value) || haystack.includes(value) : true
      }
    }
    // 带数字的目标值（如 $5、12 积分）需要严格匹配；文字描述由成功标志决定。
    const numericTarget = /\d/.test(value)
    return {
      achievedValue: achieved,
      goalAchieved: keywordMatched && (achieved.includes(value) || !numericTarget)
    }
  }
  const evidence = [message, logs].join("\n")
  if (keyword && evidence.includes(keyword)) {
    return { achievedValue: value || keyword, goalAchieved: true }
  }
  if (value && !/\d/.test(value) && evidence.includes(value)) {
    return { achievedValue: value, goalAchieved: true }
  }
  return { achievedValue: "", goalAchieved: false }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export class Runner {
  private readonly queue: QueueItem[] = []
  private running = 0
  private browserRunning = 0

  constructor(
    private readonly config: Config,
    private readonly store: Store,
    private readonly registry: ScriptRegistry,
    private readonly events: EventBus
  ) {}

  /** 立即把任务加入执行队列，返回已创建的运行记录。 */
  trigger(taskId: string): RunRecord | null {
    const task = this.store.getTask(taskId)
    if (!task) return null
    const run = this.store.createRun(task.id, task.name, task.targetValue ?? "")
    this.events.emit({ type: "run.started", run })
    this.queue.push({ task, run })
    this.pump()
    return run
  }

  get pendingCount(): number {
    return this.queue.length
  }

  /**
   * 试运行：用与真实任务完全一致的 ScriptContext 执行一次脚本，
   * 但不创建任务、不写运行记录、不发 SSE 事件。
   */
  async trial(spec: ExecutionSpec, externalSignal?: AbortSignal): Promise<TrialResult> {
    const lines: string[] = []
    const { result, reportedGoal } = await this.runScript(spec, (line) => { lines.push(line) }, externalSignal)
    const logs = lines.join("\n")
    const goal = resolveGoal(reportedGoal, spec.targetValue ?? "", spec.targetKeyword ?? "", result.message, logs)
    return {
      status: result.status,
      message: result.message,
      logs,
      achievedValue: goal.achievedValue,
      goalAchieved: goal.goalAchieved
    }
  }

  private pickNext(): QueueItem | undefined {
    if (this.browserRunning < this.config.browserConcurrency) {
      return this.queue.shift()
    }
    const index = this.queue.findIndex((item) => item.task.mode !== "browser")
    if (index < 0) return undefined
    return this.queue.splice(index, 1)[0]
  }

  private pump(): void {
    while (this.running < this.config.concurrency && this.queue.length > 0) {
      const item = this.pickNext()
      if (!item) return
      const isBrowser = item.task.mode === "browser"
      this.running += 1
      if (isBrowser) this.browserRunning += 1
      void this.execute(item).finally(() => {
        this.running -= 1
        if (isBrowser) this.browserRunning -= 1
        this.pump()
      })
    }
  }

  private async openBrowser(): Promise<BrowserSession> {
    const browser = await chromium.launch({
      headless: true,
      executablePath: this.config.chromiumPath || undefined,
      env: browserLaunchEnv(),
      args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-blink-features=AutomationControlled"]
    }).catch((error: unknown) => {
      console.warn("[runner] Chromium launch failed:", error instanceof Error ? error.message : error)
      throw new Error("浏览器模式无法启动，服务器 Chromium 进程异常退出。请稍后重试；如果持续失败，请检查服务器 Chromium 是否可用，或在任务里改用 HTTP 模式。")
    })
    // 用常规桌面 Chrome 指纹，避免站点把 HeadlessChrome 识别为爬虫。
    const context = await browser.newContext({
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
      locale: "zh-CN",
      viewport: { width: 1366, height: 900 }
    })
    const page = await context.newPage()
    return {
      browser,
      context,
      page,
      close: async () => {
        await context.close().catch(() => undefined)
        await browser.close().catch(() => undefined)
      }
    }
  }

  /** 公共执行内核：构建上下文、处理超时/中断，返回脚本结果与日志回调写入的行。 */
  private async runScript(
    spec: ExecutionSpec,
    onLog: (line: string) => void,
    externalSignal?: AbortSignal
  ): Promise<{ result: ScriptResult; reportedGoal: string }> {
    const controller = new AbortController()
    const abortFromRequest = (): void => controller.abort()
    if (externalSignal) {
      if (externalSignal.aborted) controller.abort()
      else externalSignal.addEventListener("abort", abortFromRequest, { once: true })
    }
    let reportedGoal = ""
    const timer = setTimeout(() => {
      onLog("执行超时，已中断")
      controller.abort()
    }, Math.max(1000, spec.timeoutMs))

    const script = this.registry.get(spec.scriptId)
    let result: ScriptResult
    if (!script) {
      result = { status: "failed", message: `未找到脚本：${spec.scriptId}` }
      onLog(result.message)
    } else {
      const secrets = spec.secretId ? this.store.getSecretValues(spec.secretId) : {}
      onLog(`脚本 ${script.descriptor.name} · ${spec.mode} 模式`)
      const context: ScriptContext = {
        http: new HttpClient(controller.signal),
        browser: () => this.openBrowser(),
        secrets,
        params: spec.params,
        log: onLog,
        goal: (value: string) => { reportedGoal = String(value ?? "") },
        signal: controller.signal,
        state: {
          get: <T>(key: string) => {
            const raw = this.store.getState(`state:${script.descriptor.id}:${key}`)
            return Promise.resolve(raw ? JSON.parse(raw) as T : undefined)
          },
          set: (key: string, value: unknown) => {
            this.store.setState(`state:${script.descriptor.id}:${key}`, JSON.stringify(value))
            return Promise.resolve()
          }
        }
      }
      try {
        result = await script.run(context)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        result = { status: "failed", message: controller.signal.aborted ? `执行超时或已取消：${message}` : message }
        onLog(`执行异常：${result.message}`)
      }
    }

    clearTimeout(timer)
    externalSignal?.removeEventListener("abort", abortFromRequest)
    if (result.logs) {
      for (const line of String(result.logs).split("\n")) {
        if (line.trim()) onLog(line)
      }
    }
    return { result, reportedGoal }
  }

  private async execute(item: QueueItem): Promise<void> {
    const { task, run } = item
    const lines: string[] = []
    const log = (line: string): void => {
      lines.push(line)
      this.events.emit({ type: "log", taskId: task.id, runId: run.id, line })
    }

    this.store.setTaskRuntime(task.id, {
      status: "running",
      lastRunAt: run.startedAt,
      lastMessage: null
    })
    this.events.emit({ type: "task.updated", task: this.store.getTask(task.id)! })

    const maxAttempts = Math.max(0, Math.floor(task.retries)) + 1
    const retryDelayMs = Math.min(10 * 60_000, Math.max(1_000, task.retryDelayMs ?? 60_000))
    let result: ScriptResult = { status: "failed", message: "任务未执行" }
    let reportedGoal = ""

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      if (maxAttempts > 1) log(`第 ${attempt} / ${maxAttempts} 次尝试`)
      const outcome = await this.runScript({
        scriptId: task.scriptId,
        mode: task.mode,
        params: task.params,
        secretId: task.secretId,
        timeoutMs: task.timeoutMs,
        targetValue: task.targetValue ?? "",
        targetKeyword: task.targetKeyword ?? ""
      }, log)
      result = outcome.result
      reportedGoal = outcome.reportedGoal
      if (result.status !== "failed") break
      if (attempt < maxAttempts) {
        log(`本次失败：${result.message}`)
        log(`${Math.round(retryDelayMs / 1000)} 秒后进行第 ${attempt + 1} 次尝试`)
        await delay(retryDelayMs)
      }
    }

    const message = result.status === "failed" && maxAttempts > 1
      ? `${result.message}（共尝试 ${maxAttempts} 次）`
      : result.message
    const logs = lines.join("\n")
    const goal = resolveGoal(reportedGoal, task.targetValue ?? "", task.targetKeyword ?? "", message, logs)
    const finished = this.store.finishRun(
      run.id, result.status, message, logs, run.startedAt,
      goal.achievedValue, goal.goalAchieved
    )
    const taskStatus = result.status === "failed" ? "failed" : "success"
    this.store.setTaskRuntime(task.id, { status: taskStatus, lastMessage: message })
    const updated = this.store.getTask(task.id)
    if (updated) this.events.emit({ type: "task.updated", task: updated })
    this.events.emit({ type: "run.finished", run: finished })
    void this.notify(finished, task.notify)
  }

  private async notify(run: RunRecord, policy: "always" | "failure" = "always"): Promise<void> {
    if (!this.config.webhookUrl) return
    if (policy === "failure" && run.status !== "failed") return
    try {
      await fetch(this.config.webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: `签到任务「${run.taskName}」${run.status === "success" ? "成功" : run.status === "already" ? "已完成" : "失败"}：${run.message}`
        }),
        signal: AbortSignal.timeout(10_000)
      })
    } catch {
      // 通知失败不影响任务本身
    }
  }
}
