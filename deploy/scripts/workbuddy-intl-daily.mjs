// WorkBuddy 国际版每日活跃（www.workbuddy.ai，Google 账号登录）
// 国际版不是国内「签到领积分」，而是成长中心活跃链路：
//   探测签到活动 -> 活跃上报(/v2/report) -> 网页会话(/console/as/conversations/) -> 积分回读
// 当日活跃计数只认网页会话，连登由 /v2/report 点亮。

export const descriptor = {
  id: "workbuddy-intl-daily",
  name: "WorkBuddy 国际版每日活跃",
  mode: "http",
  summary: "国际版 www.workbuddy.ai 每日活跃：自动续期令牌、上报连登、建网页会话点亮当日活跃，并回读积分余额。",
  credentials: [
    { key: "WORKBUDDY_INTL_REFRESH_TOKEN", label: "国际版 Refresh Token（推荐）", type: "password", required: false, placeholder: "device flow 获取，长效" },
    { key: "WORKBUDDY_INTL_ACCESS_TOKEN", label: "国际版 Access Token", type: "password", required: false, placeholder: "device flow 获取的短效令牌" },
    { key: "WORKBUDDY_INTL_USER_ID", label: "国际版 User ID（可选）", type: "text", required: false, placeholder: "JWT 里的 sub，不填自动解出" }
  ],
  params: [
    { key: "claim", label: "活动开放时领取签到奖励", type: "boolean", required: false },
    { key: "activity", label: "点亮活跃链路（上报+网页会话）", type: "boolean", required: false }
  ]
};

const BASE = "https://www.workbuddy.ai";
const CLI_UA = "WorkBuddy/5.5.2 WorkBuddy AI/5.5.2 CLI/2.137.1";
const WEB_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36";
const MODELS = ["deepseek-v4.1-flash", "hy3", "hy4-preview", "hy4-preview-f"];
const REFRESH_PATH = "/v2/plugin/auth/token/refresh";
const STATUS_PATH = "/billing/meter/checkin-activity-status";
const CLAIM_PATH = "/v2/billing/meter/daily-checkin";
const REPORT_PATH = "/v2/report";
const CONV_PATH = "/console/as/conversations/";
const HEATMAP_PATH = "/activity/growth/heatmap";
const STREAK_PATH = "/activity/growth/streak";
const BALANCE_PATH = "/billing/meter/get-user-resource-summary";

function parseJson(data) {
  try { return JSON.parse(data); } catch { return undefined; }
}
function str(value) { return value === undefined || value === null ? "" : String(value); }
function asBool(value, fallback = true) {
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value === "boolean") return value;
  return !["false", "0", "no", "off"].includes(str(value).toLowerCase());
}
function msgOf(body) {
  return str(body && (body.msg || body.message || body.error || body.errMsg));
}
function success(body) {
  const code = body && body.code !== undefined && body.code !== null ? str(body.code) : "0";
  return code === "0" || code === "200" || code === "";
}
function uidFromJwt(token) {
  try {
    const part = String(token).split(".")[1];
    if (!part) return "";
    const payload = JSON.parse(Buffer.from(part.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
    return str(payload.sub || payload.user_id || payload.userId);
  } catch { return ""; }
}
function apiHeaders(token, uid) {
  const h = {
    "Content-Type": "application/json",
    "Accept": "application/json",
    "User-Agent": CLI_UA,
    "X-IDE-Type": "WorkBuddy",
    "X-IDE-Name": "WorkBuddy AI",
    "X-IDE-Version": "5.5.2",
    "X-Product": "WorkBuddy AI",
    "Authorization": "Bearer " + token
  };
  if (uid) h["X-User-Id"] = uid;
  return h;
}
function webHeaders(token, uid) {
  return {
    "Content-Type": "application/json",
    "Accept": "application/json, text/plain, */*",
    "User-Agent": WEB_UA,
    "Origin": BASE,
    "Referer": BASE + "/app",
    "Authorization": "Bearer " + token,
    "X-User-Id": uid
  };
}
function balanceOf(body) {
  const data = body && typeof body.data === "object" ? body.data : {};
  if (data.TotalCredits !== undefined) {
    const n = Number(data.TotalCredits);
    if (Number.isFinite(n)) return n;
  }
  if (data.TotalCredits === undefined || data.TotalCredits === "") return undefined;
  return undefined;
}
function creditOf(body) {
  const data = body && typeof body.data === "object" ? body.data : {};
  const candidates = [body && body.credit, data.credit, data.today_credit, data.daily_credit, data.reward, data.amount];
  for (const value of candidates) {
    const n = Number(value);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return undefined;
}
function isAlready(body) {
  if (!body || typeof body !== "object") return false;
  const data = body.data && typeof body.data === "object" ? body.data : {};
  if (data.today_checked_in === true || body.today_checked_in === true) return true;
  const message = msgOf(body).toLowerCase();
  return message.includes("已签") || message.includes("已领") || message.includes("already");
}

export async function run(ctx) {
  const { http, secrets, params, log, state, goal, signal } = ctx;

  let refreshToken = str(secrets.WORKBUDDY_INTL_REFRESH_TOKEN);
  let accessToken = str(secrets.WORKBUDDY_INTL_ACCESS_TOKEN);
  const cachedRefresh = await state.get("workbuddy-intl.refreshToken");
  if (cachedRefresh && str(cachedRefresh)) refreshToken = str(cachedRefresh);
  if (signal && signal.aborted) return { status: "failed", message: "任务已取消" };

  if (refreshToken) {
    log("使用国际版长效令牌兑换访问令牌");
    try {
      const resp = await http.post(BASE + REFRESH_PATH, {}, {
        headers: {
          "Content-Type": "application/json",
          "X-Refresh-Token": refreshToken,
          "X-Auth-Refresh-Source": "plugin"
        },
        timeoutMs: 20_000
      });
      const body = parseJson(resp.data);
      if (resp.status >= 200 && resp.status < 300 && success(body) && body && body.data && body.data.accessToken) {
        accessToken = str(body.data.accessToken);
        const rotated = str(body.data.refreshToken);
        if (rotated && rotated !== refreshToken) {
          await state.set("workbuddy-intl.refreshToken", rotated);
          log("长效令牌已轮换，新令牌已缓存");
        } else {
          log("访问令牌兑换成功");
        }
      } else {
        log("长效令牌兑换失败：" + (msgOf(body) || "HTTP " + resp.status) + "；尝试短效令牌");
      }
    } catch (error) {
      log("长效令牌兑换异常：" + String(error && error.message ? error.message : error));
    }
  }

  if (!accessToken) {
    return { status: "failed", message: "缺少国际版凭证：请配置 WORKBUDDY_INTL_REFRESH_TOKEN（推荐）或 WORKBUDDY_INTL_ACCESS_TOKEN" };
  }
  const uid = str(secrets.WORKBUDDY_INTL_USER_ID) || uidFromJwt(accessToken);
  if (!uid) return { status: "failed", message: "无法从令牌解析 User ID，请在凭证中填写 WORKBUDDY_INTL_USER_ID" };
  const headers = apiHeaders(accessToken, uid);

  const balanceResp = await http.post(BASE + BALANCE_PATH, {}, { headers, timeoutMs: 20_000 });
  const before = balanceOf(parseJson(balanceResp.data));

  const statusResp = await http.post(BASE + STATUS_PATH, {}, { headers, timeoutMs: 20_000 });
  const statusBody = parseJson(statusResp.data);
  if (statusResp.status === 401 || statusResp.status === 403 || str(statusBody && statusBody.code) === "10085") {
    return { status: "failed", message: "国际版鉴权失败（令牌过期或账号受限）；请重新授权" };
  }
  const data = statusBody && typeof statusBody.data === "object" ? statusBody.data : {};
  const active = data.active === true;
  const checked = data.today_checked_in === true;
  const dailyCredit = Number(data.daily_credit || 0) || 0;

  const notes = [];
  let claimed = false;
  if (checked || isAlready(statusBody)) {
    notes.push("签到活动今日已领取");
  } else if (active && asBool(params.claim, true)) {
    log("签到活动已开放，领取每日奖励");
    try {
      const claimResp = await http.post(BASE + CLAIM_PATH, {}, { headers, timeoutMs: 20_000 });
      const claimBody = parseJson(claimResp.data);
      if (isAlready(claimBody)) {
        notes.push("签到活动今日已领取");
        claimed = true;
      } else if (claimResp.status >= 200 && claimResp.status < 300 && success(claimBody)) {
        const gained = creditOf(claimBody) || dailyCredit;
        notes.push("签到领取成功" + (gained ? " +" + gained + " 积分" : ""));
        claimed = true;
      } else {
        notes.push("签到领取失败：" + (msgOf(claimBody) || "HTTP " + claimResp.status));
      }
    } catch (error) {
      notes.push("签到领取异常：" + String(error && error.message ? error.message : error));
    }
  } else {
    notes.push("签到活动未开放（国际版常态，不影响成长活跃）");
  }

  let reported = false;
  let webOk = false;
  let streakDays = 0;
  let todayActive = false;
  if (asBool(params.activity, true)) {
    const requestId = crypto.randomUUID();
    const event = {
      eventCode: "chat_request_send",
      timestamp: Date.now(),
      reportDelay: 0,
      mode: "craft",
      conversationId: requestId,
      requestId,
      inputLength: 2,
      requestModelId: MODELS[0],
      requestModelName: "DeepSeek V4.1 Flash",
      isPlan: false,
      isAutoExecuteTerminal: false,
      isAutoModify: false,
      codebaseEnable: false,
      maxToken: 0,
      maxSteps: 0,
      temperature: 0,
      maxRetries: 0,
      mentionContexts: [],
      knowledgeId: [],
      knowledgeName: [],
      codebaseId: "",
      mentionContextCount: 0,
      command: "",
      expertId: "",
      recommendId: "",
      skillId: "",
      skillCount: 0,
      totalCount: 0,
      fileUri: "",
      presentAt: Date.now(),
      traceId: "",
      rootRequestId: requestId,
      parentConversationId: requestId,
      agentName: "default",
      agentType: "conversation",
      userId: uid
    };
    try {
      const reportResp = await http.post(BASE + REPORT_PATH, [event], { headers, timeoutMs: 20_000 });
      const reportBody = parseJson(reportResp.data);
      reported = reportResp.status >= 200 && reportResp.status < 300 && success(reportBody);
      log(reported ? "连登活跃已上报" : "连登活跃上报失败：" + (msgOf(reportBody) || "HTTP " + reportResp.status));
    } catch (error) {
      log("连登活跃上报异常：" + String(error && error.message ? error.message : error));
    }

    let lastConvError = "";
    for (const model of MODELS) {
      try {
        const convResp = await http.post(BASE + CONV_PATH, {
          prompt: "Hi",
          model,
          conversationOrigin: "workbuddy-app",
          plugins: [{ name: "weixinpay", marketplace: "codebuddy-builtin" }]
        }, { headers: webHeaders(accessToken, uid), timeoutMs: 30_000 });
        const convBody = parseJson(convResp.data);
        if (convResp.status >= 200 && convResp.status < 300 && success(convBody) && (convBody.data && convBody.data.id)) {
          webOk = true;
          log("网页会话已建立，当日活跃已点亮（模型 " + model + "）");
          break;
        }
        lastConvError = msgOf(convBody) || "HTTP " + convResp.status;
      } catch (error) {
        lastConvError = String(error && error.message ? error.message : error);
      }
    }
    if (!webOk) log("网页会话建立失败：" + (lastConvError || "所有模型均失败"));

    try {
      const heatResp = await http.get(BASE + HEATMAP_PATH, { headers, timeoutMs: 20_000 });
      const heatBody = parseJson(heatResp.data);
      todayActive = !!(heatBody && heatBody.data && heatBody.data.today && heatBody.data.today.is_active);
    } catch (error) {
      log("热力图回读异常：" + String(error && error.message ? error.message : error));
    }
    try {
      const streakResp = await http.get(BASE + STREAK_PATH, { headers, timeoutMs: 20_000 });
      const streakBody = parseJson(streakResp.data);
      streakDays = Number(streakBody && streakBody.data && streakBody.data.streak && streakBody.data.streak.days) || 0;
    } catch (error) {
      log("连登回读异常：" + String(error && error.message ? error.message : error));
    }
  }

  const afterResp = await http.post(BASE + BALANCE_PATH, {}, { headers, timeoutMs: 20_000 });
  const after = balanceOf(parseJson(afterResp.data));
  const delta = before !== undefined && after !== undefined ? after - before : undefined;
  if (delta !== undefined && delta > 0) notes.push("积分余额 +" + delta);
  if (reported || webOk) notes.push("成长活跃已更新" + (todayActive ? "（今日已活跃）" : ""));
  if (streakDays > 0) notes.push("连登 " + streakDays + " 天");
  if (after !== undefined) notes.push("余额 " + after + " 积分");

  const message = notes.join("，") || "国际版每日活跃已完成";
  log(message);
  goal(str(before !== undefined && after !== undefined ? delta + " 积分变化，余额 " + after : after !== undefined ? "余额 " + after : "活跃已更新"));
  if (!claimed && !reported && !webOk) {
    return { status: "failed", message: "活跃链路未成功：" + message };
  }
  return { status: "success", message };
}

export default { descriptor, run };
