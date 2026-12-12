import { t } from "./i18n"
function keyLabels(): Record<string, string> {
  return {
    COOKIE: t("登录 Cookie"),
    COOKIES: t("登录 Cookie"),
    USERNAME: t("账号"),
    USER: t("账号"),
    LOGIN: t("账号"),
    EMAIL: t("邮箱"),
    PASSWORD: t("密码"),
    PWD: t("密码"),
    TOKEN: t("访问令牌"),
    AUTH_TOKEN: t("访问令牌"),
    API_KEY: t("API 密钥"),
    SECRET: t("密钥"),
    STORAGE_STATE: t("浏览器登录状态"),
    STORAGE: t("浏览器登录状态")
  }
}

export function describeSecretKey(key: string): string {
  const upper = key.toUpperCase()
  const labels = keyLabels()
  if (labels[upper]) return labels[upper]
  if (upper.includes("COOKIE")) return t("登录 Cookie")
  if (upper.includes("REFRESH_TOKEN")) return t("刷新令牌")
  if (upper.includes("ACCESS_TOKEN")) return t("访问令牌")
  if (upper.includes("TOKEN")) return t("令牌")
  if (upper.includes("USER_ID") || upper.endsWith("_UID")) return t("用户 ID")
  if (upper.includes("PASSWORD") || upper.endsWith("_PWD")) return t("密码")
  if (upper.includes("USERNAME") || upper.includes("EMAIL") || upper.endsWith("_USER")) return t("账号")
  if (upper.includes("SIGN") || upper.includes("SECRET")) return t("签名密钥")
  return t("自定义字段")
}

/** 遮住敏感值，只留首尾便于辨认。 */
export function maskSecretValue(value: string): string {
  const text = String(value ?? "")
  if (!text) return t("（空）")
  if (text.length <= 8) return "••••••••"
  return text.slice(0, 3) + "••••••" + text.slice(-3)
}
