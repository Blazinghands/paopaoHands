const ORIGIN = "https://www.ai.atyou.cn"
const REFRESH_URL = `${ORIGIN}/api/user/auth/refresh`
const CHECKIN_URL = `${ORIGIN}/api/user/checkin`
const COMMON_HEADERS = {
  Origin: ORIGIN,
  Referer: `${ORIGIN}/profile`,
  Accept: "application/json, text/plain, */*"
}

function parseJson(text) {
  try {
    return JSON.parse(text)
  } catch {
    return {}
  }
}

function rotatedCookie(headers) {
  const raw = headers && headers["set-cookie"]
  const list = Array.isArray(raw) ? raw : typeof raw === "string" ? [raw] : []
  for (const item of list) {
    const match = /(?:^|;\s*)new_api_refresh=([^;]+)/.exec(String(item))
    if (match) return `new_api_refresh=${match[1]}; new_api_has_session=1`
  }
  return null
}

async function refreshToken(ctx, cookie) {
  ctx.http.setCookieHeader(cookie)
  const refresh = await ctx.http.post(REFRESH_URL, undefined, {
    headers: COMMON_HEADERS,
    timeoutMs: 20_000
  })
  const body = parseJson(refresh.data)
  if (refresh.status === 200 && body?.success && body?.data?.access_token) {
    return {
      token: String(body.data.access_token),
      cookie: rotatedCookie(refresh.headers) || cookie
    }
  }
  return null
}

function dollarAmount(awarded) {
  const amount = Number(awarded)
  if (!Number.isFinite(amount)) return null
  const dollars = amount / 500000
  return "$" + (Number.isInteger(dollars) ? dollars.toFixed(0) : dollars.toFixed(2))
}

function alreadyChecked(body) {
  const message = String(body?.message ?? body?.message_key ?? "")
  return body?.data?.checked_in_today === true || /already|repeated|重复|已签到/i.test(message)
}

export default {
  descriptor: {
    id: "atyou-checkin",
    name: "AI.atyou / ToHi 每日签到",
    mode: "http",
    summary: "每日自动签到，成功后记录「获得 $5 额度」；失败时自动回退到缓存令牌",
    credentials: [
      { key: "ATYOU_COOKIE", label: "站点 Cookie（含 new_api_refresh，推荐）", type: "password" },
      { key: "ATYOU_ACCESS_TOKEN", label: "Access Token（临时备用）", type: "password" }
    ],
    params: []
  },

  async run(ctx) {
    const secretCookie = String(ctx.secrets.ATYOU_COOKIE ?? "").trim()
    const cachedCookie = String((await ctx.state.get("atyou.cookie")) ?? "").trim()
    const cookies = [...new Set([cachedCookie, secretCookie].filter(Boolean))]
    let token = ""

    if (cookies.length > 0) {
      ctx.log("使用站点 Cookie 刷新访问令牌")
      for (const cookie of cookies) {
        const refreshed = await refreshToken(ctx, cookie)
        if (!refreshed) {
          ctx.log("令牌刷新失败，尝试下一个 Cookie")
          continue
        }
        token = refreshed.token
        await ctx.state.set("atyou.access_token", token)
        await ctx.state.set("atyou.cookie", refreshed.cookie)
        ctx.log("访问令牌刷新成功，会话凭证已更新")
        break
      }
    }

    if (!token) {
      token = String((await ctx.state.get("atyou.access_token")) ?? "")
    }
    if (!token) {
      return { status: "failed", message: "缺少 ATYOU_COOKIE 或 ATYOU_ACCESS_TOKEN，请在密钥管理中配置" }
    }

    ctx.log("提交签到请求")
    const result = await ctx.http.post(CHECKIN_URL, undefined, {
      headers: { ...COMMON_HEADERS, Authorization: `Bearer ${token}` },
      timeoutMs: 20_000
    })
    const body = parseJson(result.data)

    if (result.status === 200 && body?.success === true) {
      const awarded = body?.data?.quota_awarded
      const money = dollarAmount(awarded)
      ctx.log(`签到成功，获得 ${money ?? "-"} 额度（日期 ${body?.data?.checkin_date ?? "-"}）`)
      if (money) ctx.goal(`获得 ${money} 额度`)
      return { status: "success", message: money ? `获得 ${money} 额度` : "签到成功" }
    }

    if (result.status === 200 && alreadyChecked(body)) {
      ctx.log("今天已签到，$5 额度未新增")
      ctx.goal("今天已签到，$5 额度未新增")
      return { status: "already", message: "今天已签到，$5 额度未新增" }
    }

    ctx.log(`签到失败：HTTP ${result.status} ${result.data}`)
    return {
      status: "failed",
      message: body?.message ? `签到失败：${body.message}` : `签到失败：HTTP ${result.status}`
    }
  }
}
