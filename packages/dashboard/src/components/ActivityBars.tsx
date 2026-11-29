import type { DailyStat } from "../types"

function shortDate(date: string): string {
  return date.length >= 10 ? date.slice(5) : date
}

/** 纯 CSS 柱状图：成功用强调色、其他用中性色、失败用语义色。 */
export function ActivityBars({ daily, compact = false }: { daily: DailyStat[]; compact?: boolean }) {
  const max = daily.reduce((highest, day) => Math.max(highest, day.total), 0)

  return (
    <div
      className={"activity-chart" + (compact ? " activity-chart--compact" : "")}
      role="group"
      aria-label="近 7 天运行活动"
    >
      {daily.map((day) => {
        const unit = max > 0 ? 100 / max : 0
        const success = Math.min(100, day.success * unit)
        const other = Math.min(100 - success, Math.max(0, day.total - day.success - day.failed) * unit)
        const failed = Math.min(100 - success - other, day.failed * unit)
        const label = day.date + "：运行 " + day.total + " 次，成功 " + day.success + " 次，失败 " + day.failed + " 次"
        return (
          <div className="activity-col" key={day.date} role="img" aria-label={label}>
            {compact ? null : <span className="activity-value">{day.total}</span>}
            <div className="activity-track">
              <span className="activity-seg activity-seg--failed" style={{ height: failed + "%" }} />
              <span className="activity-seg activity-seg--other" style={{ height: other + "%" }} />
              <span className="activity-seg activity-seg--success" style={{ height: success + "%" }} />
            </div>
            <span className="activity-day">{shortDate(day.date)}</span>
          </div>
        )
      })}
    </div>
  )
}
