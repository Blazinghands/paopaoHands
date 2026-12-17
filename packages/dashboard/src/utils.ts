import { getLang, t, uiLocale } from "./i18n"
import type { CronPreview, FieldDescriptor, ParamsSchemaLike, ScriptDescriptor, Task } from "./types"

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
    return amount ? t("获得 {amount} 额度", { amount }) : matched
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
  if (wrapped) return t("{amount} 额度", { amount: "$" + wrapped[1]!.replace(/\.0+$/, "") })
  const only = /^(?:quota_awarded\s*=\s*)?(\d{6,}(?:\.\d+)?)$/.exec(source)
  if (only) return t("获得 {amount} 额度", { amount: quotaAmount(only[1]!) ?? only[1]! })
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
    throw new Error(t("参数必须是 JSON 对象"))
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
  const minutes = value.match(/^\*\/(\d+) \* \* \* \*$/)
  if (minutes) return t("每 {count} 分钟", { count: minutes[1]! })
  if (/^0 \* \* \* \*$/.test(value)) return t("每小时整点")
  const everyHourAt = value.match(/^(\d{1,2}) \* \* \* \*$/)
  if (everyHourAt) return t("每小时第 {minute} 分", { minute: pad(Number(everyHourAt[1])) })
  const hours = value.match(/^0 \*\/(\d+) \* \* \*$/)
  if (hours) return t("每 {count} 小时", { count: hours[1]! })
  const daily = value.match(/^(\d{1,2}) (\d{1,2}) \* \* \*$/)
  if (daily) return t("每天 {time}", { time: pad(Number(daily[2])) + ":" + pad(Number(daily[1])) })
  const weekly = value.match(/^(\d{1,2}) (\d{1,2}) \* \* (\d)$/)
  if (weekly) {
    return t("每周{day} {time}", {
      day: weekdayLabel(Number(weekly[3])),
      time: pad(Number(weekly[2])) + ":" + pad(Number(weekly[1]))
    })
  }
  const monthly = value.match(/^(\d{1,2}) (\d{1,2}) (\d{1,2}) \* \*$/)
  if (monthly) {
    return t("每月 {day} 日 {time}", {
      day: monthly[3]!,
      time: pad(Number(monthly[2])) + ":" + pad(Number(monthly[1]))
    })
  }
  return value ? t("按自定义时间运行") : t("未设置定时")
}

const WEEKDAY_ZH = ["日", "一", "二", "三", "四", "五", "六"]
const WEEKDAY_EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
const WEEKDAY_EN_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]

export function weekdayLabel(index: number): string {
  const safe = ((index % 7) + 7) % 7
  return getLang() === "en" ? WEEKDAY_EN[safe]! : "周" + WEEKDAY_ZH[safe]!
}

export function weekdayShort(index: number): string {
  const safe = ((index % 7) + 7) % 7
  return getLang() === "en" ? WEEKDAY_EN_SHORT[safe]! : "周" + WEEKDAY_ZH[safe]!
}

/** 统一描述运行计划：一次性任务显示具体时间，周期任务显示人类可读的 cron。 */
export function describeSchedule(schedule: {
  scheduleType?: string
  cron: string
  runAt?: string | null
  timezone?: string
}): string {
  if (schedule.scheduleType === "once" && schedule.runAt) {
    const date = new Date(schedule.runAt)
    if (!Number.isNaN(date.getTime())) {
      return t("仅一次 · {time}", {
        time: new Intl.DateTimeFormat(uiLocale(), {
          timeZone: schedule.timezone || undefined,
          month: "long",
          day: "numeric",
          weekday: "short",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false
        }).format(date)
      })
    }
  }
  return describeCron(schedule.cron)
}

export function previewTimes(preview: CronPreview | null): string[] {
  if (!preview) return []
  return preview.times.filter((item) => !Number.isNaN(new Date(item).getTime())).slice(0, 3)
}

export interface FailureDiagnosis {
  title: string
  reason: string
  steps: string[]
}

/**
 * 把常见的失败信号翻译成「为什么失败 + 下一步怎么做」。
 * 只依据运行消息与日志，不改写原始记录。
 */
export function diagnoseFailure(message: string | null | undefined, logs?: string | null): FailureDiagnosis | null {
  const text = [String(message ?? ""), String(logs ?? "")].join("\n")
  if (!text.trim()) return null

  if (/(?:HTTP[^\n]{0,12}|\bstatus[^\n]{0,8}|\bcode[^\n]{0,8}|错误|返回|状态码?)\s*(?:401|403)\b|\b(?:401|403)\s*(?:unauthorized|forbidden)|unauthor|forbidden|token[_ ]?expired|invalid[_ ]?token|(?:令牌|token).{0,12}(?:过期|失效|无效|被拒|拒绝)|(?:过期|失效|无效).{0,8}(?:令牌|token)|未授权|登录(?:信息|状态)?(?:已)?(?:失效|过期)|请先登录|重新登录/i.test(text)) {
    return {
      title: t("登录信息已失效"),
      reason: t("对方站点拒绝了这次请求，通常是 Cookie 或访问令牌过期，也可能是在别处退出登录导致。"),
      steps: [t("到「登录信息」页更新这个任务的 Cookie 或令牌"), t("确认账号没有在别处被退出，也没有改过密码"), t("保存后先试运行一次，再恢复定时")]
    }
  }
  if (/429|too many requests|rate.?limit|请求过于频繁|限流/i.test(text)) {
    return {
      title: t("请求太频繁，被对方限流"),
      reason: t("站点短时间内收到的请求过多，主动拒绝了这一次。"),
      steps: [t("把运行时间错开到整点之后几分钟"), t("降低运行频率，或把重试间隔调长"), t("如果长期出现，联系站点确认调用额度")]
    }
  }
  if (/5\d\d|bad gateway|service unavailable|gateway timeout|服务器错误|服务不可用/i.test(text)) {
    return {
      title: t("对方站点暂时不可用"),
      reason: t("请求已经到达站点，但站点自身返回了 5xx 错误，通常是临时故障或维护。"),
      steps: [t("过 10–30 分钟再运行一次"), t("把失败重试设为 2–3 次，间隔 5 分钟"), t("如果持续一整天，查看站点公告")]
    }
  }
  if (/ENOTFOUND|EAI_AGAIN|getaddrinfo|DNS|域名解析/i.test(text)) {
    return {
      title: t("域名解析失败"),
      reason: t("引擎找不到这个网站，可能是地址写错、域名过期，或服务器 DNS 暂时异常。"),
      steps: [t("检查任务里的网址是否完整（含 https://）"), t("在服务器上执行 nslookup 确认域名可解析"), t("确认站点没有更换域名")]
    }
  }
  if (/ECONNREFUSED|ECONNRESET|socket hang up|连接被拒绝|连接被重置/i.test(text)) {
    return {
      title: t("无法与站点建立连接"),
      reason: t("站点地址可达，但连接被拒绝或中途断开，常见于接口下线、端口变化或网络策略拦截。"),
      steps: [t("确认接口地址仍然有效"), t("如果站点更换了域名或路径，更新任务参数"), t("检查服务器出网是否正常")]
    }
  }
  if (/ETIMEDOUT|timeout|timed out|超时|aborted/i.test(text)) {
    return {
      title: t("等待对方响应超时"),
      reason: t("在限定时间内没有拿到站点响应，可能是网络慢、站点负载高，或页面一直没加载完。"),
      steps: [t("把「单次最长等待」调大到 90–120 秒"), t("浏览器模式可适当减少等待元素"), t("如果经常超时，避开站点高峰时段")]
    }
  }
  if (/locator|selector|waiting for|element|页面结构|元素|选择器/i.test(text)) {
    return {
      title: t("页面结构可能变了"),
      reason: t("脚本在页面上找不到预期的按钮或文字，通常是站点改版，或页面没有加载完成。"),
      steps: [t("先手动打开站点确认签到入口还在"), t("在脚本库查看脚本使用的选择器"), t("让 AI 重新生成脚本，或改用 HTTP 模式")]
    }
  }
  if (/凭证|credential|secret|缺少.*(cookie|token|账号|密码)/i.test(text)) {
    return {
      title: t("缺少登录信息"),
      reason: t("任务需要的凭证没有填写或没有关联，脚本没有拿到登录态。"),
      steps: [t("打开任务详情，确认已选择正确的凭证"), t("到「登录信息」页补齐缺少的字段"), t("保存后试运行一次")]
    }
  }
  if (/未识别|未找到|没有.*成功|not found|no match|unexpected|判定失败|success.*not/i.test(text)) {
    return {
      title: t("没有识别到成功标志"),
      reason: t("脚本跑完了，但返回内容里没有出现任务的「成功标志」，所以不能算达成。"),
      steps: [t("打开原始日志，确认站点实际返回了什么"), t("把成功标志改成日志里稳定出现的那段文字"), t("如果站点已经改成别的提示语，更新成功标志或脚本")]
    }
  }
  return {
    title: t("这次运行没有完成"),
    reason: t("脚本在运行中报错或被中止。下面的原始日志保留了出错前后的内容。"),
    steps: [t("打开「原始日志」，从最后一条错误往前看"), t("修正后点「重跑」验证一次"), t("如果反复出现，把日志发给维护者")]
  }
}

const SITE_URL_KEYS = [
  "loginUrl", "loginURL", "loginPage", "targetUrl", "targetURL",
  "pageUrl", "pageURL", "siteUrl", "siteURL", "url", "URL",
  "link", "href", "site", "website", "homepage", "home", "address"
]

export function parseSiteUrl(value: unknown): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (!trimmed) return null
  try {
    const url = new URL(trimmed)
    if (url.protocol !== "http:" && url.protocol !== "https:") return null
    return url.toString()
  } catch {
    return null
  }
}

/** 从任务参数里取出目标网站地址，供失败时「前往目标网站」和登录助手使用。 */
export function taskSiteUrl(task: Pick<Task, "params"> | null | undefined): string | null {
  const params = task?.params
  if (!params || typeof params !== "object") return null
  for (const key of SITE_URL_KEYS) {
    const found = parseSiteUrl((params as Record<string, unknown>)[key])
    if (found) return found
  }
  for (const [key, value] of Object.entries(params)) {
    if (!/url|link|site|page|address/i.test(key)) continue
    const found = parseSiteUrl(value)
    if (found) return found
  }
  for (const value of Object.values(params)) {
    const found = parseSiteUrl(value)
    if (found) return found
  }
  return null
}

export interface CredentialExpiryInfo {
  state: "unknown" | "expired" | "soon" | "valid"
  daysLeft: number | null
  expiresAtText: string
  nextLoginAt: Date | null
}

/** 过期前 2 天视为需要重新登录的时间窗口。 */
const LOGIN_LEAD_MS = 2 * 24 * 60 * 60 * 1000

export function credentialExpiryInfo(expiresAt?: string | null, now = Date.now()): CredentialExpiryInfo {
  if (!expiresAt) return { state: "unknown", daysLeft: null, expiresAtText: "", nextLoginAt: null }
  const expires = new Date(expiresAt)
  if (Number.isNaN(expires.getTime())) {
    return { state: "unknown", daysLeft: null, expiresAtText: "", nextLoginAt: null }
  }
  const diff = expires.getTime() - now
  if (diff <= 0) {
    return { state: "expired", daysLeft: 0, expiresAtText: formatTime(expiresAt), nextLoginAt: new Date(now) }
  }
  const daysLeft = Math.max(1, Math.ceil(diff / (24 * 60 * 60 * 1000)))
  const nextLoginAt = new Date(Math.max(now, expires.getTime() - LOGIN_LEAD_MS))
  return {
    state: diff <= LOGIN_LEAD_MS ? "soon" : "valid",
    daysLeft,
    expiresAtText: formatTime(expiresAt),
    nextLoginAt
  }
}
