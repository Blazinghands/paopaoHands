import { randomUUID } from "node:crypto"
import { DatabaseSync } from "node:sqlite"
import type {
  CreateTaskInput,
  DailyRunStats,
  RunRecord,
  RunStatus,
  ScriptRunStats,
  SecretInput,
  SecretMeta,
  StatsSummary,
  Task,
  TaskMode,
  TaskStatus,
  UpdateTaskInput
} from "@oac/shared"
import { detectCredentialExpiry } from "./credentialExpiry.js"
import { decryptValues, encryptValues, type EncryptedBlob } from "./crypto.js"

type Row = Record<string, unknown>

function text(row: Row, key: string): string {
  return String(row[key] ?? "")
}

function num(row: Row, key: string): number {
  return Number(row[key] ?? 0)
}

function nullableText(row: Row, key: string): string | null {
  const value = row[key]
  return value === null || value === undefined ? null : String(value)
}

function bool(row: Row, key: string): boolean {
  return num(row, key) === 1
}

function parseJson<T>(row: Row, key: string, fallback: T): T {
  try {
    return JSON.parse(text(row, key)) as T
  } catch {
    return fallback
  }
}

function nowIso(): string {
  return new Date().toISOString()
}

/** 比例统一保留 4 位小数，分母为 0 时返回 0。 */
function rate(part: number, total: number): number {
  return total === 0 ? 0 : Math.round((part / total) * 10_000) / 10_000
}

function toTask(row: Row): Task {
  return {
    id: text(row, "id"),
    name: text(row, "name"),
    scriptId: text(row, "script_id"),
    mode: text(row, "mode") as TaskMode,
    cron: text(row, "cron"),
    scheduleType: text(row, "schedule_type") === "once" ? "once" : "cron",
    runAt: nullableText(row, "run_at") || null,
    timezone: text(row, "timezone"),
    enabled: bool(row, "enabled"),
    secretId: nullableText(row, "secret_id"),
    params: parseJson<Record<string, unknown>>(row, "params", {}),
    timeoutMs: num(row, "timeout_ms"),
    retries: num(row, "retries"),
    retryDelayMs: num(row, "retry_delay_ms") || 60_000,
    notify: text(row, "notify") === "failure" ? "failure" : "always",
    status: text(row, "status") as TaskStatus,
    lastRunAt: nullableText(row, "last_run_at"),
    nextRunAt: nullableText(row, "next_run_at"),
    lastMessage: nullableText(row, "last_message"),
    targetValue: text(row, "target_value"),
    targetKeyword: text(row, "target_keyword"),
    createdAt: text(row, "created_at"),
    updatedAt: text(row, "updated_at")
  }
}

function toRun(row: Row): RunRecord {
  return {
    id: text(row, "id"),
    taskId: text(row, "task_id"),
    taskName: text(row, "task_name"),
    status: text(row, "status") as RunStatus,
    message: text(row, "message"),
    startedAt: text(row, "started_at"),
    finishedAt: text(row, "finished_at"),
    durationMs: num(row, "duration_ms"),
    logs: text(row, "logs"),
    targetValue: text(row, "target_value"),
    achievedValue: text(row, "achieved_value"),
    goalAchieved: bool(row, "goal_achieved")
  }
}

export class Store {
  private readonly db: DatabaseSync
  private readonly key: Buffer

  constructor(dbPath: string, key: Buffer) {
    this.db = new DatabaseSync(dbPath)
    this.key = key
    this.db.exec("PRAGMA journal_mode = WAL")
    this.db.exec("PRAGMA foreign_keys = ON")
    this.migrate()
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        script_id TEXT NOT NULL,
        mode TEXT NOT NULL,
        cron TEXT NOT NULL,
        schedule_type TEXT NOT NULL DEFAULT 'cron',
        run_at TEXT NOT NULL DEFAULT '',
        timezone TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        secret_id TEXT,
        params TEXT NOT NULL DEFAULT '{}',
        timeout_ms INTEGER NOT NULL DEFAULT 60000,
        retries INTEGER NOT NULL DEFAULT 2,
        retry_delay_ms INTEGER NOT NULL DEFAULT 60000,
        notify TEXT NOT NULL DEFAULT 'always',
        status TEXT NOT NULL DEFAULT 'idle',
        last_run_at TEXT,
        next_run_at TEXT,
        last_message TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS runs (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        task_name TEXT NOT NULL,
        status TEXT NOT NULL,
        message TEXT NOT NULL,
        started_at TEXT NOT NULL,
        finished_at TEXT NOT NULL,
        duration_ms INTEGER NOT NULL,
        logs TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS runs_task_time ON runs(task_id, started_at DESC);
      CREATE INDEX IF NOT EXISTS runs_started_at ON runs(started_at DESC);
      CREATE TABLE IF NOT EXISTS secrets (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        ciphertext TEXT NOT NULL,
        iv TEXT NOT NULL,
        tag TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS state (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `)

    // 旧数据库没有迁移机制：按需补齐新列，已有行取默认值（空串 / 0）。
    this.ensureColumn("tasks", "target_value", "TEXT")
    this.ensureColumn("tasks", "target_keyword", "TEXT")
    this.ensureColumn("tasks", "retry_delay_ms", "INTEGER", "60000")
    this.ensureColumn("tasks", "notify", "TEXT", "'always'")
    this.ensureColumn("tasks", "schedule_type", "TEXT", "'cron'")
    this.ensureColumn("tasks", "run_at", "TEXT")
    this.ensureColumn("runs", "target_value", "TEXT")
    this.ensureColumn("runs", "achieved_value", "TEXT")
    this.ensureColumn("runs", "goal_achieved", "INTEGER")
  }

  /** 幂等地为表添加列；table/column/type 仅来自本文件内部的固定字面量。 */
  private ensureColumn(table: "tasks" | "runs", column: string, type: "TEXT" | "INTEGER", defaultSql?: string): void {
    const columns = this.db.prepare(`PRAGMA table_info(${table})`).all() as unknown as Array<{ name: string }>
    if (columns.some((item) => item.name === column)) return
    const fallback = defaultSql ?? (type === "INTEGER" ? "0" : "''")
    this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type} NOT NULL DEFAULT ${fallback}`)
  }

  close(): void {
    this.db.close()
  }

  listTasks(): Task[] {
    const rows = this.db.prepare("SELECT * FROM tasks ORDER BY created_at ASC").all() as unknown as Row[]
    return rows.map(toTask)
  }

  getTask(id: string): Task | undefined {
    const row = this.db.prepare("SELECT * FROM tasks WHERE id = ?").get(id) as unknown as Row | undefined
    return row ? toTask(row) : undefined
  }

  createTask(input: CreateTaskInput): Task {
    const id = randomUUID()
    const timestamp = nowIso()
    this.db.prepare(`
      INSERT INTO tasks
        (id, name, script_id, mode, cron, schedule_type, run_at, timezone, enabled, secret_id, params,
         timeout_ms, retries, retry_delay_ms, notify, status, last_run_at, next_run_at, last_message,
         target_value, target_keyword, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'idle', NULL, NULL, NULL, ?, ?, ?, ?)
    `).run(
      id,
      input.name,
      input.scriptId,
      input.mode ?? "http",
      input.cron,
      input.scheduleType === "once" ? "once" : "cron",
      input.runAt ?? "",
      input.timezone ?? "Asia/Shanghai",
      input.enabled === false ? 0 : 1,
      input.secretId ?? null,
      JSON.stringify(input.params ?? {}),
      input.timeoutMs ?? 60_000,
      input.retries ?? 2,
      input.retryDelayMs ?? 60_000,
      input.notify === "failure" ? "failure" : "always",
      input.targetValue ?? "",
      input.targetKeyword ?? "",
      timestamp,
      timestamp
    )
    return this.getTask(id)!
  }

  updateTask(id: string, patch: UpdateTaskInput): Task | undefined {
    const current = this.getTask(id)
    if (!current) return undefined
    const next: Task = {
      ...current,
      ...patch,
      updatedAt: nowIso()
    }
    this.db.prepare(`
      UPDATE tasks SET
        name = ?, script_id = ?, mode = ?, cron = ?, schedule_type = ?, run_at = ?, timezone = ?, enabled = ?,
        secret_id = ?, params = ?, timeout_ms = ?, retries = ?, retry_delay_ms = ?, notify = ?,
        target_value = ?, target_keyword = ?, updated_at = ?
      WHERE id = ?
    `).run(
      next.name,
      next.scriptId,
      next.mode,
      next.cron,
      next.scheduleType === "once" ? "once" : "cron",
      next.runAt ?? "",
      next.timezone,
      next.enabled ? 1 : 0,
      next.secretId,
      JSON.stringify(next.params),
      next.timeoutMs,
      next.retries,
      next.retryDelayMs ?? 60_000,
      next.notify === "failure" ? "failure" : "always",
      next.targetValue ?? "",
      next.targetKeyword ?? "",
      next.updatedAt,
      id
    )
    return this.getTask(id)
  }

  setTaskRuntime(id: string, patch: Partial<Pick<Task, "status" | "lastRunAt" | "nextRunAt" | "lastMessage">>): void {
    const current = this.getTask(id)
    if (!current) return
    const next = { ...current, ...patch, updatedAt: nowIso() }
    this.db.prepare(`
      UPDATE tasks SET status = ?, last_run_at = ?, next_run_at = ?, last_message = ?, updated_at = ?
      WHERE id = ?
    `).run(next.status, next.lastRunAt, next.nextRunAt, next.lastMessage, next.updatedAt, id)
  }

  deleteTask(id: string): boolean {
    return this.db.prepare("DELETE FROM tasks WHERE id = ?").run(id).changes > 0
  }

  createRun(taskId: string, taskName: string, targetValue = ""): RunRecord {
    const id = randomUUID()
    const timestamp = nowIso()
    this.db.prepare(`
      INSERT INTO runs (id, task_id, task_name, target_value, status, message, started_at, finished_at, duration_ms, logs)
      VALUES (?, ?, ?, ?, 'running', '', ?, ?, 0, '')
    `).run(id, taskId, taskName, targetValue, timestamp, timestamp)
    return this.getRun(id)!
  }

  finishRun(
    id: string,
    status: RunStatus,
    message: string,
    logs: string,
    startedAt: string,
    achievedValue = "",
    goalAchieved = false
  ): RunRecord {
    const finishedAt = nowIso()
    const durationMs = Math.max(0, new Date(finishedAt).getTime() - new Date(startedAt).getTime())
    this.db.prepare(`
      UPDATE runs SET status = ?, message = ?, finished_at = ?, duration_ms = ?, logs = ?,
        achieved_value = ?, goal_achieved = ? WHERE id = ?
    `).run(status, message, finishedAt, durationMs, logs, achievedValue, goalAchieved ? 1 : 0, id)
    return this.getRun(id)!
  }

  getRun(id: string): RunRecord | undefined {
    const row = this.db.prepare("SELECT * FROM runs WHERE id = ?").get(id) as unknown as Row | undefined
    return row ? toRun(row) : undefined
  }

  listRuns(taskId?: string, limit = 50, includeLogs = false): RunRecord[] {
    const capped = Math.min(Math.max(1, limit), 500)
    const columns = includeLogs
      ? "*"
      : "id, task_id, task_name, status, message, started_at, finished_at, duration_ms, target_value, achieved_value, goal_achieved"
    const rows = taskId
      ? this.db.prepare(`SELECT ${columns} FROM runs WHERE task_id = ? ORDER BY started_at DESC LIMIT ?`).all(taskId, capped)
      : this.db.prepare(`SELECT ${columns} FROM runs ORDER BY started_at DESC LIMIT ?`).all(capped)
    return (rows as unknown as Row[]).map(toRun)
  }

  /** 每个任务最近一次运行的状态（按 started_at 倒序取首条）。 */
  latestRunStatusByTask(): Map<string, RunStatus> {
    const rows = this.db.prepare("SELECT task_id, status FROM runs ORDER BY started_at DESC, rowid DESC").all() as unknown as Row[]
    const result = new Map<string, RunStatus>()
    for (const row of rows) {
      const taskId = text(row, "task_id")
      if (!result.has(taskId)) result.set(taskId, text(row, "status") as RunStatus)
    }
    return result
  }


  /** 删除 started_at 早于 cutoffISO 的运行记录，返回删除条数。 */
  deleteRunsBefore(cutoffISO: string): number {
    return Number(this.db.prepare("DELETE FROM runs WHERE started_at < ?").run(cutoffISO).changes)
  }

  deleteRun(id: string): boolean {
    return Number(this.db.prepare("DELETE FROM runs WHERE id = ?").run(id).changes) > 0
  }

  /** 删除所有已结束的运行记录，保留正在运行的记录。 */
  deleteFinishedRuns(): number {
    return Number(this.db.prepare("DELETE FROM runs WHERE status != 'running'").run().changes)
  }

  /**
   * 运行历史汇总。days 为统计窗口天数（含今天），retentionDays 仅写入结果供面板展示。
   * runs 表本身没有 script_id：有对应任务时通过 task_id 联表取 script_id / 任务名，
   * 任务已删除时回退到运行记录里的 task_name，两者分别作为 scriptId / scriptName。
   */
  getStatsSummary(days = 7, retentionDays = 3, timezone = "UTC"): StatsSummary {
    const windowDays = Math.min(365, Math.max(1, Math.floor(days)))
    const now = new Date()
    let dateFormat: Intl.DateTimeFormat
    try {
      dateFormat = new Intl.DateTimeFormat("en-CA", {
        timeZone: timezone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
      })
    } catch {
      dateFormat = new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", year: "numeric", month: "2-digit", day: "2-digit" })
    }
    const dateKey = (value: unknown): string => {
      const date = new Date(String(value))
      return Number.isNaN(date.getTime()) ? "" : dateFormat.format(date)
    }
    const todayKey = dateFormat.format(now)
    const keySet = new Set<string>()
    const daily: DailyRunStats[] = []
    const base = new Date(`${todayKey}T00:00:00Z`)
    for (let offset = windowDays - 1; offset >= 0; offset -= 1) {
      const date = new Date(base)
      date.setUTCDate(base.getUTCDate() - offset)
      const key = date.toISOString().slice(0, 10)
      keySet.add(key)
      daily.push({ date: key, total: 0, success: 0, failed: 0, already: 0 })
    }
    const dailyByDate = new Map(daily.map((day) => [day.date, day]))

    // 多取两天，避免时区偏移把窗口边缘的记录切掉；最终按目标时区的日期过滤。
    const since = new Date(now.getTime() - (windowDays + 2) * 86_400_000).toISOString()
    const rows = this.db.prepare(`
      SELECT r.status, r.started_at, r.task_name,
        COALESCE(NULLIF(t.script_id, ''), r.task_name) AS group_id,
        COALESCE(t.name, r.task_name) AS group_name
      FROM runs r
      LEFT JOIN tasks t ON t.id = r.task_id
      WHERE r.started_at >= ? AND r.status != 'running'
    `).all(since) as unknown as Row[]

    let totalRuns = 0
    let successRuns = 0
    let failedRuns = 0
    let alreadyRuns = 0
    let todayRuns = 0
    let todaySuccess = 0
    let todayAlready = 0
    const scriptGroups = new Map<string, ScriptRunStats>()

    for (const row of rows) {
      const date = dateKey(row.started_at)
      if (!keySet.has(date)) continue
      const status = text(row, "status")
      const success = status === "success" ? 1 : 0
      const failed = status === "failed" ? 1 : 0
      const already = status === "already" ? 1 : 0
      totalRuns += 1
      successRuns += success
      failedRuns += failed
      alreadyRuns += already
      if (date === todayKey) {
        todayRuns += 1
        todaySuccess += success
        todayAlready += already
      }

      const day = dailyByDate.get(date)
      if (day) {
        day.total += 1
        day.success += success
        day.failed += failed
        day.already += already
      }

      const groupId = text(row, "group_id")
      const group = scriptGroups.get(groupId) ?? {
        scriptId: groupId,
        scriptName: text(row, "group_name"),
        total: 0,
        success: 0,
        failed: 0,
        already: 0,
        successRate: 0,
        completionRate: 0
      }
      group.total += 1
      group.success += success
      group.failed += failed
      group.already += already
      scriptGroups.set(groupId, group)
    }

    const byScript = Array.from(scriptGroups.values())
      .map((group) => ({
        ...group,
        successRate: rate(group.success, group.total),
        completionRate: rate(group.success + group.already, group.total)
      }))
      .sort((left, right) => right.total - left.total || left.scriptId.localeCompare(right.scriptId))

    const oldestRow = this.db.prepare("SELECT MIN(started_at) AS oldest FROM runs").get() as unknown as Row
    const oldestRunAt = nullableText(oldestRow, "oldest")

    return {
      totalRuns,
      successRuns,
      failedRuns,
      alreadyRuns,
      successRate: rate(successRuns, totalRuns),
      completionRate: rate(successRuns + alreadyRuns, totalRuns),
      todayRuns,
      todaySuccess,
      todayAlready,
      byScript,
      daily,
      retentionDays,
      oldestRunAt
    }
  }

  listSecrets(): SecretMeta[] {
    const rows = this.db.prepare("SELECT * FROM secrets ORDER BY name ASC").all() as unknown as Row[]
    return rows.map((row) => {
      const blob: EncryptedBlob = {
        ciphertext: text(row, "ciphertext"),
        iv: text(row, "iv"),
        tag: text(row, "tag")
      }
      const values = decryptValues(blob, this.key)
      const expiry = detectCredentialExpiry(values)
      return {
        id: text(row, "id"),
        name: text(row, "name"),
        keys: Object.keys(values),
        emptyKeys: Object.entries(values).filter(([, value]) => !String(value ?? "").trim()).map(([key]) => key),
        expiresAt: expiry.expiresAt,
        expiresFrom: expiry.expiresFrom,
        createdAt: text(row, "created_at"),
        updatedAt: text(row, "updated_at")
      }
    })
  }

  getSecretValues(id: string): Record<string, string> {
    const row = this.db.prepare("SELECT * FROM secrets WHERE id = ?").get(id) as unknown as Row | undefined
    if (!row) return {}
    return decryptValues({
      ciphertext: text(row, "ciphertext"),
      iv: text(row, "iv"),
      tag: text(row, "tag")
    }, this.key)
  }

  createSecret(input: SecretInput): SecretMeta {
    const id = randomUUID()
    const timestamp = nowIso()
    const blob = encryptValues(input.values, this.key)
    this.db.prepare(`
      INSERT INTO secrets (id, name, ciphertext, iv, tag, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, input.name, blob.ciphertext, blob.iv, blob.tag, timestamp, timestamp)
    return this.listSecrets().find((item) => item.id === id)!
  }

  updateSecret(id: string, input: SecretInput): SecretMeta | undefined {
    if (!this.getSecretValues(id) && !this.listSecrets().some((item) => item.id === id)) return undefined
    const blob = encryptValues(input.values, this.key)
    this.db.prepare(`
      UPDATE secrets SET name = ?, ciphertext = ?, iv = ?, tag = ?, updated_at = ? WHERE id = ?
    `).run(input.name, blob.ciphertext, blob.iv, blob.tag, nowIso(), id)
    return this.listSecrets().find((item) => item.id === id)
  }

  deleteSecret(id: string): boolean {
    return this.db.prepare("DELETE FROM secrets WHERE id = ?").run(id).changes > 0
  }

  getState(key: string): string | undefined {
    const row = this.db.prepare("SELECT value FROM state WHERE key = ?").get(key) as unknown as Row | undefined
    return row ? text(row, "value") : undefined
  }

  setState(key: string, value: string): void {
    this.db.prepare(`
      INSERT INTO state (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run(key, value)
  }
}
