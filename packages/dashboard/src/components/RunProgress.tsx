import { t } from "../i18n"
import { useEffect, useState } from "react"

const TICK_MS = 250

function clock(ms: number, round: "floor" | "ceil"): string {
  const totalSeconds = Math.max(0, round === "ceil" ? Math.ceil(ms / 1000) : Math.floor(ms / 1000))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  const mm = String(minutes).padStart(2, "0")
  const ss = String(seconds).padStart(2, "0")
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`
}

/**
 * 运行中任务的倒计时进度条：以单次运行超时为上限，实时显示剩余时间与已运行时间。
 * 视觉参考 hunt.now 收录的 shadcn-stacked-progress-bar 分段轨道与条纹动效。
 */
export function RunCountdown({
  startedAt,
  timeoutMs = 120_000,
  label,
  compact = false
}: {
  startedAt: string
  timeoutMs?: number
  label?: string
  compact?: boolean
}) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), TICK_MS)
    return () => window.clearInterval(timer)
  }, [startedAt, timeoutMs])

  const total = Math.max(1000, timeoutMs || 120_000)
  const start = Date.parse(startedAt)
  const elapsed = Number.isFinite(start) ? Math.max(0, now - start) : 0
  const remaining = Math.max(0, total - elapsed)
  const percent = Math.min(100, Math.round((elapsed / total) * 100))
  const expired = remaining <= 0

  return (
    <div
      className={"run-progress" + (compact ? " run-progress--compact" : "") + (expired ? " is-expired" : "")}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-label={label ? t("{name} 执行进度", { name: label }) : t("任务执行进度")}
    >
      <div className="run-progress-head">
        <span className="run-progress-live">
          <span className="run-pulse" aria-hidden="true" />
          {t("执行中")}
        </span>
        <span className="run-progress-time tabular">
          {expired ? t("等待超时中断") : t("剩余 {time}", { time: clock(remaining, "ceil") })}
        </span>
      </div>
      <div className="run-progress-track">
        <span className="run-progress-fill" style={{ width: `${expired ? 100 : Math.max(percent, 2)}%` }} />
        <span className="run-progress-ticks" aria-hidden="true"><i /><i /><i /><i /></span>
      </div>
      {compact ? null : (
        <div className="run-progress-foot">
          <span>{t("已运行 {time}", { time: clock(elapsed, "floor") })}</span>
          <span>{t("上限 {time}", { time: clock(total, "floor") })}</span>
        </div>
      )}
    </div>
  )
}
