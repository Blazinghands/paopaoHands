import { randomUUID } from "node:crypto"
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core"
import type { Task } from "@oac/shared"
import { browserLaunchEnv } from "./browserEnv.js"
import type { Config } from "./config.js"
import { detectCredentialExpiry } from "./credentialExpiry.js"
import type { Store } from "./db.js"
import type { EventBus } from "./events.js"
import type { Scheduler } from "./scheduler.js"
import type { ScriptRegistry } from "./scripts/registry.js"

const VIEWPORT = { width: 1240, height: 780 }
const SESSION_TTL_MS = 10 * 60_000
const MAX_SESSIONS = 3
const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"

export interface LoginSessionDeps {
  config: Config
  store: Store
  registry: ScriptRegistry
  scheduler: Scheduler
  events: EventBus
}

export interface LoginSessionSummary {
  id: string
  taskId: string
  targetUrl: string
  url: string
  title: string
  status: "ready"
}

export interface LoginFrameResult {
  id: string
  url: string
  title: string
  image: string
  width: number
  height: number
  updatedAt: string
}

export interface LoginCaptureResult {
  ok: boolean
  taskId: string
  secretId: string
  updatedKeys: string[]
  expiresAt: string | null
  hasUsername: boolean
  hasPassword: boolean
  cookieCount: number
}

interface LoginSession {
  id: string
  taskId: string
  targetUrl: string
  browser: Browser
  context: BrowserContext
  pages: Page[]
  memory: { username: string; password: string }
  snapshotBusy: boolean
  closed: boolean
  createdAt: number
  lastUsedAt: number
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

export function normalizeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  try {
    const url = new URL(trimmed)
    if (url.protocol !== "http:" && url.protocol !== "https:") return null
    return url.toString()
  } catch {
    return null
  }
}

const URL_KEYS = [
  "loginUrl",
  "loginURL",
  "loginPage",
  "targetUrl",
  "targetURL",
  "pageUrl",
  "pageURL",
  "siteUrl",
  "siteURL",
  "url",
  "URL",
  "link",
  "href",
  "site",
  "website",
  "homepage",
  "home",
  "address"
]

/** 从任务参数（或脚本默认参数）里找出目标网站地址。 */
export function resolveTaskTargetUrl(task: Pick<Task, "params" | "scriptId">, registry?: ScriptRegistry): string | null {
  const params = asRecord(task.params) ?? {}
  for (const key of URL_KEYS) {
    const normalized = normalizeHttpUrl(params[key])
    if (normalized) return normalized
  }
  for (const [key, value] of Object.entries(params)) {
    if (!/url|link|site|page|address/i.test(key)) continue
    const normalized = normalizeHttpUrl(value)
    if (normalized) return normalized
  }
  for (const value of Object.values(params)) {
    const normalized = normalizeHttpUrl(value)
    if (normalized) return normalized
  }
  const descriptor = registry?.get(task.scriptId)?.descriptor
  if (descriptor) {
    const schema = descriptor.paramsSchema ?? []
    for (const item of schema) {
      if (!URL_KEYS.includes(item.key)) continue
      const normalized = normalizeHttpUrl(item.default)
      if (normalized) return normalized
    }
  }
  return null
}

function registrableDomain(hostname: string): string {
  const parts = hostname.toLowerCase().split(".").filter(Boolean)
  if (parts.length <= 2) return parts.join(".")
  const lastTwo = parts.slice(-2).join(".")
  const twoLevel = new Set([
    "com.cn", "net.cn", "org.cn", "gov.cn", "edu.cn", "ac.cn",
    "com.hk", "com.tw", "com.jp", "co.jp", "co.uk", "org.uk",
    "com.au", "com.sg", "com.kr", "com.mo"
  ])
  return twoLevel.has(lastTwo) && parts.length >= 3 ? parts.slice(-3).join(".") : lastTwo
}

function keyMatchesUser(key: string): boolean {
  return /^(username|user|user_?name|user_?login|login|login_?name|login_?user|account|email|e_?mail|phone|mobile|tel|telephone)$/i.test(key)
}

function keyMatchesPassword(key: string): boolean {
  return /^(password|passwd|pass|pwd|user_?pass|user_?password|login_?pass|login_?password|pass_?word)$/i.test(key)
}

function rememberCredentialPair(memory: { username: string; password: string }, key: string, value: unknown): void {
  if (typeof value !== "string") return
  if (!value || value.length > 512) return
  if (keyMatchesUser(key)) memory.username = value.trim().slice(0, 256)
  else if (keyMatchesPassword(key)) memory.password = value.slice(0, 256)
}

function collectCredentialPairsFromJson(memory: { username: string; password: string }, value: unknown, depth = 0): void {
  if (depth > 5 || value === null || value === undefined) return
  if (Array.isArray(value)) {
    for (const item of value) collectCredentialPairsFromJson(memory, item, depth + 1)
    return
  }
  if (typeof value !== "object") return
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (typeof child === "string") rememberCredentialPair(memory, key, child)
    else if (typeof child === "object" && child !== null) collectCredentialPairsFromJson(memory, child, depth + 1)
  }
}

function extractCredentialsFromPostData(memory: { username: string; password: string }, data: string): void {
  const trimmed = data.trim()
  if (!trimmed || trimmed.length > 20_000) return
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      collectCredentialPairsFromJson(memory, JSON.parse(trimmed))
      return
    } catch {
      /* 不是 JSON，继续按表单解析 */
    }
  }
  try {
    const params = new URLSearchParams(data)
    for (const [key, value] of params.entries()) rememberCredentialPair(memory, key, value)
  } catch {
    /* 忽略无法解析的提交内容 */
  }
}

export class LoginSessionManager {
  private readonly sessions = new Map<string, LoginSession>()
  private readonly frameCache = new Map<string, LoginFrameResult>()
  private readonly frameTasks = new Map<string, Promise<LoginFrameResult>>()
  private readonly cleanupTimer: NodeJS.Timeout

  constructor(private readonly deps: LoginSessionDeps) {
    this.cleanupTimer = setInterval(() => { void this.cleanupExpired() }, 60_000)
    this.cleanupTimer.unref?.()
  }

  async shutdown(): Promise<void> {
    clearInterval(this.cleanupTimer)
    await Promise.all(Array.from(this.sessions.keys(), (id) => this.close(id)))
  }

  private activePage(session: LoginSession): Page | undefined {
    for (let index = session.pages.length - 1; index >= 0; index -= 1) {
      const page = session.pages[index]
      if (page && !page.isClosed()) return page
    }
    return undefined
  }

  private attachPage(session: LoginSession, page: Page): void {
    page.on("dialog", (dialog) => { void dialog.dismiss().catch(() => undefined) })
    page.on("request", (request) => {
      if (session.closed || request.method() !== "POST") return
      try {
        const data = request.postData()
        if (data) extractCredentialsFromPostData(session.memory, data)
      } catch {
        /* 读取提交内容失败时忽略 */
      }
    })
  }

  async start(taskId: string, requestedUrl?: unknown): Promise<LoginSessionSummary> {
    const task = this.deps.store.getTask(taskId)
    if (!task) throw new Error("任务不存在")
    const targetUrl = normalizeHttpUrl(requestedUrl) ?? resolveTaskTargetUrl(task, this.deps.registry)
    if (!targetUrl) throw new Error("没有找到这个任务的目标网站地址，请先在任务参数里填写网址，或改用「手动填写」。")

    for (const existing of Array.from(this.sessions.values())) {
      if (existing.taskId === taskId) await this.close(existing.id)
    }
    const active = Array.from(this.sessions.values())
    if (active.length >= MAX_SESSIONS) {
      active.sort((left, right) => left.lastUsedAt - right.lastUsedAt)
      for (const stale of active.slice(0, active.length - MAX_SESSIONS + 1)) await this.close(stale.id)
    }

    const browser = await chromium.launch({
      headless: true,
      executablePath: this.deps.config.chromiumPath || undefined,
      env: browserLaunchEnv(),
      args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-blink-features=AutomationControlled"]
    }).catch((error: unknown) => {
      console.warn("[login-session] Chromium launch failed:", error instanceof Error ? error.message : error)
      throw new Error("浏览器无法启动，服务器 Chromium 进程异常退出。请稍后重试；如果持续失败，请检查服务器 Chromium 与临时目录权限。")
    })

    const context = await browser.newContext({
      ignoreHTTPSErrors: true,
      userAgent: USER_AGENT,
      locale: "zh-CN",
      viewport: VIEWPORT
    }).catch(async (error: unknown) => {
      await browser.close().catch(() => undefined)
      throw error
    })

    const page = await context.newPage().catch(async (error: unknown) => {
      await browser.close().catch(() => undefined)
      throw error
    })

    const now = Date.now()
    const session: LoginSession = {
      id: randomUUID(),
      taskId,
      targetUrl,
      browser,
      context,
      pages: [page],
      memory: { username: "", password: "" },
      snapshotBusy: false,
      closed: false,
      createdAt: now,
      lastUsedAt: now
    }
    this.sessions.set(session.id, session)
    this.attachPage(session, page)
    context.on("page", (newPage) => {
      if (session.closed) return
      session.pages.push(newPage)
      this.attachPage(session, newPage)
    })

    try {
      await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 30_000 })
    } catch (error) {
      await this.close(session.id)
      const detail = error instanceof Error ? error.message.split("\n")[0] : String(error)
      throw new Error(`打开目标网站失败：${detail}`)
    }

    return {
      id: session.id,
      taskId,
      targetUrl,
      url: page.url(),
      title: await page.title().catch(() => ""),
      status: "ready"
    }
  }

  private require(id: string): LoginSession {
    const session = this.sessions.get(id)
    if (!session || session.closed) throw new Error("登录会话不存在或已关闭，请重新打开")
    session.lastUsedAt = Date.now()
    return session
  }

  private async snapshotFields(session: LoginSession, page?: Page): Promise<void> {
    const target = page ?? this.activePage(session)
    if (!target || target.isClosed()) return
    let snapshot: { username?: unknown; password?: unknown } | null = null
    try {
      snapshot = await target.evaluate(() => {
        const visible = (input: HTMLInputElement): boolean => {
          const style = window.getComputedStyle(input)
          if (style.display === "none" || style.visibility === "hidden") return false
          if (input.hidden || input.disabled || input.readOnly) return false
          const rect = input.getBoundingClientRect()
          return rect.width > 0 && rect.height > 0
        }
        const pick = (selectors: string[]): string => {
          for (const selector of selectors) {
            const nodes = Array.from(document.querySelectorAll(selector))
            for (const node of nodes) {
              const input = node as HTMLInputElement
              if (!visible(input)) continue
              const value = String(input.value ?? "")
              if (value.trim()) return value
            }
          }
          return ""
        }
        const username = pick([
          'input[autocomplete="username"]',
          'input[autocomplete="email"]',
          'input[type="email"]',
          'input[name="log"]',
          "#user_login",
          'input[name="username"]',
          'input[name="user"]',
          'input[name="email"]',
          'input[name="account"]',
          'input[name="login"]',
          'input[name="phone"]',
          'input[name="mobile"]',
          'input[name="tel"]',
          'input[type="tel"]',
          'input[placeholder*="账号"]',
          'input[placeholder*="邮箱"]',
          'input[placeholder*="手机"]',
          'input[placeholder*="用户名"]'
        ])
        const password = pick([
          'input[type="password"]',
          'input[autocomplete="current-password"]',
          'input[name="password"]',
          'input[name="pass"]',
          'input[name="pwd"]',
          "#user_pass",
          "#password"
        ])
        return { username, password }
      })
    } catch {
      snapshot = null
    }
    if (!snapshot) return
    if (typeof snapshot.username === "string" && snapshot.username.trim()) {
      session.memory.username = snapshot.username.trim().slice(0, 256)
    }
    if (typeof snapshot.password === "string" && snapshot.password) {
      session.memory.password = snapshot.password.slice(0, 256)
    }
  }

  private triggerSnapshot(session: LoginSession, page?: Page): void {
    if (session.snapshotBusy) return
    session.snapshotBusy = true
    void this.snapshotFields(session, page).catch(() => undefined).finally(() => {
      session.snapshotBusy = false
    })
  }

  private async captureFrame(session: LoginSession): Promise<LoginFrameResult> {
    const page = this.activePage(session)
    if (!page) throw new Error("登录页面已关闭，请重新打开登录助手")
    let buffer: Buffer
    try {
      buffer = await page.screenshot({ type: "jpeg", quality: 62, timeout: 8_000 })
    } catch (error) {
      const detail = error instanceof Error ? error.message.split("\n")[0] : String(error)
      throw new Error(`读取登录画面失败：${detail}`)
    }
    const title = await page.title().catch(() => "")
    this.triggerSnapshot(session, page)
    const frame: LoginFrameResult = {
      id: session.id,
      url: page.url(),
      title,
      image: "data:image/jpeg;base64," + buffer.toString("base64"),
      width: VIEWPORT.width,
      height: VIEWPORT.height,
      updatedAt: new Date().toISOString()
    }
    this.frameCache.set(session.id, frame)
    return frame
  }

  async frame(id: string): Promise<LoginFrameResult> {
    const session = this.require(id)
    const running = this.frameTasks.get(id)
    if (running) return running
    const task = this.captureFrame(session).finally(() => {
      this.frameTasks.delete(id)
    })
    this.frameTasks.set(id, task)
    return task
  }

  async action(id: string, raw: unknown): Promise<{ ok: boolean; url: string; title: string }> {
    const session = this.require(id)
    const body = asRecord(raw)
    if (!body) throw new Error("请求体必须是对象")
    const page = this.activePage(session)
    if (!page) throw new Error("登录页面已关闭，请重新打开登录助手")

    const x = Number(body.x)
    const y = Number(body.y)
    const fromX = Number(body.fromX)
    const fromY = Number(body.fromY)
    const toX = Number(body.toX)
    const toY = Number(body.toY)

    switch (body.type) {
      case "click": {
        if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error("点击坐标无效")
        await page.mouse.click(clamp(x, 0, VIEWPORT.width), clamp(y, 0, VIEWPORT.height))
        break
      }
      case "drag": {
        if (![fromX, fromY, toX, toY].every(Number.isFinite)) throw new Error("拖动坐标无效")
        await page.mouse.move(clamp(fromX, 0, VIEWPORT.width), clamp(fromY, 0, VIEWPORT.height))
        await page.mouse.down()
        await page.mouse.move(clamp(toX, 0, VIEWPORT.width), clamp(toY, 0, VIEWPORT.height), { steps: 18 })
        await page.mouse.up()
        break
      }
      case "type": {
        const text = String(body.text ?? "")
        if (!text) return { ok: true, url: page.url(), title: await page.title().catch(() => "") }
        if (text.length > 5_000) throw new Error("一次输入的文字过长")
        await page.keyboard.type(text, { delay: 12 })
        break
      }
      case "key": {
        const key = String(body.key ?? "")
        const allowed = /^(Enter|Tab|Backspace|Delete|ArrowUp|ArrowDown|ArrowLeft|ArrowRight|Home|End|Escape|PageUp|PageDown)$/
        if (!allowed.test(key)) throw new Error("不支持的按键")
        await page.keyboard.press(key)
        break
      }
      case "wheel": {
        if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error("滚动坐标无效")
        const deltaY = clamp(Number(body.deltaY) || 0, -2_000, 2_000)
        await page.mouse.move(clamp(x, 0, VIEWPORT.width), clamp(y, 0, VIEWPORT.height))
        await page.mouse.wheel(0, deltaY)
        break
      }
      case "back": {
        await page.goBack({ waitUntil: "domcontentloaded", timeout: 15_000 }).catch(() => undefined)
        break
      }
      case "reload": {
        await page.reload({ waitUntil: "domcontentloaded", timeout: 20_000 }).catch(() => undefined)
        break
      }
      default:
        throw new Error("不支持的操作")
    }

    await delay(80)
    this.triggerSnapshot(session, page)
    return { ok: true, url: page.url(), title: await page.title().catch(() => "") }
  }

  private async buildCookieHeader(session: LoginSession): Promise<{ header: string; count: number }> {
    let cookies
    try {
      cookies = await session.context.cookies()
    } catch {
      return { header: "", count: 0 }
    }
    const targetDomain = registrableDomain(new URL(session.targetUrl).hostname)
    const matching = cookies.filter((cookie) => registrableDomain(cookie.domain.replace(/^\./, "")) === targetDomain)
    let selected = matching
    if (selected.length === 0 && cookies.length > 0) {
      const page = this.activePage(session)
      const currentDomain = page && !page.isClosed()
        ? registrableDomain(new URL(page.url()).hostname)
        : targetDomain
      selected = cookies.filter((cookie) => registrableDomain(cookie.domain.replace(/^\./, "")) === currentDomain)
    }
    const header = selected.map((cookie) => `${cookie.name}=${cookie.value}`).join("; ")
    return { header, count: selected.length }
  }

  async capture(id: string): Promise<LoginCaptureResult> {
    const session = this.require(id)
    const task = this.deps.store.getTask(session.taskId)
    if (!task) throw new Error("任务不存在")
    const page = this.activePage(session)
    if (page) await this.snapshotFields(session, page)
    const cookies = await this.buildCookieHeader(session)
    const username = session.memory.username
    const password = session.memory.password

    const descriptor = this.deps.registry.get(task.scriptId)?.descriptor
    const fields = descriptor?.credentials ?? []
    const credentialKeys = fields.length > 0 ? fields.map((field) => field.key) : ["COOKIE", "USERNAME", "PASSWORD"]
    const existingRow = task.secretId
      ? this.deps.store.listSecrets().find((secret) => secret.id === task.secretId)
      : undefined
    const existing = existingRow ? this.deps.store.getSecretValues(existingRow.id) : {}
    const merged: Record<string, string> = { ...existing }
    const keys = Array.from(new Set([...Object.keys(existing), ...credentialKeys]))
    const updatedKeys: string[] = []
    const usedKeys = new Set<string>()

    for (const key of keys) {
      const upper = key.toUpperCase()
      let next = ""
      if (upper.includes("COOKIE")) {
        next = cookies.header
        usedKeys.add("cookie")
      } else if (/(USER|ACCOUNT|EMAIL|LOGIN|PHONE|MOBILE)/.test(upper)) {
        next = username
        usedKeys.add("username")
      } else if (/(PASS|PWD)/.test(upper)) {
        next = password
        usedKeys.add("password")
      }
      if (!next) continue
      if (String(merged[key] ?? "") !== next) {
        merged[key] = next
        updatedKeys.push(key)
      }
    }

    if (updatedKeys.length === 0) {
      if (!cookies.header && !username && !password) {
        throw new Error("还没有读取到登录凭证，请先在页面里完成登录，再点「读取并保存登录凭证」。")
      }
      throw new Error("登录凭证没有变化，请确认已经在登录页面完成登录（看到登录后的页面）后再保存。")
    }

    const required = fields.filter((field) => field.required).map((field) => field.key)
    const missing = required.filter((key) => !String(merged[key] ?? "").trim())
    if (missing.length > 0) {
      const labels = missing.map((key) => fields.find((field) => field.key === key)?.label || key)
      throw new Error(`还没有获取到：${labels.join("、")}。请先在登录页面输入账号密码并提交登录，再点「读取并保存登录凭证」；也可以关闭后选择「手动填写」。`)
    }

    let secretId = existingRow?.id ?? ""
    if (existingRow) {
      const name = typeof existingRow.name === "string" && existingRow.name.trim() ? existingRow.name : `${task.name} · 登录信息`
      this.deps.store.updateSecret(existingRow.id, { name, values: merged })
    } else {
      const created = this.deps.store.createSecret({ name: `${task.name} · 登录信息`, values: merged })
      secretId = created.id
      const updated = this.deps.store.updateTask(task.id, { secretId })
      if (updated) {
        this.deps.scheduler.refresh(updated)
        this.deps.events.emit({ type: "task.updated", task: updated })
      }
    }

    const expiry = detectCredentialExpiry(merged)
    const result: LoginCaptureResult = {
      ok: true,
      taskId: task.id,
      secretId,
      updatedKeys,
      expiresAt: expiry.expiresAt,
      hasUsername: Boolean(username),
      hasPassword: Boolean(password),
      cookieCount: cookies.count
    }
    await this.close(id)
    return result
  }

  async close(id: string): Promise<boolean> {
    const session = this.sessions.get(id)
    if (!session) return false
    session.closed = true
    this.sessions.delete(id)
    this.frameCache.delete(id)
    await session.context.close().catch(() => undefined)
    await session.browser.close().catch(() => undefined)
    return true
  }

  private async cleanupExpired(): Promise<void> {
    const now = Date.now()
    for (const session of Array.from(this.sessions.values())) {
      if (now - session.lastUsedAt > SESSION_TTL_MS) await this.close(session.id)
    }
  }
}
