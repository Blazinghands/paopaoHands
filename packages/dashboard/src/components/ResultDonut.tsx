import { t } from "../i18n"

type Props = {
  success: number
  already: number
  failed: number
  completion: number
}

const SIZE = 168
const CENTER = SIZE / 2
const RADIUS = 58
const STROKE = 17
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

/** 结果分布环形图，中心显示完成率。 */
export function ResultDonut({ success, already, failed, completion }: Props) {
  const total = success + already + failed
  const segments = [
    { key: "success", value: success, color: "var(--success)" },
    { key: "already", value: already, color: "var(--accent-2)" },
    { key: "failed", value: failed, color: "var(--danger)" }
  ]
  let offset = 0
  const activeSegments = segments.filter((segment) => segment.value > 0).length

  return (
    <div className="result-donut" role="img" aria-label={t("完成率 {percent}%", { percent: completion })}>
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true">
        <circle className="result-donut-track" cx={CENTER} cy={CENTER} r={RADIUS} strokeWidth={STROKE} />
        {total > 0
          ? segments.map((segment) => {
              if (segment.value <= 0) return null
              const length = (segment.value / total) * CIRCUMFERENCE
              const dash = Math.max(0, length - (activeSegments > 1 ? 4 : 0))
              const rotation = -90 + (offset / CIRCUMFERENCE) * 360
              offset += length
              return (
                <circle
                  key={segment.key}
                  className="result-donut-seg"
                  cx={CENTER}
                  cy={CENTER}
                  r={RADIUS}
                  strokeWidth={STROKE}
                  stroke={segment.color}
                  strokeDasharray={`${dash} ${CIRCUMFERENCE}`}
                  transform={`rotate(${rotation} ${CENTER} ${CENTER})`}
                />
              )
            })
          : null}
      </svg>
      <div className="result-donut-center">
        <strong>{completion}<span className="unit">%</span></strong>
        <span>{t("完成率")}</span>
      </div>
    </div>
  )
}
