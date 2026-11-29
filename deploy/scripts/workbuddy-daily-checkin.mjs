// WorkBuddy / CodeBuddy 每日签到（HTTP 直连，青龙风格）
// 参考：tslshuli/workbuddy-checkin-public、88lin/workbuddy-auto-signin 等公开实现

export const descriptor = {
  id: "workbuddy-daily-checkin",
  name: "WorkBuddy 每日签到",
  mode: "http",
  summary: "自动领取 WorkBuddy「Buddy 加油站」每日积分：前 6 天 +100，第 7 天 +1000。支持长效令牌自动兑换访问令牌。",
  credentials: [
    { key: "WORKBUDDY_REFRESH_TOKEN", label: "长效令牌 Refresh Token（推荐）", type: "password", required: false, placeholder: "约 60 天有效；5.6.2+ 客户端必用" },
    { key: "WORKBUDDY_ACCESS_TOKEN", label: "短效访问令牌 Access Token", type: "password", required: false, placeholder: "旧版客户端可用，15 分钟级" }
  ],
  params: [
    { key: "domain", label: "接口域名", type: "text", required: false, placeholder: "www.codebuddy.cn" },
    { key: "refresh", label: "兑换访问令牌", type: "boolean", required: false }
  ]
};

const REFRESH_URL = "https://copilot.tencent.com/v2/plugin/auth/token/refresh";
const STATUS_PATH = "/v2/billing/meter/checkin-activity-status";
const CLAIM_PATH = "/v2/billing/meter/daily-checkin";
const BALANCE_KEYS = [
  "total_credits", "total_credit", "total_credit_balance", "credits",
  "total_points", "points_balance", "credit_balance", "balance",
  "remain_credit", "remain_credits", "score", "integral", "totalCredits"
];

function pick(obj, keys) {
  if (!obj || typeof obj !== "object") return undefined;
  for (const key of keys) {
    if (obj[key] !== undefined && obj[key] !== null && obj[key] !== "") return obj[key];
  }
  return undefined;
}

function parseJson(data) {
  try { return JSON.parse(data); } catch { return undefined; }
}

function looksEncrypted(value) {
  return typeof value === "string" && value.trim().startsWith("{") && value.includes("$wbEncrypted");
}

function cleanDomain(value) {
  return String(value || "").replace(/^https?:\/\//, "").replace(/\/+$/, "").trim() || "www.codebuddy.cn";
}

function extractBalance(body) {
  const candidates = [body, body?.data, body?.result, body?.data?.result];
  for (const node of candidates) {
    const value = pick(node, BALANCE_KEYS);
    if (typeof value === "number") return value;
  }
  return undefined;
}

function extractCredit(body) {
  const data = body?.data && typeof body.data === "object" ? body.data : {};
  return pick(body, ["credit", "daily_credit", "today_credit"]) ?? pick(data, ["credit", "daily_credit", "today_credit"]);
}

function extractStreak(body) {
  const data = body?.data && typeof body.data === "object" ? body.data : {};
  return pick(body, ["streak_days", "streak"]) ?? pick(data, ["streak_days", "streak"]);
}

function isAlreadySigned(body) {
  if (!body || typeof body !== "object") return false;
  if (body.today_checked_in === true || body.data?.today_checked_in === true) return true;
  if (String(body.code) === "10001") return true;
  const msg = String(body.msg || body.message || "");
  return msg.includes("已签到") || msg.includes("今天已签") || msg.includes("already");
}

function successCode(body) {
  const code = body?.code === undefined || body?.code === null ? "" : String(body.code);
  return code === "" || code === "0" || code === "200";
}

export async function run(ctx) {
  const { http, secrets, params, log, state, goal, signal } = ctx;

  const envRefresh = secrets.WORKBUDDY_REFRESH_TOKEN || secrets.WB_REFRESH_TOKEN || "";
  const envAccess = secrets.WORKBUDDY_ACCESS_TOKEN || secrets.WORKBUDDY_TOKEN || secrets.WB_ACCESS_TOKEN || "";
  const domain = cleanDomain(params.domain ?? secrets.WORKBUDDY_DOMAIN ?? secrets.WB_DOMAIN);
  const refreshParam = params.refresh;
  const doRefresh = refreshParam === undefined || refreshParam === null
    ? true
    : typeof refreshParam === "boolean" ? refreshParam : String(refreshParam) !== "false" && String(refreshParam) !== "0";
  const base = "https://" + domain;

  let refreshToken = envRefresh;
  const cachedRefresh = await state.get("workbuddy.refreshToken");
  if (cachedRefresh && typeof cachedRefresh === "string") refreshToken = cachedRefresh;

  let accessToken = "";
  let authSource = "";

  if (refreshToken && doRefresh) {
    if (looksEncrypted(refreshToken)) {
      return { status: "failed", message: "长效令牌是 5.6.2+ 加密信封，云端无法解密；请导出明文 refresh token 后更新密钥" };
    }
    log("使用长效令牌兑换访问令牌");
    const resp = await http.post(REFRESH_URL, {}, {
      headers: {
        "X-Refresh-Token": refreshToken,
        "X-Auth-Refresh-Source": "plugin",
        "X-Domain": "copilot.tencent.com"
      },
      timeoutMs: 20_000
    });
    const body = parseJson(resp.data);
    if (resp.status >= 200 && resp.status < 300 && body?.code === 0 && body.data?.accessToken) {
      accessToken = body.data.accessToken;
      authSource = "refresh_token";
      const rotated = body.data.refreshToken;
      if (rotated && typeof rotated === "string" && rotated !== refreshToken) {
        await state.set("workbuddy.refreshToken", rotated);
        log("长效令牌已轮换，新令牌已缓存");
      }
      log("访问令牌兑换成功（有效期较短，不落日志）");
    } else {
      const msg = body?.msg || body?.message || ("HTTP " + resp.status);
      log("长效令牌兑换失败：" + msg + "；尝试短效令牌");
    }
  }

  if (!accessToken && envAccess) {
    if (looksEncrypted(envAccess)) {
      return { status: "failed", message: "访问令牌是加密信封，无法使用；请改用明文长效令牌" };
    }
    accessToken = envAccess;
    authSource = "access_token";
    log("使用短效访问令牌");
  }

  if (!accessToken) {
    return { status: "failed", message: "缺少凭证：请配置 WORKBUDDY_REFRESH_TOKEN（推荐）或 WORKBUDDY_ACCESS_TOKEN" };
  }
  const authHeaders = { Authorization: "Bearer " + accessToken };

  const statusResp = await http.post(base + STATUS_PATH, {}, { headers: authHeaders, timeoutMs: 20_000 });
  const statusBody = parseJson(statusResp.data);
  if (statusResp.status === 401 || statusResp.status === 403 || String(statusBody?.code) === "10085") {
    return { status: "failed", message: "鉴权失败（令牌过期或域名错误）；请更新 WorkBuddy 长效令牌" };
  }
  const balance = extractBalance(statusBody);
  const streak = extractStreak(statusBody);

  if (isAlreadySigned(statusBody)) {
    const parts = ["今日已签到，跳过"];
    if (streak) parts.push("连续第 " + streak + " 天");
    if (balance !== undefined) parts.push("当前积分 " + balance);
    const todayCredit = extractCredit(statusBody);
    if (todayCredit !== undefined) goal("+" + todayCredit + " 积分");
    log(parts.join("，"));
    return { status: "already", message: parts.join("，") };
  }

  log("提交每日签到请求");
  const claimResp = await http.post(base + CLAIM_PATH, {}, { headers: authHeaders, timeoutMs: 20_000 });
  const claimBody = parseJson(claimResp.data);

  if (isAlreadySigned(claimBody)) {
    log("接口返回今日已签到");
    return { status: "already", message: "今日已签到（接口返回）" };
  }

  if (claimResp.status >= 200 && claimResp.status < 300 && successCode(claimBody)) {
    const credit = extractCredit(claimBody) ?? 100;
    const newBalance = extractBalance(claimBody) ?? balance;
    const parts = ["签到成功，+" + credit + " 积分"];
    if (streak) parts.push("连续第 " + streak + " 天");
    if (newBalance !== undefined) parts.push("当前积分 " + newBalance);
    const message = parts.join("，");
    log(message);
    goal("+" + credit + " 积分");
    return { status: "success", message };
  }

  const msg = claimBody?.msg || claimBody?.message || ("HTTP " + claimResp.status);
  log("签到失败：" + msg);
  return { status: "failed", message: "签到失败：" + msg };
}

export default { descriptor, run };
