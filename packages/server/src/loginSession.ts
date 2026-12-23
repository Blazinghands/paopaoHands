import { randomUUID } from "node:crypto"
import type { ServerResponse } from "node:http"
import { chromium, type Browser, type BrowserContext, type CDPSession, type Page } from "playwright-core"
import type { Task } from "@oac/shared"
import { browserLaunchEnv } from "./browserEnv.js"
import type { Config } from "./config.js"
import { detectCredentialExpiry } from "./credentialExpiry.js"
import type { Store } from "./db.js"
import type { EventBus } from "./events.js"
import type { Scheduler } from "./scheduler.js"
import type { ScriptRegistry } from "./scripts/registry.js"

const VIEWPORT = { width: 960, height: 600 }
const SESSION_TTL_MS = 10 * 60_000
const MAX_SESSIONS = 3
const SCREENCAST_QUALITY_DEFAULT = 40
const SCREENCAST_QUALITY_MIN = 28
const SCREENCAST_QUALITY_MAX = 60
const SCREENCAST_EVERY_NTH_FRAME = 1
const FRESH_FRAME_DELAY_MS = 35
const META_REFRESH_MS = 800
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

interface StreamClient {
  res: ServerResponse
  closed: boolean
  congested: boolean
  pending: Buffer | null
}

type StreamPacketMeta = Omit<LoginFrameResult, "image"> & { sentAt: number; quality: number }

interface ScreencastFrameParams {
  data?: string
  sessionId?: number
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
  latestFrame: LoginFrameResult | null
  latestJpeg: Buffer | null
  streamQuality: number
  cdp: CDPSession | null
  screencastPage: Page | null
  screencastChain: Promise<void>
  streamClients: Set<StreamClient>
  metaBusy: boolean
  metaPending: boolean
  lastMetaAt: number
  freshFrameTimer: NodeJS.Timeout | null
  freshFrameBusy: boolean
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
    page.on("close", () => {
      if (session.closed || session.streamClients.size === 0) return
      if (session.screencastPage === page) void this.queueScreencastSync(session)
    })
    page.on("framenavigated", (frame) => {
      if (session.closed || session.screencastPage !== page) return
      if (frame === page.mainFrame()) this.refreshMeta(session, page)
    })
    page.on("load", () => {
      if (session.closed || session.screencastPage !== page) return
      this.refreshMeta(session, page)
    })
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
      lastUsedAt: now,
      latestFrame: null,
      latestJpeg: null,
      streamQuality: SCREENCAST_QUALITY_DEFAULT,
      cdp: null,
      screencastPage: null,
      screencastChain: Promise.resolve(),
      streamClients: new Set(),
      metaBusy: false,
      metaPending: false,
      lastMetaAt: 0,
      freshFrameTimer: null,
      freshFrameBusy: false
    }
    this.sessions.set(session.id, session)
    this.attachPage(session, page)
    context.on("page", (newPage) => {
      if (session.closed) return
      session.pages.push(newPage)
      this.attachPage(session, newPage)
      if (session.streamClients.size > 0) void this.queueScreencastSync(session)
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

  private buildStreamPacket(session: LoginSession): Buffer | null {
    const frame = session.latestFrame
    const jpeg = session.latestJpeg
    if (!frame || !jpeg) return null
    const meta: StreamPacketMeta = {
      id: frame.id,
      url: frame.url,
      title: frame.title,
      width: frame.width,
      height: frame.height,
      updatedAt: frame.updatedAt,
      sentAt: Date.now(),
      quality: session.streamQuality
    }
    const metaBytes = Buffer.from(JSON.stringify(meta), "utf8")
    const header = Buffer.allocUnsafe(8)
    header.writeUInt32BE(metaBytes.length, 0)
    header.writeUInt32BE(jpeg.length, 4)
    return Buffer.concat([header, metaBytes, jpeg])
  }

  private writeToClient(client: StreamClient, payload: Buffer): void {
    if (client.closed) return
    if (client.congested) {
      client.pending = payload
      return
    }
    try {
      const ok = client.res.write(payload)
      if (!ok) {
        client.congested = true
        client.pending = payload
      }
    } catch {
      client.closed = true
    }
  }

  private broadcastFrame(session: LoginSession): void {
    if (session.streamClients.size === 0) return
    const packet = this.buildStreamPacket(session)
    if (!packet) return
    for (const client of session.streamClients) this.writeToClient(client, packet)
  }

  // 点击后立即补抓一帧，避免验证码的选择反馈只能等下一轮 screencast 帧。
  private queueFreshFrame(session: LoginSession): void {
    if (session.closed || session.streamClients.size === 0 || session.freshFrameTimer || session.freshFrameBusy) return
    session.freshFrameTimer = setTimeout(() => {
      session.freshFrameTimer = null
      if (session.closed || session.streamClients.size === 0 || session.freshFrameBusy) return
      const page = this.activePage(session)
      if (!page || page.isClosed()) return
      session.freshFrameBusy = true
      const requestedAt = Date.now()
      void page.screenshot({ type: "jpeg", quality: session.streamQuality, timeout: 5_000 })
        .then((buffer) => {
          if (session.closed || session.streamClients.size === 0 || page.isClosed()) return
          const latestAt = session.latestFrame ? Date.parse(session.latestFrame.updatedAt) : 0
          if (latestAt >= requestedAt) return
          const frame: LoginFrameResult = {
            id: session.id,
            url: page.url(),
            title: session.latestFrame?.title ?? "",
            image: "data:image/jpeg;base64," + buffer.toString("base64"),
            width: VIEWPORT.width,
            height: VIEWPORT.height,
            updatedAt: new Date().toISOString()
          }
          session.latestFrame = frame
          session.latestJpeg = buffer
          this.broadcastFrame(session)
        })
        .catch(() => undefined)
        .finally(() => {
          session.freshFrameBusy = false
        })
    }, FRESH_FRAME_DELAY_MS)
  }

  private refreshMeta(session: LoginSession, page: Page): void {
    if (session.closed) return
    if (session.metaBusy) {
      session.metaPending = true
      return
    }
    session.metaBusy = true
    session.lastMetaAt = Date.now()
    void page.title().catch(() => "").then((title) => {
      if (session.closed || session.screencastPage !== page) return
      const latest = session.latestFrame
      if (!latest) return
      const url = page.url()
      if (latest.title === title && latest.url === url) return
      session.latestFrame = { ...latest, url, title }
      this.broadcastFrame(session)
    }).finally(() => {
      session.metaBusy = false
      if (session.metaPending) {
        session.metaPending = false
        if (!session.closed && session.screencastPage === page) this.refreshMeta(session, page)
      }
    })
  }

  private queueScreencastSync(session: LoginSession): Promise<void> {
    session.screencastChain = session.screencastChain
      .then(() => this.syncScreencast(session))
      .catch((error: unknown) => {
        console.warn("[login-session] screencast error:", error instanceof Error ? error.message : error)
      })
    return session.screencastChain
  }

  private async syncScreencast(session: LoginSession): Promise<void> {
    if (session.closed || session.streamClients.size === 0) {
      await this.stopScreencast(session)
      return
    }
    const page = this.activePage(session)
    if (!page) {
      await this.stopScreencast(session)
      return
    }
    if (session.screencastPage === page && session.cdp) return
    await this.stopScreencast(session)
    if (session.closed || session.streamClients.size === 0 || this.activePage(session) !== page) return
    const cdp = await session.context.newCDPSession(page).catch(() => null)
    if (!cdp) return
    if (session.closed || session.streamClients.size === 0 || this.activePage(session) !== page) {
      await cdp.detach().catch(() => undefined)
      return
    }
    session.cdp = cdp
    session.screencastPage = page
    cdp.on("Page.screencastFrame", (params: ScreencastFrameParams) => {
      this.handleScreencastFrame(session, page, cdp, params)
    })
    await cdp.send("Page.startScreencast", {
      format: "jpeg",
      quality: session.streamQuality,
      maxWidth: VIEWPORT.width,
      maxHeight: VIEWPORT.height,
      everyNthFrame: SCREENCAST_EVERY_NTH_FRAME
    })
    this.refreshMeta(session, page)
  }

  private handleScreencastFrame(session: LoginSession, page: Page, cdp: CDPSession, params: ScreencastFrameParams): void {
    if (session.closed || session.cdp !== cdp || session.screencastPage !== page) return
    if (typeof params.sessionId === "number") {
      void cdp.send("Page.screencastFrameAck", { sessionId: params.sessionId }).catch(() => undefined)
    }
    if (session.streamClients.size === 0) return
    if (typeof params.data !== "string" || !params.data) return
    const now = Date.now()
    const url = page.url()
    const previous = session.latestFrame
    const jpeg = Buffer.from(params.data, "base64")
    const frame: LoginFrameResult = {
      id: session.id,
      url,
      title: previous?.title ?? "",
      image: "data:image/jpeg;base64," + params.data,
      width: VIEWPORT.width,
      height: VIEWPORT.height,
      updatedAt: new Date(now).toISOString()
    }
    session.latestFrame = frame
    session.latestJpeg = jpeg
    this.broadcastFrame(session)
    if (now - session.lastMetaAt >= META_REFRESH_MS || (previous && previous.url !== url)) {
      this.refreshMeta(session, page)
    }
  }

  private queueScreencastRestart(session: LoginSession): void {
    session.screencastChain = session.screencastChain
      .then(async () => {
        if (session.closed || session.streamClients.size === 0) return
        if (!session.screencastPage) return
        await this.stopScreencast(session)
        await this.syncScreencast(session)
      })
      .catch((error: unknown) => {
        console.warn("[login-session] screencast restart error:", error instanceof Error ? error.message : error)
      })
  }

  setStreamQuality(id: string, rawQuality: unknown): number {
    const session = this.require(id)
    const quality = Number(rawQuality)
    if (!Number.isFinite(quality)) throw new Error("画质参数无效")
    const next = Math.round(clamp(quality, SCREENCAST_QUALITY_MIN, SCREENCAST_QUALITY_MAX))
    if (next === session.streamQuality) return next
    session.streamQuality = next
    if (session.screencastPage) this.queueScreencastRestart(session)
    return next
  }

  private async stopScreencast(session: LoginSession): Promise<void> {
    const cdp = session.cdp
    const page = session.screencastPage
    session.cdp = null
    session.screencastPage = null
    session.metaPending = false
    if (!cdp) return
    if (page && !page.isClosed()) {
      await cdp.send("Page.stopScreencast").catch(() => undefined)
    }
    await cdp.detach().catch(() => undefined)
  }

  assertOpen(id: string): void {
    this.require(id)
  }

  attachStream(id: string, res: ServerResponse): void {
    const session = this.require(id)
    res.writeHead(200, {
      "Content-Type": "application/octet-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no"
    })
    const client: StreamClient = { res, closed: false, congested: false, pending: null }
    session.streamClients.add(client)
    const cleanup = () => {
      if (client.closed) return
      client.closed = true
      session.streamClients.delete(client)
      session.lastUsedAt = Date.now()
      if (session.streamClients.size === 0) void this.queueScreencastSync(session)
    }
    res.on("close", cleanup)
    res.on("error", cleanup)
    res.on("drain", () => {
      if (client.closed) return
      client.congested = false
      const pending = client.pending
      client.pending = null
      if (!pending) return
      try {
        // 写入后即使返回 false 也已进入发送缓冲，不能再次排队重放；后续帧会在拥塞时覆盖 pending。
        if (!client.res.write(pending)) client.congested = true
      } catch {
        client.closed = true
      }
    })
    const initial = this.buildStreamPacket(session)
    if (initial) this.writeToClient(client, initial)
    void this.queueScreencastSync(session).then(() => {
      if (client.closed || session.closed || session.screencastPage) return
      void this.frame(id).then(() => {
        if (client.closed || session.closed) return
        const packet = this.buildStreamPacket(session)
        if (packet) this.writeToClient(client, packet)
      }).catch(() => undefined)
    })
  }

  private async captureFrame(session: LoginSession): Promise<LoginFrameResult> {
    const page = this.activePage(session)
    if (!page) throw new Error("登录页面已关闭，请重新打开登录助手")
    let buffer: Buffer
    try {
      buffer = await page.screenshot({ type: "jpeg", quality: session.streamQuality, timeout: 8_000 })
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
    session.latestFrame = frame
    session.latestJpeg = buffer
    return frame
  }

  async frame(id: string): Promise<LoginFrameResult> {
    const session = this.require(id)
    if (session.screencastPage && session.latestFrame) return session.latestFrame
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
        const clickX = clamp(x, 0, VIEWPORT.width)
        const clickY = clamp(y, 0, VIEWPORT.height)
        // 分步发送移动、按下、抬起，避免部分验证码组件忽略瞬时合成的点击。
        await page.mouse.move(clickX, clickY)
        await delay(20)
        await page.mouse.down()
        await delay(40)
        await page.mouse.up()
        break
      }
      case "drag": {
        if (![fromX, fromY, toX, toY].every(Number.isFinite)) throw new Error("拖动坐标无效")
        await page.mouse.move(clamp(fromX, 0, VIEWPORT.width), clamp(fromY, 0, VIEWPORT.height))
        await page.mouse.down()
        await page.mouse.move(clamp(toX, 0, VIEWPORT.width), clamp(toY, 0, VIEWPORT.height), { steps: 18 })
        await delay(80)
        await page.mouse.up()
        break
      }
      case "dragStart": {
        if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error("拖动坐标无效")
        await page.mouse.move(clamp(x, 0, VIEWPORT.width), clamp(y, 0, VIEWPORT.height))
        await delay(12)
        await page.mouse.down()
        await delay(12)
        return { ok: true, url: page.url(), title: session.latestFrame?.title ?? "" }
      }
      case "dragMove": {
        if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error("拖动坐标无效")
        await page.mouse.move(clamp(x, 0, VIEWPORT.width), clamp(y, 0, VIEWPORT.height))
        return { ok: true, url: page.url(), title: session.latestFrame?.title ?? "" }
      }
      case "dragEnd": {
        if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error("拖动坐标无效")
        await page.mouse.move(clamp(x, 0, VIEWPORT.width), clamp(y, 0, VIEWPORT.height), { steps: 4 })
        // 停留一下再抬起，让滑块验证码读取最终位置，避免瞬间抬起被当成未拖动。
        await delay(80)
        await page.mouse.up()
        break
      }
      case "type": {
        const text = String(body.text ?? "")
        if (!text) return { ok: true, url: page.url(), title: await page.title().catch(() => "") }
        if (text.length > 5_000) throw new Error("一次输入的文字过长")
        await page.keyboard.type(text)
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

    await delay(15)
    this.triggerSnapshot(session, page)
    if (body.type === "click" || body.type === "drag" || body.type === "dragEnd") this.queueFreshFrame(session)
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
    if (session.freshFrameTimer) {
      clearTimeout(session.freshFrameTimer)
      session.freshFrameTimer = null
    }
    for (const client of session.streamClients) {
      client.closed = true
      try {
        client.res.end()
      } catch {
        /* 连接可能已经断开 */
      }
    }
    session.streamClients.clear()
    await this.stopScreencast(session)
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
