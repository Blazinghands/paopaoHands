export type View =
  | { name: "overview" }
  | { name: "tasks" }
  | { name: "scripts" }
  | { name: "runs"; taskId?: string; status?: RunStatus }
  | { name: "stats" }
  | { name: "secrets" }
  | { name: "settings" }

export type Navigate = (view: View) => void
export type Notify = (message: string) => void
export type ThemePreference = "system" | "light" | "dark"

/* 本地等价类型：避免与 @oac/shared 的演进产生构建耦合。 */
export type TaskMode = "http" | "browser"
export type RunStatus = "running" | "success" | "already" | "failed"
export type TaskStatus = "idle" | "running" | "success" | "failed"
export type ScheduleType = "cron" | "once"
export type FieldType = "text" | "password" | "number" | "boolean" | "select"
export type NotifyPolicy = "always" | "failure"
export type BatchFilter = "all" | "enabled" | "failed"

export interface Task {
  id: string
  name: string
  scriptId: string
  mode: TaskMode
  cron: string
  scheduleType?: ScheduleType
  runAt?: string | null
  timezone: string
  enabled: boolean
  secretId: string | null
  params: Record<string, unknown>
  /** 实现后的目标值，例如 $5 或 2500000 额度。 */
  targetValue?: string
  /** 用于判定目标达成的证据关键词。 */
  targetKeyword?: string
  timeoutMs: number
  retries: number
  retryDelayMs?: number
  notify?: NotifyPolicy
  status: TaskStatus
  lastRunAt: string | null
  nextRunAt: string | null
  lastMessage: string | null
  createdAt: string
  updatedAt: string
}

export interface CreateTaskInput {
  name: string
  scriptId: string
  mode?: TaskMode
  cron: string
  scheduleType?: ScheduleType
  runAt?: string | null
  timezone?: string
  enabled?: boolean
  secretId?: string | null
  params?: Record<string, unknown>
  targetValue?: string
  targetKeyword?: string
  timeoutMs?: number
  retries?: number
  retryDelayMs?: number
  notify?: NotifyPolicy
}

export type UpdateTaskInput = Partial<CreateTaskInput>

export interface RunRecord {
  id: string
  taskId: string
  taskName: string
  status: RunStatus
  message: string
  startedAt: string
  finishedAt: string
  durationMs: number
  logs: string
  /** 服务端回传的目标值 / 实际达成值 / 目标是否达成。 */
  targetValue?: string
  targetKeyword?: string
  achievedValue?: string
  goalAchieved?: boolean
  timeoutMs?: number
}

export interface SecretMeta {
  id: string
  name: string
  keys: string[]
  emptyKeys?: string[]
  expiresAt?: string | null
  expiresFrom?: string | null
  createdAt: string
  updatedAt: string
}

export interface LoginSessionInfo {
  id: string
  taskId: string
  targetUrl: string
  url: string
  title: string
  status: "ready" | "error"
  error?: string
}

export interface LoginFrame {
  id: string
  url: string
  title: string
  image: string
  width: number
  height: number
  updatedAt: string
}

export interface LoginStreamFrame {
  id: string
  url: string
  title: string
  width: number
  height: number
  updatedAt: string
  sentAt: number
  quality: number
  jpeg: Uint8Array
}

export interface LoginCaptureResult {
  ok: boolean
  taskId: string
  secretId: string
  updatedKeys: string[]
  expiresAt?: string | null
  hasUsername: boolean
  hasPassword: boolean
  cookieCount: number
}

export interface SecretInput {
  name: string
  values: Record<string, string>
}

export interface FieldDescriptor {
  key: string
  label: string
  type: FieldType
  required?: boolean
  options?: string[]
  placeholder?: string
  help?: string
}

export interface JsonSchemaProperty {
  type?: string
  title?: string
  description?: string
  enum?: Array<string | number>
  default?: unknown
  format?: string
}

export interface ParamsSchemaObject {
  type?: string
  properties?: Record<string, JsonSchemaProperty>
  required?: string[]
}

export type ParamsSchemaLike = FieldDescriptor[] | ParamsSchemaObject

export interface ScriptDescriptor {
  id: string
  name: string
  mode: TaskMode
  summary: string
  credentials: FieldDescriptor[]
  params: FieldDescriptor[]
  description?: string
  paramsSchema?: ParamsSchemaLike
  builtin?: boolean
  code?: string
  source?: string
  usageCount?: number
}

export interface Health {
  ok: boolean
  version: string
  now: string
  timezone: string
  activeTasks: number
}

export interface TriggerResult {
  runId: string
  taskId: string
  queued: boolean
}

export interface GeneratedScript {
  name: string
  scriptId: string
  mode: TaskMode
  code: string
  description?: string
  summary?: string
  params?: FieldDescriptor[]
  paramsSchema?: ParamsSchemaLike
  credentials?: FieldDescriptor[]
  cron?: string
}

export interface CreateScriptInput {
  name: string
  scriptId: string
  mode: TaskMode
  code: string
  description?: string
  summary?: string
  params?: FieldDescriptor[]
  paramsSchema?: ParamsSchemaLike
  credentials?: FieldDescriptor[]
}

export type UpdateScriptInput = Partial<CreateScriptInput>

export interface CreateScriptResult {
  ok: true
  descriptor: ScriptDescriptor
}

export interface TrialInput {
  params?: Record<string, unknown>
  secretId?: string
  targetValue?: string
  targetKeyword?: string
}

export interface TrialResult {
  status: RunStatus | "queued"
  message: string
  logs: string
  achievedValue?: string
  goalAchieved?: boolean
}

export interface CronPreview {
  times: string[]
}

export interface BatchRunInput {
  filter?: BatchFilter
  ids?: string[]
}

export interface BatchRunResult {
  queued: string[]
}

export interface BatchState {
  ids: string[]
  at: number
}

export interface AppSettings {
  notifyPolicy: NotifyPolicy
  channels: string
  engineUrl: string
  token: string
  theme: ThemePreference
}

export type SettingsPatch = Partial<AppSettings>

/* 统计接口本地等价类型：与服务端 GET /api/stats 契约对齐。 */
export interface ScriptStat {
  scriptId: string
  scriptName: string
  total: number
  success: number
  failed: number
  already: number
  successRate: number
  completionRate: number
}

export interface DailyStat {
  date: string
  total: number
  success: number
  failed: number
  already: number
}

export interface StatsSummary {
  totalRuns: number
  successRuns: number
  failedRuns: number
  alreadyRuns: number
  successRate: number
  completionRate: number
  todayRuns: number
  todaySuccess: number
  todayAlready: number
  byScript: ScriptStat[]
  daily: DailyStat[]
  retentionDays: number
  oldestRunAt: string | null
}

export interface CleanupResult {
  deleted: number
}
