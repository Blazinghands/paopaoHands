import { parseMaybeJson } from "../http.js"
import type { CheckinScript, ScriptContext, ScriptResult } from "./types.js"
import { numParam, pickSecret, strParam } from "./types.js"

function has(text: string, needle: string): boolean {
  return needle.length > 0 && text.includes(needle)
}

function summarize(text: string, limit = 200): string {
  const flat = text.replace(/\s+/g, " ").trim()
  return flat.length > limit ? `${flat.slice(0, limit)}…` : flat
}

/** 通用 HTTP 签到：适合青龙风格「带 Cookie 请求一个接口」的站点。 */
export const httpGeneric: CheckinScript = {
  descriptor: {
    id: "http-generic",
    name: "通用 HTTP 签到",
    mode: "http",
    summary: "携带 Cookie 请求指定地址，按响应关键字判定结果。",
    credentials: [
      { key: "COOKIE", label: "Cookie", type: "password", required: true }
    ],
    params: [
      { key: "url", label: "请求地址", type: "text", required: true, placeholder: "https://example.com/api/checkin" },
      { key: "method", label: "方法", type: "select", options: ["POST", "GET"] },
      { key: "body", label: "请求体（JSON）", type: "text", placeholder: "{}" },
      { key: "successText", label: "成功关键字", type: "text" },
      { key: "alreadyText", label: "已签到关键字", type: "text" },
      { key: "failText", label: "失败关键字", type: "text" }
    ]
  },
  async run(ctx: ScriptContext): Promise<ScriptResult> {
    const url = strParam(ctx.params, "url")
    if (!url) return { status: "failed", message: "缺少请求地址 url" }
    const method = strParam(ctx.params, "method", "POST") === "GET" ? "GET" : "POST"
    const rawBody = strParam(ctx.params, "body")
    const body = rawBody ? parseMaybeJson<unknown>(rawBody) ?? rawBody : undefined
    const cookie = pickSecret(ctx.secrets, ["COOKIE", "cookie"])
    if (!cookie) return { status: "failed", message: "缺少 Cookie 凭证" }

    ctx.http.setCookieHeader(cookie)
    ctx.log(`${method} ${url}`)
    const response = await ctx.http.request(method, url, body, {
      headers: { Accept: "application/json, text/plain, */*" }
    })
    const text = response.data ?? ""
    ctx.log(`HTTP ${response.status} · ${summarize(text)}`)

    const alreadyText = strParam(ctx.params, "alreadyText")
    const successText = strParam(ctx.params, "successText")
    const failText = strParam(ctx.params, "failText")

    if (has(text, alreadyText)) return { status: "already", message: "今日已完成签到" }
    if (has(text, failText)) return { status: "failed", message: `命中失败关键字：${summarize(text)}` }
    if (has(text, successText)) return { status: "success", message: "签到成功" }
    if (response.status >= 200 && response.status < 300) {
      return { status: "success", message: `请求成功（HTTP ${response.status}）` }
    }
    return { status: "failed", message: `HTTP ${response.status}：${summarize(text)}` }
  }
}

/** 通用浏览器签到：Playwright 打开页面、可点击元素，再按页面文字判定结果。 */
export const browserGeneric: CheckinScript = {
  descriptor: {
    id: "browser-generic",
    name: "通用浏览器签到",
    mode: "browser",
    summary: "用真实浏览器打开页面并点击签到按钮，适合依赖 JavaScript 的站点。",
    credentials: [
      { key: "COOKIE", label: "Cookie", type: "password" },
      { key: "STORAGE_STATE", label: "Storage State（JSON，可选）", type: "password" }
    ],
    params: [
      { key: "url", label: "页面地址", type: "text", required: true, placeholder: "https://example.com/checkin" },
      { key: "clickSelector", label: "点击选择器", type: "text", placeholder: "button.sign-in" },
      { key: "waitMs", label: "等待毫秒", type: "number" },
      { key: "successText", label: "成功关键字", type: "text" },
      { key: "alreadyText", label: "已签到关键字", type: "text" }
    ]
  },
  async run(ctx: ScriptContext): Promise<ScriptResult> {
    const url = strParam(ctx.params, "url")
    if (!url) return { status: "failed", message: "缺少页面地址 url" }

    const session = await ctx.browser()
    try {
      const storageState = pickSecret(ctx.secrets, ["STORAGE_STATE"])
      if (storageState) {
        await session.context.addCookies(parseStorageCookies(storageState, url))
      } else {
        const cookie = pickSecret(ctx.secrets, ["COOKIE"])
        if (cookie) await session.context.addCookies(parseCookieString(cookie, url))
      }
      ctx.log(`打开 ${url}`)
      await session.page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 })
      const waitMs = numParam(ctx.params, "waitMs", 1500)
      if (waitMs > 0) await session.page.waitForTimeout(Math.min(waitMs, 30_000))

      const clickSelector = strParam(ctx.params, "clickSelector")
      if (clickSelector) {
        ctx.log(`点击 ${clickSelector}`)
        await session.page.locator(clickSelector).first().click({ timeout: 10_000 })
        await session.page.waitForTimeout(Math.min(Math.max(waitMs, 800), 30_000))
      }

      const bodyText = await session.page.locator("body").innerText()
      const alreadyText = strParam(ctx.params, "alreadyText")
      const successText = strParam(ctx.params, "successText")
      ctx.log(`页面文本：${summarize(bodyText)}`)

      if (has(bodyText, alreadyText)) return { status: "already", message: "今日已完成签到" }
      if (has(bodyText, successText)) return { status: "success", message: "签到成功" }
      if (successText || alreadyText) return { status: "failed", message: `未找到预期关键字：${summarize(bodyText)}` }
      return { status: "success", message: "页面已打开并完成操作" }
    } finally {
      await session.close()
    }
  }
}

function parseCookieString(cookie: string, url: string): Array<{ name: string; value: string; domain: string; path: string }> {
  let hostname: string
  try {
    hostname = new URL(url).hostname
  } catch {
    return []
  }
  return cookie.split(";").flatMap((part) => {
    const index = part.indexOf("=")
    if (index <= 0) return []
    const name = part.slice(0, index).trim()
    const value = part.slice(index + 1).trim()
    return name && value ? [{ name, value, domain: hostname, path: "/" }] : []
  })
}

function parseStorageCookies(json: string, url: string): Array<{ name: string; value: string; domain: string; path: string }> {
  const parsed = parseMaybeJson<{ cookies?: Array<{ name: string; value: string; domain: string; path?: string }> }>(json)
  if (!parsed?.cookies) return []
  return parsed.cookies.map((cookie) => ({
    name: cookie.name,
    value: cookie.value,
    domain: cookie.domain || (() => {
      try { return new URL(url).hostname } catch { return "" }
    })(),
    path: cookie.path ?? "/"
  })).filter((cookie) => cookie.domain)
}

/** 连通性自检：只发一个 GET 请求，用于验证调度与执行链路。 */
export const ping: CheckinScript = {
  descriptor: {
    id: "ping",
    name: "连通性自检",
    mode: "http",
    summary: "请求一个地址并报告 HTTP 状态码，不执行签到。",
    credentials: [],
    params: [
      { key: "url", label: "检测地址", type: "text", required: true, placeholder: "https://example.com" }
    ]
  },
  async run(ctx: ScriptContext): Promise<ScriptResult> {
    const url = strParam(ctx.params, "url", "https://example.com")
    const response = await ctx.http.get(url)
    ctx.log(`HTTP ${response.status}`)
    return response.status < 400
      ? { status: "success", message: `自检通过：HTTP ${response.status}` }
      : { status: "failed", message: `自检失败：HTTP ${response.status}` }
  }
}
