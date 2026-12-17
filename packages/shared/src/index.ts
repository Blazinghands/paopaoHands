/**
 * 共享类型与 API 契约。
 * 服务器引擎、Web 面板、OpenCode 插件都只依赖这里，不互相 import 运行时代码。
 */

export type TaskMode = "http" | "browser"
export type RunStatus = "running" | "success" | "already" | "failed"
export type TaskStatus = "idle" | "running" | "success" | "failed"
/** 周期任务按 cron 重复；一次性任务在 runAt 执行一次后自动停用。 */
export type ScheduleType = "cron" | "once"

export interface Task {
  id: string
  name: string
  scriptId: string
  mode: TaskMode
  cron: string
  scheduleType?: ScheduleType
  /** 一次性任务的执行时间（ISO 字符串）。 */
  runAt?: string | null
  timezone: string
  enabled: boolean
  secretId: string | null
  params: Record<string, unknown>
  timeoutMs: number
  retries: number
  /** 两次重试之间的等待时间，单位毫秒。 */
  retryDelayMs?: number
  /** 结果通知策略：每次通知或仅失败通知。 */
  notify?: "always" | "failure"
  status: TaskStatus
  lastRunAt: string | null
  nextRunAt: string | null
  lastMessage: string | null
  /** 期望达成的目标值，例如 "$5" 或 "2500000 quota"。 */
  targetValue?: string
  /** 证明目标达成的可选关键字，例如 "Check-in successful" / "签到成功"。 */
  targetKeyword?: string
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
  timeoutMs?: number
  retries?: number
  retryDelayMs?: number
  notify?: "always" | "failure"
  targetValue?: string
  targetKeyword?: string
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
  targetValue?: string
  achievedValue?: string
  goalAchieved?: boolean
  /** 任务的单次运行超时（毫秒），用于前端展示执行倒计时。 */
  timeoutMs?: number
}

export interface SecretMeta {
  id: string
  name: string
  keys: string[]
  emptyKeys?: string[]
  /** 从凭证内容识别出的最早过期时间（ISO）；无法识别时为 null。 */
  expiresAt?: string | null
  /** 过期时间来自哪个字段，例如 COOKIE。 */
  expiresFrom?: string | null
  createdAt: string
  updatedAt: string
}

export interface SecretInput {
  name: string
  values: Record<string, string>
}

export type FieldType = "text" | "password" | "number" | "boolean" | "select"

export interface FieldDescriptor {
  key: string
  label: string
  type: FieldType
  required?: boolean
  options?: string[]
  placeholder?: string
}

export interface ScriptParamSchema {
  key: string
  label: string
  type: "string" | "number" | "boolean" | "secret"
  required?: boolean
  default?: string | number | boolean
  placeholder?: string
  help?: string
}

/** 脚本描述。旧字段 summary/credentials/params 必须保留，面板与插件仍依赖它们。 */
export interface ScriptDescriptor {
  id: string
  name: string
  mode: TaskMode
  summary: string
  credentials: FieldDescriptor[]
  params: FieldDescriptor[]
  description?: string
  paramsSchema?: ScriptParamSchema[]
  builtin?: boolean
  /** 自定义脚本的源码；内置脚本不返回。 */
  code?: string
}

export interface GeneratedTask {
  name: string
  cron: string
  timezone: string
  params: Record<string, unknown>
  secretFields: string[]
}

export interface GeneratedScript {
  descriptor: ScriptDescriptor
  code: string
  task: GeneratedTask
  notice?: string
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

export type ServerEvent =
  | { type: "task.updated"; task: Task }
  | { type: "run.started"; run: RunRecord }
  | { type: "run.finished"; run: RunRecord }
  | { type: "log"; taskId: string; runId: string; line: string }
  | { type: "run.deleted"; runId: string }
  | { type: "runs.cleaned"; deleted: number }

export interface TrialInput {
  params?: Record<string, unknown>
  secretId?: string | null
  timeoutMs?: number
  targetValue?: string
  targetKeyword?: string
}

export interface TrialResult {
  status: RunStatus
  message: string
  logs: string
  achievedValue?: string
  goalAchieved?: boolean
}

export interface CronPreviewInput {
  cron: string
  timezone?: string
  count?: number
}

export interface CronPreviewResult {
  times: string[]
}

export interface Settings {
  notifyPolicy: "always" | "failure"
  notifyChannels: string[]
  theme?: "light" | "dark" | "auto"
}

export type SettingsPatch = Partial<Settings>

export const DEFAULT_SETTINGS: Settings = {
  notifyPolicy: "always",
  notifyChannels: [],
  theme: "auto"
}

export type BatchRunFilter = "all" | "enabled" | "failed"

export interface BatchRunInput {
  filter?: BatchRunFilter
  ids?: string[]
}

export interface BatchRunResult {
  queued: string[]
}

/** 单个脚本（或已删除任务）的运行统计。 */
export interface ScriptRunStats {
  scriptId: string
  scriptName: string
  total: number
  success: number
  failed: number
  already: number
  successRate: number
  completionRate: number
}

/** 某一天的运行统计，日期为 UTC 的 YYYY-MM-DD。 */
export interface DailyRunStats {
  date: string
  total: number
  success: number
  failed: number
  already: number
}

/** 运行历史汇总；比率均为 0..1，保留 4 位小数。 */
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
  byScript: ScriptRunStats[]
  daily: DailyRunStats[]
  retentionDays: number
  oldestRunAt: string | null
}

/** REST 路径集中定义，插件与面板共用。 */
export const API = {
  health: "/api/health",
  scripts: "/api/scripts",
  scriptsHidden: "/api/scripts/hidden",
  scriptsRestore: "/api/scripts/restore-hidden",
  script: (id: string) => `/api/scripts/${encodeURIComponent(id)}`,
  aiGenerate: "/api/ai/generate",
  tasks: "/api/tasks",
  task: (id: string) => `/api/tasks/${encodeURIComponent(id)}`,
  taskRun: (id: string) => `/api/tasks/${encodeURIComponent(id)}/run`,
  scriptTrial: (id: string) => `/api/scripts/${encodeURIComponent(id)}/trial`,
  taskToggle: (id: string) => `/api/tasks/${encodeURIComponent(id)}/toggle`,
  cronPreview: "/api/cron/preview",
  settings: "/api/settings",
  tasksBatchRun: "/api/tasks/batch-run",
  runs: "/api/runs",
  run: (id: string) => `/api/runs/${encodeURIComponent(id)}`,
  runsCleanup: "/api/runs/cleanup",
  stats: "/api/stats",
  secrets: "/api/secrets",
  secret: (id: string) => `/api/secrets/${encodeURIComponent(id)}`,
  events: "/api/events",
  eventsTicket: "/api/events/ticket",
} as const
