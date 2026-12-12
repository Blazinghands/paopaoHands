import { t, uiLocale } from "../i18n"
import { useEffect, useMemo, useState } from "react"
import { api } from "../api"
import { Field } from "./Fields"
import type { CronPreview, ScheduleType } from "../types"
import { describeCron, formatTime, previewTimes, weekdayShort } from "../utils"
import { Wheel } from "./Wheel"

type Kind = "once" | "daily" | "weekly" | "monthly" | "hours" | "minutes" | "custom"

interface Parsed {
  kind: Kind
  minute: number
  hour: number
  weekday: number
  monthday: number
  interval: number
}

const HOURS = Array.from({ length: 24 }, (_, index) => index)
const MINUTE_STEPS = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55]
const HOUR_INTERVALS = Array.from({ length: 23 }, (_, index) => index + 1)
const MINUTE_INTERVALS = Array.from({ length: 59 }, (_, index) => index + 1)
const MONTH_DAYS = Array.from({ length: 28 }, (_, index) => index + 1)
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

function kindLabel(kind: Kind): string {
  switch (kind) {
    case "once": return t("一次")
    case "daily": return t("每天")
    case "weekly": return t("每周")
    case "monthly": return t("每月")
    case "hours": return t("按小时")
    case "minutes": return t("按分钟")
    default: return t("自定义")
  }
}

const KIND_ORDER: Kind[] = ["once", "daily", "weekly", "monthly", "hours", "minutes", "custom"]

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
    case "once": return ""
    default: return ""
  }
}

export function defaultTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai"
  } catch {
    return "Asia/Shanghai"
  }
}

function zoneParts(iso: string, timeZone: string): { date: string; hour: number; minute: number } {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    const now = new Date()
    return { date: `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`, hour: now.getHours(), minute: 0 }
  }
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).formatToParts(date)
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? ""
  return {
    date: `${pick("year")}-${pick("month")}-${pick("day")}`,
    hour: Number(pick("hour")) % 24,
    minute: Number(pick("minute"))
  }
}

function zoneOffsetMs(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  }).formatToParts(date)
  const pick = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0)
  const hour = pick("hour") % 24
  const asUtc = Date.UTC(pick("year"), pick("month") - 1, pick("day"), hour, pick("minute"), pick("second"))
  return asUtc - date.getTime()
}

/** 把某个时区里的墙上时间转换成绝对时间 ISO。 */
function zonedToIso(dateText: string, hour: number, minute: number, timeZone: string): string {
  const [year, month, day] = dateText.split("-").map(Number)
  if (!year || !month || !day) return new Date().toISOString()
  const wall = Date.UTC(year, month - 1, day, hour, minute)
  let instant = wall
  for (let index = 0; index < 2; index += 1) {
    instant = wall - zoneOffsetMs(new Date(instant), timeZone)
  }
  return new Date(instant).toISOString()
}

function defaultRunAt(timeZone: string): string {
  const next = new Date(Date.now() + 60 * 60 * 1000)
  next.setSeconds(0, 0)
  const parts = zoneParts(next.toISOString(), timeZone)
  const rounded = Math.ceil(parts.minute / 5) * 5
  if (rounded >= 60) {
    const nextHour = new Date(Date.parse(zonedToIso(parts.date, parts.hour, 0, timeZone)) + 3_600_000)
    const shifted = zoneParts(nextHour.toISOString(), timeZone)
    return zonedToIso(shifted.date, shifted.hour, 0, timeZone)
  }
  return zonedToIso(parts.date, parts.hour, rounded, timeZone)
}

export function SchedulePicker({
  cron,
  timezone,
  scheduleType = "cron",
  runAt = null,
  onChange,
  onTimezoneChange,
  onScheduleTypeChange,
  onRunAtChange,
  invalid
}: {
  cron: string
  timezone: string
  scheduleType?: ScheduleType
  runAt?: string | null
  onChange: (cron: string) => void
  onTimezoneChange: (timezone: string) => void
  onScheduleTypeChange?: (type: ScheduleType) => void
  onRunAtChange?: (runAt: string | null) => void
  invalid?: boolean
}) {
  const parsed = useMemo(() => parse(cron), [cron])
  const [customMode, setCustomMode] = useState(parsed.kind === "custom")
  const [customText, setCustomText] = useState(parsed.kind === "custom" ? cron : "")
  const [preview, setPreview] = useState<CronPreview | null>(null)
  const [previewError, setPreviewError] = useState("")
  const [advancedOpen, setAdvancedOpen] = useState(parsed.kind === "custom")
  const activeKind: Kind = scheduleType === "once" ? "once" : customMode ? "custom" : parsed.kind
  const zone = timezone || defaultTimezone()
  const once = activeKind === "once"
  const onceAt = runAt ?? defaultRunAt(zone)
  const onceParts = zoneParts(onceAt, zone)

  useEffect(() => {
    if (customMode) setCustomText(cron)
  }, [cron, customMode])

  useEffect(() => {
    if (scheduleType === "once") {
      setPreview(null)
      setPreviewError("")
      return
    }
    const value = cron.trim()
    if (!value) { setPreview(null); setPreviewError(t("请选择运行时间")); return }
    let active = true
    const timer = window.setTimeout(() => {
      api.previewCron(value, zone, 3)
        .then((result) => { if (active) { setPreview(result); setPreviewError("") } })
        .catch((cause: unknown) => {
          if (active) { setPreview(null); setPreviewError(cause instanceof Error ? cause.message : t("时间设置无效")) }
        })
    }, 250)
    return () => { active = false; window.clearTimeout(timer) }
  }, [cron, zone, scheduleType])

  const update = (patch: Partial<Parsed>) => {
    setCustomMode(false)
    onScheduleTypeChange?.("cron")
    const next = { ...parsed, ...patch }
    onChange(build(next.kind, next.minute, next.hour, next.weekday, next.monthday, next.interval))
  }

  const pickKind = (next: Kind) => {
    if (next === "once") {
      onScheduleTypeChange?.("once")
      if (!runAt) onRunAtChange?.(defaultRunAt(zone))
      setAdvancedOpen(false)
      setCustomMode(false)
      return
    }
    if (next === "custom") {
      setCustomMode(true)
      setAdvancedOpen(true)
      onScheduleTypeChange?.("cron")
      if (!customText.trim()) setCustomText(cron)
      return
    }
    setCustomMode(false)
    setAdvancedOpen(false)
    onScheduleTypeChange?.("cron")
    const patch: Partial<Parsed> = { kind: next }
    if (next === "hours" && (parsed.interval < 1 || parsed.interval > 23)) patch.interval = 6
    if (next === "minutes" && (parsed.interval < 1 || parsed.interval > 59)) patch.interval = 15
    const merged = { ...parsed, ...patch }
    onChange(build(merged.kind, merged.minute, merged.hour, merged.weekday, merged.monthday, merged.interval))
  }

  const updateOnce = (patch: { date?: string; hour?: number; minute?: number }) => {
    const nextDate = patch.date ?? onceParts.date
    const nextHour = patch.hour ?? onceParts.hour
    const nextMinute = patch.minute ?? onceParts.minute
    onRunAtChange?.(zonedToIso(nextDate, nextHour, nextMinute, zone))
  }

  const zones = COMMON_ZONES.includes(zone) ? COMMON_ZONES : [zone, ...COMMON_ZONES]
  const times = once
    ? [new Date(onceAt).toISOString()]
    : previewTimes(preview)
  const minuteOptions = Array.from(new Set([...MINUTE_STEPS, parsed.minute, onceParts.minute])).sort((a, b) => a - b)

  return (
    <div className={"schedule-picker" + (invalid ? " is-invalid" : "")}>
      <div className="segmented segmented--wrap" role="tablist" aria-label={t("运行频率")}>
        {KIND_ORDER.map((option) => (
          <button
            key={option}
            type="button"
            role="tab"
            className={"segmented-item" + (activeKind === option ? " is-active" : "")}
            aria-selected={activeKind === option}
            onClick={() => pickKind(option)}
          >
            {kindLabel(option)}
          </button>
        ))}
      </div>

      <div className="schedule-stage">
        {activeKind === "daily" ? (
          <div className="schedule-line">
            <span className="schedule-fixed">{t("每天")}</span>
            <TimeWheels hour={parsed.hour} minute={parsed.minute} minuteOptions={minuteOptions} onChange={update} />
          </div>
        ) : null}

        {activeKind === "weekly" ? (
          <div className="schedule-line">
            <span className="schedule-fixed">{t("每周")}</span>
            <Wheel
              label={t("星期几")}
              value={parsed.weekday}
              onChange={(value) => update({ weekday: Number(value) })}
              options={Array.from({ length: 7 }, (_, index) => ({ value: index, label: weekdayShort(index) }))}
            />
            <TimeWheels hour={parsed.hour} minute={parsed.minute} minuteOptions={minuteOptions} onChange={update} />
          </div>
        ) : null}

        {activeKind === "monthly" ? (
          <div className="schedule-line">
            <span className="schedule-fixed">{t("每月")}</span>
            <Wheel
              label={t("每月几号")}
              value={parsed.monthday}
              onChange={(value) => update({ monthday: Number(value) })}
              options={MONTH_DAYS.map((day) => ({ value: day, label: t("{day} 日", { day }) }))}
            />
            <TimeWheels hour={parsed.hour} minute={parsed.minute} minuteOptions={minuteOptions} onChange={update} />
          </div>
        ) : null}

        {activeKind === "hours" ? (
          <div className="schedule-line">
            <span className="schedule-fixed">{t("每")}</span>
            <Wheel
              label={t("间隔小时数")}
              value={parsed.interval}
              onChange={(value) => update({ interval: Number(value) })}
              options={HOUR_INTERVALS.map((step) => ({ value: step, label: String(step) }))}
            />
            <span className="schedule-unit">{t("小时")}</span>
          </div>
        ) : null}

        {activeKind === "minutes" ? (
          <div className="schedule-line">
            <span className="schedule-fixed">{t("每")}</span>
            <Wheel
              label={t("间隔分钟数")}
              value={parsed.interval}
              onChange={(value) => update({ interval: Number(value) })}
              options={MINUTE_INTERVALS.map((step) => ({ value: step, label: String(step) }))}
            />
            <span className="schedule-unit">{t("分钟")}</span>
          </div>
        ) : null}

        {activeKind === "once" ? (
          <div className="schedule-once">
            <label className="schedule-date">
              <span>{t("执行日期")}</span>
              <input
                className="input"
                type="date"
                value={onceParts.date}
                min={zoneParts(new Date().toISOString(), zone).date}
                onChange={(event) => updateOnce({ date: event.target.value })}
              />
            </label>
            <TimeWheels
              hour={onceParts.hour}
              minute={onceParts.minute}
              minuteOptions={minuteOptions}
              onChange={(patch) => updateOnce(patch)}
            />
            <p className="schedule-hint">{t("只运行一次，执行完成后自动停用。")}</p>
          </div>
        ) : null}
      </div>

      {advancedOpen || activeKind === "custom" ? (
        <Field label={t("自定义时间（高级）")} help={t("按「分 时 日 月 周」填写，不确定时请用上面的选项。")}>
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
          <span className="schedule-summary-title">
            {once ? t("只运行一次") : describeCron(cron)}
          </span>
        </div>
        {times.length > 0 ? (
          <ul className="schedule-next">
            {times.map((time) => (
              <li key={time}>{once ? formatOnce(time, zone) : formatTime(time)}</li>
            ))}
          </ul>
        ) : (
          <p className={"schedule-error" + (previewError ? "" : " is-muted")}>{previewError || t("设置后显示接下来 3 次运行时间")}</p>
        )}
      </div>

      <div className="schedule-zone">
        <label className="schedule-zone-label" htmlFor="schedule-timezone">{t("时区")}</label>
        <select id="schedule-timezone" className="select select--inline" value={zone} onChange={(event) => onTimezoneChange(event.target.value)}>
          {zones.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
        <span className="schedule-hint">{t("按这个时区计算运行时间")}</span>
      </div>
    </div>
  )
}

function formatOnce(iso: string, timeZone: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return t("时间无效")
  return new Intl.DateTimeFormat(uiLocale(), {
    timeZone,
    month: "long",
    day: "numeric",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).format(date)
}

function TimeWheels({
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
    <div className="time-wheels">
      <div className="time-wheel-group">
        <Wheel
          label={t("小时")}
          value={hour}
          options={HOURS.map((value) => ({ value, label: two(value) }))}
          onChange={(value) => onChange({ hour: Number(value) })}
        />
        <span className="time-colon">:</span>
        <Wheel
          label={t("分钟")}
          value={minute}
          options={minuteOptions.map((value) => ({ value, label: two(value) }))}
          onChange={(value) => onChange({ minute: Number(value) })}
        />
      </div>
    </div>
  )
}
