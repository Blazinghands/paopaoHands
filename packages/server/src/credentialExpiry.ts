/**
 * 从已解密的登录信息里推断凭证过期时间。
 * 只识别常见且可验证的格式（JWT exp、WordPress 登录 Cookie、JSON 里的过期字段等），
 * 识别不到时返回 null，不猜测。
 */

export interface CredentialExpiry {
  expiresAt: string | null
  expiresFrom: string | null
}

const MIN_VALID_SECONDS = 946_684_800 // 2000-01-01
const MAX_VALID_SECONDS = 4_102_444_800 // 2100-01-01

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

function toIsoFromNumber(value: number): string | null {
  if (!Number.isFinite(value)) return null
  const seconds = value > 1e12 ? value / 1000 : value
  if (seconds < MIN_VALID_SECONDS || seconds > MAX_VALID_SECONDS) return null
  return new Date(seconds * 1000).toISOString()
}

function toIsoFromValue(value: unknown): string | null {
  if (typeof value === "number") return toIsoFromNumber(value)
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (!trimmed) return null
  if (/^\d{10,13}$/.test(trimmed)) return toIsoFromNumber(Number(trimmed))
  const parsed = Date.parse(trimmed)
  if (Number.isNaN(parsed)) return null
  const seconds = parsed / 1000
  if (seconds < MIN_VALID_SECONDS || seconds > MAX_VALID_SECONDS) return null
  return new Date(parsed).toISOString()
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split(".")
  const payloadPart = parts[1]
  if (parts.length !== 3 || !payloadPart) return null
  if (!/^[A-Za-z0-9_-]+$/.test(payloadPart)) return null
  try {
    const base64 = payloadPart.replace(/-/g, "+").replace(/_/g, "/")
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4)
    const payload = JSON.parse(Buffer.from(padded, "base64").toString("utf8")) as unknown
    return payload && typeof payload === "object" && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

function jwtExpiry(token: string): string | null {
  const payload = decodeJwtPayload(token)
  if (!payload) return null
  for (const key of ["exp", "expiresAt", "expires_at", "expiration"]) {
    const iso = toIsoFromValue(payload[key])
    if (iso) return iso
  }
  return null
}

const EXPIRY_FIELD = /^(exp|expires|expiresAt|expires_at|expireAt|expire_at|expiration|expiry|expired_at|tokenExpiresAt|token_expires_at)$/i

function collectJsonExpiry(value: unknown, depth = 0): string[] {
  if (depth > 6 || value === null || value === undefined) return []
  if (Array.isArray(value)) return value.flatMap((item) => collectJsonExpiry(item, depth + 1))
  if (typeof value !== "object") return []
  const found: string[] = []
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (EXPIRY_FIELD.test(key)) {
      const iso = toIsoFromValue(child)
      if (iso) found.push(iso)
      continue
    }
    if (typeof child === "object" && child !== null) found.push(...collectJsonExpiry(child, depth + 1))
  }
  return found
}

function tryJsonExpiry(raw: string): string[] {
  const trimmed = raw.trim()
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return []
  try {
    return collectJsonExpiry(JSON.parse(trimmed))
  } catch {
    return []
  }
}

function cookieValueExpiry(name: string, rawValue: string): string[] {
  const decoded = safeDecode(rawValue.trim())
  const found: string[] = []

  const jwt = jwtExpiry(decoded) ?? jwtExpiry(rawValue.trim())
  if (jwt) found.push(jwt)

  // WordPress 登录 Cookie：用户名|过期时间戳|token|...
  if (/^wordpress_(logged_in|sec)/i.test(name) || /^[^|]+\|\d{9,12}\|/.test(decoded)) {
    const segments = decoded.split("|")
    const expiresSegment = segments[1]
    if (segments.length >= 2 && expiresSegment && /^\d{9,12}$/.test(expiresSegment)) {
      const iso = toIsoFromNumber(Number(expiresSegment))
      if (iso) found.push(iso)
    }
  }

  if (/expir|deadline|until/i.test(name) && /^\d{10,13}$/.test(decoded)) {
    const iso = toIsoFromNumber(Number(decoded))
    if (iso) found.push(iso)
  }

  // 有些站点把 JWT 再包一层 JSON 或 base64 放进 Cookie。
  found.push(...tryJsonExpiry(decoded))
  if (/^[A-Za-z0-9+/_-]{24,}={0,2}$/.test(decoded) && !decoded.includes(".")) {
    try {
      const base64 = decoded.replace(/-/g, "+").replace(/_/g, "/")
      const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4)
      const text = Buffer.from(padded, "base64").toString("utf8")
      if (text.trim().startsWith("{")) found.push(...tryJsonExpiry(text))
    } catch {
      /* 不是 base64 JSON 时忽略 */
    }
  }

  return found
}

function cookieHeaderExpiry(raw: string): string[] {
  const found: string[] = []
  for (const part of raw.split(";")) {
    const index = part.indexOf("=")
    if (index <= 0) continue
    const name = part.slice(0, index).trim()
    const value = part.slice(index + 1).trim()
    if (!name || !value) continue
    found.push(...cookieValueExpiry(name, value))
  }
  return found
}

function valueExpiry(key: string, raw: string): string[] {
  const trimmed = raw.trim()
  if (!trimmed) return []
  const found: string[] = []

  const directJwt = jwtExpiry(trimmed)
  if (directJwt) found.push(directJwt)

  found.push(...tryJsonExpiry(trimmed))

  if (trimmed.includes(";") || /cookie/i.test(key)) {
    found.push(...cookieHeaderExpiry(trimmed))
  } else {
    found.push(...cookieValueExpiry(key, trimmed))
  }

  // 值本身也可能是带查询参数的登录链接或表单串。
  if (trimmed.includes("=") && !trimmed.includes(";")) {
    const maybeForm = trimmed.split("&").map((item) => item.replace(/^\?/, "")).join(";")
    if (maybeForm.includes("=")) found.push(...cookieHeaderExpiry(maybeForm))
  }

  return found
}

/**
 * 返回所有字段里最早到期的凭证时间：凭证集中任一字段失效时就需要重新登录。
 */
export function detectCredentialExpiry(values: Record<string, string>): CredentialExpiry {
  let earliestMs: number | null = null
  let earliestFrom: string | null = null
  for (const [key, raw] of Object.entries(values)) {
    if (typeof raw !== "string" || !raw.trim()) continue
    for (const iso of valueExpiry(key, raw)) {
      const ms = Date.parse(iso)
      if (Number.isNaN(ms)) continue
      if (earliestMs === null || ms < earliestMs) {
        earliestMs = ms
        earliestFrom = key
      }
    }
  }
  if (earliestMs === null) return { expiresAt: null, expiresFrom: null }
  return { expiresAt: new Date(earliestMs).toISOString(), expiresFrom: earliestFrom }
}
