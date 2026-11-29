/**
 * 全自动登录并轮换 AI.atyou / ToHi 的 HttpOnly 刷新 Cookie。
 *
 * 用法（凭据只从环境变量读取，不写进文件）：
 *   ATYOU_USERNAME=... ATYOU_PASSWORD=... \
 *   OAC_SERVER_URL=http://localhost:8787 OAC_AUTH_TOKEN=... OAC_SECRET_ID=... \
 *   node deploy/scripts/renew-login-cookie.mjs
 *
 * 可选：CHROME_PATH（默认系统 Chrome）、HEADLESS=1、OUTPUT_FILE（不提供 OAC_* 时输出凭证 JSON）。
 */
import { chromium } from "playwright-core"
import { writeFile } from "node:fs/promises"

const username = process.env.ATYOU_USERNAME
const password = process.env.ATYOU_PASSWORD
if (!username || !password) {
  throw new Error("请设置 ATYOU_USERNAME 与 ATYOU_PASSWORD")
}

const executablePath =
  process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"
const headless = process.env.HEADLESS !== "0"
const browser = await chromium.launch({ headless, executablePath })
const context = await browser.newContext()
const page = await context.newPage()
const cdp = await context.newCDPSession(page)
await cdp.send("Network.enable")
let cookie = null

cdp.on("Network.responseReceivedExtraInfo", (event) => {
  const raw = event.headers && (event.headers["set-cookie"] || event.headers["Set-Cookie"])
  if (!raw) return
  const match = /(?:^|;\s*)new_api_refresh=([^;]+)/.exec(String(raw))
  if (match) cookie = `new_api_refresh=${match[1]}; new_api_has_session=1`
})

try {
  await page.goto("https://www.ai.atyou.cn/sign-in?redirect=%2Fprofile", {
    waitUntil: "domcontentloaded"
  })
  await page.getByRole("button", { name: "使用 ToHi 继续" }).click()
  await page.waitForURL("**/sso.atyou.cn/**", { timeout: 30000 })
  await page.getByLabel("Username or email").fill(username)
  await page.locator("#password").fill(password)
  await page.getByRole("button", { name: "Sign In" }).click()
  await page.waitForURL("**/www.ai.atyou.cn/profile**", { timeout: 45000 })

  const status = await page.evaluate(() =>
    fetch("/api/user/auth/refresh", {
      method: "POST",
      credentials: "include",
      headers: { Origin: location.origin, Referer: location.href }
    }).then((r) => r.status)
  )
  await page.waitForTimeout(1500)
  if (!cookie) throw new Error(`未抓到刷新 Cookie，refresh 状态：${status}`)

  const serverUrl = process.env.OAC_SERVER_URL
  const authToken = process.env.OAC_AUTH_TOKEN
  const secretId = process.env.OAC_SECRET_ID
  if (serverUrl && authToken && secretId) {
    const res = await fetch(`${serverUrl.replace(/\/+$/, "")}/api/secrets/${secretId}`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${authToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ name: "AI.atyou 签到凭证", values: { ATYOU_COOKIE: cookie } })
    })
    if (!res.ok) throw new Error(`更新引擎凭证失败：HTTP ${res.status}`)
    console.log("RENEWED len=" + cookie.length + " secretUpdated=true refreshStatus=" + status)
  } else {
    const output = process.env.OUTPUT_FILE
    if (!output) throw new Error("请设置 OUTPUT_FILE 或 OAC_SERVER_URL/OAC_AUTH_TOKEN/OAC_SECRET_ID")
    await writeFile(
      output,
      JSON.stringify({ name: "AI.atyou 签到凭证", values: { ATYOU_COOKIE: cookie } })
    )
    console.log("CAPTURED len=" + cookie.length + " output=" + output + " refreshStatus=" + status)
  }
} finally {
  await browser.close()
}
