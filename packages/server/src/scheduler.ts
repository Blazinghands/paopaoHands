import { Cron } from "croner"
import type { Task } from "@oac/shared"
import type { Config } from "./config.js"
import type { Store } from "./db.js"
import type { EventBus } from "./events.js"
import type { Runner } from "./runner.js"

function computeNext(cron: string, timezone: string): string | null {
  try {
    const job = new Cron(cron, { timezone })
    const next = job.nextRun()
    return next ? next.toISOString() : null
  } catch {
    return null
  }
}

export class Scheduler {
  private readonly timer: NodeJS.Timeout
  private readonly cleanupTimer: NodeJS.Timeout

  constructor(
    private readonly store: Store,
    private readonly runner: Runner,
    private readonly config: Config,
    private readonly events: EventBus
  ) {
    this.recomputeAll()
    this.timer = setInterval(() => this.tick(), 30_000)
    this.timer.unref()
    // 启动时清理一次，之后每小时清理；只删 runs，不动任务/密钥/state。
    this.cleanupRuns()
    this.cleanupTimer = setInterval(() => this.cleanupRuns(), 60 * 60 * 1000)
    this.cleanupTimer.unref()
  }

  /** 按保留天数删除过期运行记录，返回删除条数并广播 runs.cleaned。 */
  cleanupRuns(): number {
    const cutoff = new Date(Date.now() - this.config.runRetentionDays * 86_400_000).toISOString()
    const deleted = this.store.deleteRunsBefore(cutoff)
    this.events.emit({ type: "runs.cleaned", deleted })
    return deleted
  }

  recomputeAll(): void {
    for (const task of this.store.listTasks()) {
      this.refresh(task)
    }
  }

  refresh(task: Task): void {
    const next =
      task.scheduleType === "once"
        ? task.enabled
          ? task.runAt ?? null
          : null
        : computeNext(task.cron, task.timezone)
    if (next !== task.nextRunAt) this.store.setTaskRuntime(task.id, { nextRunAt: next })
  }

  remove(taskId: string): void {
    // 任务删除后 nextRunAt 随记录一起消失，这里无需额外状态
    void taskId
  }

  private tick(): void {
    const now = Date.now()
    for (const task of this.store.listTasks()) {
      if (!task.enabled || !task.nextRunAt) continue
      const due = new Date(task.nextRunAt).getTime()
      if (!Number.isFinite(due) || due > now) continue

      // 服务停机期间积压的周期只补跑一次，随后把下次运行时间推进到未来。
      this.runner.trigger(task.id)
      if (task.scheduleType === "once") {
        // 一次性任务执行后自动停用，避免重启或再次启用时重复触发。
        this.store.updateTask(task.id, { enabled: false })
        this.store.setTaskRuntime(task.id, { nextRunAt: null })
        const updated = this.store.getTask(task.id)
        if (updated) this.events.emit({ type: "task.updated", task: updated })
      } else {
        this.store.setTaskRuntime(task.id, { nextRunAt: computeNext(task.cron, task.timezone) })
      }
    }
  }
}
