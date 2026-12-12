/**
 * PaopaoHands × DeepSeek Harness 插件。
 *
 * 把部署在服务器上的自动化引擎注册为 dsh 工具：
 * 任务、脚本、登录信息、运行记录与统计都通过 HTTP 访问引擎，
 * 插件本身不启动本地进程，也不读取登录信息明文。
 */
import type { Context } from "@deepseek-ai/cordis"
import { defineTool } from "@deepseek-ai/dsh-tools"
import Schema from "@deepseek-ai/schemastery"

export const name = "paopao-hands"
export const inject = ["tools"]

export interface Config {
  /** 引擎地址，例如 https://paopao666.art/paopao 或 http://127.0.0.1:8787 */
  serverUrl: string
  /** 引擎开启了令牌校验时填写。 */
  token: string
  /** 单次请求超时，毫秒。 */
  timeoutMs: number
}

export const Config: Schema<Config> = Schema.object({
  serverUrl: Schema.string().default("http://127.0.0.1:8787"),
  token: Schema.string().default(""),
  timeoutMs: Schema.number().default(20000)
})

type Json = Record<string, unknown>

interface Task {
  id: string
  name: string
  scriptId: string
  mode: string
  cron: string
  scheduleType?: "cron" | "once"
  runAt?: string | null
  timezone: string
  enabled: boolean
  secretId: string | null
  params: Json
  status: string
  lastRunAt: string | null
  nextRunAt: string | null
  lastMessage: string | null
  retries: number
  retryDelayMs?: number
  notify?: string
  targetValue?: string
  targetKeyword?: string
}

interface Script {
  id: string
  name: string
  mode: string
  summary?: string
  description?: string
  builtin?: boolean
  credentials?: Array<{ key: string; label?: string; required?: boolean }>
  params?: Array<{ key: string; label?: string }>
}

interface SecretMeta {
  id: string
  name: string
  keys: string[]
  updatedAt: string
}

interface Run {
  id: string
  taskId: string
  taskName: string
  status: string
  message: string
  startedAt: string
  durationMs: number
}

interface Health {
  ok: boolean
  version: string
  now: string
  timezone: string
  activeTasks: number
}

interface Stats {
  totalRuns: number
  successRuns: number
  failedRuns: number
  alreadyRuns: number
  successRate: number
  completionRate: number
  todayRuns: number
  todaySuccess: number
  todayAlready: number
  retentionDays: number
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message || error.name
  if (typeof error === "string") return error
  return "Unknown error"
}

function endpoint(base: string, path: string): string {
  return base.replace(/\/+$/, "") + (path.startsWith("/") ? path : `/${path}`)
}

async function request<T>(config: Config, path: string, init: RequestInit, signal: AbortSignal): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" }
  if (config.token.trim() !== "") headers.Authorization = `Bearer ${config.token.trim()}`
  if (init.body !== undefined) headers["Content-Type"] = "application/json"

  const timeout = AbortSignal.timeout(config.timeoutMs)
  const combined = AbortSignal.any([signal, timeout])
  let response: Response
  try {
    response = await fetch(endpoint(config.serverUrl, path), { ...init, headers, signal: combined })
  } catch (error) {
    if (timeout.aborted) throw new Error(`请求超时（${config.timeoutMs}ms），请检查引擎地址或网络。`)
    throw new Error(`无法连接 PaopaoHands 引擎（${config.serverUrl}）：${describeError(error)}`)
  }

  const text = await response.text()
  if (!response.ok) {
    throw new Error(`引擎返回 HTTP ${response.status}${text.trim() === "" ? "" : `：${text.trim().slice(0, 400)}`}`)
  }
  if (text.trim() === "") return undefined as T
  try {
    return JSON.parse(text) as T
  } catch {
    throw new Error(`引擎返回了无法解析的响应：${text.trim().slice(0, 200)}`)
  }
}

async function guard(work: () => Promise<string>): Promise<string> {
  try {
    return await work()
  } catch (error) {
    return `❌ ${describeError(error)}`
  }
}

function parseJsonObject(text: string | undefined, label: string): Json | undefined {
  if (text === undefined || text.trim() === "") return undefined
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new Error(`${label} 不是合法的 JSON。`)
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${label} 必须是 JSON 对象。`)
  }
  return value as Json
}

function oneLine(value: string | null | undefined): string {
  return String(value ?? "").replace(/\s+/g, " ").trim()
}

function formatSchedule(task: Task): string {
  if (task.scheduleType === "once") return `仅一次 ${task.runAt ?? "未设置"}`
  return task.cron || "未设置"
}

function formatTask(task: Task): string {
  const state = task.enabled ? "启用" : "停用"
  const lines = [
    `- ${task.name}｜${task.id}`,
    `  脚本 ${task.scriptId}｜${task.mode}｜${state}｜状态 ${task.status}`,
    `  计划 ${formatSchedule(task)}｜时区 ${task.timezone}｜下次 ${task.nextRunAt ?? "无"}`,
    `  重试 ${task.retries} 次${task.notify === "failure" ? "（仅失败通知）" : ""}`
  ]
  const message = oneLine(task.lastMessage)
  if (message !== "") lines.push(`  最近：${message}`)
  return lines.join("\n")
}

function formatScript(script: Script): string {
  const credentials = (script.credentials ?? []).map((field) => field.key)
  const params = (script.params ?? []).map((field) => field.key)
  return [
    `- ${script.name}｜${script.id}｜${script.mode}${script.builtin ? "｜内置" : ""}`,
    `  ${oneLine(script.summary ?? script.description ?? "无描述")}`,
    `  登录信息：${credentials.length === 0 ? "不需要" : credentials.join(", ")}`,
    `  参数：${params.length === 0 ? "无" : params.join(", ")}`
  ].join("\n")
}

function formatRun(run: Run): string {
  return `- ${run.startedAt}｜${run.taskName}｜${run.status}｜${run.durationMs}ms｜${oneLine(run.message)}`
}

function percent(value: number): string {
  return `${Math.round(value * 1000) / 10}%`
}

export function apply(ctx: Context, config: Config): void {
  const options: Config = {
    serverUrl: config.serverUrl || "http://127.0.0.1:8787",
    token: config.token ?? "",
    timeoutMs: Number.isFinite(config.timeoutMs) ? config.timeoutMs : 20000
  }

  ctx.tools.register(defineTool({
    name: "paopao_status",
    description: "查看 PaopaoHands 引擎的健康状态、任务数量、失败数和下次运行时间。",
    parameters: {},
    output: {
      schema: { type: "string" },
      render: (_args, value) => [{ type: "text", text: value }]
    },
    async execute(_args, exec) {
      return guard(async () => {
        const [health, tasks] = await Promise.all([
          request<Health>(options, "/api/health", {}, exec.signal),
          request<Task[]>(options, "/api/tasks", {}, exec.signal)
        ])
        const enabled = tasks.filter((task) => task.enabled).length
        const failed = tasks.filter((task) => task.status === "failed").length
        const next = tasks
          .filter((task) => task.enabled && task.nextRunAt !== null)
          .map((task) => task.nextRunAt as string)
          .sort()[0] ?? "无"
        return [
          `PaopaoHands ${health.ok ? "正常" : "异常"}｜版本 ${health.version}｜时区 ${health.timezone}`,
          `任务 ${tasks.length} 个，启用 ${enabled}，失败 ${failed}，引擎活动 ${health.activeTasks}`,
          `下次运行：${next}`,
          `引擎时间：${health.now}`
        ].join("\n")
      })
    }
  }))

  ctx.tools.register(defineTool({
    name: "paopao_tasks",
    description: "列出自动化任务。可按启用状态筛选，limit 控制返回条数（默认 20）。",
    parameters: {
      enabled: { type: "boolean", description: "只看启用或停用的任务" },
      failed: { type: "boolean", description: "只看上次失败的任务" },
      limit: { type: "number", description: "返回条数，默认 20，最多 100" }
    },
    output: {
      schema: { type: "string" },
      render: (_args, value) => [{ type: "text", text: value }]
    },
    async execute(args, exec) {
      return guard(async () => {
        const tasks = await request<Task[]>(options, "/api/tasks", {}, exec.signal)
        const filtered = tasks.filter((task) => {
          if (args.enabled !== undefined && task.enabled !== args.enabled) return false
          if (args.failed === true && task.status !== "failed") return false
          return true
        })
        const limit = Math.min(100, Math.max(1, Math.floor(args.limit ?? 20)))
        const shown = filtered.slice(0, limit)
        if (shown.length === 0) return "没有符合条件的任务。"
        const more = filtered.length > shown.length ? `\n还有 ${filtered.length - shown.length} 个未显示，可用 limit 调整。` : ""
        return `共 ${filtered.length} 个任务：\n${shown.map(formatTask).join("\n")}${more}`
      })
    }
  }))

  ctx.tools.register(defineTool({
    name: "paopao_task_get",
    description: "查看单个任务的完整配置、运行计划和最近结果。",
    parameters: {
      id: { type: "string", required: true, description: "任务 ID" }
    },
    output: {
      schema: { type: "string" },
      render: (_args, value) => [{ type: "text", text: value }]
    },
    async execute(args, exec) {
      return guard(async () => {
        const task = await request<Task>(options, `/api/tasks/${encodeURIComponent(args.id)}`, {}, exec.signal)
        return formatTask(task)
      })
    }
  }))

  ctx.tools.register(defineTool({
    name: "paopao_task_create",
    description: "创建自动化任务。周期任务填写 cron；一次性任务填写 scheduleType=once 和 runAt（ISO 时间）。",
    parameters: {
      name: { type: "string", required: true, description: "任务名称" },
      scriptId: { type: "string", required: true, description: "脚本 ID，可先用 paopao_scripts 查询" },
      cron: { type: "string", description: "周期任务的 cron 表达式，例如 0 9 * * *" },
      scheduleType: { type: "string", description: "cron 或 once，默认 cron" },
      runAt: { type: "string", description: "一次性任务的执行时间，ISO 字符串，例如 2026-12-12T01:00:00.000Z" },
      timezone: { type: "string", description: "时区，默认引擎时区" },
      enabled: { type: "boolean", description: "是否立即启用，默认 true" },
      secretId: { type: "string", description: "关联的登录信息 ID；不需要登录时留空" },
      paramsJson: { type: "string", description: "运行参数的 JSON 对象字符串" },
      timeoutMs: { type: "number", description: "单次最长等待，毫秒，默认 60000" },
      retries: { type: "number", description: "失败重试次数，默认 2" },
      retryDelayMs: { type: "number", description: "重试间隔，毫秒，默认 60000" },
      notify: { type: "string", description: "always 或 failure，默认 always" },
      targetValue: { type: "string", description: "期望达成的目标值，例如 $5" },
      targetKeyword: { type: "string", description: "证明成功的证据关键词" }
    },
    output: {
      schema: { type: "string" },
      render: (_args, value) => [{ type: "text", text: value }]
    },
    async execute(args, exec) {
      return guard(async () => {
        const scheduleType = args.scheduleType === "once" ? "once" : "cron"
        const body: Json = {
          name: args.name,
          scriptId: args.scriptId,
          scheduleType,
          cron: scheduleType === "once" ? "" : args.cron ?? "",
          runAt: scheduleType === "once" ? args.runAt ?? null : null,
          enabled: args.enabled !== false,
          params: parseJsonObject(args.paramsJson, "paramsJson") ?? {}
        }
        if (args.timezone !== undefined) body.timezone = args.timezone
        if (args.secretId !== undefined) body.secretId = args.secretId
        if (args.timeoutMs !== undefined) body.timeoutMs = args.timeoutMs
        if (args.retries !== undefined) body.retries = args.retries
        if (args.retryDelayMs !== undefined) body.retryDelayMs = args.retryDelayMs
        if (args.notify !== undefined) body.notify = args.notify === "failure" ? "failure" : "always"
        if (args.targetValue !== undefined) body.targetValue = args.targetValue
        if (args.targetKeyword !== undefined) body.targetKeyword = args.targetKeyword
        const task = await request<Task>(options, "/api/tasks", { method: "POST", body: JSON.stringify(body) }, exec.signal)
        return `已创建任务「${task.name}」（${task.id}），计划 ${formatSchedule(task)}。`
      })
    }
  }))

  ctx.tools.register(defineTool({
    name: "paopao_task_update",
    description: "修改任务。只传需要改动的字段；切换为一次性任务时传 scheduleType=once 和 runAt。",
    parameters: {
      id: { type: "string", required: true, description: "任务 ID" },
      name: { type: "string", description: "任务名称" },
      scriptId: { type: "string", description: "更换脚本" },
      cron: { type: "string", description: "周期任务的 cron 表达式" },
      scheduleType: { type: "string", description: "cron 或 once" },
      runAt: { type: "string", description: "一次性任务的执行时间，ISO 字符串" },
      timezone: { type: "string", description: "时区" },
      enabled: { type: "boolean", description: "是否启用" },
      secretId: { type: "string", description: "关联的登录信息 ID，传空字符串表示解除" },
      paramsJson: { type: "string", description: "运行参数的 JSON 对象字符串" },
      timeoutMs: { type: "number", description: "单次最长等待，毫秒" },
      retries: { type: "number", description: "失败重试次数" },
      retryDelayMs: { type: "number", description: "重试间隔，毫秒" },
      notify: { type: "string", description: "always 或 failure" },
      targetValue: { type: "string", description: "期望达成的目标值" },
      targetKeyword: { type: "string", description: "证据关键词" }
    },
    output: {
      schema: { type: "string" },
      render: (_args, value) => [{ type: "text", text: value }]
    },
    async execute(args, exec) {
      return guard(async () => {
        const body: Json = {}
        for (const key of ["name", "scriptId", "cron", "scheduleType", "runAt", "timezone", "enabled", "secretId", "timeoutMs", "retries", "retryDelayMs", "notify", "targetValue", "targetKeyword"] as const) {
          if (args[key] !== undefined) body[key] = args[key]
        }
        if (args.paramsJson !== undefined) body.params = parseJsonObject(args.paramsJson, "paramsJson") ?? {}
        const task = await request<Task>(options, `/api/tasks/${encodeURIComponent(args.id)}`, { method: "PATCH", body: JSON.stringify(body) }, exec.signal)
        return `已更新任务「${task.name}」，计划 ${formatSchedule(task)}。`
      })
    }
  }))

  ctx.tools.register(defineTool({
    name: "paopao_task_toggle",
    description: "启用或停用一个任务。",
    parameters: {
      id: { type: "string", required: true, description: "任务 ID" },
      enabled: { type: "boolean", required: true, description: "true 启用，false 停用" }
    },
    output: {
      schema: { type: "string" },
      render: (_args, value) => [{ type: "text", text: value }]
    },
    async execute(args, exec) {
      return guard(async () => {
        const task = await request<Task>(options, `/api/tasks/${encodeURIComponent(args.id)}/toggle`, { method: "POST" }, exec.signal)
        if (task.enabled !== args.enabled) {
          const again = await request<Task>(options, `/api/tasks/${encodeURIComponent(args.id)}/toggle`, { method: "POST" }, exec.signal)
          return `任务「${again.name}」现在${again.enabled ? "已启用" : "已停用"}。`
        }
        return `任务「${task.name}」现在${task.enabled ? "已启用" : "已停用"}。`
      })
    }
  }))

  ctx.tools.register(defineTool({
    name: "paopao_task_run",
    description: "立即运行一个任务，返回运行 ID。",
    parameters: {
      id: { type: "string", required: true, description: "任务 ID" }
    },
    output: {
      schema: { type: "string" },
      render: (_args, value) => [{ type: "text", text: value }]
    },
    async execute(args, exec) {
      return guard(async () => {
        const result = await request<{ runId: string; taskId: string; queued: boolean }>(
          options,
          `/api/tasks/${encodeURIComponent(args.id)}/run`,
          { method: "POST" },
          exec.signal
        )
        return `已加入运行队列，运行 ID ${result.runId}。可用 paopao_runs 查看结果。`
      })
    }
  }))

  ctx.tools.register(defineTool({
    name: "paopao_task_delete",
    description: "删除任务。删除后不可恢复。",
    parameters: {
      id: { type: "string", required: true, description: "任务 ID" }
    },
    output: {
      schema: { type: "string" },
      render: (_args, value) => [{ type: "text", text: value }]
    },
    async execute(args, exec) {
      return guard(async () => {
        await request<unknown>(options, `/api/tasks/${encodeURIComponent(args.id)}`, { method: "DELETE" }, exec.signal)
        return `已删除任务 ${args.id}。`
      })
    }
  }))

  ctx.tools.register(defineTool({
    name: "paopao_scripts",
    description: "列出可用的脚本，以及每个脚本需要的登录信息和参数。",
    parameters: {},
    output: {
      schema: { type: "string" },
      render: (_args, value) => [{ type: "text", text: value }]
    },
    async execute(_args, exec) {
      return guard(async () => {
        const scripts = await request<Script[]>(options, "/api/scripts", {}, exec.signal)
        if (scripts.length === 0) return "脚本库为空。"
        return `共 ${scripts.length} 个脚本：\n${scripts.map(formatScript).join("\n")}`
      })
    }
  }))

  ctx.tools.register(defineTool({
    name: "paopao_script_trial",
    description: "试运行一个脚本，不创建任务。返回状态、消息和日志。",
    parameters: {
      scriptId: { type: "string", required: true, description: "脚本 ID" },
      paramsJson: { type: "string", description: "运行参数的 JSON 对象字符串" },
      secretId: { type: "string", description: "登录信息 ID" },
      timeoutMs: { type: "number", description: "单次最长等待，毫秒" },
      targetValue: { type: "string", description: "期望达成的目标值" },
      targetKeyword: { type: "string", description: "证据关键词" }
    },
    output: {
      schema: { type: "string" },
      render: (_args, value) => [{ type: "text", text: value }]
    },
    async execute(args, exec) {
      return guard(async () => {
        const body: Json = { params: parseJsonObject(args.paramsJson, "paramsJson") ?? {} }
        if (args.secretId !== undefined) body.secretId = args.secretId || null
        if (args.timeoutMs !== undefined) body.timeoutMs = args.timeoutMs
        if (args.targetValue !== undefined) body.targetValue = args.targetValue
        if (args.targetKeyword !== undefined) body.targetKeyword = args.targetKeyword
        const result = await request<{ status: string; message: string; logs: string }>(
          options,
          `/api/scripts/${encodeURIComponent(args.scriptId)}/trial`,
          { method: "POST", body: JSON.stringify(body) },
          exec.signal
        )
        const logs = String(result.logs ?? "").trim()
        return [
          `试运行结果：${result.status}｜${oneLine(result.message)}`,
          logs === "" ? "（无日志）" : `--- 日志 ---\n${logs.slice(-4000)}`
        ].join("\n")
      })
    }
  }))

  ctx.tools.register(defineTool({
    name: "paopao_secrets",
    description: "列出已保存的登录信息（只返回字段名，不返回值）。",
    parameters: {},
    output: {
      schema: { type: "string" },
      render: (_args, value) => [{ type: "text", text: value }]
    },
    async execute(_args, exec) {
      return guard(async () => {
        const secrets = await request<SecretMeta[]>(options, "/api/secrets", {}, exec.signal)
        if (secrets.length === 0) return "还没有保存登录信息。"
        return `共 ${secrets.length} 组登录信息：\n${secrets.map((secret) => `- ${secret.name}｜${secret.id}｜字段 ${secret.keys.join(", ") || "无"}`).join("\n")}`
      })
    }
  }))

  ctx.tools.register(defineTool({
    name: "paopao_runs",
    description: "查看运行记录，可按任务筛选。",
    parameters: {
      taskId: { type: "string", description: "只看某个任务的记录" },
      limit: { type: "number", description: "返回条数，默认 20，最多 100" }
    },
    output: {
      schema: { type: "string" },
      render: (_args, value) => [{ type: "text", text: value }]
    },
    async execute(args, exec) {
      return guard(async () => {
        const limit = Math.min(100, Math.max(1, Math.floor(args.limit ?? 20)))
        const query = new URLSearchParams({ limit: String(limit) })
        if (args.taskId) query.set("taskId", args.taskId)
        const runs = await request<Run[]>(options, `/api/runs?${query.toString()}`, {}, exec.signal)
        if (runs.length === 0) return "没有运行记录。"
        return `最近 ${runs.length} 条运行记录：\n${runs.map(formatRun).join("\n")}`
      })
    }
  }))

  ctx.tools.register(defineTool({
    name: "paopao_stats",
    description: "查看最近若干天的运行统计：成功、失败、已签到、完成率。",
    parameters: {
      days: { type: "number", description: "统计天数，默认 7，最多 365" }
    },
    output: {
      schema: { type: "string" },
      render: (_args, value) => [{ type: "text", text: value }]
    },
    async execute(args, exec) {
      return guard(async () => {
        const days = Math.min(365, Math.max(1, Math.floor(args.days ?? 7)))
        const stats = await request<Stats>(options, `/api/stats?days=${days}`, {}, exec.signal)
        return [
          `最近 ${days} 天：运行 ${stats.totalRuns} 次，成功 ${stats.successRuns}，已签到 ${stats.alreadyRuns}，失败 ${stats.failedRuns}`,
          `成功率 ${percent(stats.successRate)}｜完成率 ${percent(stats.completionRate)}`,
          `今天：运行 ${stats.todayRuns} 次，成功 ${stats.todaySuccess}，已签到 ${stats.todayAlready}`,
          `记录保留 ${stats.retentionDays} 天`
        ].join("\n")
      })
    }
  }))

  ctx.tools.register(defineTool({
    name: "paopao_guide",
    description: "返回 PaopaoHands 的推荐使用流程与工具示例，帮助选择下一步。",
    parameters: {},
    output: {
      schema: { type: "string" },
      render: (_args, value) => [{ type: "text", text: value }]
    },
    async execute() {
      return [
        "PaopaoHands 使用流程：",
        "1. paopao_status 确认引擎在线。",
        "2. paopao_scripts 选择脚本，确认需要的登录信息与参数。",
        "3. paopao_secrets 查看已有登录信息；没有时请在 Web 面板的「登录信息」页添加，插件不会读取明文。",
        "4. paopao_task_create 创建任务：周期任务用 cron，一次性任务用 scheduleType=once 与 runAt。",
        "5. paopao_task_run 立即验证，再用 paopao_runs 查看结果。",
        "6. paopao_stats 看整体表现，paopao_task_update 调整计划或失败重试。",
        "",
        "示例：",
        "paopao_task_create { name: \"每日签到\", scriptId: \"example-checkin\", cron: \"0 9 * * *\", secretId: \"…\" }",
        "paopao_task_create { name: \"双十二提醒\", scriptId: \"example-checkin\", scheduleType: \"once\", runAt: \"2026-12-12T01:00:00.000Z\" }"
      ].join("\n")
    }
  }))
}
