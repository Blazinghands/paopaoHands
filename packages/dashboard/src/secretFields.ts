/** 凭证字段的中文说明：让用户知道每个字段代表什么。 */
const KEY_LABELS: Record<string, string> = {
  COOKIE: "登录 Cookie",
  COOKIES: "登录 Cookie",
  USERNAME: "账号",
  USER: "账号",
  LOGIN: "账号",
  EMAIL: "邮箱",
  PASSWORD: "密码",
  PWD: "密码",
  TOKEN: "访问令牌",
  AUTH_TOKEN: "访问令牌",
  API_KEY: "API 密钥",
  SECRET: "密钥",
  STORAGE_STATE: "浏览器登录状态",
  STORAGE: "浏览器登录状态"
}

export function describeSecretKey(key: string): string {
  const upper = key.toUpperCase()
  if (KEY_LABELS[upper]) return KEY_LABELS[upper]
  if (upper.includes("COOKIE")) return "登录 Cookie"
  if (upper.includes("REFRESH_TOKEN")) return "刷新令牌"
  if (upper.includes("ACCESS_TOKEN")) return "访问令牌"
  if (upper.includes("TOKEN")) return "令牌"
  if (upper.includes("USER_ID") || upper.endsWith("_UID")) return "用户 ID"
  if (upper.includes("PASSWORD") || upper.endsWith("_PWD")) return "密码"
  if (upper.includes("USERNAME") || upper.includes("EMAIL") || upper.endsWith("_USER")) return "账号"
  if (upper.includes("SIGN") || upper.includes("SECRET")) return "签名密钥"
  return "自定义字段"
}

/** 遮住敏感值，只留首尾便于辨认。 */
export function maskSecretValue(value: string): string {
  const text = String(value ?? "")
  if (!text) return "（空）"
  if (text.length <= 8) return "••••••••"
  return text.slice(0, 3) + "••••••" + text.slice(-3)
}
