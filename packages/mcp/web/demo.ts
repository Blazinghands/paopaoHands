import type {
  DailyStat,
  RunItem,
  ScriptItem,
  ScriptStat,
  SecretItem,
  StatsData,
  TaskItem,
  ToolCallResponse
} from "./types";
import { asNumber, asString, clamp, isRecord, percentText } from "./format";

const SERVER_TZ = "Asia/Shanghai";

function seeded(seed: number): number {
  let t = (seed + 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function shufflePick<T>(items: T[], seed: number): T | undefined {
  if (items.length === 0) return undefined;
  return items[Math.floor(seeded(seed) * items.length) % items.length];
}

function isoAtLocal(base: Date, offsetDays: number, hour: number, minute: number): string {
  const date = new Date(base.getFullYear(), base.getMonth(), base.getDate() + offsetDays, hour, minute, 0, 0);
  return date.toISOString();
}

function nextDailyRun(hour: number, minute: number, now = new Date()): string {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute, 0, 0);
  if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 1);
  return next.toISOString();
}

function zonedDayKey(ms: number, offsetMinutes = 480): string {
  const date = new Date(ms + offsetMinutes * 60_000);
  return date.toISOString().slice(0, 10);
}

/* ------------------------------------------------------------------ */
/* 演示数据                                                            */
/* ------------------------------------------------------------------ */

const SCRIPTS: ScriptItem[] = [
  {
    id: "minimax-signin",
    name: "MiniMax 每日签到",
    mode: "browser",
    summary: "打开 MiniMax 活动页并领取每日积分。",
    builtin: false,
    params: [{ key: "url", label: "活动页地址", type: "text", required: true, placeholder: "https://platform.minimaxi.com/activity" }],
    credentials: [{ key: "COOKIE", label: "Cookie", type: "password", required: true }]
  },
  {
    id: "bilibili-signin",
    name: "B 站每日签到",
    mode: "http",
    summary: "调用 B 站签到接口，自动识别已签到状态。",
    builtin: false,
    params: [],
    credentials: [{ key: "COOKIE", label: "Cookie", type: "password", required: true }]
  },
  {
    id: "aliyun-drive",
    name: "阿里云盘签到",
    mode: "http",
    summary: "每日签到领取容量奖励。",
    builtin: false,
    params: [],
    credentials: [{ key: "COOKIE", label: "Cookie", type: "password", required: true }]
  },
  {
    id: "http-generic",
    name: "通用 HTTP 签到",
    mode: "http",
    summary: "携带 Cookie 请求指定地址，按响应关键字判定结果。",
    builtin: true,
    params: [
      { key: "url", label: "请求地址", type: "text", required: true, placeholder: "https://example.com/api/checkin" },
      { key: "method", label: "方法", type: "select", options: ["POST", "GET"] },
      { key: "body", label: "请求体（JSON）", type: "text", placeholder: "{}" },
      { key: "successText", label: "成功关键字", type: "text" },
      { key: "alreadyText", label: "已签到关键字", type: "text" },
      { key: "failText", label: "失败关键字", type: "text" }
    ],
    credentials: [{ key: "COOKIE", label: "Cookie", type: "password", required: true }]
  },
  {
    id: "browser-generic",
    name: "通用浏览器签到",
    mode: "browser",
    summary: "用真实浏览器打开页面并点击签到按钮，适合依赖 JavaScript 的站点。",
    builtin: true,
    params: [
      { key: "url", label: "页面地址", type: "text", required: true, placeholder: "https://example.com/checkin" },
      { key: "clickSelector", label: "点击选择器", type: "text", placeholder: "button.checkin" },
      { key: "waitMs", label: "等待毫秒", type: "number", placeholder: "1500" },
      { key: "successText", label: "成功关键字", type: "text" },
      { key: "alreadyText", label: "已签到关键字", type: "text" }
    ],
    credentials: [
      { key: "COOKIE", label: "Cookie", type: "password" },
      { key: "STORAGE_STATE", label: "Storage State（JSON，可选）", type: "password" }
    ]
  }
];

const SECRETS: SecretItem[] = [
  { id: "sec_minimax", name: "MiniMax 主账号", keys: ["COOKIE"] },
  { id: "sec_bilibili", name: "B 站账号", keys: ["COOKIE"] },
  { id: "sec_aliyun", name: "阿里云盘", keys: ["COOKIE"] },
  { id: "sec_generic", name: "通用 Cookie", keys: ["COOKIE"] }
];

function buildTasks(now: Date): TaskItem[] {
  return [
    {
      id: "task_demo_minimax",
      name: "MiniMax 每日签到",
      scriptId: "minimax-signin",
      mode: "browser",
      scheduleType: "cron",
      runAt: null,
      cron: "5 8 * * *",
      timezone: SERVER_TZ,
      enabled: true,
      status: "idle",
      nextRunAt: nextDailyRun(8, 5, now),
      lastRunAt: null,
      lastMessage: "",
      secretId: "sec_minimax",
      targetValue: "获得 5 积分",
      targetKeyword: "签到成功",
      params: { url: "https://platform.minimaxi.com/activity" },
      timeoutMs: 90000,
      retries: 1,
      retryDelayMs: 60000,
      notify: "failure"
    },
    {
      id: "task_demo_bilibili",
      name: "B 站每日签到",
      scriptId: "bilibili-signin",
      mode: "http",
      scheduleType: "cron",
      runAt: null,
      cron: "10 8 * * *",
      timezone: SERVER_TZ,
      enabled: true,
      status: "idle",
      nextRunAt: nextDailyRun(8, 10, now),
      lastRunAt: null,
      lastMessage: "",
      secretId: "sec_bilibili",
      targetValue: "经验 +5",
      targetKeyword: "签到成功",
      params: {},
      timeoutMs: 30000,
      retries: 1,
      retryDelayMs: 60000,
      notify: "failure"
    },
    {
      id: "task_demo_aliyun",
      name: "阿里云盘签到",
      scriptId: "aliyun-drive",
      mode: "http",
      scheduleType: "cron",
      runAt: null,
      cron: "0 9 * * *",
      timezone: SERVER_TZ,
      enabled: true,
      status: "idle",
      nextRunAt: nextDailyRun(9, 0, now),
      lastRunAt: null,
      lastMessage: "",
      secretId: "sec_aliyun",
      targetValue: "领取容量奖励",
      targetKeyword: "success",
      params: {},
      timeoutMs: 30000,
      retries: 0,
      retryDelayMs: 60000,
      notify: "failure"
    },
    {
      id: "task_demo_http",
      name: "通用 HTTP 签到",
      scriptId: "http-generic",
      mode: "http",
      scheduleType: "cron",
      runAt: null,
      cron: "30 9 * * *",
      timezone: SERVER_TZ,
      enabled: true,
      status: "idle",
      nextRunAt: nextDailyRun(9, 30, now),
      lastRunAt: null,
      lastMessage: "",
      secretId: "sec_generic",
      targetValue: "积分 +1",
      targetKeyword: "ok",
      params: { url: "https://example.com/api/checkin", method: "POST", successText: "ok" },
      timeoutMs: 30000,
      retries: 0,
      retryDelayMs: 60000,
      notify: "always"
    },
    {
      id: "task_demo_weekend",
      name: "周末积分领取",
      scriptId: "browser-generic",
      mode: "browser",
      scheduleType: "cron",
      runAt: null,
      cron: "0 10 * * 6",
      timezone: SERVER_TZ,
      enabled: false,
      status: "idle",
      nextRunAt: null,
      lastRunAt: null,
      lastMessage: "",
      secretId: "sec_generic",
      targetValue: "",
      targetKeyword: "",
      params: { url: "https://example.com/weekend", clickSelector: "button.claim" },
      timeoutMs: 60000,
      retries: 0,
      retryDelayMs: 60000,
      notify: "failure"
    }
  ];
}

interface DemoRunAccount {
  taskId: string;
  taskName: string;
  scriptId: string;
  success: { status: string; message: string; achieved: string }[];
  already: { status: string; message: string; achieved: string }[];
  failed: { status: string; message: string; achieved: string }[];
  failBias: (dayOffset: number, rng: number) => boolean;
}

const RUN_ACCOUNTS: DemoRunAccount[] = [
  {
    taskId: "task_demo_minimax",
    taskName: "MiniMax 每日签到",
    scriptId: "minimax-signin",
    success: [{ status: "success", message: "签到成功，获得 5 积分", achieved: "获得 5 积分" }],
    already: [{ status: "already", message: "今日已签到，获得 5 积分", achieved: "今日已签到" }],
    failed: [{ status: "failed", message: "页面元素加载超时，未找到签到按钮", achieved: "" }],
    failBias: (offset, rng) => offset === 4 || (offset === 11 && rng < 0.6)
  },
  {
    taskId: "task_demo_bilibili",
    taskName: "B 站每日签到",
    scriptId: "bilibili-signin",
    success: [{ status: "success", message: "签到成功，经验 +5", achieved: "经验 +5" }],
    already: [{ status: "already", message: "今日已签到", achieved: "今日已签到" }],
    failed: [{ status: "failed", message: "接口返回 412：请求被风控拦截", achieved: "" }],
    failBias: (offset, rng) => offset === 9 && rng < 0.5
  },
  {
    taskId: "task_demo_aliyun",
    taskName: "阿里云盘签到",
    scriptId: "aliyun-drive",
    success: [{ status: "success", message: "签到成功，领取 50MB 容量", achieved: "领取容量奖励" }],
    already: [{ status: "already", message: "今日已签到", achieved: "今日已签到" }],
    failed: [{ status: "failed", message: "Cookie 已过期，请更新登录信息", achieved: "" }],
    failBias: (offset) => offset <= 4
  },
  {
    taskId: "task_demo_http",
    taskName: "通用 HTTP 签到",
    scriptId: "http-generic",
    success: [{ status: "success", message: "请求成功（HTTP 200）", achieved: "积分 +1" }],
    already: [{ status: "already", message: "今日已完成签到", achieved: "今日已签到" }],
    failed: [{ status: "failed", message: "HTTP 502：上游服务暂时不可用", achieved: "" }],
    failBias: (offset, rng) => offset === 6 && rng < 0.5
  }
];

function buildRuns(now: Date): { runs: RunItem[]; tasks: TaskItem[] } {
  const tasks = buildTasks(now);
  const runs: RunItem[] = [];
  let sequence = 0;
  let todayIndex = 0;
  const todayFloor = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 5, 0, 0).getTime();

  for (let offset = 29; offset >= 0; offset -= 1) {
    for (let accountIndex = 0; accountIndex < RUN_ACCOUNTS.length; accountIndex += 1) {
      const account = RUN_ACCOUNTS[accountIndex];
      if (!account) continue;
      const seedBase = offset * 97 + accountIndex * 31 + 13;
      const runsToday = offset === 0;
      const chance = runsToday ? 1 : 0.88;
      if (seeded(seedBase) > chance) continue;
      const count = runsToday ? 1 : seeded(seedBase + 7) < 0.16 ? 2 : 1;
      for (let copy = 0; copy < count; copy += 1) {
        const rng = seeded(seedBase + copy * 17 + 5);
        const failed = account.failBias(offset, rng);
        const pool = failed ? account.failed : rng < 0.62 ? account.success : account.already;
        const outcome = shufflePick(pool, seedBase + copy * 23 + 3) || account.success[0];
        if (!outcome) continue;
        const hour = 8 + (accountIndex % 3);
        const minute = (accountIndex * 7 + 5 + copy * 19) % 60;
        let started: Date;
        if (runsToday) {
          const candidate = now.getTime() - (todayIndex + 1) * 41 * 60_000 - (accountIndex + 1) * 7 * 60_000;
          started = new Date(Math.max(todayFloor, candidate));
          todayIndex += 1;
        } else {
          started = new Date(isoAtLocal(now, -offset, hour, minute));
        }
        const durationMs = Math.round(700 + rng * 4200 + (account.scriptId === "minimax-signin" ? 1800 : 0));
        sequence += 1;
        runs.push({
          id: "run_demo_" + String(sequence).padStart(4, "0"),
          taskId: account.taskId,
          taskName: account.taskName,
          status: outcome.status,
          message: outcome.message,
          startedAt: started.toISOString(),
          finishedAt: new Date(started.getTime() + durationMs).toISOString(),
          durationMs,
          achievedValue: outcome.achieved,
          goalAchieved: outcome.status !== "failed"
        });
      }
    }
  }

  runs.sort((left, right) => right.startedAt.localeCompare(left.startedAt));

  for (const task of tasks) {
    const latest = runs.find((run) => run.taskId === task.id);
    if (latest) {
      task.status = latest.status;
      task.lastRunAt = latest.startedAt;
      task.lastMessage = latest.message;
    }
  }

  return { runs, tasks };
}

/* ------------------------------------------------------------------ */
/* 演示引擎                                                            */
/* ------------------------------------------------------------------ */

const bootDate = new Date();
const boot = buildRuns(bootDate);

const store = {
  scripts: SCRIPTS,
  secrets: SECRETS,
  tasks: boot.tasks,
  runs: boot.runs,
  nextId: 1
};

function tasksPayload() {
  const usedBy = new Map<string, string[]>();
  for (const task of store.tasks) {
    if (!task.secretId) continue;
    const list = usedBy.get(task.secretId) || [];
    list.push(task.name);
    usedBy.set(task.secretId, list);
  }
  return store.secrets.map((secret) => ({ ...secret, keys: [...secret.keys], usedBy: usedBy.get(secret.id) || [] }));
}

function paginate<T>(items: T[], limit: number, offset: number) {
  const total = items.length;
  const start = Math.min(offset, total);
  const page = items.slice(start, start + limit);
  const nextOffset = start + page.length < total ? start + page.length : null;
  return { total, count: page.length, offset: start, hasMore: nextOffset !== null, nextOffset, items: page };
}

function resolveTask(ref: string): TaskItem {
  const needle = ref.trim().toLowerCase();
  const byId = store.tasks.find((task) => task.id === ref.trim());
  if (byId) return byId;
  const matches = store.tasks.filter((task) => task.name.toLowerCase().includes(needle));
  if (matches.length === 1 && matches[0]) return matches[0];
  if (matches.length > 1) throw new Error("「" + ref + "」匹配到多个任务，请改用完整名称或 ID。");
  throw new Error("没有找到任务「" + ref + "」。");
}

function resolveScript(ref: string): ScriptItem {
  const needle = ref.trim().toLowerCase();
  const byId = store.scripts.find((script) => script.id === ref.trim());
  if (byId) return byId;
  const matches = store.scripts.filter((script) => script.name.toLowerCase().includes(needle));
  if (matches.length === 1 && matches[0]) return matches[0];
  throw new Error("没有找到脚本「" + ref + "」。");
}

function zoneOffsetMinutes(timeZone: string): number {
  if (!timeZone || timeZone === "Asia/Shanghai" || timeZone === "Asia/Chongqing" || timeZone === "Asia/Hong_Kong" || timeZone === "Asia/Taipei" || timeZone === "Asia/Singapore") return 480;
  if (timeZone === "UTC" || timeZone === "Etc/UTC") return 0;
  if (timeZone === "Asia/Tokyo") return 540;
  return 480;
}

function parseCronField(field: string, min: number, max: number): ((value: number) => boolean) | null {
  const values = new Set<number>();
  for (const part of field.split(",")) {
    if (!part) return null;
    const [rangePartRaw, stepPartRaw] = part.split("/");
    const rangePart = rangePartRaw || "";
    const step = stepPartRaw === undefined ? 1 : Number(stepPartRaw);
    if (!Number.isInteger(step) || step <= 0) return null;
    let start = min;
    let end = max;
    if (rangePart !== "*") {
      const bounds = rangePart.split("-");
      if (bounds.length > 2) return null;
      start = Number(bounds[0]);
      end = bounds.length === 2 ? Number(bounds[1]) : stepPartRaw !== undefined ? max : start;
      if (!Number.isInteger(start) || !Number.isInteger(end)) return null;
    }
    if (start < min || end > max || start > end) return null;
    for (let value = start; value <= end; value += step) values.add(value);
  }
  if (values.size === 0) return null;
  return (value: number) => values.has(value);
}

function previewTimes(cron: string, timeZone: string, count: number): string[] {
  const fields = cron.trim().split(/\s+/);
  if (fields.length !== 5) throw new Error("cron 表达式需要 5 段（分 时 日 月 周）。请检查 cron 是否为 5 段。");
  const [minuteField, hourField, dayField, monthField, weekField] = fields as [string, string, string, string, string];
  const matchMinute = parseCronField(minuteField, 0, 59);
  const matchHour = parseCronField(hourField, 0, 23);
  const matchDay = parseCronField(dayField, 1, 31);
  const matchMonth = parseCronField(monthField, 1, 12);
  const matchWeek = parseCronField(weekField.replace(/\b7\b/g, "0"), 0, 6);
  if (!matchMinute || !matchHour || !matchDay || !matchMonth || !matchWeek) {
    throw new Error("cron 表达式无效：" + cron);
  }
  const offset = zoneOffsetMinutes(timeZone) * 60_000;
  const start = Math.floor(Date.now() / 60_000) * 60_000 + 60_000;
  const limit = start + 370 * 24 * 60 * 60_000;
  const times: string[] = [];
  for (let cursor = start; cursor <= limit && times.length < count; cursor += 60_000) {
    const wall = new Date(cursor + offset);
    if (!matchMonth(wall.getUTCMonth() + 1)) continue;
    if (!matchDay(wall.getUTCDate())) continue;
    if (!matchWeek(wall.getUTCDay())) continue;
    if (!matchHour(wall.getUTCHours())) continue;
    if (!matchMinute(wall.getUTCMinutes())) continue;
    times.push(new Date(cursor).toISOString());
  }
  if (times.length === 0) throw new Error("这个 cron 在可预见的范围内没有运行时间。");
  return times;
}

function makeLogs(run: RunItem, task: TaskItem): string {
  const started = new Date(run.startedAt);
  const stamp = (deltaSeconds: number): string => {
    const date = new Date(started.getTime() + deltaSeconds * 1000);
    const pad = (value: number): string => String(value).padStart(2, "0");
    return pad(date.getHours()) + ":" + pad(date.getMinutes()) + ":" + pad(date.getSeconds());
  };
  const url = asString(task.params?.url) || "https://example.com/checkin";
  const lines = [
    "[" + stamp(0) + "] 启动任务：" + task.name + "（" + (task.mode === "browser" ? "浏览器模式" : "HTTP 模式") + "）",
    task.mode === "browser" ? "[" + stamp(1) + "] 打开页面：" + url : "[" + stamp(1) + "] 请求接口：" + url,
    "[" + stamp(2) + "] 登录信息：" + (task.secretId ? "已加载（字段已加密）" : "未使用"),
    run.status === "failed"
      ? "[" + stamp(3) + "] 错误：" + run.message
      : "[" + stamp(3) + "] 响应：" + run.message,
    "[" + stamp(4) + "] 结束，耗时 " + run.durationMs + " ms"
  ];
  return lines.join("\n");
}

function computeStats(days: number): StatsData {
  const now = Date.now();
  const todayKey = zonedDayKey(now, 480);
  const daily: DailyStat[] = [];
  const keys: string[] = [];
  const base = new Date(todayKey + "T00:00:00Z");
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = new Date(base);
    date.setUTCDate(base.getUTCDate() - offset);
    const key = date.toISOString().slice(0, 10);
    keys.push(key);
    daily.push({ date: key, total: 0, success: 0, failed: 0, already: 0 });
  }
  const dailyByKey = new Map(daily.map((day) => [day.date, day]));
  const keySet = new Set(keys);

  let totalRuns = 0;
  let successRuns = 0;
  let alreadyRuns = 0;
  let failedRuns = 0;
  let todayRuns = 0;
  let todaySuccess = 0;
  let todayAlready = 0;

  const groups = new Map<string, ScriptStat>();
  const scriptNameById = new Map(store.scripts.map((script) => [script.id, script.name]));

  for (const run of store.runs) {
    if (run.status === "running" || run.status === "queued") continue;
    const key = zonedDayKey(Date.parse(run.startedAt), 480);
    if (!keySet.has(key)) continue;
    const success = run.status === "success" ? 1 : 0;
    const failed = run.status === "failed" ? 1 : 0;
    const already = run.status === "already" ? 1 : 0;
    totalRuns += 1;
    successRuns += success;
    failedRuns += failed;
    alreadyRuns += already;
    if (key === todayKey) {
      todayRuns += 1;
      todaySuccess += success;
      todayAlready += already;
    }
    const day = dailyByKey.get(key);
    if (day) {
      day.total += 1;
      day.success += success;
      day.failed += failed;
      day.already += already;
    }
    const task = store.tasks.find((item) => item.id === run.taskId);
    const groupId = task?.scriptId || run.taskName;
    const group = groups.get(groupId) || {
      scriptId: groupId,
      scriptName: task?.name || run.taskName || scriptNameById.get(groupId) || groupId,
      total: 0,
      success: 0,
      failed: 0,
      already: 0,
      successRate: 0,
      completionRate: 0
    };
    group.total += 1;
    group.success += success;
    group.failed += failed;
    group.already += already;
    groups.set(groupId, group);
  }

  const byScript = Array.from(groups.values())
    .map((group) => ({
      ...group,
      successRate: group.total ? group.success / group.total : 0,
      completionRate: group.total ? (group.success + group.already) / group.total : 0
    }))
    .sort((left, right) => right.total - left.total || left.scriptId.localeCompare(right.scriptId));

  return {
    days,
    totalRuns,
    successRuns,
    alreadyRuns,
    failedRuns,
    completionRate: totalRuns ? (successRuns + alreadyRuns) / totalRuns : 0,
    todayRuns,
    todaySuccess,
    todayAlready,
    byScript,
    daily,
    retentionDays: 30,
    oldestRunAt: store.runs.length ? store.runs[store.runs.length - 1]?.startedAt || null : null
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

function requiredString(value: unknown, label: string): string {
  const text = asString(value).trim();
  if (!text) throw new Error("请填写" + label + "。");
  return text;
}

function paramsFromArgs(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

function checkRequiredParams(script: ScriptItem, params: Record<string, unknown>): void {
  const missing = (script.params || [])
    .filter((field) => field.required === true)
    .map((field) => field.key)
    .filter((key) => params[key] === undefined || params[key] === null || params[key] === "");
  if (missing.length > 0) throw new Error("缺少必填参数：" + missing.join("、") + "。请在 params 里提供后再试。");
}

function resolveDemoSecret(script: ScriptItem, ref: string): string | null {
  const requiredKeys = (script.credentials || []).filter((field) => field.required === true).map((field) => field.key);
  if (ref) {
    const secret = store.secrets.find((item) => item.id === ref || item.name === ref);
    if (!secret) throw new Error("没有找到登录信息「" + ref + "」。");
    const missing = requiredKeys.filter((key) => !secret.keys.includes(key));
    if (missing.length > 0) throw new Error("登录信息「" + secret.name + "」缺少脚本需要的字段：" + missing.join("、") + "。");
    return secret.id;
  }
  if (requiredKeys.length === 0) return null;
  const matches = store.secrets.filter((secret) => requiredKeys.every((key) => secret.keys.includes(key)));
  if (matches.length > 0) {
    const keyword = script.id.split(/[-_]/)[0]?.toLowerCase() || "";
    const preferred = matches.find((secret) => keyword.length > 0 && secret.name.toLowerCase().includes(keyword));
    const chosen = preferred || matches[0];
    if (chosen) return chosen.id;
  }
  throw new Error("这个脚本需要登录信息字段：" + requiredKeys.join("、") + "，但登录信息里没有匹配项。");
}

async function handle(name: string, args: Record<string, unknown>): Promise<ToolCallResponse> {
  switch (name) {
    case "paopao_stats_get": {
      const days = clamp(Math.round(asNumber(args.days, 7)), 1, 365);
      const stats = computeStats(days);
      const summary =
        "演示数据：最近 " + days + " 天共运行 " + stats.totalRuns + " 次，完成率 " + percentText(stats.completionRate) +
        "（成功 " + stats.successRuns + "、已签到 " + stats.alreadyRuns + "、失败 " + stats.failedRuns + "）。";
      return { data: stats as unknown as Record<string, unknown>, summary };
    }
    case "paopao_task_list": {
      const query = asString(args.query).trim().toLowerCase();
      const status = asString(args.status) || "all";
      const matched = store.tasks.filter((task) => {
        if (status === "enabled" && !task.enabled) return false;
        if (status === "disabled" && task.enabled) return false;
        if (status === "failed" && task.status !== "failed") return false;
        if (!query) return true;
        return task.name.toLowerCase().includes(query) || task.scriptId.toLowerCase().includes(query);
      });
      const page = paginate(matched, clamp(Math.round(asNumber(args.limit, 50)), 1, 100), Math.max(0, Math.round(asNumber(args.offset, 0))));
      return {
        data: { ...page, items: page.items.map((task) => ({ ...task })) },
        summary: matched.length ? "共 " + matched.length + " 个任务，本页 " + page.count + " 个。" : "没有符合条件的任务。"
      };
    }
    case "paopao_task_get": {
      const task = resolveTask(asString(args.task));
      return { data: { task: { ...task } }, summary: "任务「" + task.name + "」。" };
    }
    case "paopao_run_list": {
      let runs = store.runs;
      if (args.task) {
        const task = resolveTask(asString(args.task));
        runs = runs.filter((run) => run.taskId === task.id);
      }
      const status = asString(args.status) || "all";
      if (status !== "all") runs = runs.filter((run) => run.status === status);
      const page = paginate(runs, clamp(Math.round(asNumber(args.limit, 20)), 1, 100), Math.max(0, Math.round(asNumber(args.offset, 0))));
      return {
        data: { ...page, items: page.items.map((run) => ({ ...run })) },
        summary: "共 " + page.total + " 次运行，本页 " + page.count + " 次。"
      };
    }
    case "paopao_run_get": {
      const runId = requiredString(args.runId, "运行 ID");
      const run = store.runs.find((item) => item.id === runId);
      if (!run) throw new Error("没有找到运行「" + runId + "」。");
      const task = store.tasks.find((item) => item.id === run.taskId) || ({
        name: run.taskName,
        mode: "http",
        params: {},
        secretId: null
      } as unknown as TaskItem);
      return {
        data: { run: { ...run }, logs: makeLogs(run, task) },
        summary: "运行记录已加载。"
      };
    }
    case "paopao_script_list": {
      const query = asString(args.query).trim().toLowerCase();
      const mode = asString(args.mode) || "all";
      const matched = store.scripts.filter((script) => {
        if (mode !== "all" && script.mode !== mode) return false;
        if (!query) return true;
        return script.name.toLowerCase().includes(query) || script.id.toLowerCase().includes(query);
      });
      const page = paginate(matched, clamp(Math.round(asNumber(args.limit, 50)), 1, 100), Math.max(0, Math.round(asNumber(args.offset, 0))));
      return { data: page, summary: "共 " + page.total + " 个脚本。" };
    }
    case "paopao_secret_list": {
      const query = asString(args.query).trim().toLowerCase();
      const all = tasksPayload();
      const matched = all.filter((secret) => !query || secret.name.toLowerCase().includes(query) || secret.keys.some((key) => key.toLowerCase().includes(query)));
      const page = paginate(matched, clamp(Math.round(asNumber(args.limit, 50)), 1, 100), Math.max(0, Math.round(asNumber(args.offset, 0))));
      return { data: page, summary: "共 " + page.total + " 个登录信息（值已加密，不会显示）。" };
    }
    case "paopao_cron_preview": {
      const cron = requiredString(args.cron, "cron 表达式");
      const timeZone = asString(args.timezone) || SERVER_TZ;
      const count = clamp(Math.round(asNumber(args.count, 5)), 1, 10);
      const times = previewTimes(cron, timeZone, count);
      return { data: { cron, timezone: timeZone, times }, summary: "cron 有效，接下来 " + times.length + " 次运行时间如下。" };
    }
    case "paopao_task_create": {
      const taskName = requiredString(args.name, "任务名称");
      const script = resolveScript(requiredString(args.script, "脚本"));
      const scheduleType = args.scheduleType === "once" ? "once" : "cron";
      const timezone = asString(args.timezone) || SERVER_TZ;
      const params = paramsFromArgs(args.params);
      checkRequiredParams(script, params);
      let cron = "";
      let runAt: string | null = null;
      let nextRuns: string[] = [];
      if (scheduleType === "once") {
        runAt = requiredString(args.runAt, "执行时间");
        if (!Number.isFinite(Date.parse(runAt))) throw new Error("执行时间格式无效。");
        nextRuns = [runAt];
      } else {
        cron = requiredString(args.cron, "cron 表达式");
        nextRuns = previewTimes(cron, timezone, 3);
      }
      const secretId = resolveDemoSecret(script, asString(args.secret));
      const now = new Date();
      const task: TaskItem = {
        id: "task_demo_" + store.nextId++,
        name: taskName,
        scriptId: script.id,
        mode: script.mode === "browser" ? "browser" : "http",
        scheduleType,
        runAt,
        cron,
        timezone,
        enabled: args.enabled !== false,
        status: "idle",
        nextRunAt: args.enabled !== false ? nextRuns[0] || null : null,
        lastRunAt: null,
        lastMessage: "",
        secretId,
        targetValue: asString(args.targetValue),
        targetKeyword: asString(args.targetKeyword),
        params,
        timeoutMs: clamp(Math.round(asNumber(args.timeoutMs, 60000)), 5000, 600000),
        retries: clamp(Math.round(asNumber(args.retries, 0)), 0, 10),
        retryDelayMs: clamp(Math.round(asNumber(args.retryDelayMs, 60000)), 0, 3600000),
        notify: asString(args.notify) || "failure"
      };
      store.tasks.push(task);
      return {
        data: { task: { ...task }, nextRuns },
        summary: "演示数据：任务「" + taskName + "」已创建，" + (task.enabled ? "已启用" : "暂未启用") + "。"
      };
    }
    case "paopao_task_update": {
      const task = resolveTask(requiredString(args.task, "任务"));
      if (args.name !== undefined) task.name = requiredString(args.name, "任务名称");
      if (args.timezone !== undefined) task.timezone = asString(args.timezone) || SERVER_TZ;
      if (args.enabled !== undefined) {
        task.enabled = args.enabled === true;
        if (!task.enabled) task.nextRunAt = null;
      }
      if (args.targetValue !== undefined) task.targetValue = asString(args.targetValue);
      if (args.targetKeyword !== undefined) task.targetKeyword = asString(args.targetKeyword);
      if (args.timeoutMs !== undefined) task.timeoutMs = clamp(Math.round(asNumber(args.timeoutMs, 60000)), 5000, 600000);
      if (args.retries !== undefined) task.retries = clamp(Math.round(asNumber(args.retries, 0)), 0, 10);
      if (args.retryDelayMs !== undefined) task.retryDelayMs = clamp(Math.round(asNumber(args.retryDelayMs, 60000)), 0, 3600000);
      if (args.notify !== undefined) task.notify = asString(args.notify);
      if (args.scheduleType !== undefined) task.scheduleType = args.scheduleType === "once" ? "once" : "cron";
      if (args.secret !== undefined) {
        const secretRef = asString(args.secret);
        if (!secretRef) task.secretId = null;
        else {
          const script = resolveScript(task.scriptId);
          task.secretId = resolveDemoSecret(script, secretRef);
        }
      }
      if (args.params !== undefined) task.params = { ...task.params, ...paramsFromArgs(args.params) };
      if (task.scheduleType === "once") {
        if (args.runAt !== undefined) task.runAt = asString(args.runAt) || null;
        if (!task.runAt) throw new Error("一次性任务需要提供执行时间。");
        task.cron = "";
        task.nextRunAt = task.enabled ? task.runAt : null;
      } else {
        if (args.cron !== undefined) task.cron = asString(args.cron).trim();
        if (!task.cron) throw new Error("周期任务需要提供 cron 表达式。");
        previewTimes(task.cron, task.timezone, 1);
        task.runAt = null;
        task.nextRunAt = task.enabled ? previewTimes(task.cron, task.timezone, 1)[0] || null : null;
      }
      return { data: { task: { ...task } }, summary: "演示数据：任务「" + task.name + "」已更新。" };
    }
    case "paopao_task_set_enabled": {
      const task = resolveTask(requiredString(args.task, "任务"));
      task.enabled = args.enabled === true;
      if (task.enabled && !task.nextRunAt) {
        task.nextRunAt = task.scheduleType === "once" ? task.runAt || null : previewTimes(task.cron, task.timezone, 1)[0] || null;
      }
      if (!task.enabled) task.nextRunAt = null;
      return {
        data: { task: { ...task } },
        summary: "任务「" + task.name + "」已" + (task.enabled ? "启用" : "停用") + "。"
      };
    }
    case "paopao_task_run": {
      const task = resolveTask(requiredString(args.task, "任务"));
      const shouldFail = task.status === "failed" && task.id === "task_demo_aliyun";
      const now = new Date();
      const durationMs = shouldFail ? 1250 : 2100 + Math.round(seeded(store.nextId + 9) * 1600);
      const run: RunItem = {
        id: "run_demo_" + String(1000 + store.nextId++),
        taskId: task.id,
        taskName: task.name,
        status: shouldFail ? "failed" : task.id === "task_demo_http" ? "success" : "success",
        message: shouldFail ? "Cookie 已过期，请更新登录信息" : task.id === "task_demo_minimax" ? "签到成功，获得 5 积分" : "签到成功",
        startedAt: now.toISOString(),
        finishedAt: new Date(now.getTime() + durationMs).toISOString(),
        durationMs,
        achievedValue: shouldFail ? "" : task.targetValue || "签到成功",
        goalAchieved: !shouldFail
      };
      store.runs.unshift(run);
      task.status = run.status;
      task.lastRunAt = run.startedAt;
      task.lastMessage = run.message;
      const logs = makeLogs(run, task);
      const summary = "任务「" + task.name + "」运行" + (shouldFail ? "失败" : "成功") + "：" + run.message;
      return { data: { run, logs, queued: { runId: run.id } }, summary };
    }
    case "paopao_task_delete": {
      const task = resolveTask(requiredString(args.task, "任务"));
      store.tasks = store.tasks.filter((item) => item.id !== task.id);
      return { data: { deleted: { id: task.id, name: task.name } }, summary: "任务「" + task.name + "」已删除。" };
    }
    case "paopao_system_status": {
      const enabled = store.tasks.filter((task) => task.enabled);
      const failed = enabled.filter((task) => task.status === "failed");
      const next = enabled
        .map((task) => task.nextRunAt)
        .filter((value): value is string => typeof value === "string" && value.length > 0)
        .sort()[0];
      return {
        data: {
          serverUrl: "demo://paopao-hands-local",
          health: { ok: true, demo: true },
          tasksTotal: store.tasks.length,
          tasksEnabled: enabled.length,
          failedTasks: failed.slice(0, 8),
          nextRunAt: next || null
        },
        summary: "演示数据：引擎在线，共 " + store.tasks.length + " 个任务。"
      };
    }
    default:
      throw new Error("本地演示模式不支持工具：" + name + "。");
  }
}

export async function demoCall(name: string, args: Record<string, unknown> = {}): Promise<ToolCallResponse> {
  await new Promise((resolve) => setTimeout(resolve, 120));
  return handle(name, asRecord(args));
}
