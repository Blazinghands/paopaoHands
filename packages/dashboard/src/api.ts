import { t } from "./i18n"
import { asString, safeScriptId } from "./utils"
import type {
  AppSettings,
  BatchRunInput,
  BatchRunResult,
  CleanupResult,
  CreateScriptInput,
  CreateScriptResult,
  CreateTaskInput,
  CronPreview,
  DailyStat,
  FieldDescriptor,
  GeneratedScript,
  Health,
  LoginCaptureResult,
  LoginFrame,
  LoginSessionInfo,
  LoginStreamFrame,
  ParamsSchemaLike,
  RunRecord,
  ScriptDescriptor,
  ScriptStat,
  SecretInput,
  SecretMeta,
  SettingsPatch,
  StatsSummary,
  Task,
  TrialInput,
  TrialResult,
  UpdateScriptInput,
  UpdateTaskInput
} from "./types"

export class ApiError extends Error {
  readonly status: number | undefined

  constructor(message: string, status?: number) {
    super(message)
    this.name = "ApiError"
    this.status = status
  }
}

const TOKEN_KEY = "oac.token"
const BASE = import.meta.env.BASE_URL.replace(/\/$/, "")

function withBase(path: string): string {
  return BASE + path
}

const API = {
  health: "/api/health",
  scripts: "/api/scripts",
  scriptsHidden: "/api/scripts/hidden",
  scriptsRestore: "/api/scripts/restore-hidden",
  script: (id: string) => "/api/scripts/" + encodeURIComponent(id),
  trial: (id: string) => "/api/scripts/" + encodeURIComponent(id) + "/trial",
  aiGenerate: "/api/ai/generate",
  cronPreview: "/api/cron/preview",
  tasks: "/api/tasks",
  task: (id: string) => "/api/tasks/" + encodeURIComponent(id),
  taskRun: (id: string) => "/api/tasks/" + encodeURIComponent(id) + "/run",
  taskToggle: (id: string) => "/api/tasks/" + encodeURIComponent(id) + "/toggle",
  batchRun: "/api/tasks/batch-run",
  runs: "/api/runs",
  run: (id: string) => "/api/runs/" + encodeURIComponent(id),
  stats: "/api/stats",
  runsCleanup: "/api/runs/cleanup",
  secrets: "/api/secrets",
  secret: (id: string) => "/api/secrets/" + encodeURIComponent(id),
  secretValues: (id: string) => "/api/secrets/" + encodeURIComponent(id) + "/values",
  taskSiteUrl: (taskId: string) => "/api/tasks/" + encodeURIComponent(taskId) + "/site-url",
  taskLoginSession: (taskId: string) => "/api/tasks/" + encodeURIComponent(taskId) + "/login-session",
  loginSession: (id: string) => "/api/login-sessions/" + encodeURIComponent(id),
  loginFrame: (id: string) => "/api/login-sessions/" + encodeURIComponent(id) + "/frame",
  loginStream: (id: string) => "/api/login-sessions/" + encodeURIComponent(id) + "/stream",
  loginStreamSettings: (id: string) => "/api/login-sessions/" + encodeURIComponent(id) + "/stream-settings",
  loginAction: (id: string) => "/api/login-sessions/" + encodeURIComponent(id) + "/action",
  loginCapture: (id: string) => "/api/login-sessions/" + encodeURIComponent(id) + "/capture",
  settings: "/api/settings",
  events: "/api/events",
  eventsTicket: "/api/events/ticket"
} as const

export function readToken(): string {
  try {
    return window.localStorage.getItem(TOKEN_KEY) ?? ""
  } catch {
    return ""
  }
}

export function writeToken(token: string): void {
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token)
    else window.localStorage.removeItem(TOKEN_KEY)
  } catch {
    /* 存储不可用时静默降级 */
  }
}

export function captureTokenFromUrl(): void {
  try {
    const url = new URL(window.location.href)
    const value = url.searchParams.get("token")
    if (!value) return
    writeToken(value)
    url.searchParams.delete("token")
    window.history.replaceState({}, "", url.pathname + url.search + url.hash)
  } catch {
    /* 忽略异常 URL */
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  headers.set("Accept", "application/json")
  const token = readToken()
  if (token) headers.set("Authorization", "Bearer " + token)
  if (init.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json")
  }

  let response: Response
  try {
    response = await fetch(withBase(path), { ...init, headers })
  } catch {
    throw new ApiError(t("无法连接到服务，请检查服务地址和连接设置后重试"))
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new ApiError(t("连接未授权，请在连接设置中更新令牌后重试"), response.status)
    }
    let detail = ""
    try {
      const text = await response.text()
      if (text) {
        try {
          const parsed = JSON.parse(text) as { error?: unknown }
          if (typeof parsed.error === "string" && parsed.error.trim()) detail = parsed.error.trim()
          else if (typeof (parsed as { message?: unknown }).message === "string") detail = String((parsed as { message?: unknown }).message).trim()
        } catch {
          detail = text.trim().slice(0, 200)
        }
      }
    } catch {
      /* 读取错误详情失败时使用默认提示 */
    }
    throw new ApiError(detail || t("操作未完成，请重试；若持续失败请检查连接设置"), response.status)
  }

  if (response.status === 204) return undefined as T

  try {
    return (await response.json()) as T
  } catch {
    throw new ApiError(t("服务返回异常，请稍后重试"))
  }
}

function jsonBody(value: unknown): string {
  return JSON.stringify(value)
}

/** 新增接口可能落在不同路径；404 时尝试候选路径，其他错误立即抛出。 */
async function requestFirst<T>(paths: readonly string[], init: RequestInit): Promise<T> {
  let last: unknown
  for (const path of paths) {
    try {
      return await request<T>(path, init)
    } catch (cause) {
      last = cause
      if (!(cause instanceof ApiError) || cause.status !== 404) throw cause
    }
  }
  throw last
}

function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {}
  return value as Record<string, unknown>
}

function finiteNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0
}

function optionalString(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim()) return value
  return undefined
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.map((item) => asString(item)).filter(Boolean)
}

function fieldArray(value: unknown): FieldDescriptor[] | undefined {
  if (!Array.isArray(value)) return undefined
  const fields: FieldDescriptor[] = []
  for (const item of value) {
    const record = asRecord(item)
    const key = asString(record.key ?? record.name)
    const label = asString(record.label ?? record.title ?? key)
    if (!key) continue
    const type = record.type
    const allowed = type === "boolean" || type === "number" || type === "password" || type === "select" ? type : "text"
    const options = Array.isArray(record.options) ? stringArray(record.options) : undefined
    fields.push({
      key,
      label,
      type: allowed,
      ...(record.required === true ? { required: true } : {}),
      ...(options && options.length > 0 ? { options } : {}),
      ...(optionalString(record.placeholder) ? { placeholder: optionalString(record.placeholder) } : {}),
      ...(optionalString(record.help ?? record.description) ? { help: optionalString(record.help ?? record.description) } : {})
    })
  }
  return fields
}

function normalizeScript(raw: unknown): ScriptDescriptor {
  const record = asRecord(raw)
  const params = fieldArray(record.params ?? (Array.isArray(record.paramsSchema) ? record.paramsSchema : undefined))
  const paramsSchemaRecord = asRecord(record.paramsSchema)
  const paramsSchema = Object.keys(paramsSchemaRecord).length > 0
    ? (paramsSchemaRecord as unknown as ParamsSchemaLike)
    : undefined
  return {
    id: asString(record.id),
    name: asString(record.name ?? record.title) || t("未命名脚本"),
    mode: record.mode === "browser" ? "browser" : "http",
    summary: asString(record.summary ?? record.description),
    credentials: fieldArray(record.credentials) ?? [],
    params: params ?? [],
    ...(optionalString(record.description) ? { description: optionalString(record.description) } : {}),
    ...(paramsSchema ? { paramsSchema } : {}),
    ...(record.builtin === true ? { builtin: true } : {}),
    ...(optionalString(record.code) ? { code: optionalString(record.code) } : {}),
    ...(optionalString(record.source) ? { source: optionalString(record.source) } : {}),
    ...(typeof record.usageCount === "number" ? { usageCount: record.usageCount } : {})
  }
}

function normalizeGenerated(raw: unknown): GeneratedScript {
  const root = asRecord(raw)
  const source = asRecord(root.script ?? root.generated ?? root)
  const name = asString(source.name ?? source.title)
  const paramsSchema = asRecord(source.paramsSchema)
  return {
    name,
    scriptId: asString(source.scriptId ?? source.id) || safeScriptId(name),
    mode: source.mode === "browser" ? "browser" : "http",
    code: asString(source.code ?? source.source ?? contentOf(source)),
    ...(optionalString(source.description) ? { description: optionalString(source.description) } : {}),
    ...(optionalString(source.summary) ? { summary: optionalString(source.summary) } : {}),
    ...(fieldArray(source.params ?? source.fields) ? { params: fieldArray(source.params ?? source.fields) } : {}),
    ...(Object.keys(paramsSchema).length > 0 ? { paramsSchema: paramsSchema as unknown as ParamsSchemaLike } : {}),
    ...(fieldArray(source.credentials) ? { credentials: fieldArray(source.credentials) } : {}),
    ...(optionalString(source.cron) ? { cron: optionalString(source.cron) } : {})
  }
}

function contentOf(source: Record<string, unknown>): unknown {
  return source.content
}

function normalizeScriptResult(raw: unknown): CreateScriptResult {
  const root = asRecord(raw)
  return {
    ok: true,
    descriptor: normalizeScript(root.descriptor ?? root.script ?? root)
  }
}

function normalizeTrial(raw: unknown): TrialResult {
  const record = asRecord(raw)
  const status = record.status
  const resolved = status === "success" || status === "already" || status === "failed" || status === "queued"
    ? status
    : "success"
  return {
    status: resolved,
    message: asString(record.message ?? record.summary),
    logs: asString(record.logs ?? record.output ?? record.result),
    ...(optionalString(record.achievedValue) ? { achievedValue: optionalString(record.achievedValue) } : {}),
    ...(typeof record.goalAchieved === "boolean" ? { goalAchieved: record.goalAchieved } : {})
  }
}

function normalizeCronPreview(raw: unknown): CronPreview {
  const record = asRecord(raw)
  const source = Array.isArray(raw) ? raw : (record.times ?? record.previews ?? record.result)
  return { times: stringArray(source) }
}

function normalizeDaily(raw: unknown): DailyStat[] {
  if (!Array.isArray(raw)) return []
  return raw.map((item) => {
    const record = asRecord(item)
    return {
      date: asString(record.date),
      total: finiteNumber(record.total),
      success: finiteNumber(record.success),
      failed: finiteNumber(record.failed),
      already: finiteNumber(record.already)
    }
  }).filter((day) => Boolean(day.date))
}

function normalizeScriptStat(raw: unknown): ScriptStat[] {
  if (!Array.isArray(raw)) return []
  return raw.map((item) => {
    const record = asRecord(item)
    return {
      scriptId: asString(record.scriptId ?? record.id),
      scriptName: asString(record.scriptName ?? record.name) || t("未命名脚本"),
      total: finiteNumber(record.total),
      success: finiteNumber(record.success),
      failed: finiteNumber(record.failed),
      already: finiteNumber(record.already),
      successRate: finiteNumber(record.successRate),
      completionRate: finiteNumber(record.completionRate)
    }
  })
}

function normalizeStats(raw: unknown): StatsSummary {
  const record = asRecord(raw)
  return {
    totalRuns: finiteNumber(record.totalRuns),
    successRuns: finiteNumber(record.successRuns),
    failedRuns: finiteNumber(record.failedRuns),
    alreadyRuns: finiteNumber(record.alreadyRuns),
    successRate: finiteNumber(record.successRate),
    completionRate: finiteNumber(record.completionRate),
    todayRuns: finiteNumber(record.todayRuns),
    todaySuccess: finiteNumber(record.todaySuccess),
    todayAlready: finiteNumber(record.todayAlready),
    byScript: normalizeScriptStat(record.byScript),
    daily: normalizeDaily(record.daily),
    retentionDays: finiteNumber(record.retentionDays),
    oldestRunAt: optionalString(record.oldestRunAt) ?? null
  }
}

function normalizeBatch(raw: unknown): BatchRunResult {
  const record = asRecord(raw)
  const source = Array.isArray(raw) ? raw : (record.queued ?? record.ids)
  return { queued: stringArray(source) }
}

function normalizeSettings(raw: unknown): AppSettings {
  const record = asRecord(raw)
  const policy = record.notifyPolicy ?? record.notify
  const theme = record.theme
  return {
    notifyPolicy: policy === "failure" ? "failure" : "always",
    channels: asString(record.channels),
    engineUrl: asString(record.engineUrl ?? record.baseUrl),
    token: asString(record.token),
    theme: theme === "light" || theme === "dark" || theme === "system" ? theme : "system"
  }
}

function normalizeTask(raw: unknown): Task {
  const record = asRecord(raw)
  const params = asRecord(record.params)
  const scheduleType = record.scheduleType === "once" ? "once" : "cron"
  return {
    id: asString(record.id),
    name: asString(record.name) || t("未命名任务"),
    scriptId: asString(record.scriptId),
    mode: record.mode === "browser" ? "browser" : "http",
    cron: asString(record.cron) || (scheduleType === "cron" ? "0 9 * * *" : ""),
    scheduleType,
    runAt: optionalString(record.runAt) ?? null,
    timezone: asString(record.timezone) || "UTC",
    enabled: record.enabled === true,
    secretId: optionalString(record.secretId) ?? null,
    params,
    ...(optionalString(record.targetValue) ? { targetValue: optionalString(record.targetValue) } : {}),
    ...(optionalString(record.targetKeyword) ? { targetKeyword: optionalString(record.targetKeyword) } : {}),
    timeoutMs: typeof record.timeoutMs === "number" ? record.timeoutMs : 60000,
    retries: typeof record.retries === "number" ? record.retries : 0,
    retryDelayMs: typeof record.retryDelayMs === "number" ? record.retryDelayMs : 60000,
    ...(record.notify === "failure" || record.notify === "always" ? { notify: record.notify } : {}),
    status: record.status === "running" || record.status === "success" || record.status === "failed"
      ? record.status
      : "idle",
    lastRunAt: optionalString(record.lastRunAt) ?? null,
    nextRunAt: optionalString(record.nextRunAt) ?? null,
    lastMessage: optionalString(record.lastMessage) ?? null,
    createdAt: asString(record.createdAt),
    updatedAt: asString(record.updatedAt)
  }
}

function normalizeRun(raw: unknown): RunRecord {
  const record = asRecord(raw)
  const status = record.status
  return {
    id: asString(record.id),
    taskId: asString(record.taskId),
    taskName: asString(record.taskName ?? record.name),
    status: status === "success" || status === "already" || status === "failed" || status === "running" ? status : "failed",
    message: asString(record.message),
    startedAt: asString(record.startedAt),
    finishedAt: asString(record.finishedAt),
    durationMs: typeof record.durationMs === "number" ? record.durationMs : 0,
    logs: asString(record.logs),
    ...(optionalString(record.targetValue) ? { targetValue: optionalString(record.targetValue) } : {}),
    ...(optionalString(record.targetKeyword) ? { targetKeyword: optionalString(record.targetKeyword) } : {}),
    ...(optionalString(record.achievedValue) ? { achievedValue: optionalString(record.achievedValue) } : {}),
    ...(typeof record.goalAchieved === "boolean" ? { goalAchieved: record.goalAchieved } : {}),
    ...(typeof record.timeoutMs === "number" ? { timeoutMs: record.timeoutMs } : {})
  }
}

function normalizeSecret(raw: unknown): SecretMeta {
  const record = asRecord(raw)
  const expiresAt = optionalString(record.expiresAt)
  return {
    id: asString(record.id),
    name: asString(record.name),
    keys: stringArray(record.keys),
    ...(Array.isArray(record.emptyKeys) ? { emptyKeys: stringArray(record.emptyKeys) } : {}),
    ...(expiresAt ? { expiresAt } : { expiresAt: null }),
    ...(optionalString(record.expiresFrom) ? { expiresFrom: optionalString(record.expiresFrom) } : { expiresFrom: null }),
    createdAt: asString(record.createdAt),
    updatedAt: asString(record.updatedAt)
  }
}

function normalizeArray<T>(raw: unknown, normalize: (item: unknown) => T): T[] {
  return Array.isArray(raw) ? raw.map(normalize) : []
}

export const api = {
  health: () => request<Health>(API.health),

  scripts: () => request<unknown>(API.scripts).then((raw) => normalizeArray(raw, normalizeScript)),

  listScripts: () => api.scripts(),

  createScript: (input: CreateScriptInput) =>
    request<unknown>(API.scripts, { method: "POST", body: jsonBody(input) }).then(normalizeScriptResult),

  updateScript: (id: string, input: UpdateScriptInput) =>
    request<unknown>(API.script(id), { method: "PATCH", body: jsonBody(input) }).then(normalizeScript),

  trialScript: (id: string, input: TrialInput = {}) =>
    requestFirst<unknown>([API.trial(id), "/api/trial/" + encodeURIComponent(id)], { method: "POST", body: jsonBody(input) })
      .then(normalizeTrial),

  deleteScript: (id: string) => request<void>(API.script(id), { method: "DELETE" }),

  hiddenScripts: () => request<unknown>(API.scriptsHidden).then((raw) => normalizeArray(raw, normalizeScript)),

  restoreHiddenScripts: () =>
    request<{ restored?: number }>(API.scriptsRestore, { method: "POST", body: jsonBody({}) })
      .then((result) => result.restored ?? 0),

  generateScript: (description: string, mode?: "http" | "browser") =>
    request<unknown>(API.aiGenerate, {
      method: "POST",
      body: jsonBody({ description, ...(mode ? { mode } : {}) })
    }).then(normalizeGenerated),

  previewCron: (cron: string, timezone?: string, count = 3) =>
    requestFirst<unknown>([API.cronPreview, "/api/preview/cron"], {
      method: "POST",
      body: jsonBody({ cron, ...(timezone ? { timezone } : {}), count })
    }).then(normalizeCronPreview),

  tasks: () => request<unknown>(API.tasks).then((raw) => normalizeArray(raw, normalizeTask)),

  task: (id: string) => request<unknown>(API.task(id)).then(normalizeTask),

  createTask: (input: CreateTaskInput) =>
    request<unknown>(API.tasks, { method: "POST", body: jsonBody(input) }).then(normalizeTask),

  updateTask: (id: string, input: UpdateTaskInput) =>
    request<unknown>(API.task(id), { method: "PATCH", body: jsonBody(input) }).then(normalizeTask),

  deleteTask: (id: string) =>
    request<void>(API.task(id), { method: "DELETE" }),

  runTask: (id: string) =>
    request<unknown>(API.taskRun(id), { method: "POST" }).then((raw) => {
      const record = asRecord(raw)
      return {
        runId: asString(record.runId),
        taskId: asString(record.taskId) || id,
        queued: record.queued !== false
      }
    }),

  toggleTask: (id: string) =>
    request<unknown>(API.taskToggle(id), { method: "POST" }).then(normalizeTask),

  batchRun: (input: BatchRunInput = {}) =>
    requestFirst<unknown>([API.batchRun, "/api/runs/batch", "/api/tasks/batch"], { method: "POST", body: jsonBody(input) })
      .then(normalizeBatch),

  runs: (taskId?: string, limit?: number) => {
    const query = new URLSearchParams()
    if (taskId) query.set("taskId", taskId)
    if (limit !== undefined) query.set("limit", String(limit))
    const suffix = query.toString()
    return request<unknown>(suffix ? API.runs + "?" + suffix : API.runs)
      .then((raw) => normalizeArray(raw, normalizeRun))
  },

  run: (id: string) => request<unknown>(API.run(id)).then(normalizeRun),

  deleteRun: (id: string): Promise<{ ok: boolean }> =>
    request<unknown>(API.run(id), { method: "DELETE" }).then((raw) => ({ ok: asRecord(raw).ok !== false })),

  clearRuns: (): Promise<CleanupResult> =>
    request<unknown>(API.runs, { method: "DELETE" }).then((raw) => {
      const record = asRecord(raw)
      return { deleted: finiteNumber(record.deleted ?? record.count) }
    }),

  getStats: () => request<unknown>(API.stats).then(normalizeStats),

  cleanupRuns: (): Promise<CleanupResult> =>
    request<unknown>(API.runsCleanup, { method: "POST" }).then((raw) => {
      const record = asRecord(raw)
      return { deleted: finiteNumber(record.deleted ?? record.count) }
    }),

  secrets: () => request<unknown>(API.secrets).then((raw) => normalizeArray(raw, normalizeSecret)),

  secret: (id: string) => request<unknown>(API.secret(id)).then(normalizeSecret),

  secretValues: (id: string): Promise<Record<string, string>> =>
    request<unknown>(API.secretValues(id)).then((raw) => {
      const values = asRecord(asRecord(raw).values)
      const result: Record<string, string> = {}
      for (const [key, value] of Object.entries(values)) result[key] = asString(value)
      return result
    }),

  createSecret: (input: SecretInput) =>
    request<unknown>(API.secrets, { method: "POST", body: jsonBody(input) }).then(normalizeSecret),

  updateSecret: (id: string, input: SecretInput) =>
    request<unknown>(API.secret(id), { method: "PATCH", body: jsonBody(input) }).then(normalizeSecret),

  deleteSecret: (id: string) =>
    request<void>(API.secret(id), { method: "DELETE" }),

  startLoginSession: (taskId: string, url?: string) =>
    request<LoginSessionInfo>(API.taskLoginSession(taskId), {
      method: "POST",
      body: jsonBody(url ? { url } : {})
    }),

  loginFrame: (id: string) => request<LoginFrame>(API.loginFrame(id)),

  setLoginStreamQuality: (id: string, quality: number) =>
    request<{ ok: boolean; quality: number }>(API.loginStreamSettings(id), {
      method: "POST",
      body: jsonBody({ quality })
    }),

  loginAction: (id: string, action: Record<string, unknown>) =>
    request<{ ok: boolean; url?: string; title?: string }>(API.loginAction(id), {
      method: "POST",
      body: jsonBody(action)
    }),

  captureLogin: (id: string) =>
    request<LoginCaptureResult>(API.loginCapture(id), { method: "POST", body: jsonBody({}) }),

  closeLoginSession: (id: string) =>
    request<{ ok: boolean; closed?: boolean }>(API.loginSession(id), { method: "DELETE" }).catch(() => ({ ok: false })),

  getSettings: () => request<unknown>(API.settings).then(normalizeSettings),

  updateSettings: (patch: SettingsPatch) => {
    const body = patch.theme === "system" ? { ...patch, theme: "auto" } : patch
    return request<unknown>(API.settings, { method: "PATCH", body: jsonBody(body) }).then(normalizeSettings)
  }
}

export type EventKind = "task.updated" | "run.started" | "run.finished" | "log" | "run.deleted" | "runs.cleaned"

const EVENT_KINDS: readonly EventKind[] = ["task.updated", "run.started", "run.finished", "log", "run.deleted", "runs.cleaned"]

/** SSE 只作为刷新信号，事件体由后续 REST 请求重新获取；onLive 报告连接状态。 */
export function subscribeEvents(
  onKind: (kind: EventKind) => void,
  onLive?: (live: boolean) => void
): () => void {
  let active: { source: EventSource; listeners: Array<[string, () => void]> } | null = null
  let timer: number | undefined
  let closed = false

  const cleanup = () => {
    if (!active) return
    for (const [kind, listener] of active.listeners) {
      active.source.removeEventListener(kind, listener)
    }
    active.source.close()
    active = null
  }

  const connect = async () => {
    if (closed) return
    cleanup()
    try {
      const result = await request<{ ticket?: string }>(API.eventsTicket, {
        method: "POST",
        body: jsonBody({})
      })
      if (closed || !result.ticket) return
      const source = new EventSource(withBase(API.events + "?ticket=" + encodeURIComponent(result.ticket)))
      const listeners: Array<[string, () => void]> = []
      for (const kind of EVENT_KINDS) {
        const listener = () => onKind(kind)
        listeners.push([kind, listener])
        source.addEventListener(kind, listener)
      }
      active = { source, listeners }
      source.onopen = () => onLive?.(true)
      source.onerror = () => {
        onLive?.(false)
        if (closed) return
        cleanup()
        timer = window.setTimeout(() => void connect(), 3000)
      }
    } catch {
      onLive?.(false)
      if (!closed) timer = window.setTimeout(() => void connect(), 5000)
    }
  }

  void connect()

  return () => {
    closed = true
    if (timer !== undefined) window.clearTimeout(timer)
    cleanup()
  }
}

export interface LoginStreamHandlers {
  onFrame: (frame: LoginStreamFrame) => void
  onError?: (message: string) => void
}

interface StreamPacketMeta {
  id: string
  url: string
  title: string
  width: number
  height: number
  updatedAt: string
  sentAt: number
  quality: number
}

const STREAM_FRAME_HEADER_BYTES = 8
const STREAM_META_MAX_BYTES = 64 * 1024
const STREAM_IMAGE_MAX_BYTES = 4 * 1024 * 1024

/** 通过 fetch 流读取内嵌登录浏览器的二进制 JPEG 帧（可携带 Authorization 头），断开后自动重连。 */
export function subscribeLoginFrames(id: string, handlers: LoginStreamHandlers): () => void {
  let closed = false
  let controller: AbortController | null = null
  let timer: number | undefined

  const scheduleReconnect = (ms: number) => {
    if (closed) return
    timer = window.setTimeout(() => void connect(), ms)
  }

  const connect = async () => {
    if (closed) return
    controller = new AbortController()
    const headers = new Headers({ Accept: "application/octet-stream" })
    const token = readToken()
    if (token) headers.set("Authorization", "Bearer " + token)
    try {
      const response = await fetch(withBase(API.loginStream(id)), {
        headers,
        signal: controller.signal,
        cache: "no-store"
      })
      if (!response.ok || !response.body) {
        let detail = ""
        try {
          const text = await response.text()
          if (text) {
            try {
              const parsed = JSON.parse(text) as { error?: unknown }
              if (typeof parsed.error === "string") detail = parsed.error.trim()
            } catch {
              /* 非 JSON 响应 */
            }
          }
        } catch {
          /* 读取错误详情失败 */
        }
        if (response.status === 400 || response.status === 401 || response.status === 403 || response.status === 404) {
          if (!closed) handlers.onError?.(detail || t("登录会话已关闭，请重新打开登录助手"))
          return
        }
        throw new ApiError(detail || t("登录画面连接失败，正在重试…"), response.status)
      }
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = new Uint8Array(0)
      while (!closed) {
        const { value, done } = await reader.read()
        if (done) break
        if (!value || value.length === 0) continue
        const merged = new Uint8Array(buffer.length + value.length)
        merged.set(buffer)
        merged.set(value, buffer.length)
        buffer = merged
        while (buffer.length >= STREAM_FRAME_HEADER_BYTES) {
          const view = new DataView(buffer.buffer, buffer.byteOffset, STREAM_FRAME_HEADER_BYTES)
          const metaLength = view.getUint32(0)
          const imageLength = view.getUint32(4)
          if (metaLength > STREAM_META_MAX_BYTES || imageLength > STREAM_IMAGE_MAX_BYTES) {
            throw new ApiError(t("登录画面数据异常，请重新打开登录助手"))
          }
          const total = STREAM_FRAME_HEADER_BYTES + metaLength + imageLength
          if (buffer.length < total) break
          const meta = JSON.parse(decoder.decode(buffer.subarray(STREAM_FRAME_HEADER_BYTES, STREAM_FRAME_HEADER_BYTES + metaLength))) as StreamPacketMeta
          const jpeg = buffer.slice(STREAM_FRAME_HEADER_BYTES + metaLength, total)
          buffer = buffer.slice(total)
          if (!meta || typeof meta.url !== "string" || typeof meta.width !== "number" || typeof meta.height !== "number") continue
          handlers.onFrame({
            id: String(meta.id ?? ""),
            url: meta.url,
            title: String(meta.title ?? ""),
            width: meta.width,
            height: meta.height,
            updatedAt: String(meta.updatedAt ?? ""),
            sentAt: Number(meta.sentAt) || Date.now(),
            quality: Number(meta.quality) || 40,
            jpeg
          })
        }
      }
    } catch (cause) {
      if (closed || (cause instanceof DOMException && cause.name === "AbortError")) return
      if (cause instanceof ApiError && cause.status !== undefined && (cause.status === 400 || cause.status === 401 || cause.status === 403 || cause.status === 404)) {
        handlers.onError?.(cause.message)
        return
      }
    }
    scheduleReconnect(400)
  }

  void connect()

  return () => {
    closed = true
    if (timer !== undefined) window.clearTimeout(timer)
    controller?.abort()
  }
}

export function errorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : t("操作未完成，请重试")
}

/** 独立导出的脚本相关助手，便于按需引用。 */
export const listScripts = () => api.listScripts()
export const createScript = (input: CreateScriptInput) => api.createScript(input)
export const deleteScript = (id: string) => api.deleteScript(id)
export const generateScript = (description: string, mode?: "http" | "browser") =>
  api.generateScript(description, mode)
export const getStats = (): Promise<StatsSummary> => api.getStats()
export const cleanupRuns = (): Promise<CleanupResult> => api.cleanupRuns()
