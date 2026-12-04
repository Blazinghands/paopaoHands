import type { CronPreview, FieldDescriptor, ParamsSchemaLike, ScriptDescriptor } from "./types"

function pad(value: number): string {
  return String(value).padStart(2, "0")
}

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return "—"
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return "—"
  return (
    date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate()) +
    " " + pad(date.getHours()) + ":" + pad(date.getMinutes())
  )
}

/** 次要位置的紧凑时间：今天只显示 HH:mm，跨天显示 MM-DD HH:mm。 */
export function formatShortTime(iso: string | null | undefined): string {
  const full = formatTime(iso)
  if (full === "—") return full
  return isToday(iso) ? full.slice(11) : full.slice(5)
}

/**
 * 把签到额度原始数值换算成 “$X”（500000 额度 = $1）。
 * 只用于展示 atyou 的结果，不影响其它任务的文案。
 */
function quotaAmount(raw: string): string | null {
  const amount = Number(raw)
  if (!Number.isFinite(amount) || amount <= 0) return null
  const dollars = amount / 500000
  const text = Number.isInteger(dollars)
    ? String(dollars)
    : dollars.toFixed(2).replace(/0+$/, "").replace(/\.$/, "")
  return "$" + text
}

/** 把结果消息改写成普通人能读懂的话，例如“获得 $5 额度”。 */
export function plainResult(text: string | null | undefined): string {
  const source = String(text ?? "").trim()
  if (!source) return "—"
  const label = (matched: string, raw: string) => {
    const amount = quotaAmount(raw)
    return amount ? "获得 " + amount + " 额度" : matched
  }
  let out = source.replace(/quota_awarded\s*=\s*(\d+(?:\.\d+)?)/gi, label)
  out = out.replace(/获得额度\s*(\d+(?:\.\d+)?)/g, label)
  out = out.replace(/获得\s*(\d{6,}(?:\.\d+)?)\s*额度/g, label)
  out = out.replace(/(?<![$])\b(\d{6,}(?:\.\d+)?)\s*额度/g, label)
  return out
}

/** 结果卡片里的目标值 / 实际值：把 “$5（2500000 额度）” 收成 “$5 额度”。 */
export function plainGoalValue(text: string | null | undefined): string {
  const source = String(text ?? "").trim()
  if (!source) return "—"
  const wrapped = /^\$?(\d+(?:\.\d+)?)\s*[（(]\s*(\d{6,}(?:\.\d+)?)\s*额度\s*[）)]$/.exec(source)
  if (wrapped) return "$" + wrapped[1]!.replace(/\.0+$/, "") + " 额度"
  const only = /^(?:quota_awarded\s*=\s*)?(\d{6,}(?:\.\d+)?)$/.exec(source)
  if (only) return "获得 " + (quotaAmount(only[1]!) ?? only[1]!) + " 额度"
  return plainResult(source)
}

/** 从原始日志里挑出最像结果证据的几行。 */
export function evidenceLines(logs: string | null | undefined, keyword: string | null | undefined, limit = 3): string[] {
  const text = String(logs ?? "")
  if (!text.trim()) return []
  const needle = String(keyword ?? "").trim().toLowerCase()
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean)
  // 网页正文会被脚本整段回显到日志里，过滤掉超长行和脚本标题，避免详情被刷屏。
  const clean = lines.filter((line) => line.length <= 400 && !/^脚本 .*模式$/.test(line))
  const pool = clean.length > 0 ? clean : lines
  const relevant = pool.filter((line) => {
    const lower = line.toLowerCase()
    return (needle.length > 0 && lower.includes(needle)) ||
      /成功|完成|签到|额度|获得|达成|失败|已签|quota|award|goal/.test(lower)
  })
  return (relevant.length > 0 ? relevant : pool).slice(-limit).map((line) => {
    const value = plainResult(line)
    return value.length > 160 ? value.slice(0, 160) + "…" : value
  })
}

export function durationValue(ms: number): string {
  return ms < 1000 ? String(ms) : (ms / 1000).toFixed(1)
}

export function durationUnit(ms: number): string {
  return ms < 1000 ? "ms" : "s"
}

export function asString(value: unknown): string {
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  return ""
}

export function isToday(iso: string | null | undefined): boolean {
  if (!iso) return false
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return false
  const now = new Date()
  return (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  )
}

function mapSchemaType(type: string | undefined, format: string | undefined, hasOptions: boolean): FieldDescriptor["type"] {
  if (type === "boolean") return "boolean"
  if (type === "number" || type === "integer") return "number"
  if (hasOptions) return "select"
  if (format === "password" || format === "secret") return "password"
  return "text"
}

/** 将 0–1 或 0–100 的比率统一成 0–100 的百分比数值。 */
export function ratePercent(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0
  const scaled = value >= 0 && value <= 1 ? value * 100 : value
  return Math.max(0, Math.min(100, scaled))
}

/** 首选 params 形状；paramsSchema 只作为可选增强。 */
export function scriptFields(script: ScriptDescriptor | undefined): FieldDescriptor[] {
  if (!script) return []
  if (script.params && script.params.length > 0) return script.params
  const schema: ParamsSchemaLike | undefined = script.paramsSchema
  if (!schema) return []
  if (Array.isArray(schema)) return schema
  const required = schema.required ?? []
  const properties = schema.properties ?? {}
  const fields: FieldDescriptor[] = []
  for (const key of Object.keys(properties)) {
    const property = properties[key]
    if (!property) continue
    const options = property.enum?.map((item) => String(item))
    fields.push({
      key,
      label: property.title ?? key,
      type: mapSchemaType(property.type, property.format, Boolean(options?.length)),
      required: required.includes(key),
      options,
      placeholder: property.description
    })
  }
  return fields
}

export function scriptCredentials(script: ScriptDescriptor | undefined): FieldDescriptor[] {
  if (!script) return []
  return script.credentials ?? []
}

export function fieldsDefaults(fields: FieldDescriptor[]): Record<string, unknown> {
  const values: Record<string, unknown> = {}
  for (const field of fields) {
    if (field.type === "boolean") values[field.key] = false
    else if (field.type === "select") values[field.key] = field.options?.[0] ?? ""
    else values[field.key] = ""
  }
  return values
}

export function normalizeParams(fields: FieldDescriptor[], values: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = { ...values }
  for (const field of fields) {
    const raw = values[field.key]
    if (field.type === "number") {
      const text = asString(raw).trim()
      const number = Number(text)
      result[field.key] = text !== "" && Number.isFinite(number) ? number : 0
    } else if (field.type === "boolean") {
      result[field.key] = raw === true
    } else {
      result[field.key] = asString(raw)
    }
  }
  return result
}

export function parseParamsJson(text: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(text)
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("参数必须是 JSON 对象")
  }
  return parsed as Record<string, unknown>
}

export function safeScriptId(name: string): string {
  const base = name.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48)
  return base || "script-" + Date.now().toString(36)
}

/** 人类可读的 cron 预览，未知表达式回退为原文。 */
export function describeCron(cron: string): string {
  const value = cron.trim()
  if (/^0 9 \* \* \*$/.test(value)) return "每天 09:00"
  if (/^0 \*\/6 \* \* \*$/.test(value)) return "每 6 小时"
  if (/^0 9 \* \* 1$/.test(value)) return "每周一 09:00"
  const minutes = value.match(/^\*\/(\d+) \* \* \* \*$/)
  if (minutes) return "每 " + minutes[1] + " 分钟"
  const hours = value.match(/^0 \*\/(\d+) \* \* \*$/)
  if (hours) return "每 " + hours[1] + " 小时"
  const daily = value.match(/^(\d{1,2}) (\d{1,2}) \* \* \*$/)
  if (daily) return "每天 " + pad(Number(daily[2])) + ":" + pad(Number(daily[1]))
  return value ? "按 cron 表达式运行" : "未设置定时"
}

export function previewTimes(preview: CronPreview | null): string[] {
  if (!preview) return []
  return preview.times.filter((item) => !Number.isNaN(new Date(item).getTime())).slice(0, 3)
}
