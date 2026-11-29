export default {
  descriptor: {
    id: "ypojie-daily-checkin",
    name: "易破解每日签到",
    mode: "http",
    summary: "用登录 Cookie 请求 WordPress 签到接口，并把可用积分余额作为结果证据。",
    credentials: [{ key: "COOKIE", label: "易破解登录 Cookie", type: "password", required: true }],
    params: [
      { key: "ajaxUrl", label: "签到接口地址", type: "text", required: false, placeholder: "https://www.ypojie.com/wp-admin/admin-ajax.php" },
      { key: "pageUrl", label: "个人中心地址", type: "text", required: false, placeholder: "https://www.ypojie.com/vip" }
    ]
  },
  async run(ctx) {
    const { http, secrets, params, log, state, signal } = ctx;
    const cookie = String(secrets.COOKIE || "").trim();
    if (!cookie) return { status: "failed", message: "缺少登录 Cookie：请在凭证库填入易破解登录 Cookie", logs: "COOKIE 为空" };
    const ajaxUrl = String(params.ajaxUrl || "https://www.ypojie.com/wp-admin/admin-ajax.php");
    const pageUrl = String(params.pageUrl || "https://www.ypojie.com/vip");
    const stopped = () => !!(signal && signal.aborted);
    const parse = (res) => {
      const text = res.text !== undefined ? res.text : (res.data !== undefined ? res.data : (res.json ? JSON.stringify(res.json) : ""));
      const str = typeof text === "string" ? text : JSON.stringify(text ?? {});
      let json = res.json;
      if (!json && typeof res.data === "object" && res.data) json = res.data;
      if (!json) { try { json = JSON.parse(str); } catch (e) { json = undefined; } }
      return { status: res.status, text: str, json };
    };
    const plain = (html) => String(html || "").replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
    const balanceOf = (html) => {
      const m = plain(html).match(/可用余额[^0-9]*([\d.]+)\s*积分/);
      return m ? Number(m[1]) : undefined;
    };
    const fmt = (n) => Number(n).toFixed(2).replace(/\.00$/, "");
    const isAlreadyText = (t) => /已经签|已签|签过|明儿再来|already/i.test(String(t || ""));

    http.setCookieHeader(cookie);
    if (stopped()) return { status: "failed", message: "任务已取消", logs: "" };

    const beforeRes = parse(await http.get(pageUrl, { headers: { Accept: "text/html,application/xhtml+xml", Referer: "https://www.ypojie.com/" }, timeoutMs: 20000 }));
    const beforeText = plain(beforeRes.text);
    if (!/可用余额/.test(beforeText)) {
      return { status: "failed", message: "登录状态失效：请更新易破解登录 Cookie（从浏览器登录后复制完整 Cookie）", logs: beforeRes.text.slice(0, 600) };
    }
    const beforeBalance = balanceOf(beforeRes.text);
    if (beforeBalance !== undefined) await state.set("ypojie.lastBalance", beforeBalance);

    if (/已签到/.test(beforeText)) {
      const msg = "今天已签到，未重复签到" + (beforeBalance !== undefined ? "，余额 " + fmt(beforeBalance) + " 积分" : "");
      log(msg);
      return { status: "already", message: msg, logs: msg };
    }
    if (stopped()) return { status: "failed", message: "任务已取消", logs: "" };

    log("提交签到请求");
    const postRes = parse(await http.post(ajaxUrl, "action=epd_checkin", {
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "X-Requested-With": "XMLHttpRequest",
        Accept: "application/json, text/plain, */*",
        Origin: "https://www.ypojie.com",
        Referer: pageUrl
      },
      timeoutMs: 20000
    }));
    const resultMsg = String(postRes.json && (postRes.json.msg || postRes.json.message) || "");
    const evidence = postRes.text.slice(0, 500);
    log("签到接口状态 " + postRes.status + "，响应 " + evidence);
    const okStatus = postRes.json && String(postRes.json.status) === "200";
    const success = postRes.status >= 200 && postRes.status < 300 && (okStatus || /签到成功|success/i.test(resultMsg));
    if (!success) {
      if (isAlreadyText(resultMsg + postRes.text) || String(postRes.json && postRes.json.status) === "201") {
        const msg = "今天已签到，未重复签到" + (beforeBalance !== undefined ? "，余额 " + fmt(beforeBalance) + " 积分" : "");
        log(msg);
        return { status: "already", message: msg, logs: evidence };
      }
      return { status: "failed", message: "签到失败：" + (resultMsg || ("HTTP " + postRes.status)) + "；请检查 Cookie 是否过期或签到接口是否变更", logs: evidence };
    }

    let afterBalance = beforeBalance;
    let afterText = "";
    try {
      const afterRes = parse(await http.get(pageUrl, { headers: { Accept: "text/html,application/xhtml+xml", Referer: "https://www.ypojie.com/" }, timeoutMs: 20000 }));
      afterText = plain(afterRes.text);
      const b = balanceOf(afterRes.text);
      if (b !== undefined) afterBalance = b;
    } catch (e) {
      log("回读余额失败：" + String(e));
    }

    const stored = await state.get("ypojie.lastBalance");
    const prev = typeof stored === "number" ? stored : Number(stored);
    const delta = afterBalance !== undefined && Number.isFinite(prev) ? afterBalance - prev : undefined;
    const achieved = "签到成功" + (delta !== undefined && delta > 0 ? "，获得 " + fmt(delta) + " 积分" : "") + (afterBalance !== undefined ? "，余额 " + fmt(afterBalance) + " 积分" : "");
    log(achieved);
    return ctx.goal(achieved);
  }
};