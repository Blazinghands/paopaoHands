import { randomBytes } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"

export interface Config {
  host: string
  port: number
  dataDir: string
  dbPath: string
  authToken: string
  encryptionKey: Buffer
  timezone: string
  concurrency: number
  browserConcurrency: number
  webhookUrl: string
  chromiumPath: string
  llmBaseUrl: string
  llmApiKey: string
  llmModel: string
  llmSessionId: string
  /** 运行记录保留天数，1..365。 */
  runRetentionDays: number
}

function intEnv(name: string, fallback: number): number {
  const raw = process.env[name]
  if (!raw) return fallback
  const value = Number(raw)
  return Number.isFinite(value) ? value : fallback
}

function clampedIntEnv(name: string, fallback: number, min: number, max: number): number {
  const value = intEnv(name, fallback)
  return Math.min(max, Math.max(min, Math.floor(value)))
}

function loadKey(dataDir: string): Buffer {
  const fromEnv = process.env.OAC_ENCRYPTION_KEY
  if (fromEnv) {
    const key = Buffer.from(fromEnv, "hex")
    if (key.length !== 32) throw new Error("OAC_ENCRYPTION_KEY 必须是 32 字节的十六进制字符串（64 个字符）")
    return key
  }
  const keyPath = resolve(dataDir, ".key")
  if (existsSync(keyPath)) {
    const key = Buffer.from(readFileSync(keyPath, "utf8").trim(), "hex")
    if (key.length === 32) return key
  }
  const key = randomBytes(32)
  mkdirSync(dataDir, { recursive: true })
  writeFileSync(keyPath, key.toString("hex") + "\n", { mode: 0o600 })
  return key
}

export function loadConfig(): Config {
  const dataDir = resolve(process.env.OAC_DATA_DIR ?? resolve(process.cwd(), "data"))
  mkdirSync(dataDir, { recursive: true })
  const authToken = process.env.OAC_AUTH_TOKEN ?? ""
  const allowNoAuth = process.env.OAC_ALLOW_NO_AUTH === "1"
  if (!authToken && !allowNoAuth) {
    throw new Error("[config] 未设置 OAC_AUTH_TOKEN。生产环境必须配置令牌；仅本机调试可显式设置 OAC_ALLOW_NO_AUTH=1")
  }
  if (authToken) {
    console.log("[config] 已启用 Bearer Token 鉴权")
  } else {
    console.warn("[config] OAC_ALLOW_NO_AUTH=1：API 无鉴权开放，仅限本机调试使用")
  }
  const concurrency = Math.max(1, intEnv("OAC_CONCURRENCY", 2))
  return {
    host: process.env.OAC_HOST ?? "0.0.0.0",
    port: intEnv("OAC_PORT", 8787),
    dataDir,
    dbPath: resolve(dataDir, "oac.db"),
    authToken,
    encryptionKey: loadKey(dataDir),
    timezone: process.env.OAC_TIMEZONE ?? "Asia/Shanghai",
    concurrency,
    browserConcurrency: Math.min(concurrency, Math.max(1, intEnv("OAC_BROWSER_CONCURRENCY", 1))),
    webhookUrl: process.env.OAC_WEBHOOK_URL ?? "",
    chromiumPath: process.env.CHROMIUM_PATH ?? "",
    llmBaseUrl: process.env.OAC_LLM_BASE_URL ?? "",
    llmApiKey: process.env.OAC_LLM_API_KEY ?? "",
    llmModel: process.env.OAC_LLM_MODEL ?? "",
    llmSessionId: process.env.OAC_LLM_SESSION_ID ?? "",
    runRetentionDays: clampedIntEnv("OAC_RUN_RETENTION_DAYS", 7, 1, 365)
  }
}
