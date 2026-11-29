import type { Browser, BrowserContext, Page } from "playwright-core"
import type { RunStatus, ScriptDescriptor } from "@oac/shared"
import type { HttpClient } from "../http.js"

export interface StateStore {
  get<T>(key: string): Promise<T | undefined>
  set(key: string, value: unknown): Promise<void>
}

export interface BrowserSession {
  browser: Browser
  context: BrowserContext
  page: Page
  close(): Promise<void>
}

export interface ScriptContext {
  http: HttpClient
  browser: () => Promise<BrowserSession>
  secrets: Record<string, string>
  params: Record<string, unknown>
  log: (line: string) => void
  /** 上报本次执行已达成的可验证目标值（如 "$5"），可选；由引擎写入运行记录。 */
  goal: (value: string) => void
  state: StateStore
  signal: AbortSignal
}

export interface ScriptResult {
  status: RunStatus
  message: string
  /** 可选：脚本自行汇总的日志行，引擎会逐行并入 ctx.log 收集的日志。 */
  logs?: string
}

export interface CheckinScript {
  descriptor: ScriptDescriptor
  run(ctx: ScriptContext): Promise<ScriptResult>
}

export function strParam(params: Record<string, unknown>, key: string, fallback = ""): string {
  const value = params[key]
  return value === undefined || value === null ? fallback : String(value)
}

export function boolParam(params: Record<string, unknown>, key: string, fallback = false): boolean {
  const value = params[key]
  if (value === undefined || value === null) return fallback
  if (typeof value === "boolean") return value
  return String(value) === "true" || String(value) === "1"
}

export function numParam(params: Record<string, unknown>, key: string, fallback: number): number {
  const value = params[key]
  if (value === undefined || value === null) return fallback
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

export function pickSecret(secrets: Record<string, string>, keys: string[]): string {
  for (const key of keys) {
    const value = secrets[key]
    if (value) return value
  }
  return ""
}
