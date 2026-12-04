// 易破解（ypojie.com）每日签到：浏览器模式
// 站点启用了 BotBlocker 反爬（纯 HTTP 会被 JS 挑战拦截），因此用真实 Chromium
// 打开页面自动通过挑战；Cookie 失效时自动用账号密码登录，无需手动更新 Cookie。
// WordPress + erphpdown：POST /wp-admin/admin-ajax.php { action: epd_checkin }

export const descriptor = {
  id: "ypojie-daily-checkin",
  name: "易破解每日签到",
  mode: "browser",
  summary: "用浏览器自动通过站点反爬挑战并签到，Cookie 失效时自动用账号密码重新登录，无需手动维护 Cookie。",
  credentials: [
    { key: "USERNAME", label: "账号（邮箱，推荐）", type: "text", required: true, placeholder: "2395819973@qq.com" },
    { key: "PASSWORD", label: "密码", type: "password", required: true },
    { key: "COOKIE", label: "登录 Cookie（可选，一般留空）", type: "password", required: false, placeholder: "留空则由浏览器自动登录" }
  ],
  params: [
    { key: "ajaxUrl", label: "签到接口", type: "text", required: false, placeholder: "https://www.ypojie.com/wp-admin/admin-ajax.php" },
    { key: "pageUrl", label: "个人中心", type: "text", required: false, placeholder: "https://www.ypojie.com/vip" }
  ]
};

const STATE_COOKIES = "ypojie.cookies";
const STATE_BALANCE = "ypojie.lastBalance";

function plain(text) {
  return String(text || "").replace(/\s+/g, " ").trim();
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
  const user = String(secrets.USERNAME || "").trim();
  const password = String(secrets.PASSWORD || "");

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

  try {
    page.setDefaultTimeout(30_000);

    // 复用上次的 Cookie，避免每次都走登录
    let saved = [];
    try { saved = (await state.get(STATE_COOKIES)) || []; } catch { saved = []; }
    if (Array.isArray(saved) && saved.length > 0) {
      try { await context.addCookies(saved); } catch { /* 忽略失效 Cookie */ }
    }

    await page.goto(pageUrl, { waitUntil: "domcontentloaded", timeout: 45_000 });
    await waitPage();

    let bodyText = await page.locator("body").innerText();
    const needLogin = /用户名或邮箱/.test(bodyText) || (await page.$("#loginform")) !== null;

    if (needLogin) {
      log("Cookie 无效或已过期，使用账号密码自动登录");
      await page.goto(origin + "/wp-login.php", { waitUntil: "domcontentloaded", timeout: 45_000 });
      await waitPage();
      await page.fill("#user_login", user);
      await page.fill("#user_pass", password);
      await Promise.all([
        page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 45_000 }).catch(() => undefined),
        page.click("#wp-submit")
      ]);
      await page.waitForTimeout(1500);
      bodyText = await page.locator("body").innerText();
      if (/用户名或邮箱/.test(bodyText) || /ERROR/i.test(bodyText)) {
        const hint = /ERROR/i.test(bodyText) ? "账号或密码错误" : "登录未成功";
        log("自动登录失败：" + hint);
        return { status: "failed", message: "自动登录失败：" + hint + "，请检查账号密码凭证" };
      }
      log("账号密码登录成功，已取得登录态");
      await state.set(STATE_COOKIES, await context.cookies());
      await page.goto(pageUrl, { waitUntil: "domcontentloaded", timeout: 45_000 });
      await waitPage();
      bodyText = await page.locator("body").innerText();
    }

    if (!/可用余额/.test(bodyText)) {
      log("页面未显示可用余额：" + plain(bodyText).slice(0, 300));
      return { status: "failed", message: "登录状态失效且自动重登失败：请检查账号密码凭证是否正确" };
    }

    const balance = balanceOf(bodyText);
    if (balance !== undefined) await state.set(STATE_BALANCE, balance);

    if (/已签到/.test(bodyText)) {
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
      const message = msg || "今日已签到";
      log("接口返回今日已签到：" + message);
      return { status: "already", message, logs: String(sign.text || "").slice(0, 500) };
    }
    const ok = sign.status >= 200 && sign.status < 300 && (apiStatus === "200" || /签到成功|success|ok/i.test(msg));
    if (!ok) {
      return {
        status: "failed",
        message: "签到失败：" + (msg || "HTTP " + sign.status) + "；若提示登录失效请检查账号密码凭证",
        logs: String(sign.text || "").slice(0, 500)
      };
    }

    let afterBalance = balance;
    try {
      await page.goto(pageUrl, { waitUntil: "domcontentloaded", timeout: 45_000 });
      await waitPage();
      const afterText = await page.locator("body").innerText();
      afterBalance = balanceOf(afterText) ?? balance;
      await state.set(STATE_COOKIES, await context.cookies());
    } catch { /* 忽略回读失败 */ }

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
