import { t } from "../i18n"
import { useId, useState } from "react"
import type { DailyStat } from "../types"

const W = 760
const H = 236
const PAD = { left: 34, right: 10, top: 22, bottom: 30 }
const BAND = W - PAD.left - PAD.right
const PLOT_H = H - PAD.top - PAD.bottom

const GRADIENT_COLORS = {
  success: "var(--success)",
  already: "var(--warning)",
  failed: "var(--danger)"
} as const

function shortDate(date: string): string {
  return date.length >= 10 ? date.slice(5) : date
}

function niceMax(value: number): number {
  if (value <= 4) return 4
  if (value <= 8) return 8
  const step = Math.pow(10, Math.floor(Math.log10(value)))
  const scaled = value / step
  const nice = scaled <= 2 ? 2 : scaled <= 5 ? 5 : 10
  return Math.ceil(nice * step)
}

function roundedTop(x: number, y: number, w: number, h: number, r: number): string {
  const radius = Math.min(r, w / 2, h)
  return [
    `M ${x} ${y + h}`,
    `V ${y + radius}`,
    `Q ${x} ${y} ${x + radius} ${y}`,
    `H ${x + w - radius}`,
    `Q ${x + w} ${y} ${x + w} ${y + radius}`,
    `V ${y + h}`,
    "Z"
  ].join(" ")
}

/** 近 7 天运行分布：堆叠柱状图，带纵轴刻度、悬浮提示与键盘焦点。 */
export function ActivityBars({ daily, compact = false }: { daily: DailyStat[]; compact?: boolean }) {
  const clipBase = useId().replace(/:/g, "")
  const [active, setActive] = useState<number | null>(null)
  const totalMax = daily.reduce((highest, day) => Math.max(highest, day.total), 0)
  const max = niceMax(totalMax)
  const avgTotal = daily.length > 0 ? daily.reduce((sum, day) => sum + day.total, 0) / daily.length : 0
  const band = BAND / Math.max(1, daily.length)
  const barW = Math.min(compact ? 26 : 30, band * 0.46)
  const ticks = [0, Math.round(max / 2), max]

  return (
    <div className={"activity-chart" + (compact ? " activity-chart--compact" : "")}>
      <svg
        className="activity-svg"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={t("近 7 天运行分布")}
      >
        <defs>
          {(["success", "already", "failed"] as const).map((key) => (
            <linearGradient key={key} id={`${clipBase}-grad-${key}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={GRADIENT_COLORS[key]} stopOpacity="1" />
              <stop offset="100%" stopColor={GRADIENT_COLORS[key]} stopOpacity="0.7" />
            </linearGradient>
          ))}
        </defs>
        {ticks.map((tick) => {
          const y = PAD.top + PLOT_H - (tick / max) * PLOT_H
          return (
            <g key={tick}>
              <line className="chart-grid" x1={PAD.left} x2={W - PAD.right} y1={y} y2={y} />
              <text className="chart-axis-label chart-axis-label--y" x={PAD.left - 10} y={y + 4} textAnchor="end">{tick}</text>
            </g>
          )
        })}

        {daily.length > 0 ? (
          <rect
            className="chart-today-band"
            x={PAD.left + band * (daily.length - 1) + (band - Math.max(barW + 20, band - 8)) / 2}
            y={PAD.top - 8}
            width={Math.max(barW + 20, band - 8)}
            height={PLOT_H + 10}
            rx={10}
          />
        ) : null}

        {daily.map((day, index) => {
          const cx = PAD.left + band * index + band / 2
          const x = cx - barW / 2
          const totalH = (day.total / max) * PLOT_H
          const top = PAD.top + PLOT_H - totalH
          const unit = day.total > 0 ? totalH / day.total : 0
          const successH = day.success * unit
          const alreadyH = day.already * unit
          const failedH = day.failed * unit
          const clipId = `${clipBase}-clip-${index}`
          const isActive = active === index
          let cursor = PAD.top + PLOT_H
          const segments = [
            { key: "success", h: successH, cls: "chart-bar--success" },
            { key: "already", h: alreadyH, cls: "chart-bar--already" },
            { key: "failed", h: failedH, cls: "chart-bar--failed" }
          ]
          return (
            <g
              key={day.date}
              className={"chart-col" + (isActive ? " is-active" : "")}
              style={{ animationDelay: `${index * 36}ms` }}
              tabIndex={0}
              role="group"
              aria-label={t("{date}：运行 {total} 次，成功 {success} 次，已签到 {already} 次，失败 {failed} 次", { date: day.date, total: day.total, success: day.success, already: day.already, failed: day.failed })}
              onMouseEnter={() => setActive(index)}
              onMouseLeave={() => setActive((current) => (current === index ? null : current))}
              onFocus={() => setActive(index)}
              onBlur={() => setActive((current) => (current === index ? null : current))}
            >
              <rect className="chart-hit" x={PAD.left + band * index} y={PAD.top - 8} width={band} height={PLOT_H + 12} />
              {day.total > 0 ? (
                <>
                  <clipPath id={clipId}>
                    <path d={roundedTop(x, top, barW, totalH, 4)} />
                  </clipPath>
                  {segments.map((segment) => {
                    if (segment.h <= 0) return null
                    const y = cursor - segment.h
                    cursor -= segment.h
                    return (
                      <rect
                        key={segment.key}
                        className={"chart-bar " + segment.cls}
                        x={x}
                        y={y}
                        width={barW}
                        height={Math.max(0, segment.h - (segment === segments[2] ? 0 : 2))}
                        clipPath={`url(#${clipId})`}
                        style={{ fill: `url(#${clipBase}-grad-${segment.key})` }}
                      />
                    )
                  })}
                  <text className="chart-value" x={cx} y={top - 7} textAnchor="middle">{day.total}</text>
                </>
              ) : (
                <circle className="chart-empty-dot" cx={cx} cy={PAD.top + PLOT_H - 2} r={2} />
              )}
              <text className={"chart-axis-label" + (index === daily.length - 1 ? " is-today" : "")} x={cx} y={H - 8} textAnchor="middle">{shortDate(day.date)}</text>
            </g>
          )
        })}
        {avgTotal > 0 ? (
          <g>
            <line
              className="chart-average"
              x1={PAD.left}
              x2={W - PAD.right}
              y1={PAD.top + PLOT_H - (avgTotal / max) * PLOT_H}
              y2={PAD.top + PLOT_H - (avgTotal / max) * PLOT_H}
            />
            <text
              className="chart-average-label"
              x={PAD.left + 4}
              y={PAD.top + PLOT_H - (avgTotal / max) * PLOT_H - 6}
              textAnchor="start"
            >
              {t("日均 {count}", { count: avgTotal.toFixed(1) })}
            </text>
          </g>
        ) : null}
        <line className="chart-baseline" x1={PAD.left} x2={W - PAD.right} y1={PAD.top + PLOT_H} y2={PAD.top + PLOT_H} />
      </svg>

      {active !== null && daily[active] ? (
        <div
          className="chart-tip"
          style={{ left: `${Math.min(93, Math.max(7, ((PAD.left + band * active + band / 2) / W) * 100))}%` }}
          role="status"
        >
          <span className="chart-tip-date">{daily[active]!.date}</span>
          <span className="chart-tip-total">{daily[active]!.total} {t("次运行")}</span>
          <span className="chart-tip-row"><i className="chart-swatch chart-swatch--success" />{t("成功")}<b>{daily[active]!.success}</b></span>
          <span className="chart-tip-row"><i className="chart-swatch chart-swatch--already" />{t("已签到")}<b>{daily[active]!.already}</b></span>
          <span className="chart-tip-row"><i className="chart-swatch chart-swatch--failed" />{t("失败")}<b>{daily[active]!.failed}</b></span>
        </div>
      ) : null}
    </div>
  )
}
