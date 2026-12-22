import { existsSync, mkdirSync, unlinkSync, writeFileSync } from "node:fs"
import { randomBytes, timingSafeEqual } from "node:crypto"
import { resolve } from "node:path"
import { Cron } from "croner"
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify"
import {
  API,
  DEFAULT_SETTINGS,
  type CreateTaskInput,
  type FieldDescriptor,
  type FieldType,
  type GeneratedScript,
  type ScriptDescriptor,
  type ScriptParamSchema,
  type SecretInput,
  type Settings,
  type SettingsPatch,
  type Task,
  type TaskMode,
  type UpdateTaskInput
} from "@oac/shared"
import type { Config } from "./config.js"
import type { Store } from "./db.js"
import type { EventBus } from "./events.js"
import type { Runner } from "./runner.js"
import type { Scheduler } from "./scheduler.js"
import type { ScriptRegistry } from "./scripts/registry.js"
import { generateScript, validateScriptCode } from "./scripts/generate.js"
import { LoginSessionManager, resolveTaskTargetUrl } from "./loginSession.js"

export interface ApiDeps {
  config: Config
  store: Store
  registry: ScriptRegistry
  runner: Runner
  scheduler: Scheduler
  events: EventBus
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function requiredString(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(`缺少或无效的 ${label}`)
  return value.trim()
}

function optionalString(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback
}

function fail(reply: FastifyReply, status: number, message: string): FastifyReply {
  return reply.code(status).send({ error: message })
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function assertTaskCredentials(store: Store, registry: ScriptRegistry, scriptId: string, secretId: string | null): void {
  const script = registry.get(scriptId)
  if (!script) throw new Error(`未知脚本：${scriptId}`)
  const required = script.descriptor.credentials.filter((field) => field.required)
  if (required.length === 0) return
  const labels = required.map((field) => field.label || field.key).join("、")
  if (!secretId) throw new Error(`这个脚本需要登录信息：${labels}，请填写或关联登录信息后再启用。`)
  const meta = store.listSecrets().find((secret) => secret.id === secretId)
  if (!meta) throw new Error("关联的密钥不存在")
  const missing = required.filter((field) => !meta.keys.includes(field.key) || (meta.emptyKeys ?? []).includes(field.key))
  if (missing.length > 0) {
    throw new Error(`关联的登录信息缺少或为空：${missing.map((field) => field.label || field.key).join("、")}，请补全后再启用。`)
  }
}

function normalizeSettings(value: unknown): Settings {
  const next: Settings = { ...DEFAULT_SETTINGS, notifyChannels: [...DEFAULT_SETTINGS.notifyChannels] }
  if (!isObject(value)) return next
  if (value.notifyPolicy === "always" || value.notifyPolicy === "failure") next.notifyPolicy = value.notifyPolicy
  if (Array.isArray(value.notifyChannels)) {
    next.notifyChannels = value.notifyChannels.filter((item): item is string => typeof item === "string")
  }
  if (value.theme === "light" || value.theme === "dark" || value.theme === "auto") next.theme = value.theme
  return next
}

function readSettings(store: Store): Settings {
  const raw = store.getState("settings")
  if (!raw) return normalizeSettings(undefined)
  try {
    return normalizeSettings(JSON.parse(raw) as unknown)
  } catch {
    return normalizeSettings(undefined)
  }
}

const HIDDEN_SCRIPTS_KEY = "hiddenBuiltinScripts"

function hiddenScriptIds(store: Store): Set<string> {
  const raw = store.getState(HIDDEN_SCRIPTS_KEY)
  if (!raw) return new Set()
  try {
    const parsed: unknown = JSON.parse(raw)
    return new Set(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [])
  } catch {
    return new Set()
  }
}

function saveHiddenScriptIds(store: Store, ids: Set<string>): void {
  store.setState(HIDDEN_SCRIPTS_KEY, JSON.stringify([...ids]))
}

function tokenMatches(actual: string, expected: string): boolean {
  const left = Buffer.from(actual)
  const right = Buffer.from(expected)
  return left.length === right.length && timingSafeEqual(left, right)
}

function settingsPatch(body: Record<string, unknown>): SettingsPatch {
  const patch: SettingsPatch = {}
  if (body.notifyPolicy !== undefined) {
    if (body.notifyPolicy !== "always" && body.notifyPolicy !== "failure") {
      throw new Error("notifyPolicy 只能是 always 或 failure")
    }
    patch.notifyPolicy = body.notifyPolicy
  }
  if (body.notifyChannels !== undefined) {
    if (!Array.isArray(body.notifyChannels) || body.notifyChannels.some((item) => typeof item !== "string")) {
      throw new Error("notifyChannels 必须是字符串数组")
    }
    patch.notifyChannels = body.notifyChannels as string[]
  }
  if (body.theme !== undefined) {
    const theme = body.theme === "system" ? "auto" : body.theme
    if (theme !== "light" && theme !== "dark" && theme !== "auto") {
      throw new Error("theme 只能是 light、dark 或 auto")
    }
    patch.theme = theme
  }
  return patch
}

function secretInput(body: Record<string, unknown>): SecretInput {
  return {
    name: requiredString(body.name, "密钥名称"),
    values: isObject(body.values)
      ? Object.fromEntries(Object.entries(body.values).map(([key, value]) => [key, String(value ?? "")]))
      : {}
  }
}


function safeScriptId(value: unknown, mode: TaskMode): string {
  if (value === undefined || value === null || value === "") {
    return `custom-${mode}-${Date.now().toString(36)}`
  }
  const raw = requiredString(value, "脚本 id")
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(raw)) {
    throw new Error("脚本 id 只能包含字母、数字、下划线或连字符，最长 64 字符，且以字母或数字开头")
  }
  return raw
}

function textValue(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback
}

function assertTimezone(timezone: string): void {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format()
  } catch {
    throw new Error(`时区无效：${timezone}`)
  }
}

function assertCron(cron: string, timezone: string): void {
  assertTimezone(timezone)
  let job: Cron | undefined
  try {
    job = new Cron(cron, { timezone })
  } catch (error) {
    throw new Error(`cron 表达式无效：${errorMessage(error)}`)
  } finally {
    job?.stop()
  }
}

function boundedNumber(value: unknown, fallback: number, min: number, max: number, label: string): number {
  if (value === undefined || value === null || value === "") return fallback
  const parsed = typeof value === "number" ? value : Number(value)
  if (!Number.isFinite(parsed)) throw new Error(`${label}必须是数字`)
  if (parsed < min || parsed > max) throw new Error(`${label}需在 ${min} 到 ${max} 之间`)
  return Math.round(parsed)
}

function fieldType(value: unknown): FieldType {
  if (value === "password" || value === "secret") return "password"
  if (value === "number") return "number"
  if (value === "boolean") return "boolean"
  if (value === "select") return "select"
  return "text"
}

function toFields(value: unknown): FieldDescriptor[] {
  if (!Array.isArray(value)) return []
  const fields: FieldDescriptor[] = []
  for (const entry of value) {
    if (typeof entry === "string") {
      const key = entry.trim()
      if (key) fields.push({ key, label: key, type: "text" })
      continue
    }
    if (!isObject(entry)) continue
    const key = typeof entry.key === "string" ? entry.key.trim() : ""
    if (!key) continue
    const field: FieldDescriptor = {
      key,
      label: typeof entry.label === "string" ? entry.label : key,
      type: fieldType(entry.type)
    }
    if (typeof entry.required === "boolean") field.required = entry.required
    if (Array.isArray(entry.options)) {
      field.options = entry.options.filter((item): item is string => typeof item === "string")
    }
    if (typeof entry.placeholder === "string") field.placeholder = entry.placeholder
    fields.push(field)
  }
  return fields
}

function toSchema(value: unknown, fallback: FieldDescriptor[]): ScriptParamSchema[] {
  if (Array.isArray(value)) {
    const items: ScriptParamSchema[] = []
    for (const entry of value) {
      if (!isObject(entry)) continue
      const key = typeof entry.key === "string" ? entry.key.trim() : ""
      if (!key) continue
      const type = entry.type
      const item: ScriptParamSchema = {
        key,
        label: typeof entry.label === "string" ? entry.label : key,
        type: type === "number" || type === "boolean" || type === "secret" ? type : "string"
      }
      if (typeof entry.required === "boolean") item.required = entry.required
      if (typeof entry.default === "string" || typeof entry.default === "number" || typeof entry.default === "boolean") {
        item.default = entry.default
      }
      if (typeof entry.placeholder === "string") item.placeholder = entry.placeholder
      if (typeof entry.help === "string") item.help = entry.help
      items.push(item)
    }
    if (items.length > 0) return items
  }
  return fallback.map((field) => {
    const type: ScriptParamSchema["type"] =
      field.type === "password" ? "secret"
        : field.type === "number" ? "number"
          : field.type === "boolean" ? "boolean"
            : "string"
    const item: ScriptParamSchema = { key: field.key, label: field.label, type }
    if (field.required !== undefined) item.required = field.required
    if (field.placeholder !== undefined) item.placeholder = field.placeholder
    return item
  })
}

/**
 * 试运行的中断信号：只在客户端真正断开时触发。
 * 不能用 request.signal —— Fastify 在请求体读完（正常完成）时就会把它 abort。
 */
function clientAbortSignal(request: FastifyRequest): AbortSignal {
  const controller = new AbortController()
  if (request.raw.aborted) {
    controller.abort()
  } else {
    request.raw.once("close", () => {
      if (!request.raw.complete && !controller.signal.aborted) controller.abort()
    })
  }
  return controller.signal
}

function requestSignal(request: FastifyRequest): AbortSignal | undefined {
  const candidate = (request as unknown as { signal?: unknown }).signal
  if (candidate instanceof AbortSignal) return candidate
  const controller = new AbortController()
  if (request.raw.aborted) {
    controller.abort()
  } else {
    request.raw.once("close", () => {
      if (!request.raw.complete && !controller.signal.aborted) controller.abort()
    })
  }
  return controller.signal
}

export async function registerApi(app: FastifyInstance, deps: ApiDeps): Promise<void> {
  const { config, store, registry, runner, scheduler, events } = deps
  const loginSessions = new LoginSessionManager({ config, store, registry, scheduler, events })
  app.addHook("onClose", async () => { await loginSessions.shutdown() })

  const eventTickets = new Map<string, number>()
  const EVENT_TICKET_TTL_MS = 60_000
  const MAX_EVENT_TICKETS = 256

  const issueEventTicket = (): string => {
    const now = Date.now()
    for (const [ticket, expiresAt] of eventTickets) {
      if (expiresAt <= now) eventTickets.delete(ticket)
    }
    while (eventTickets.size >= MAX_EVENT_TICKETS) {
      const oldest = eventTickets.keys().next().value
      if (oldest === undefined) break
      eventTickets.delete(oldest)
    }
    const ticket = randomBytes(24).toString("base64url")
    eventTickets.set(ticket, now + EVENT_TICKET_TTL_MS)
    return ticket
  }

  const consumeEventTicket = (ticket: string): boolean => {
    const expiresAt = eventTickets.get(ticket)
    if (expiresAt === undefined) return false
    eventTickets.delete(ticket)
    return expiresAt > Date.now()
  }

  app.addHook("onRequest", async (request, reply) => {
    if (!request.url.startsWith("/api/")) return undefined
    if (!config.authToken) return undefined
    const url = new URL(request.url, "http://127.0.0.1")
    // 浏览器 EventSource 不能设置请求头；SSE 使用一次性短时票据，避免长期令牌进入 URL 和日志。
    if (request.method === "GET" && url.pathname === API.events) {
      const ticket = (request.query as { ticket?: unknown } | undefined)?.ticket
      if (typeof ticket === "string" && consumeEventTicket(ticket)) return undefined
    }
    if (tokenMatches(request.headers.authorization ?? "", `Bearer ${config.authToken}`)) return undefined
    return fail(reply, 401, "未授权：请提供 Bearer Token")
  })

  app.get(API.health, async () => ({
    ok: true,
    version: "0.1.0",
    now: new Date().toISOString(),
    timezone: config.timezone,
    activeTasks: store.listTasks().filter((task) => task.enabled).length,
    queued: runner.pendingCount
  }))

  app.get(API.scripts, async () => {
    const hidden = hiddenScriptIds(store)
    return registry.list().filter((script) => !hidden.has(script.id))
  })

  app.get(API.scriptsHidden, async () => {
    const hidden = hiddenScriptIds(store)
    return registry.list().filter((script) => hidden.has(script.id))
  })

  app.post(API.scriptsRestore, async () => {
    const hidden = hiddenScriptIds(store)
    saveHiddenScriptIds(store, new Set())
    return { restored: hidden.size }
  })

  app.post(API.scripts, async (request, reply) => {
    try {
      const body = request.body
      if (!isObject(body)) throw new Error("请求体必须是对象")
      const code = requiredString(body.code, "脚本代码")
      const requestedMode: TaskMode = body.mode === "browser" ? "browser" : "http"
      // 代码中的 descriptor 才是运行时真正使用的描述，以其为准并校验 body.id。
      const validated = await validateScriptCode(code)
      const mode: TaskMode = validated?.mode === "browser" || validated?.mode === "http"
        ? validated.mode
        : requestedMode
      const requestedId = body.id === undefined || body.id === null || body.id === ""
        ? undefined
        : safeScriptId(body.id, mode)
      const codeId = textValue(validated?.id, "")
      const id = codeId ? safeScriptId(codeId, mode) : requestedId ?? safeScriptId(undefined, mode)
      if (requestedId && codeId && requestedId !== id) {
        throw new Error("脚本 id 与代码中的 descriptor.id 不一致")
      }
      if (registry.isBuiltin(id)) throw new Error(`内置脚本不可覆盖：${id}`)
      const credentials = body.credentials !== undefined ? toFields(body.credentials) : toFields(validated?.credentials)
      const params = body.params !== undefined ? toFields(body.params) : toFields(validated?.params)
      const summary = optionalString(
        body.summary,
        optionalString(body.description, textValue(validated?.summary, textValue(validated?.description, id)))
      )
      const descriptor: ScriptDescriptor = {
        id,
        name: optionalString(body.name, textValue(validated?.name, id)),
        mode,
        summary,
        description: optionalString(body.description, textValue(validated?.description, summary)),
        credentials,
        params,
        paramsSchema: toSchema(body.paramsSchema, params),
        builtin: false
      }
      const scriptsDir = resolve(config.dataDir, "scripts")
      mkdirSync(scriptsDir, { recursive: true })
      writeFileSync(resolve(scriptsDir, `${id}.mjs`), code, "utf8")
      await registry.reload(scriptsDir)
      return { ok: true, descriptor }
    } catch (error) {
      return fail(reply, 400, errorMessage(error))
    }
  })

  app.delete("/api/scripts/:id", async (request, reply) => {
    try {
      const id = (request.params as { id: string }).id
      if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id)) return fail(reply, 400, "无效的脚本 id")
      if (registry.isBuiltin(id)) {
        if (!registry.has(id)) return fail(reply, 404, "脚本不存在")
        const hidden = hiddenScriptIds(store)
        hidden.add(id)
        saveHiddenScriptIds(store, hidden)
        return reply.code(204).send()
      }
      const scriptsDir = resolve(config.dataDir, "scripts")
      let removed = false
      for (const name of [`${id}.mjs`, `${id}.js`]) {
        const file = resolve(scriptsDir, name)
        if (existsSync(file)) {
          unlinkSync(file)
          removed = true
        }
      }
      if (!removed) return fail(reply, 404, "脚本不存在")
      await registry.reload(scriptsDir)
      return reply.code(204).send()
    } catch (error) {
      return fail(reply, 400, errorMessage(error))
    }
  })

  app.post("/api/scripts/:id/trial", async (request, reply) => {
    try {
      const id = (request.params as { id: string }).id
      const script = registry.get(id)
      if (!script) return fail(reply, 404, `未知脚本：${id}`)
      const body = request.body
      if (body !== undefined && !isObject(body)) throw new Error("请求体必须是对象")
      const input = isObject(body) ? body : {}
      let secretId: string | null = null
      if (input.secretId !== undefined && input.secretId !== null && input.secretId !== "") {
        if (typeof input.secretId !== "string" || !store.listSecrets().some((secret) => secret.id === input.secretId)) {
          return fail(reply, 400, "关联的密钥不存在")
        }
        secretId = input.secretId
      }
      const timeoutMs = typeof input.timeoutMs === "number" && Number.isFinite(input.timeoutMs) && input.timeoutMs > 0
        ? input.timeoutMs
        : 60_000
      const params = isObject(input.params) ? input.params : {}
      return await runner.trial(
        {
          scriptId: id,
          mode: script.descriptor.mode,
          params,
          secretId,
          timeoutMs,
          targetValue: textValue(input.targetValue, ""),
          targetKeyword: textValue(input.targetKeyword, "")
        },
        clientAbortSignal(request)
      )
    } catch (error) {
      return fail(reply, 400, errorMessage(error))
    }
  })

  app.post(API.aiGenerate, async (request, reply) => {
    try {
      const body = request.body
      if (!isObject(body)) throw new Error("请求体必须是对象")
      const description = requiredString(body.description, "需求描述")
      const mode: TaskMode = body.mode === "browser" ? "browser" : "http"
      const generated: GeneratedScript = await generateScript(config, description, mode, requestSignal(request))
      return generated
    } catch (error) {
      return fail(reply, 400, errorMessage(error))
    }
  })

  app.get(API.tasks, async () => store.listTasks())

  app.post(API.tasks, async (request, reply) => {
    try {
      const body = request.body
      if (!isObject(body)) throw new Error("请求体必须是对象")
      const scheduleType = body.scheduleType === "once" ? "once" : "cron"
      const runAt = scheduleType === "once" ? requiredString(body.runAt, "执行时间") : null
      if (runAt !== null && !Number.isFinite(Date.parse(runAt))) throw new Error("执行时间格式无效")
      const input: CreateTaskInput = {
        name: requiredString(body.name, "任务名称"),
        scriptId: requiredString(body.scriptId, "脚本"),
        cron: scheduleType === "once" ? "" : requiredString(body.cron, "cron 表达式"),
        scheduleType,
        runAt,
        mode: body.mode === "browser" ? "browser" : "http",
        timezone: optionalString(body.timezone, config.timezone),
        enabled: body.enabled !== false,
        secretId: typeof body.secretId === "string" && body.secretId ? body.secretId : null,
        params: isObject(body.params) ? body.params : {},
        timeoutMs: boundedNumber(body.timeoutMs, 60_000, 5_000, 600_000, "单次运行超时"),
        retries: boundedNumber(body.retries, 2, 0, 10, "重试次数"),
        retryDelayMs: boundedNumber(body.retryDelayMs, 60_000, 0, 3_600_000, "重试间隔"),
        notify: body.notify === "failure" ? "failure" : "always",
        targetValue: textValue(body.targetValue, ""),
        targetKeyword: textValue(body.targetKeyword, "")
      }
      assertTimezone(input.timezone ?? config.timezone)
      if (input.scheduleType === "cron") assertCron(input.cron ?? "", input.timezone ?? config.timezone)
      if (!registry.get(input.scriptId)) throw new Error(`未知脚本：${input.scriptId}`)
      if (input.secretId && !store.listSecrets().some((secret) => secret.id === input.secretId)) {
        throw new Error("关联的密钥不存在")
      }
      if (input.enabled) assertTaskCredentials(store, registry, input.scriptId, input.secretId ?? null)
      const created = store.createTask(input)
      scheduler.refresh(created)
      const task = store.getTask(created.id)!
      events.emit({ type: "task.updated", task })
      return reply.code(201).send(task)
    } catch (error) {
      return fail(reply, 400, errorMessage(error))
    }
  })

  app.get("/api/tasks/:id", async (request, reply) => {
    const task = store.getTask((request.params as { id: string }).id)
    return task ?? fail(reply, 404, "任务不存在")
  })

  app.patch("/api/tasks/:id", async (request, reply) => {
    try {
      const id = (request.params as { id: string }).id
      const body = request.body
      if (!isObject(body)) throw new Error("请求体必须是对象")
      const patch: UpdateTaskInput = {}
      if (body.name !== undefined) patch.name = requiredString(body.name, "任务名称")
      if (body.scriptId !== undefined) {
        patch.scriptId = requiredString(body.scriptId, "脚本")
        if (!registry.get(patch.scriptId)) throw new Error(`未知脚本：${patch.scriptId}`)
      }
      if (body.cron !== undefined) patch.cron = String(body.cron ?? "").trim()
      if (body.scheduleType !== undefined) patch.scheduleType = body.scheduleType === "once" ? "once" : "cron"
      if (body.runAt !== undefined) patch.runAt = body.runAt === null || body.runAt === "" ? null : String(body.runAt)
      const current = store.getTask(id)
      if (!current) return fail(reply, 404, "任务不存在")
      const nextType = patch.scheduleType ?? current.scheduleType ?? "cron"
      if (nextType === "once") {
        const nextRunAt = patch.runAt !== undefined ? patch.runAt : current.runAt ?? null
        if (!nextRunAt || !Number.isFinite(Date.parse(nextRunAt))) throw new Error("请选择有效的执行时间")
        patch.cron = ""
        patch.runAt = nextRunAt
      } else if (patch.scheduleType !== undefined) {
        if (!patch.cron && !current.cron) throw new Error("请填写 cron 表达式")
        patch.runAt = null
      }
      if (body.timezone !== undefined) patch.timezone = optionalString(body.timezone, config.timezone)
      if (body.mode !== undefined) patch.mode = body.mode === "browser" ? "browser" : "http"
      if (body.enabled !== undefined) patch.enabled = body.enabled !== false
      if (body.secretId !== undefined) {
        patch.secretId = typeof body.secretId === "string" && body.secretId ? body.secretId : null
      }
      if (body.params !== undefined) patch.params = isObject(body.params) ? body.params : {}
      if (body.timeoutMs !== undefined) patch.timeoutMs = boundedNumber(body.timeoutMs, current.timeoutMs, 5_000, 600_000, "单次运行超时")
      if (body.retries !== undefined) patch.retries = boundedNumber(body.retries, current.retries, 0, 10, "重试次数")
      if (body.retryDelayMs !== undefined) patch.retryDelayMs = boundedNumber(body.retryDelayMs, current.retryDelayMs ?? 60_000, 0, 3_600_000, "重试间隔")
      if (body.notify !== undefined) patch.notify = body.notify === "failure" ? "failure" : "always"
      if (body.targetValue !== undefined) patch.targetValue = textValue(body.targetValue, "")
      if (body.targetKeyword !== undefined) patch.targetKeyword = textValue(body.targetKeyword, "")
      const nextTimezone = patch.timezone ?? current.timezone
      assertTimezone(nextTimezone)
      if (nextType === "cron") {
        const nextCron = patch.cron !== undefined ? patch.cron : current.cron
        if (!nextCron) throw new Error("请填写 cron 表达式")
        assertCron(nextCron, nextTimezone)
      }
      const nextSecretId = patch.secretId !== undefined ? patch.secretId : current.secretId ?? null
      if (nextSecretId && !store.listSecrets().some((secret) => secret.id === nextSecretId)) {
        throw new Error("关联的密钥不存在")
      }
      const nextEnabled = patch.enabled !== undefined ? patch.enabled : current.enabled
      if (nextEnabled) assertTaskCredentials(store, registry, patch.scriptId ?? current.scriptId, nextSecretId)
      const updated = store.updateTask(id, patch)
      if (!updated) return fail(reply, 404, "任务不存在")
      scheduler.refresh(updated)
      const task = store.getTask(id)!
      events.emit({ type: "task.updated", task })
      return task
    } catch (error) {
      return fail(reply, 400, errorMessage(error))
    }
  })

  app.delete("/api/tasks/:id", async (request, reply) => {
    const id = (request.params as { id: string }).id
    if (!store.deleteTask(id)) return fail(reply, 404, "任务不存在")
    scheduler.remove(id)
    return { ok: true }
  })

  app.post("/api/tasks/:id/toggle", async (request, reply) => {
    const id = (request.params as { id: string }).id
    const task = store.getTask(id)
    if (!task) return fail(reply, 404, "任务不存在")
    store.updateTask(id, { enabled: !task.enabled })
    const updated = store.getTask(id)!
    scheduler.refresh(updated)
    events.emit({ type: "task.updated", task: updated })
    return updated
  })

  app.post("/api/tasks/:id/run", async (request, reply) => {
    const id = (request.params as { id: string }).id
    const run = runner.trigger(id)
    return run ? reply.code(202).send({ runId: run.id, taskId: id, queued: true }) : fail(reply, 404, "任务不存在")
  })

  app.post("/api/tasks/batch-run", async (request, reply) => {
    try {
      const body = request.body
      if (body !== undefined && !isObject(body)) throw new Error("请求体必须是对象")
      const input = isObject(body) ? body : {}
      let targets: Task[]
      if (input.ids !== undefined) {
        if (!Array.isArray(input.ids)) throw new Error("ids 必须是字符串数组")
        const seen = new Set<string>()
        targets = []
        for (const value of input.ids) {
          if (typeof value !== "string" || !value.trim()) throw new Error("ids 必须是字符串数组")
          const id = value.trim()
          if (seen.has(id)) continue
          seen.add(id)
          const task = store.getTask(id)
          if (!task) throw new Error(`任务不存在：${id}`)
          targets.push(task)
        }
      } else {
        const filter = input.filter === undefined ? "all" : input.filter
        if (filter !== "all" && filter !== "enabled" && filter !== "failed") {
          throw new Error("filter 只能是 all、enabled 或 failed")
        }
        const tasks = store.listTasks()
        if (filter === "all") targets = tasks
        else if (filter === "enabled") targets = tasks.filter((task) => task.enabled)
        else {
          const latest = store.latestRunStatusByTask()
          targets = tasks.filter((task) => latest.get(task.id) === "failed")
        }
      }
      const queued: string[] = []
      for (const task of targets) {
        if (runner.trigger(task.id)) queued.push(task.id)
      }
      return { queued }
    } catch (error) {
      return fail(reply, 400, errorMessage(error))
    }
  })

  app.post("/api/cron/preview", async (request, reply) => {
    try {
      const body = request.body
      if (!isObject(body)) throw new Error("请求体必须是对象")
      const cron = requiredString(body.cron, "cron 表达式")
      const timezone = optionalString(body.timezone, config.timezone)
      let count = body.count === undefined ? 3 : Number(body.count)
      if (!Number.isFinite(count)) throw new Error("次数必须是数字")
      count = Math.min(10, Math.max(1, Math.floor(count)))
      let job: Cron
      try {
        job = new Cron(cron, { timezone })
      } catch (error) {
        throw new Error(`cron 表达式无效：${errorMessage(error)}`)
      }
      try {
        return { times: job.nextRuns(count).map((date) => date.toISOString()) }
      } finally {
        job.stop()
      }
    } catch (error) {
      return fail(reply, 400, errorMessage(error))
    }
  })

  app.get("/api/settings", async () => readSettings(store))

  app.patch("/api/settings", async (request, reply) => {
    try {
      const body = request.body
      if (!isObject(body)) throw new Error("请求体必须是对象")
      const next = normalizeSettings({ ...readSettings(store), ...settingsPatch(body) })
      store.setState("settings", JSON.stringify(next))
      return next
    } catch (error) {
      return fail(reply, 400, errorMessage(error))
    }
  })

  app.get(API.runs, async (request) => {
    const query = request.query as { taskId?: string; limit?: string; includeLogs?: string }
    const limit = query.limit ? Number(query.limit) : 50
    const includeLogs = query.includeLogs === "1" || query.includeLogs === "true"
    const timeouts = new Map(store.listTasks().map((task) => [task.id, task.timeoutMs]))
    return store
      .listRuns(query.taskId, Number.isFinite(limit) ? limit : 50, includeLogs)
      .map((run) => ({ ...run, timeoutMs: timeouts.get(run.taskId) ?? 120_000 }))
  })

  app.get("/api/runs/:id", async (request, reply) => {
    const run = store.getRun((request.params as { id: string }).id)
    if (!run) return fail(reply, 404, "运行记录不存在")
    return { ...run, timeoutMs: store.getTask(run.taskId)?.timeoutMs ?? 120_000 }
  })

  app.delete("/api/runs/:id", async (request, reply) => {
    const id = (request.params as { id: string }).id
    const run = store.getRun(id)
    if (!run) return fail(reply, 404, "运行记录不存在")
    if (run.status === "running") return fail(reply, 400, "运行中的记录不能删除")
    store.deleteRun(id)
    events.emit({ type: "run.deleted", runId: id })
    return { ok: true }
  })

  app.delete(API.runs, async () => {
    const deleted = store.deleteFinishedRuns()
    if (deleted > 0) events.emit({ type: "runs.cleaned", deleted })
    return { deleted }
  })

  app.post(API.runsCleanup, async () => {
    return { deleted: scheduler.cleanupRuns() }
  })

  app.get(API.stats, async (request) => {
    const query = request.query as { days?: string }
    const parsed = query.days === undefined ? 7 : Number(query.days)
    const days = Number.isFinite(parsed) ? Math.min(365, Math.max(1, Math.floor(parsed))) : 7
    return store.getStatsSummary(days, config.runRetentionDays, config.timezone)
  })

  app.get(API.secrets, async () => store.listSecrets())

  app.post(API.secrets, async (request, reply) => {
    try {
      const body = request.body
      if (!isObject(body)) throw new Error("请求体必须是对象")
      return reply.code(201).send(store.createSecret(secretInput(body)))
    } catch (error) {
      return fail(reply, 400, errorMessage(error))
    }
  })

  app.get("/api/secrets/:id", async (request, reply) => {
    const id = (request.params as { id: string }).id
    const secret = store.listSecrets().find((item) => item.id === id)
    return secret ?? fail(reply, 404, "密钥不存在")
  })

  app.get("/api/secrets/:id/values", async (request, reply) => {
    const id = (request.params as { id: string }).id
    const values = store.getSecretValues(id)
    return values ? { values } : fail(reply, 404, "密钥不存在")
  })

  app.patch("/api/secrets/:id", async (request, reply) => {
    try {
      const id = (request.params as { id: string }).id
      const body = request.body
      if (!isObject(body)) throw new Error("请求体必须是对象")
      const secret = store.updateSecret(id, secretInput(body))
      return secret ?? fail(reply, 404, "密钥不存在")
    } catch (error) {
      return fail(reply, 400, errorMessage(error))
    }
  })

  app.delete("/api/secrets/:id", async (request, reply) => {
    const id = (request.params as { id: string }).id
    if (!store.deleteSecret(id)) return fail(reply, 404, "密钥不存在")
    return { ok: true }
  })

  app.post("/api/tasks/:id/login-session", async (request, reply) => {
    try {
      const id = (request.params as { id: string }).id
      const body = isObject(request.body) ? request.body : {}
      const session = await loginSessions.start(id, body.url)
      return reply.code(201).send(session)
    } catch (error) {
      return fail(reply, 400, errorMessage(error))
    }
  })

  app.get("/api/tasks/:id/site-url", async (request, reply) => {
    const id = (request.params as { id: string }).id
    const task = store.getTask(id)
    if (!task) return fail(reply, 404, "任务不存在")
    return { url: resolveTaskTargetUrl(task, registry) }
  })

  app.get("/api/login-sessions/:id/frame", async (request, reply) => {
    try {
      return await loginSessions.frame((request.params as { id: string }).id)
    } catch (error) {
      return fail(reply, 400, errorMessage(error))
    }
  })

  app.get("/api/login-sessions/:id/stream", (request, reply) => {
    const id = (request.params as { id: string }).id
    try {
      loginSessions.assertOpen(id)
    } catch (error) {
      return fail(reply, 400, errorMessage(error))
    }
    reply.hijack()
    try {
      loginSessions.attachStream(id, reply.raw)
    } catch (error) {
      if (!reply.raw.headersSent) {
        reply.raw.writeHead(400, { "Content-Type": "application/json; charset=utf-8" })
        reply.raw.end(JSON.stringify({ error: errorMessage(error) }))
      }
    }
    return undefined
  })

  app.post("/api/login-sessions/:id/stream-settings", async (request, reply) => {
    try {
      const body = isObject(request.body) ? request.body : {}
      const quality = loginSessions.setStreamQuality((request.params as { id: string }).id, body.quality)
      return { ok: true, quality }
    } catch (error) {
      return fail(reply, 400, errorMessage(error))
    }
  })

  app.post("/api/login-sessions/:id/action", async (request, reply) => {
    try {
      return await loginSessions.action((request.params as { id: string }).id, request.body)
    } catch (error) {
      return fail(reply, 400, errorMessage(error))
    }
  })

  app.post("/api/login-sessions/:id/capture", async (request, reply) => {
    try {
      return await loginSessions.capture((request.params as { id: string }).id)
    } catch (error) {
      return fail(reply, 400, errorMessage(error))
    }
  })

  app.delete("/api/login-sessions/:id", async (request) => {
    const closed = await loginSessions.close((request.params as { id: string }).id)
    return { ok: true, closed }
  })

  app.post(API.eventsTicket, async () => ({ ticket: issueEventTicket() }))

  app.get(API.events, (_request, reply) => {
    reply.hijack()
    events.attach(reply.raw)
  })
}
