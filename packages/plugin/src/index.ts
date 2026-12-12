import { API } from "@oac/shared"
import type { Health, RunRecord, ScriptDescriptor, Task, TriggerResult } from "@oac/shared"
import { Plugin } from "@opencode/plugin"
import { AutoCheckin } from "./rpc.js"

const DEFAULT_SERVER_URL = "http://127.0.0.1:8787"
const CACHE_KEY = "checkin:last-status"

interface EngineConfig {
  readonly serverUrl: string
  readonly token: string | null
}

interface StatusCache {
  readonly at: string
  readonly summary: string
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {}
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message || error.name
  if (typeof error === "string") return error
  return "未知错误"
}

function readConfig(ctx: Plugin.Context): EngineConfig {
  const options = asRecord(ctx.options)
  const rawUrl = options["serverUrl"]
  const rawToken = options["token"]
  const serverUrl =
    typeof rawUrl === "string" && rawUrl.trim() !== "" ? rawUrl.trim() : DEFAULT_SERVER_URL
  const token = typeof rawToken === "string" && rawToken.trim() !== "" ? rawToken.trim() : null
  return { serverUrl, token }
}

function requiredString(args: Record<string, unknown>, key: string): string {
  const value = args[key]
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`缺少必填参数：${key}`)
  }
  return value.trim()
}

function optionalString(args: Record<string, unknown>, key: string): string | undefined {
  const value = args[key]
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined
}

function optionalBoolean(args: Record<string, unknown>, key: string): boolean | undefined {
  const value = args[key]
  return typeof value === "boolean" ? value : undefined
}

function optionalNumber(args: Record<string, unknown>, key: string): number | undefined {
  const value = args[key]
  return typeof value === "number" && Number.isFinite(value) ? value : undefined
}

function optionalObject(args: Record<string, unknown>, key: string): Record<string, unknown> | undefined {
  const value = args[key]
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  return undefined
}

function endpoint(config: EngineConfig, path: string): string {
  const base = config.serverUrl.replace(/\/+$/, "")
  return `${base}${path.startsWith("/") ? path : `/${path}`}`
}

async function requestText(
  config: EngineConfig,
  path: string,
  init: RequestInit,
  signal: AbortSignal,
): Promise<string> {
  const headers: Record<string, string> = { Accept: "application/json" }
  if (config.token !== null) headers["Authorization"] = `Bearer ${config.token}`
  if (init.body !== undefined) headers["Content-Type"] = "application/json"

  let response: Response
  try {
    response = await fetch(endpoint(config, path), { ...init, headers, signal })
  } catch (error) {
    if (signal.aborted) throw new Error("请求已被取消")
    throw new Error(`无法连接签到引擎（${config.serverUrl}）：${describeError(error)}`)
  }

  if (!response.ok) {
    let detail = ""
    try {
      detail = (await response.text()).trim().slice(0, 500)
    } catch {
      // 响应体读取失败时只报告状态码
    }
    const status = `HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ""}`
    throw new Error(`签到引擎返回 ${status}${detail ? `：${detail}` : ""}`)
  }

  try {
    return await response.text()
  } catch (error) {
    throw new Error(`读取签到引擎响应失败：${describeError(error)}`)
  }
}

async function requestJson<T>(
  config: EngineConfig,
  path: string,
  init: RequestInit,
  signal: AbortSignal,
): Promise<T> {
  const text = await requestText(config, path, init, signal)
  if (text.trim() === "") {
    // 例如 DELETE 成功返回 204 空响应；调用方不依赖响应体。
    return undefined as unknown as T
  }
  try {
    return JSON.parse(text) as T
  } catch (error) {
    throw new Error(`签到引擎返回了无法解析的响应：${describeError(error)}`)
  }
}

function formatTask(task: Task): string {
  const next = task.nextRunAt ?? "无"
  const message = task.lastMessage ? `，最近：${task.lastMessage}` : ""
  return `- ${task.id}｜${task.name}｜${task.enabled ? "启用" : "停用"}｜状态 ${task.status}｜cron: ${task.cron}｜下次: ${next}${message}`
}

function formatTasks(tasks: readonly Task[]): string {
  if (tasks.length === 0) return "当前没有任何签到任务。"
  return `签到任务共 ${tasks.length} 个：\n${tasks.map(formatTask).join("\n")}`
}

function formatStatus(health: Health, tasks: readonly Task[]): string {
  const enabled = tasks.filter((task) => task.enabled).length
  const failed = tasks.filter((task) => task.status === "failed").length
  const upcoming =
    tasks
      .filter((task): task is Task & { nextRunAt: string } => task.enabled && task.nextRunAt !== null)
      .map((task) => task.nextRunAt)
      .sort()
      .at(0) ?? "无"
  return [
    `签到引擎状态：${health.ok ? "正常" : "异常"}（版本 ${health.version}，时区 ${health.timezone}）`,
    `任务总数 ${tasks.length}，启用 ${enabled}，失败 ${failed}，引擎记录活动 ${health.activeTasks}`,
    `下次运行：${upcoming}`,
    `引擎时间：${health.now}`,
  ].join("\n")
}

function fieldKeys(fields: readonly { readonly key: string }[]): string {
  return fields.length === 0 ? "无" : fields.map((field) => field.key).join(", ")
}

function formatScripts(scripts: readonly ScriptDescriptor[]): string {
  if (scripts.length === 0) return "远程引擎未注册任何脚本。"
  const lines = scripts.map((script) => {
    const rec = asRecord(script)
    const summary = rec["summary"] ?? rec["description"] ?? "无描述"
    const credentials = rec["credentials"] ?? []
    const params = rec["paramsSchema"] ?? rec["params"] ?? []
    return `- ${script.id}｜${script.name}｜${script.mode}｜${String(summary)}\n` +
      `  凭证字段: ${fieldKeys(credentials as readonly { key: string }[])}｜参数字段: ${fieldKeys(params as readonly { key: string }[])}`
  })
  return `可用脚本共 ${scripts.length} 个：\n${lines.join("\n")}`
}

function formatRun(run: RunRecord): string {
  return [
    `运行 ${run.id}｜任务 ${run.taskName}（${run.taskId}）｜状态 ${run.status}｜耗时 ${run.durationMs}ms`,
    `开始：${run.startedAt}｜结束：${run.finishedAt}`,
    `结果：${run.message}`,
    "--- 日志 ---",
    run.logs === "" ? "（无日志）" : run.logs,
  ].join("\n")
}

function formatRunList(runs: readonly RunRecord[]): string {
  if (runs.length === 0) return "没有找到运行记录。"
  const lines = runs.map(
    (run) => `- ${run.id}｜${run.taskName}｜${run.status}｜${run.message}｜${run.startedAt}`,
  )
  return `运行记录共 ${runs.length} 条：\n${lines.join("\n")}`
}

function formatGeneratedScript(generated: Record<string, unknown>): string {
  const descriptor = asRecord(generated["descriptor"])
  const task = asRecord(generated["task"])
  const notice = typeof generated["notice"] === "string" ? generated["notice"] : ""
  return [
    `脚本：${String(descriptor["id"] ?? "未命名")}｜${String(descriptor["name"] ?? "")}｜${String(descriptor["mode"] ?? "http")}`,
    `建议任务：${String(task["name"] ?? "")}｜cron: ${String(task["cron"] ?? "0 9 * * *")}`,
    notice === "" ? "" : `提示：${notice}`,
    "--- 脚本代码 ---",
    String(generated["code"] ?? ""),
  ].filter((line) => line !== "").join("\n")
}

async function safe(
  work: (signal: AbortSignal) => Promise<string>,
  signal: AbortSignal,
): Promise<{ content: string }> {
  try {
    return { content: await work(signal) }
  } catch (error) {
    return { content: `❌ 签到插件错误：${describeError(error)}` }
  }
}

export default Plugin.define({
  id: "auto-checkin",
  async setup(ctx) {
    const config = readConfig(ctx)

    const readCache = async (): Promise<StatusCache | undefined> => {
      try {
        const raw: unknown = await ctx.storage.get(CACHE_KEY)
        if (typeof raw !== "object" || raw === null) return undefined
        const record = raw as Record<string, unknown>
        if (typeof record["at"] !== "string" || typeof record["summary"] !== "string") return undefined
        return { at: record["at"], summary: record["summary"] }
      } catch {
        return undefined
      }
    }

    const writeCache = async (summary: string): Promise<void> => {
      try {
        await ctx.storage.set(CACHE_KEY, { at: new Date().toISOString(), summary })
      } catch {
        // 缓存失败不影响工具结果
      }
    }

    let emitRunFinished: ((data: Record<string, unknown>) => Promise<void>) | undefined

    await ctx.tool.transform((editor) => {
      editor.namespace({
        name: "checkin",
        description: "管理部署在服务器上的签到自动化引擎：状态、任务、脚本、凭证与运行日志",
      })

      editor.add({
        name: "status",
        description: "查看签到引擎健康状态与任务摘要（启用数、失败数、下次运行时间）",
        input: { type: "object", properties: {}, additionalProperties: false },
        options: { namespace: "checkin", codemode: true },
        execute: (_input, context) =>
          safe(async (signal) => {
            try {
              const [health, tasks] = await Promise.all([
                requestJson<Health>(config, API.health, {}, signal),
                requestJson<Task[]>(config, API.tasks, {}, signal),
              ])
              const summary = formatStatus(health, tasks)
              await writeCache(summary)
              return summary
            } catch (error) {
              const cached = await readCache()
              if (cached !== undefined) {
                return `⚠️ 远程引擎暂不可用（${describeError(error)}），以下为缓存数据（${cached.at}）：\n${cached.summary}`
              }
              throw error
            }
          }, context.signal),
      })

      editor.add({
        name: "list",
        description: "列出远程引擎上的全部签到任务（含 ID、cron、状态、下次运行时间）",
        input: { type: "object", properties: {}, additionalProperties: false },
        options: { namespace: "checkin", codemode: true },
        execute: (_input, context) =>
          safe(async (signal) => {
            const tasks = await requestJson<Task[]>(config, API.tasks, {}, signal)
            return formatTasks(tasks)
          }, context.signal),
      })

      editor.add({
        name: "scripts",
        description: "列出远程引擎上可用的签到脚本及其凭证/参数字段，用于创建新任务",
        input: { type: "object", properties: {}, additionalProperties: false },
        options: { namespace: "checkin", codemode: true },
        execute: (_input, context) =>
          safe(async (signal) => {
            const scripts = await requestJson<ScriptDescriptor[]>(config, API.scripts, {}, signal)
            return formatScripts(scripts)
          }, context.signal),
      })

      editor.add({
        name: "generate",
        description: "用自然语言描述任务，生成可执行的签到脚本与任务草稿；可一键保存脚本并创建任务",
        input: {
          type: "object",
          properties: {
            description: { type: "string", description: "例如：每天 9 点用 Cookie 访问 https://example.com/sign 签到，成功关键字 成功" },
            mode: { type: "string", enum: ["http", "browser"] },
            save: { type: "boolean", description: "生成后保存脚本到引擎，默认 false" },
            createTask: { type: "boolean", description: "保存脚本后按建议配置创建任务，默认 false" },
          },
          required: ["description"],
          additionalProperties: false,
        },
        options: { namespace: "checkin", codemode: true },
        execute: (input, context) =>
          safe(async (signal) => {
            const args = asRecord(input)
            const description = requiredString(args, "description")
            const body: Record<string, unknown> = { description }
            const mode = optionalString(args, "mode")
            if (mode !== undefined) body["mode"] = mode
            const generated = asRecord(await requestJson<unknown>(config, "/api/ai/generate", {
              method: "POST",
              body: JSON.stringify(body),
            }, signal))
            const descriptor = asRecord(generated["descriptor"])
            const scriptId = typeof descriptor["id"] === "string" ? descriptor["id"] : ""
            let saved = ""
            const save = args["save"] === true
            if (save) {
              if (scriptId === "") throw new Error("生成的脚本缺少 id，无法保存")
              await requestText(config, "/api/scripts", {
                method: "POST",
                body: JSON.stringify({
                  id: scriptId,
                  name: descriptor["name"] ?? scriptId,
                  mode: descriptor["mode"] ?? "http",
                  summary: descriptor["summary"] ?? descriptor["description"] ?? "AI 生成脚本",
                  credentials: descriptor["credentials"] ?? [],
                  params: descriptor["params"] ?? [],
                  code: generated["code"],
                }),
              }, signal)
              saved = `\n已保存脚本：${scriptId}`
            }
            let taskInfo = ""
            if (args["createTask"] === true) {
              if (!save) throw new Error("createTask 需要同时设置 save: true")
              const task = asRecord(generated["task"])
              const name = typeof task["name"] === "string" && task["name"] !== "" ? task["name"] : scriptId
              const cron = typeof task["cron"] === "string" && task["cron"] !== "" ? task["cron"] : "0 9 * * *"
              const created = asRecord(await requestJson<unknown>(config, API.tasks, {
                method: "POST",
                body: JSON.stringify({
                  name,
                  scriptId,
                  cron,
                  mode: descriptor["mode"] ?? "http",
                  timezone: typeof task["timezone"] === "string" ? task["timezone"] : "Asia/Shanghai",
                  params: asRecord(task["params"]),
                }),
              }, signal))
              taskInfo = `\n已创建任务：${String(created["id"] ?? "未知")}`
            }
            return formatGeneratedScript(generated) + saved + taskInfo
          }, context.signal),
      })

      editor.add({
        name: "create",
        description: "在远程引擎新建一个签到任务（name、scriptId 必填；周期任务填 cron，一次性任务填 scheduleType=once 与 runAt）",
        input: {
          type: "object",
          properties: {
            name: { type: "string", description: "任务名称" },
            scriptId: { type: "string", description: "脚本 ID，可用 checkin.scripts 查看" },
            cron: { type: "string", description: "周期任务的 cron 表达式" },
            scheduleType: { type: "string", enum: ["cron", "once"], description: "cron 周期任务或 once 一次性任务" },
            runAt: { type: "string", description: "一次性任务的 ISO 执行时间" },
            mode: { type: "string", enum: ["http", "browser"] },
            timezone: { type: "string" },
            enabled: { type: "boolean" },
            secretId: { type: ["string", "null"] },
            params: { type: "object" },
            timeoutMs: { type: "number" },
            retries: { type: "number" },
            targetValue: { type: "string", description: "期望目标值，例如 $5 或 2500000 额度" },
            targetKeyword: { type: "string", description: "证明目标达成的关键字" },
          },
          required: ["name", "scriptId"],
          additionalProperties: false,
        },
        options: { namespace: "checkin", codemode: true },
        execute: (input, context) =>
          safe(async (signal) => {
            const args = asRecord(input)
            const scheduleType = args["scheduleType"] === "once" ? "once" : "cron"
            const cron = scheduleType === "once" ? "" : requiredString(args, "cron")
            const runAt = scheduleType === "once" ? requiredString(args, "runAt") : null
            const body: Record<string, unknown> = {
              name: requiredString(args, "name"),
              scriptId: requiredString(args, "scriptId"),
              cron,
              scheduleType,
              runAt,
            }
            const mode = optionalString(args, "mode")
            if (mode !== undefined) body["mode"] = mode
            const timezone = optionalString(args, "timezone")
            if (timezone !== undefined) body["timezone"] = timezone
            const enabled = optionalBoolean(args, "enabled")
            if (enabled !== undefined) body["enabled"] = enabled
            const secretId = args["secretId"]
            if (secretId === null || typeof secretId === "string") body["secretId"] = secretId
            const targetValue = optionalString(args, "targetValue")
            if (targetValue !== undefined) body["targetValue"] = targetValue
            const targetKeyword = optionalString(args, "targetKeyword")
            if (targetKeyword !== undefined) body["targetKeyword"] = targetKeyword
            const params = optionalObject(args, "params")
            if (params !== undefined) body["params"] = params
            const timeoutMs = optionalNumber(args, "timeoutMs")
            if (timeoutMs !== undefined) body["timeoutMs"] = timeoutMs
            const retries = optionalNumber(args, "retries")
            if (retries !== undefined) body["retries"] = retries

            const task = await requestJson<Task>(config, API.tasks, {
              method: "POST",
              body: JSON.stringify(body),
            }, signal)
            return `已创建签到任务：${task?.id ?? "未知 ID"}｜${task?.name ?? String(body["name"])}`
          }, context.signal),
      })

      editor.add({
        name: "run",
        description: "手动触发远程引擎上的某个签到任务",
        input: {
          type: "object",
          properties: { taskId: { type: "string", description: "任务 ID" } },
          required: ["taskId"],
          additionalProperties: false,
        },
        options: { namespace: "checkin", codemode: true },
        execute: (input, context) =>
          safe(async (signal) => {
            const taskId = requiredString(asRecord(input), "taskId")
            const result = await requestJson<TriggerResult>(config, API.taskRun(taskId), {
              method: "POST",
              body: "{}",
            }, signal)
            if (emitRunFinished !== undefined) {
              try {
                await emitRunFinished({
                  taskId: result.taskId ?? taskId,
                  status: result.queued ? "queued" : "started",
                  message: `运行已触发，运行 ID ${result.runId}`,
                })
              } catch {
                // 事件通知失败不影响工具结果
              }
            }
            return `已触发任务 ${taskId}，运行 ID：${result.runId}${result.queued ? "（已排队）" : ""}`
          }, context.signal),
      })

      editor.add({
        name: "toggle",
        description: "启用/停用远程引擎上的某个签到任务",
        input: {
          type: "object",
          properties: { taskId: { type: "string", description: "任务 ID" } },
          required: ["taskId"],
          additionalProperties: false,
        },
        options: { namespace: "checkin", codemode: true },
        execute: (input, context) =>
          safe(async (signal) => {
            const taskId = requiredString(asRecord(input), "taskId")
            const result: unknown = await requestJson<unknown>(config, API.taskToggle(taskId), {
              method: "POST",
              body: "{}",
            }, signal)
            const enabled = asRecord(result)["enabled"]
            const state = typeof enabled === "boolean" ? (enabled ? "已启用" : "已停用") : "状态已切换"
            return `任务 ${taskId}${state}`
          }, context.signal),
      })

      editor.add({
        name: "remove",
        description: "从远程引擎删除某个签到任务",
        input: {
          type: "object",
          properties: { taskId: { type: "string", description: "任务 ID" } },
          required: ["taskId"],
          additionalProperties: false,
        },
        options: { namespace: "checkin", codemode: true },
        execute: (input, context) =>
          safe(async (signal) => {
            const taskId = requiredString(asRecord(input), "taskId")
            await requestText(config, API.task(taskId), { method: "DELETE" }, signal)
            return `已删除任务 ${taskId}`
          }, context.signal),
      })

      editor.add({
        name: "logs",
        description: "查看运行日志：传 runId 看单次运行，传 taskId 看该任务的运行记录",
        input: {
          type: "object",
          properties: {
            runId: { type: "string", description: "运行 ID" },
            taskId: { type: "string", description: "任务 ID" },
            limit: { type: "number", description: "按任务查询时最多返回几条，默认 10" },
          },
          additionalProperties: false,
        },
        options: { namespace: "checkin", codemode: true },
        execute: (input, context) =>
          safe(async (signal) => {
            const args = asRecord(input)
            const runId = optionalString(args, "runId")
            if (runId !== undefined) {
              const run = await requestJson<RunRecord>(config, API.run(runId), {}, signal)
              return formatRun(run)
            }
            const taskId = optionalString(args, "taskId")
            if (taskId === undefined) throw new Error("请提供 runId 或 taskId")
            const query = `?taskId=${encodeURIComponent(taskId)}`
            const runs = await requestJson<RunRecord[]>(config, `${API.runs}${query}`, {}, signal)
            const limit = optionalNumber(args, "limit") ?? 10
            return formatRunList(runs.slice(0, Math.max(1, Math.floor(limit))))
          }, context.signal),
      })

      editor.add({
        name: "secret",
        description: "保存签到凭证到远程引擎（name 与 values 为必填）",
        input: {
          type: "object",
          properties: {
            name: { type: "string", description: "凭证名称" },
            values: {
              type: "object",
              additionalProperties: { type: "string" },
              description: "键名到密钥值的映射",
            },
          },
          required: ["name", "values"],
          additionalProperties: false,
        },
        options: { namespace: "checkin", codemode: true },
        execute: (input, context) =>
          safe(async (signal) => {
            const args = asRecord(input)
            const name = requiredString(args, "name")
            const values = optionalObject(args, "values")
            if (values === undefined) throw new Error("缺少必填参数：values")
            const result: unknown = await requestJson<unknown>(config, API.secrets, {
              method: "POST",
              body: JSON.stringify({ name, values }),
            }, signal)
            const id = optionalString(asRecord(result), "id")
            return `已保存凭证 ${name}${id ? `（ID: ${id}）` : ""}`
          }, context.signal),
      })
    })

    await ctx.command.transform((editor) => {
      editor.add({
        name: "泡泡之手",
        description: "打开泡泡之手面板：给出面板地址与 Desktop 入口说明",
        execute: async ({ sessionID, prompt, delivery }) => {
          const base = config.serverUrl.replace(/\/+$/, "")
          const url = config.token === null ? `${base}/` : `${base}/?token=${encodeURIComponent(config.token)}`
          await ctx.session.prompt({
            ...prompt,
            sessionID,
            text:
              `泡泡之手面板地址：${url}\n\n` +
              "Desktop 入口：标题栏「泡泡之手」胶囊、会话侧栏 + 菜单「泡泡之手」、" +
              "命令面板「泡泡之手：打开面板」。若暂时看不到，请重启 Desktop 一次。\n\n" +
              `用户原始输入：${prompt.text}`,
            delivery,
          })
        },
      })
      editor.add({
        name: "checkin-status",
        description: "签到状态：查看远程签到引擎状态、任务列表与下次运行时间",
        execute: async ({ sessionID, prompt, delivery }) => {
          await ctx.session.prompt({
            ...prompt,
            sessionID,
            text:
              "请使用 checkin.status 工具查询部署在服务器上的签到自动化引擎状态，" +
              "并用简洁中文汇报：引擎是否健康、任务总数、启用数、失败数、下次运行时间。" +
              "若工具提示数据来自缓存，请如实说明。\n\n用户原始输入：" +
              prompt.text,
            delivery,
          })
        },
      })

      editor.add({
        name: "checkin-run",
        description: "签到运行：手动触发任务；可带任务 ID，未带时先从状态里选择",
        execute: async ({ sessionID, prompt, delivery }) => {
          const text = prompt.text.trim()
          const instruction =
            text === ""
              ? "请先使用 checkin.status 或 checkin.list 查看任务列表并选择要运行的任务；" +
                "若存在多个候选且无法确定，请先向用户确认，再用 checkin.run 触发并报告运行 ID。"
              : `用户希望运行的任务标识为：${text}。请先通过 checkin.list 找到对应任务 ID（支持按名称匹配），` +
                "再用 checkin.run 手动触发，并报告运行 ID 与结果。"
          await ctx.session.prompt({
            ...prompt,
            sessionID,
            text: `${instruction}\n\n用户原始输入：${prompt.text}`,
            delivery,
          })
        },
      })

      editor.add({
        name: "checkin-script",
        description: "造脚本：用一句话描述签到任务，生成可执行脚本并可选创建任务",
        execute: async ({ sessionID, prompt, delivery }) => {
          const text = prompt.text.trim()
          await ctx.session.prompt({
            ...prompt,
            sessionID,
            text:
              "请用 checkin.generate 工具根据用户描述生成签到脚本。" +
              "先展示生成的脚本与建议任务配置；若用户明确要求保存或创建任务，再设置 save / createTask。" +
              "\n\n用户原始输入：" + (text === "" ? "（无，请询问用户要签到的站点和规则）" : text),
            delivery,
          })
        },
      })

      editor.add({
        name: "checkin-create",
        description: "新建签到：按脚本引导创建远程签到任务",
        execute: async ({ sessionID, prompt, delivery }) => {
          const text = prompt.text.trim()
          await ctx.session.prompt({
            ...prompt,
            sessionID,
            text:
              "请协助创建签到自动化任务。步骤：1) 用 checkin.scripts 查看可用脚本，确定 scriptId 与所需字段；" +
              "2) 如需凭证，用 checkin.secret 保存；3) 收集任务名称、cron、mode、params 等信息（不足时先询问用户）；" +
              `4) 用 checkin.create 创建并报告结果。\n\n用户原始输入：${text === "" ? "（无，请询问用户）" : text}`,
            delivery,
          })
        },
      })
    })

    const registration = await ctx.rpc.register(AutoCheckin, {
      status: async (_input, context) => {
        const [health, tasks] = await Promise.all([
          requestJson<Health>(config, API.health, {}, context.signal),
          requestJson<Task[]>(config, API.tasks, {}, context.signal),
        ])
        const enabled = tasks.filter((task) => task.enabled).length
        const failed = tasks.filter((task) => task.status === "failed").length
        return { count: tasks.length, enabled, failed, summary: formatStatus(health, tasks) }
      },
      list: async (_input, context) => {
        return await requestJson<Task[]>(config, API.tasks, {}, context.signal)
      },
      run: async (input, context) => {
        const taskId = requiredString(asRecord(input), "taskId")
        const result = await requestJson<TriggerResult>(config, API.taskRun(taskId), {
          method: "POST",
          body: "{}",
        }, context.signal)
        if (emitRunFinished !== undefined) {
          try {
            await emitRunFinished({
              taskId: result.taskId ?? taskId,
              status: result.queued ? "queued" : "started",
              message: `运行已触发，运行 ID ${result.runId}`,
            })
          } catch {
            // 事件通知失败不影响 RPC 结果
          }
        }
        return {
          runId: result.runId,
          taskId: result.taskId ?? taskId,
          queued: result.queued,
        }
      },
    })

    emitRunFinished = (data) => registration.events.emit("runFinished", data)
  },
})
