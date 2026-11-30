// 易破解（ypojie.com）每日签到：Cookie 失效时自动用账号密码重新登录
// WordPress + erphpdown：POST /wp-admin/admin-ajax.php { action: epd_checkin }

export const descriptor = {
  id: "ypojie-daily-checkin",
  name: "易破解每日签到",
  mode: "http",
  summary: "自动签到并把可用积分作为结果证据；Cookie 失效时自动用账号密码重新登录，无需手动更新 Cookie。",
  credentials: [
    { key: "COOKIE", label: "登录 Cookie（可选，失效会自动重登）", type: "password", required: false, placeholder: "留空则使用账号密码自动登录" },
    { key: "USERNAME", label: "账号（邮箱，推荐）", type: "text", required: false, placeholder: "2395819973@qq.com" },
    { key: "PASSWORD", label: "密码", type: "password", required: false }
  ],
  params: [
    { key: "ajaxUrl", label: "签到接口", type: "text", required: false, placeholder: "https://www.ypojie.com/wp-admin/admin-ajax.php" },
    { key: "pageUrl", label: "个人中心", type: "text", required: false, placeholder: "https://www.ypojie.com/vip" }
  ]
};

const LOGIN_PATH = "/wp-login.php";
const FORM_CONTENT_TYPE = "application/x-www-form-urlencoded";

function parse(res) {
  const text = res?.text ?? res?.data ?? "";
  let json;
  try { json = typeof text === "string" ? JSON.parse(text) : undefined; } catch { json = undefined; }
  return { text: typeof text === "string" ? text : String(text ?? ""), json };
}

function plain(html) {
  return String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function balanceOf(text) {
  const m = plain(text).match(/可用余额[^0-9]*([\d.]+)\s*积分/);
  return m ? Number(m[1]) : undefined;
}

/** 把 set-cookie 头合并成 Cookie 头（同名保留最后一个） */
function cookieFromSetCookie(value) {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  const jar = new Map();
  for (const raw of list) {
    const pair = String(raw).split(";")[0] ?? "";
    const idx = pair.indexOf("=");
    if (idx <= 0) continue;
    const key = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    if (val) jar.set(key, val);
    else jar.delete(key);
  }
  return Array.from(jar.entries()).map(([k, v]) => `${k}=${v}`).join("; ");
}

function mergeCookies(a, b) {
  const jar = new Map();
  for (const header of [a, b]) {
    for (const part of String(header || "").split(";")) {
      const idx = part.indexOf("=");
      if (idx <= 0) continue;
      const key = part.slice(0, idx).trim();
      const val = part.slice(idx + 1).trim();
      if (key && val) jar.set(key, val);
    }
  }
  return Array.from(jar.entries()).map(([k, v]) => `${k}=${v}`).join("; ");
}

function q(value) {
  return encodeURIComponent(String(value ?? ""));
}

/** 读取 Headers 中所有 set-cookie（兼容 getSetCookie 与单个 get） */
function headersSetCookie(headers) {
  if (!headers) return [];
  try { if (typeof headers.getSetCookie === "function") return headers.getSetCookie(); } catch { /* 忽略 */ }
  const v = typeof headers.get === "function" ? headers.get("set-cookie") : null;
  return v ? [v] : [];
}

export async function run(ctx) {
  const { http, secrets, params, log, state, goal, signal } = ctx;
  const ajaxUrl = String(params.ajaxUrl || "https://www.ypojie.com/wp-admin/admin-ajax.php");
  const pageUrl = String(params.pageUrl || "https://www.ypojie.com/vip");
  const origin = "https://www.ypojie.com";
  const loginUrl = origin + LOGIN_PATH;

  if (signal?.aborted) return { status: "failed", message: "任务已取消", logs: "" };

  const user = String(secrets.USERNAME || secrets.WORDPRESS_USERNAME || "").trim();
  const password = String(secrets.PASSWORD || secrets.WORDPRESS_PASSWORD || "");
  let cookie = String(secrets.COOKIE || "").trim() || String((await state.get("ypojie.cookieHeader")) || "");

  // Cookie 失效时自动用账号密码重新登录。
  // 关键：必须用原生 fetch + redirect:"manual" —— WordPress 登录成功返回 302，
  // Set-Cookie（wordpress_logged_in_*）在 302 响应头里；ctx.http 的 axios 会自动跟随
  // 重定向，导致 302 头里的登录 Cookie 丢失，误判为登录失败。
  async function autoLogin() {
    if (!user || !password) return false;
    log("Cookie 失效，使用账号密码自动重新登录");
    const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
    const baseHeaders = { "User-Agent": ua, Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" };
    const timeoutMs = 20_000;
    const deadline = Date.now() + timeoutMs;
    const abort = () => {
      if (signal?.aborted) return true;
      if (Date.now() > deadline) log("自动登录请求超时");
      return Date.now() > deadline;
    };
    const seedRes = await fetch(loginUrl, { method: "GET", headers: baseHeaders, redirect: "manual", signal });
    const seedCookie = cookieFromSetCookie(headersSetCookie(seedRes.headers));
    const body = [
      "log=" + q(user),
      "pwd=" + q(password),
      "rememberme=forever",
      "wp-submit=" + q("登录"),
      "redirect_to=" + q(origin + "/?cf=1"),
      "testcookie=1"
    ].join("&");
    const loginRes = await fetch(loginUrl, {
      method: "POST",
      headers: { ...baseHeaders, "Content-Type": FORM_CONTENT_TYPE, Origin: origin, Referer: loginUrl, Cookie: seedCookie },
      body,
      redirect: "manual",
      signal
    });
    if (abort()) return false;
    const newCookie = mergeCookies(seedCookie, cookieFromSetCookie(headersSetCookie(loginRes.headers)));
    if (!/wordpress_logged_in/i.test(newCookie)) {
      log("自动重登未取得登录态 Cookie（HTTP " + loginRes.status + "）");
      return false;
    }
    cookie = newCookie;
    http.setCookieHeader(newCookie);
    await state.set("ypojie.cookieHeader", newCookie);
    log("账号密码登录成功，已取得登录态 Cookie");
    return true;
  }

  if (cookie) http.setCookieHeader(cookie);
  let visit = parse(await http.get(pageUrl, {
    headers: { Accept: "text/html,application/xhtml+xml", Referer: origin + "/" },
    timeoutMs: 20_000
  }));
  if (!/可用余额/.test(plain(visit.text))) {
    if (await autoLogin()) {
      visit = parse(await http.get(pageUrl, {
        headers: { Accept: "text/html,application/xhtml+xml", Referer: origin + "/" },
        timeoutMs: 20_000
      }));
    }
  }
  const pageText = plain(visit.text);
  if (!/可用余额/.test(pageText)) {
    const msg = "登录状态失效且自动重登失败：请检查账号密码凭证（USERNAME/PASSWORD）是否正确";
    log(msg);
    return { status: "failed", message: msg, logs: pageText.slice(0, 800) };
  }

  const balance = balanceOf(pageText);
  if (balance !== undefined) await state.set("ypojie.lastBalance", balance);

  if (/已签到/.test(pageText)) {
    const message = "今天已签到，未重复签到" + (balance !== undefined ? `，余额 ${balance} 积分` : "");
    log(message);
    return { status: "already", message, logs: message };
  }

  log("提交签到请求");
  const signRes = await http.post(ajaxUrl, "action=epd_checkin", {
    headers: {
      "Content-Type": FORM_CONTENT_TYPE,
      "X-Requested-With": "XMLHttpRequest",
      Accept: "application/json, text/plain, */*",
      Origin: origin,
      Referer: pageUrl
    },
    timeoutMs: 20_000
  });
  const sign = parse(signRes);
  log("签到接口状态 " + signRes.status + "，响应 " + sign.text.slice(0, 500));

  const status = String(sign.json?.status ?? "");
  const msg = String(sign.json?.msg ?? sign.json?.message ?? "");
  const ok = signRes.status >= 200 && signRes.status < 300 &&
    (status === "200" || /签到成功|success|ok/i.test(msg));
  const already = status === "201" || /已经签|已签|签过|明儿再来|already/i.test(msg);

  if (already) {
    log("接口返回今日已签到：" + msg);
    return { status: "already", message: msg || "今日已签到", logs: sign.text.slice(0, 800) };
  }
  if (!ok) {
    return {
      status: "failed",
      message: "签到失败：" + (msg || ("HTTP " + signRes.status)) + "；若提示登录失效请检查账号密码凭证",
      logs: sign.text.slice(0, 800)
    };
  }

  let afterBalance = balance;
  try {
    afterBalance = balanceOf(parse(await http.get(pageUrl, { timeoutMs: 20_000 })).text) ?? balance;
  } catch { /* 忽略回读失败 */ }
  const prev = await state.get("ypojie.lastBalance");
  const prevNum = typeof prev === "number" ? prev : Number(prev);
  const delta = afterBalance !== undefined && Number.isFinite(prevNum) ? afterBalance - prevNum : undefined;
  const achieved = "签到成功" +
    (delta !== undefined && delta > 0 ? `，获得 ${delta} 积分` : "") +
    (afterBalance !== undefined ? `，余额 ${afterBalance} 积分` : "");
  log(achieved);
  goal(achieved);
  return { status: "success", message: achieved, logs: [pageText.slice(0, 300), sign.text.slice(0, 300), achieved] };
}

export default { descriptor, run };
