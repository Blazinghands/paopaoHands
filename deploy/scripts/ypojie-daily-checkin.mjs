// 易破解（ypojie.com）每日签到：浏览器模式
// 站点启用了 BotBlocker 反爬（纯 HTTP 会被 JS 挑战拦截），因此用真实 Chromium
// 打开页面自动通过挑战；Cookie 失效时尝试账号密码登录，但登录表单受 z602 点选验证保护，
// 遇到人工验证时会明确提示使用面板的「手动延长登录」更新 Cookie。
// WordPress + erphpdown：POST /wp-admin/admin-ajax.php { action: epd_checkin }

export const descriptor = {
  id: "ypojie-daily-checkin",
  name: "易破解每日签到",
  mode: "browser",
  summary: "用浏览器自动通过站点反爬挑战并签到；Cookie 失效且站点要求人工验证时，提示通过「手动延长登录」更新。",
  credentials: [
    { key: "USERNAME", label: "账号（邮箱，推荐）", type: "text", required: true, placeholder: "name@example.com" },
    { key: "PASSWORD", label: "密码", type: "password", required: true },
    { key: "COOKIE", label: "登录 Cookie", type: "password", required: true, placeholder: "通过「手动延长登录」或手动登录后复制" }
  ],
  params: [
    { key: "ajaxUrl", label: "签到接口", type: "text", required: false, placeholder: "https://www.ypojie.com/wp-admin/admin-ajax.php" },
    { key: "pageUrl", label: "个人中心", type: "text", required: false, placeholder: "https://www.ypojie.com/vip" }
  ]
};

const STATE_COOKIES = "ypojie.cookies";
const STATE_BALANCE = "ypojie.lastBalance";
const STATE_SECRET_HASH = "ypojie.secretHash";
const WP_LOGGED_IN = /^wordpress_logged_in_/;
const WP_SEC = /^wordpress_sec_/;
const MANUAL_VERIFY_MESSAGE =
  "站点登录需要人工点选验证，无法自动登录。请到「登录信息」页点击「手动延长登录」，在内置浏览器里完成一次登录；保存后签到会自动恢复。";

function plain(text) {
  return String(text || "").replace(/\s+/g, " ").trim();
}

function fnv1a(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16) + ":" + text.length;
}

function decodeCookieValue(value) {
  try {
    return decodeURIComponent(String(value || ""));
  } catch {
    return String(value || "");
  }
}

function cookieToken(value) {
  const fields = decodeCookieValue(value).split("|");
  return fields.length >= 4 ? fields[2] : "";
}

function isWordPressAuth(name) {
  return WP_LOGGED_IN.test(name) || WP_SEC.test(name);
}

function parseCookieHeader(raw, host) {
  const cookies = [];
  for (const part of String(raw || "").split(";")) {
    const item = part.trim();
    if (!item) continue;
    const eq = item.indexOf("=");
    if (eq <= 0) continue;
    const name = item.slice(0, eq).trim();
    const value = item.slice(eq + 1).trim();
    if (name) cookies.push({ name, value, domain: host, path: "/" });
  }
  return cookies;
}

function pickAuthCookies(cookies) {
  const list = Array.isArray(cookies) ? cookies : [];
  const loggedIns = list.filter((cookie) => WP_LOGGED_IN.test(cookie.name));
  const rootLoggedIn = loggedIns.find((cookie) => !cookie.path || cookie.path === "/") || loggedIns[0];
  if (!rootLoggedIn) return null;
  const token = cookieToken(rootLoggedIn.value);
  const secs = list.filter((cookie) => WP_SEC.test(cookie.name));
  const sec = secs.find((cookie) => cookieToken(cookie.value) === token) || secs[0];
  return {
    loggedIn: { name: rootLoggedIn.name, value: rootLoggedIn.value },
    sec: sec ? { name: sec.name, value: sec.value } : null
  };
}

function pickNonAuthCookies(cookies, host) {
  const target = host.toLowerCase();
  return (Array.isArray(cookies) ? cookies : [])
    .filter((cookie) => cookie && cookie.name && !isWordPressAuth(cookie.name))
    .filter((cookie) => {
      const domain = String(cookie.domain || "").replace(/^\./, "").toLowerCase();
      return !domain || domain === target || target.endsWith("." + domain);
    })
    .map((cookie) => ({
      name: cookie.name,
      value: cookie.value,
      domain: cookie.domain || host,
      path: cookie.path || "/",
      ...(typeof cookie.expires === "number" && cookie.expires > 0 ? { expires: cookie.expires } : {}),
      ...(cookie.httpOnly ? { httpOnly: true } : {}),
      ...(cookie.secure ? { secure: true } : {}),
      ...(cookie.sameSite ? { sameSite: cookie.sameSite } : {})
    }));
}

function canonicalAuthCookies(auth, host) {
  if (!auth) return [];
  const cookies = [{ name: auth.loggedIn.name, value: auth.loggedIn.value, domain: host, path: "/" }];
  if (auth.sec) {
    // WordPress 会在这些路径写入同一份 wordpress_sec Cookie，旧路径 Cookie 必须一并覆盖。
    for (const path of ["/", "/wp-admin", "/wp-content/plugins"]) {
      cookies.push({ name: auth.sec.name, value: auth.sec.value, domain: host, path });
    }
  }
  return cookies;
}

function balanceOf(text) {
  const m = String(text || "").match(/可用余额[^0-9]*([\d.]+)\s*积分/);
  return m ? Number(m[1]) : undefined;
}

export async function run(ctx) {
  const { params, secrets, log, state, goal, signal } = ctx;
  const ajaxUrl = String(params.ajaxUrl || "https://www.ypojie.com/wp-admin/admin-ajax.php");
  const pageUrl = String(params.pageUrl || "https://www.ypojie.com/vip");
  const origin = "https://www.ypojie.com";
  const host = new URL(pageUrl).hostname || "www.ypojie.com";
  const user = String(secrets.USERNAME || "").trim();
  const password = String(secrets.PASSWORD || "");
  const secretCookie = String(secrets.COOKIE || "").trim();
  const secretHash = fnv1a(secretCookie);

  if (!user || !password) {
    return { status: "failed", message: "缺少账号密码：请在凭证库填写易破解 USERNAME / PASSWORD" };
  }
  if (signal?.aborted) return { status: "failed", message: "任务已取消" };

  const session = await ctx.browser();
  const { page, context } = session;
  const waitPage = async () => {
    await page.waitForFunction(
      () => /可用余额|用户名或邮箱/.test(document.body ? document.body.innerText : ""),
      undefined,
      { timeout: 45_000 }
    );
  };
  const saveCookies = async () => {
    try {
      await state.set(STATE_COOKIES, await context.cookies());
      await state.set(STATE_SECRET_HASH, secretHash);
    } catch {
      /* 保存刷新后的 Cookie 失败不影响本次结果 */
    }
  };

  try {
    page.setDefaultTimeout(30_000);

    let saved = [];
    try { saved = (await state.get(STATE_COOKIES)) || []; } catch { saved = []; }
    let savedHash = "";
    try { savedHash = String((await state.get(STATE_SECRET_HASH)) || ""); } catch { savedHash = ""; }

    const secretCookies = parseCookieHeader(secretCookie, host);
    const reuseSaved = Array.isArray(saved) && saved.length > 0 && savedHash === secretHash && pickAuthCookies(saved) !== null;
    const auth = pickAuthCookies(reuseSaved ? saved : secretCookies) || pickAuthCookies(secretCookies);
    const stateNonAuth = pickNonAuthCookies(saved, host);
    const secretNonAuth = pickNonAuthCookies(secretCookies, host);
    const nonAuthMap = new Map();
    for (const cookie of [...stateNonAuth, ...secretNonAuth]) {
      nonAuthMap.set(cookie.name + "|" + cookie.domain + "|" + cookie.path, cookie);
    }
    const cookiesToAdd = [...nonAuthMap.values(), ...canonicalAuthCookies(auth, host)];
    if (cookiesToAdd.length > 0) {
      try { await context.addCookies(cookiesToAdd); } catch { /* 忽略格式异常的 Cookie */ }
    }

    await page.goto(pageUrl, { waitUntil: "domcontentloaded", timeout: 45_000 });
    await waitPage();

    let bodyText = await page.locator("body").innerText();
    const needLogin = /用户名或邮箱/.test(bodyText) || (await page.$("#loginform")) !== null;

    if (needLogin) {
      log("登录 Cookie 已失效或被站点强制退出，尝试账号密码自动登录");
      await page.goto(origin + "/wp-login.php", { waitUntil: "domcontentloaded", timeout: 45_000 });
      await waitPage();
      await page.fill("#user_login", user);
      await page.fill("#user_pass", password);
      const navigation = page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 15_000 }).catch(() => undefined);
      await page.click("#wp-submit");
      const captcha = await page.locator(".z602-form-captcha-modal").first()
        .waitFor({ state: "visible", timeout: 1500 })
        .then(() => true)
        .catch(() => false);
      if (captcha) {
        log("自动登录被站点人工验证拦截（z602 点选验证码）");
        return { status: "failed", message: MANUAL_VERIFY_MESSAGE };
      }
      await navigation;
      await page.waitForTimeout(1200);
      bodyText = await page.locator("body").innerText();
      if (/用户名或邮箱/.test(bodyText) || /ERROR/i.test(bodyText) || (await page.$("#loginform")) !== null) {
        const hint = /ERROR/i.test(bodyText) ? "账号或密码错误" : "登录未成功";
        log("自动登录失败：" + hint);
        return { status: "failed", message: "自动登录失败：" + hint + "，请检查账号密码凭证，或通过「手动延长登录」完成登录。" };
      }
      log("账号密码登录成功，已取得登录态");
      await page.goto(pageUrl, { waitUntil: "domcontentloaded", timeout: 45_000 });
      await waitPage();
      bodyText = await page.locator("body").innerText();
    }

    if (!/可用余额/.test(bodyText)) {
      log("页面未显示可用余额：" + plain(bodyText).slice(0, 300));
      return { status: "failed", message: "登录状态失效：请通过「登录信息」页的「手动延长登录」重新登录 ypojie.com。" };
    }

    const balance = balanceOf(bodyText);
    if (balance !== undefined) await state.set(STATE_BALANCE, balance);

    if (/已签到/.test(bodyText)) {
      await saveCookies();
      const message = "今天已签到，未重复签到" + (balance !== undefined ? `，余额 ${balance} 积分` : "");
      log(message);
      return { status: "already", message, logs: plain(bodyText).slice(0, 500) };
    }

    log("提交签到请求");
    const sign = await page.evaluate(async (url) => {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
          "X-Requested-With": "XMLHttpRequest"
        },
        body: "action=epd_checkin",
        credentials: "include"
      });
      const text = await res.text();
      let json;
      try { json = JSON.parse(text); } catch { json = undefined; }
      return { status: res.status, text, json };
    }, ajaxUrl);

    const apiStatus = String(sign.json?.status ?? "");
    const msg = String(sign.json?.msg ?? sign.json?.message ?? "");
    log("签到接口状态 " + sign.status + "，响应 " + String(sign.text || "").slice(0, 300));

    const already = apiStatus === "201" || /已经签|已签|签过|明儿再来|already/i.test(msg);
    if (already) {
      await saveCookies();
      const message = msg || "今日已签到";
      log("接口返回今日已签到：" + message);
      return { status: "already", message, logs: String(sign.text || "").slice(0, 500) };
    }
    const ok = sign.status >= 200 && sign.status < 300 && (apiStatus === "200" || /签到成功|success|ok/i.test(msg));
    if (!ok) {
      await saveCookies();
      return {
        status: "failed",
        message: "签到失败：" + (msg || "HTTP " + sign.status) + "；若提示登录失效请通过「手动延长登录」重新登录 ypojie.com。",
        logs: String(sign.text || "").slice(0, 500)
      };
    }

    let afterBalance = balance;
    try {
      await page.goto(pageUrl, { waitUntil: "domcontentloaded", timeout: 45_000 });
      await waitPage();
      const afterText = await page.locator("body").innerText();
      afterBalance = balanceOf(afterText) ?? balance;
    } catch { /* 忽略回读失败 */ }
    await saveCookies();

    const prev = await state.get(STATE_BALANCE);
    const prevNum = typeof prev === "number" ? prev : Number(prev);
    const delta = afterBalance !== undefined && Number.isFinite(prevNum) ? afterBalance - prevNum : undefined;
    const achieved = "签到成功" +
      (delta !== undefined && delta > 0 ? `，获得 ${delta} 积分` : "") +
      (afterBalance !== undefined ? `，余额 ${afterBalance} 积分` : "");
    log(achieved);
    goal(achieved);
    return { status: "success", message: achieved, logs: achieved };
  } catch (error) {
    const message = "执行异常：" + (error && error.message ? error.message : String(error));
    log(message);
    return { status: "failed", message };
  } finally {
    await session.close();
  }
}

export default { descriptor, run };
