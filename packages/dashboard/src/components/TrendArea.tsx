import { t } from "../i18n"
import { useId, useState } from "react"
import type { DailyStat } from "../types"

const W = 760
const H = 244
const PAD = { left: 36, right: 26, top: 26, bottom: 32 }
const BAND = W - PAD.left - PAD.right
const PLOT_H = H - PAD.top - PAD.bottom

const LAYERS = [
  { key: "failed", color: "var(--danger)", bottom: (day: DailyStat) => day.success + day.already, top: (day: DailyStat) => day.total },
  { key: "already", color: "var(--warning)", bottom: (day: DailyStat) => day.success, top: (day: DailyStat) => day.success + day.already },
  { key: "success", color: "var(--success)", bottom: () => 0, top: (day: DailyStat) => day.success }
] as const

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

type Point = { x: number; y: number }

/** 单调三次曲线，避免面积图在相邻数值间过冲。 */
function curvePath(points: Point[]): string {
  const count = points.length
  if (count === 0) return ""
  if (count === 1) return `M ${points[0]!.x} ${points[0]!.y}`
  const dx: number[] = []
  const slopes: number[] = []
  for (let index = 0; index < count - 1; index += 1) {
    dx[index] = points[index + 1]!.x - points[index]!.x
    slopes[index] = (points[index + 1]!.y - points[index]!.y) / dx[index]!
  }
  const tangents: number[] = new Array(count)
  tangents[0] = slopes[0]!
  tangents[count - 1] = slopes[count - 2]!
  for (let index = 1; index < count - 1; index += 1) {
    const previous = slopes[index - 1]!
    const next = slopes[index]!
    if (previous * next <= 0) {
      tangents[index] = 0
    } else {
      const w1 = 2 * dx[index]! + dx[index - 1]!
      const w2 = dx[index]! + 2 * dx[index - 1]!
      tangents[index] = (w1 + w2) / (w1 / previous + w2 / next)
    }
  }
  let path = `M ${points[0]!.x} ${points[0]!.y}`
  for (let index = 0; index < count - 1; index += 1) {
    const from = points[index]!
    const to = points[index + 1]!
    const step = dx[index]!
    const c1x = from.x + step / 3
    const c1y = from.y + tangents[index]! * step / 3
    const c2x = to.x - step / 3
    const c2y = to.y - tangents[index + 1]! * step / 3
    path += ` C ${c1x} ${c1y} ${c2x} ${c2y} ${to.x} ${to.y}`
  }
  return path
}

function areaPath(top: Point[], bottom: Point[]): string {
  const reversed = [...bottom].reverse()
  const bottomPath = curvePath(reversed).replace(/^M [^ ]+ [^ ]+ /, "")
  return curvePath(top) + " L " + reversed[0]!.x + " " + reversed[0]!.y + " " + bottomPath + " Z"
}

/** 近 7 天堆叠面积图，带日均线、今日高亮、悬浮提示与键盘焦点。 */
export function TrendArea({ daily }: { daily: DailyStat[] }) {
  const uid = useId().replace(/:/g, "")
  const [active, setActive] = useState<number | null>(null)
  const totalMax = daily.reduce((highest, day) => Math.max(highest, day.total), 0)
  const max = niceMax(totalMax)
  const avg = daily.length > 0 ? daily.reduce((sum, day) => sum + day.total, 0) / daily.length : 0
  const step = daily.length > 1 ? BAND / (daily.length - 1) : BAND
  const pointX = (index: number) => PAD.left + (daily.length > 1 ? step * index : BAND / 2)
  const yOf = (value: number) => PAD.top + PLOT_H - (value / max) * PLOT_H
  const ticks = [0, Math.round(max / 2), max]
  const avgY = yOf(avg)
  const lastIndex = daily.length - 1

  return (
    <div className="trend-chart">
      <svg
        className="trend-svg"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={t("近 7 天运行趋势")}
      >
        <defs>
          {LAYERS.map((layer) => (
            <linearGradient key={layer.key} id={`${uid}-fill-${layer.key}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={layer.color} stopOpacity="0.46" />
              <stop offset="100%" stopColor={layer.color} stopOpacity="0.04" />
            </linearGradient>
          ))}
        </defs>

        {ticks.map((tick) => {
          const y = yOf(tick)
          return (
            <g key={tick}>
              <line className="chart-grid" x1={PAD.left} x2={W - PAD.right} y1={y} y2={y} />
              <text className="chart-axis-label chart-axis-label--y" x={PAD.left - 12} y={y + 4} textAnchor="end">{tick}</text>
            </g>
          )
        })}

        {daily.length > 0 ? (
          <rect
            className="chart-today-band"
            x={pointX(lastIndex) - step / 2}
            y={PAD.top - 10}
            width={Math.max(step, 30)}
            height={PLOT_H + 14}
            rx={10}
          />
        ) : null}

        {daily.length > 0
          ? LAYERS.map((layer) => {
              const top = daily.map((day, index) => ({ x: pointX(index), y: yOf(layer.top(day)) }))
              const bottom = daily.map((day, index) => ({ x: pointX(index), y: yOf(layer.bottom(day)) }))
              return (
                <g key={layer.key}>
                  <path className="trend-area" d={areaPath(top, bottom)} style={{ fill: `url(#${uid}-fill-${layer.key})` }} />
                  <path className="trend-line" d={curvePath(top)} style={{ stroke: layer.color }} />
                </g>
              )
            })
          : null}

        {daily.map((day, index) => (
          <g
            key={day.date}
            className={"trend-col" + (active === index ? " is-active" : "")}
            style={{ animationDelay: `${index * 36}ms` }}
            tabIndex={0}
            role="group"
            aria-label={t("{date}：运行 {total} 次，成功 {success} 次，已签到 {already} 次，失败 {failed} 次", { date: day.date, total: day.total, success: day.success, already: day.already, failed: day.failed })}
            onMouseEnter={() => setActive(index)}
            onMouseLeave={() => setActive((current) => (current === index ? null : current))}
            onFocus={() => setActive(index)}
            onBlur={() => setActive((current) => (current === index ? null : current))}
          >
            <rect
              className="chart-hit"
              x={pointX(index) - Math.max(step, 30) / 2}
              y={PAD.top - 8}
              width={Math.max(step, 30)}
              height={PLOT_H + 12}
            />
            {day.total > 0 ? (
              <circle className="trend-dot" cx={pointX(index)} cy={yOf(day.total)} r={active === index ? 4.5 : 3.5} />
            ) : null}
            <text className={"chart-axis-label" + (index === lastIndex ? " is-today" : "")} x={pointX(index)} y={H - 8} textAnchor="middle">{shortDate(day.date)}</text>
          </g>
        ))}

        {avg > 0 ? (
          <g>
            <line className="chart-average" x1={PAD.left} x2={W - PAD.right} y1={avgY} y2={avgY} />
            <text className="chart-average-label" x={PAD.left + 4} y={avgY - 6} textAnchor="start">{t("日均 {count}", { count: avg.toFixed(1) })}</text>
          </g>
        ) : null}
        <line className="chart-baseline" x1={PAD.left} x2={W - PAD.right} y1={PAD.top + PLOT_H} y2={PAD.top + PLOT_H} />
      </svg>

      {active !== null && daily[active] ? (
        <div
          className="chart-tip"
          style={{ left: `${Math.min(93, Math.max(7, (pointX(active) / W) * 100))}%` }}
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
