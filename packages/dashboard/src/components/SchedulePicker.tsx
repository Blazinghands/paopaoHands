import { useEffect, useMemo, useState } from "react"
import { api } from "../api"
import { Field } from "./Fields"
import type { CronPreview } from "../types"
import { describeCron, formatTime, previewTimes, WEEKDAY_NAMES } from "../utils"

type Kind = "daily" | "weekly" | "monthly" | "hours" | "minutes" | "custom"

interface Parsed {
  kind: Kind
  minute: number
  hour: number
  weekday: number
  monthday: number
  interval: number
}

const HOURS = Array.from({ length: 24 }, (_, index) => index)
const HOUR_STEPS = [1, 2, 3, 4, 6, 8, 12]
const MINUTE_STEPS = [5, 10, 15, 20, 30]
const COMMON_ZONES = [
  "Asia/Shanghai",
  "Asia/Tokyo",
  "Asia/Singapore",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Los_Angeles",
  "UTC"
]

const KIND_LABEL: Record<Kind, string> = {
  daily: "每天",
  weekly: "每周",
  monthly: "每月",
  hours: "按小时",
  minutes: "按分钟",
  custom: "自定义"
}

function two(value: number): string {
  return String(value).padStart(2, "0")
}

function parse(cron: string): Parsed {
  const value = cron.trim()
  let match = /^(\d{1,2}) (\d{1,2}) \* \* \*$/.exec(value)
  if (match) return { kind: "daily", minute: Number(match[1]), hour: Number(match[2]), weekday: 1, monthday: 1, interval: 6 }
  match = /^(\d{1,2}) (\d{1,2}) \* \* (\d)$/.exec(value)
  if (match) return { kind: "weekly", minute: Number(match[1]), hour: Number(match[2]), weekday: Number(match[3]), monthday: 1, interval: 6 }
  match = /^(\d{1,2}) (\d{1,2}) (\d{1,2}) \* \*$/.exec(value)
  if (match) return { kind: "monthly", minute: Number(match[1]), hour: Number(match[2]), weekday: 1, monthday: Number(match[3]), interval: 6 }
  match = /^0 \*\/(\d{1,2}) \* \* \*$/.exec(value)
  if (match) return { kind: "hours", minute: 0, hour: 9, weekday: 1, monthday: 1, interval: Number(match[1]) }
  match = /^\*\/(\d{1,2}) \* \* \* \*$/.exec(value)
  if (match) return { kind: "minutes", minute: 0, hour: 9, weekday: 1, monthday: 1, interval: Number(match[1]) }
  return { kind: "custom", minute: 0, hour: 9, weekday: 1, monthday: 1, interval: 6 }
}

function build(kind: Kind, minute: number, hour: number, weekday: number, monthday: number, interval: number): string {
  switch (kind) {
    case "daily": return `${minute} ${hour} * * *`
    case "weekly": return `${minute} ${hour} * * ${weekday}`
    case "monthly": return `${minute} ${hour} ${monthday} * *`
    case "hours": return `0 */${interval} * * *`
    case "minutes": return `*/${interval} * * * *`
    default: return ""
  }
}

function defaultTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai"
  } catch {
    return "Asia/Shanghai"
  }
}

export function SchedulePicker({
  cron,
  timezone,
  onChange,
  onTimezoneChange,
  invalid
}: {
  cron: string
  timezone: string
  onChange: (cron: string) => void
  onTimezoneChange: (timezone: string) => void
  invalid?: boolean
}) {
  const parsed = useMemo(() => parse(cron), [cron])
  const [customMode, setCustomMode] = useState(parsed.kind === "custom")
  const [customText, setCustomText] = useState(parsed.kind === "custom" ? cron : "")
  const [preview, setPreview] = useState<CronPreview | null>(null)
  const [previewError, setPreviewError] = useState("")
  const [advancedOpen, setAdvancedOpen] = useState(parsed.kind === "custom")
  const activeKind: Kind = customMode ? "custom" : parsed.kind

  useEffect(() => {
    if (customMode) setCustomText(cron)
  }, [cron, customMode])

  useEffect(() => {
    const value = cron.trim()
    if (!value) { setPreview(null); setPreviewError("请选择运行时间"); return }
    let active = true
    const timer = window.setTimeout(() => {
      api.previewCron(value, timezone || defaultTimezone(), 3)
        .then((result) => { if (active) { setPreview(result); setPreviewError("") } })
        .catch((cause: unknown) => {
          if (active) { setPreview(null); setPreviewError(cause instanceof Error ? cause.message : "时间设置无效") }
        })
    }, 250)
    return () => { active = false; window.clearTimeout(timer) }
  }, [cron, timezone])

  const update = (patch: Partial<Parsed>) => {
    setCustomMode(false)
    const next = { ...parsed, ...patch }
    onChange(build(next.kind, next.minute, next.hour, next.weekday, next.monthday, next.interval))
  }

  const pickKind = (next: Kind) => {
    if (next === "custom") {
      setCustomMode(true)
      setAdvancedOpen(true)
      if (!customText.trim()) setCustomText(cron)
      return
    }
    setCustomMode(false)
    setAdvancedOpen(false)
    const patch: Partial<Parsed> = { kind: next }
    if (next === "hours" && ![1, 2, 3, 4, 6, 8, 12].includes(parsed.interval)) patch.interval = 6
    if (next === "minutes" && ![5, 10, 15, 20, 30].includes(parsed.interval)) patch.interval = 15
    update(patch)
  }

  const zone = timezone || defaultTimezone()
  const zones = COMMON_ZONES.includes(zone) ? COMMON_ZONES : [zone, ...COMMON_ZONES]
  const times = previewTimes(preview)

  const minuteOptions = Array.from(new Set([...MINUTE_STEPS, parsed.minute])).sort((a, b) => a - b)

  return (
    <div className={"schedule-picker" + (invalid ? " is-invalid" : "")}>
      <div className="segmented segmented--wrap" role="tablist" aria-label="运行频率">
        {(Object.keys(KIND_LABEL) as Kind[]).map((option) => (
          <button
            key={option}
            type="button"
            role="tab"
            className={"segmented-item" + (activeKind === option ? " is-active" : "")}
            aria-selected={activeKind === option}
            onClick={() => pickKind(option)}
          >
            {KIND_LABEL[option]}
          </button>
        ))}
      </div>

      {activeKind === "daily" ? (
        <div className="schedule-row">
          <span className="schedule-fixed">每天</span>
          <TimeSelects hour={parsed.hour} minute={parsed.minute} minuteOptions={minuteOptions} onChange={update} />
        </div>
      ) : null}

      {activeKind === "weekly" ? (
        <div className="schedule-stack">
          <div className="weekday-row" role="group" aria-label="星期几">
            {WEEKDAY_NAMES.map((name, index) => (
              <button
                key={name}
                type="button"
                className={"weekday" + (parsed.weekday === index ? " is-active" : "")}
                aria-pressed={parsed.weekday === index}
                onClick={() => update({ weekday: index })}
              >
                周{name}
              </button>
            ))}
          </div>
          <div className="schedule-row">
            <span className="schedule-fixed">在</span>
            <TimeSelects hour={parsed.hour} minute={parsed.minute} minuteOptions={minuteOptions} onChange={update} />
          </div>
        </div>
      ) : null}

      {activeKind === "monthly" ? (
        <div className="schedule-row">
          <span className="schedule-fixed">每月</span>
          <select className="select select--inline" aria-label="每月几号" value={parsed.monthday} onChange={(event) => update({ monthday: Number(event.target.value) })}>
            {Array.from({ length: 28 }, (_, index) => index + 1).map((day) => (
              <option key={day} value={day}>{day} 日</option>
            ))}
          </select>
          <span className="schedule-fixed">的</span>
          <TimeSelects hour={parsed.hour} minute={parsed.minute} minuteOptions={minuteOptions} onChange={update} />
        </div>
      ) : null}

      {activeKind === "hours" ? (
        <div className="schedule-row">
          <span className="schedule-fixed">每</span>
          <select className="select select--inline" aria-label="每隔几小时" value={parsed.interval} onChange={(event) => update({ interval: Number(event.target.value) })}>
            {HOUR_STEPS.map((step) => <option key={step} value={step}>{step} 小时</option>)}
          </select>
          <span className="schedule-hint">从 0 点开始计算</span>
        </div>
      ) : null}

      {activeKind === "minutes" ? (
        <div className="schedule-row">
          <span className="schedule-fixed">每</span>
          <select className="select select--inline" aria-label="每隔几分钟" value={parsed.interval} onChange={(event) => update({ interval: Number(event.target.value) })}>
            {MINUTE_STEPS.map((step) => <option key={step} value={step}>{step} 分钟</option>)}
          </select>
          <span className="schedule-hint">适合需要频繁检查的任务</span>
        </div>
      ) : null}

      {advancedOpen || activeKind === "custom" ? (
        <Field label="自定义时间（高级）" help="按「分 时 日 月 周」填写，不确定时请用上面的选项。">
          <input
            className="input mono"
            value={customText}
            placeholder="0 9 * * *"
            onChange={(event) => {
              setCustomText(event.target.value)
              onChange(event.target.value)
            }}
          />
        </Field>
      ) : null}

      <div className="schedule-summary">
        <div className="schedule-summary-head">
          <span className="schedule-summary-title">{describeCron(cron)}</span>
        </div>
        {times.length > 0 ? (
          <ul className="schedule-next">
            {times.map((time) => (
              <li key={time}>{formatTime(time)}</li>
            ))}
          </ul>
        ) : (
          <p className={"schedule-error" + (previewError ? "" : " is-muted")}>{previewError || "设置后显示接下来 3 次运行时间"}</p>
        )}
      </div>

      <div className="schedule-zone">
        <label className="schedule-zone-label" htmlFor="schedule-timezone">时区</label>
        <select id="schedule-timezone" className="select select--inline" value={zone} onChange={(event) => onTimezoneChange(event.target.value)}>
          {zones.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
        <span className="schedule-hint">按这个时区计算运行时间</span>
      </div>
    </div>
  )
}

function TimeSelects({
  hour,
  minute,
  minuteOptions,
  onChange
}: {
  hour: number
  minute: number
  minuteOptions: number[]
  onChange: (patch: Partial<Parsed>) => void
}) {
  return (
    <div className="time-selects">
      <select className="select select--time" aria-label="小时" value={hour} onChange={(event) => onChange({ hour: Number(event.target.value) })}>
        {HOURS.map((value) => <option key={value} value={value}>{two(value)}</option>)}
      </select>
      <span className="time-colon">:</span>
      <select className="select select--time" aria-label="分钟" value={minute} onChange={(event) => onChange({ minute: Number(event.target.value) })}>
        {minuteOptions.map((value) => <option key={value} value={value}>{two(value)}</option>)}
      </select>
    </div>
  )
}
