import { App, PostMessageTransport } from "@modelcontextprotocol/ext-apps";
import { BRAND_MARK, ic } from "./icons";
import { demoCall } from "./demo";
import {
  renderDonutSvg,
  renderMiniLegend,
  renderMixLegend,
  renderScriptBars,
  renderTrendChart
} from "./charts";
import {
  asNumber,
  asString,
  clamp,
  durationText,
  errorMessage,
  esc,
  formatCount,
  formatDateTime,
  formatNextRun,
  formatRelative,
  formatShortDateTime,
  isRecord,
  isoToLocalInput,
  modeLabel,
  ratePercent,
  statusInfo,
  toLocalInputValue
} from "./format";
import type {
  CronPreviewState,
  DailyStat,
  FormState,
  RunDetail,
  RunFilter,
  RunItem,
  ScriptCredentialField,
  ScriptItem,
  ScriptParamField,
  ScriptStat,
  SecretItem,
  StatsData,
  TaskFilter,
  TaskItem,
  ToolCallResponse
} from "./types";

/* ------------------------------------------------------------------ */
/* 常量与全局状态                                                      */
/* ------------------------------------------------------------------ */

const TIMEZONES = [
  "Asia/Shanghai",
  "Asia/Tokyo",
  "Asia/Singapore",
  "Europe/London",
  "America/New_York",
  "America/Los_Angeles",
  "UTC"
];

const CRON_PRESETS = [
  { label: "每天 09:00", cron: "0 9 * * *" },
  { label: "每天 08:00", cron: "0 8 * * *" },
  { label: "每周一 09:00", cron: "0 9 * * 1" },
  { label: "每小时", cron: "0 * * * *" }
];

type ToastKind = "ok" | "error" | "info";
type Mode = "host" | "demo";
type View = "dashboard" | "tasks" | "runs" | "form";

const app = new App({ name: "paopao-hands-view", version: "0.4.0" });

let mode: Mode = "demo";
let toastSeq = 0;
let toastTimer: number | undefined;
let refreshSeq = 0;
let statsSeq = 0;
let previewSeq = 0;
let previewTimer: number | undefined;
let initialTimer: number | undefined;
let resizeRaf = 0;
let tooltipTarget: Element | null = null;

function createEmptyForm(): FormState {
  return {
    mode: "create",
    taskId: "",
    name: "",
    script: "",
    secret: "",
    scheduleType: "cron",
    cron: "0 9 * * *",
    runAt: "",
    timezone: "Asia/Shanghai",
    params: {},
    targetValue: "",
    targetKeyword: "",
    timeoutSec: "60",
    retries: "0",
    retryDelaySec: "60",
    notify: "",
    enabled: true,
    submitting: false,
    error: "",
    cronPreview: { state: "idle", times: [], message: "" }
  };
}

let form: FormState = createEmptyForm();

const state = {
  view: "dashboard" as View,
  days: 14,
  statsDays: 14,
  loading: true,
  refreshing: false,
  stats: null as StatsData | null,
  tasks: [] as TaskItem[],
  tasksTotal: 0,
  runs: [] as RunItem[],
  runsTotal: 0,
  scripts: [] as ScriptItem[],
  secrets: [] as SecretItem[],
  engineOnline: false,
  error: "",
  taskFilter: "all" as TaskFilter,
  taskQuery: "",
  runFilter: "all" as RunFilter,
  expandedRun: null as string | null,
  runDetails: new Map<string, RunDetail>(),
  busy: new Set<string>(),
  toast: null as { id: number; kind: ToastKind; text: string } | null,
  demo: false,
  demoTheme: "light" as "light" | "dark",
  hostTheme: "light" as "light" | "dark",
  lastTrendWidth: 0,
  lastRefresh: 0
};

const rootCandidate = document.getElementById("app");
if (!rootCandidate) throw new Error("缺少 #app 容器");
const root: HTMLElement = rootCandidate;
const tooltipEl = document.getElementById("chart-tip");

/* ------------------------------------------------------------------ */
/* 主题与工具提示                                                      */
/* ------------------------------------------------------------------ */

function applyTheme(): void {
  const theme = state.demo ? state.demoTheme : state.hostTheme;
  document.documentElement.dataset.theme = theme;
}

function applyHostContext(context: unknown): void {
  if (!isRecord(context)) return;
  if (context.theme === "light" || context.theme === "dark") state.hostTheme = context.theme;
  applyTheme();
}

function hideTip(): void {
  tooltipTarget = null;
  if (tooltipEl) tooltipEl.hidden = true;
}

function showTip(trigger: Element, x: number, y: number): void {
  if (!tooltipEl) return;
  const title = trigger.getAttribute("data-tip-title") || "";
  const body = trigger.getAttribute("data-tip") || "";
  if (!title && !body) return;
  tooltipEl.innerHTML =
    (title ? '<strong class="chart-tip-title">' + esc(title) + "</strong>" : "") +
    body
      .split("\n")
      .filter((line) => line.length > 0)
      .map((line) => '<span class="chart-tip-line">' + esc(line) + "</span>")
      .join("");
  tooltipEl.hidden = false;
  tooltipTarget = trigger;
  const rect = tooltipEl.getBoundingClientRect();
  const width = rect.width || 160;
  const height = rect.height || 56;
  let left = x + 14;
  if (left + width > window.innerWidth - 8) left = x - width - 14;
  left = clamp(left, 8, Math.max(8, window.innerWidth - width - 8));
  let top = y - height - 12;
  if (top < 8) top = y + 18;
  top = clamp(top, 8, Math.max(8, window.innerHeight - height - 8));
  tooltipEl.style.left = Math.round(left) + "px";
  tooltipEl.style.top = Math.round(top) + "px";
}

function onPointerMove(event: PointerEvent): void {
  const target = event.target as Element | null;
  const trigger = target && typeof target.closest === "function" ? target.closest("[data-tip], [data-tip-title]") : null;
  if (!trigger) {
    if (tooltipTarget) hideTip();
    return;
  }
  showTip(trigger, event.clientX, event.clientY);
}

function onFocusIn(event: FocusEvent): void {
  const target = event.target as Element | null;
  const trigger = target && typeof target.closest === "function" ? target.closest("[data-tip], [data-tip-title]") : null;
  if (!trigger) return;
  const rect = trigger.getBoundingClientRect();
  showTip(trigger, rect.left + rect.width / 2, rect.top + rect.height / 2);
}

function renderToast(): void {
  const host = document.getElementById("toast-host");
  if (!host) return;
  const toast = state.toast;
  if (!toast) {
    host.innerHTML = "";
    return;
  }
  const iconName = toast.kind === "ok" ? "checkCircle" : toast.kind === "error" ? "alert" : "info";
  host.innerHTML =
    '<div class="toast toast--' + toast.kind + '" role="status">' +
    ic(iconName, 16) +
    '<span class="toast-text">' + esc(toast.text) + "</span>" +
    '<button type="button" class="toast-x" data-action="dismiss-toast" aria-label="关闭提示">' + ic("x", 14) + "</button>" +
    "</div>";
}

function showToast(kind: ToastKind, text: string): void {
  const id = ++toastSeq;
  state.toast = { id, kind, text };
  renderToast();
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(
    () => {
      if (state.toast && state.toast.id === id) {
        state.toast = null;
        renderToast();
      }
    },
    kind === "error" ? 6500 : 3800
  );
}

/* ------------------------------------------------------------------ */
/* 数据转换                                                            */
/* ------------------------------------------------------------------ */

function boolValue(value: unknown, fallback = false): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function taskFrom(raw: Record<string, unknown>): TaskItem {
  const scheduleTypeRaw = asString(raw.scheduleType);
  const runAt = raw.runAt === null || raw.runAt === undefined || raw.runAt === "" ? null : asString(raw.runAt);
  const cron = asString(raw.cron);
  return {
    id: asString(raw.id),
    name: asString(raw.name),
    scriptId: asString(raw.scriptId),
    mode: asString(raw.mode) || "http",
    scheduleType: scheduleTypeRaw || (runAt && !cron ? "once" : "cron"),
    runAt,
    cron,
    timezone: asString(raw.timezone) || "Asia/Shanghai",
    enabled: raw.enabled === true,
    status: asString(raw.status) || "idle",
    nextRunAt: raw.nextRunAt ? asString(raw.nextRunAt) : null,
    lastRunAt: raw.lastRunAt ? asString(raw.lastRunAt) : null,
    lastMessage: asString(raw.lastMessage),
    secretId: raw.secretId ? asString(raw.secretId) : null,
    targetValue: asString(raw.targetValue),
    targetKeyword: asString(raw.targetKeyword),
    params: isRecord(raw.params) ? raw.params : {},
    timeoutMs: asNumber(raw.timeoutMs, 60000),
    retries: asNumber(raw.retries, 0),
    retryDelayMs: asNumber(raw.retryDelayMs, 60000),
    notify: asString(raw.notify)
  };
}

function runFrom(raw: Record<string, unknown>): RunItem {
  return {
    id: asString(raw.id),
    taskId: asString(raw.taskId),
    taskName: asString(raw.taskName) || "未命名任务",
    status: asString(raw.status) || "idle",
    message: asString(raw.message),
    startedAt: asString(raw.startedAt),
    finishedAt: raw.finishedAt ? asString(raw.finishedAt) : null,
    durationMs: asNumber(raw.durationMs),
    achievedValue: asString(raw.achievedValue),
    goalAchieved: raw.goalAchieved === true
  };
}

function normalizeStats(data: Record<string, unknown>, fallbackDays: number): StatsData {
  const dailyRaw = Array.isArray(data.daily) ? data.daily : [];
  const daily: DailyStat[] = dailyRaw.filter(isRecord).map((day) => ({
    date: asString(day.date),
    total: asNumber(day.total),
    success: asNumber(day.success),
    failed: asNumber(day.failed),
    already: asNumber(day.already)
  }));
  const scriptsRaw = Array.isArray(data.byScript) ? data.byScript : [];
  const byScript: ScriptStat[] = scriptsRaw.filter(isRecord).map((item) => ({
    scriptId: asString(item.scriptId),
    scriptName: asString(item.scriptName) || asString(item.scriptId) || "未命名任务",
    total: asNumber(item.total),
    success: asNumber(item.success),
    failed: asNumber(item.failed),
    already: asNumber(item.already),
    successRate: asNumber(item.successRate),
    completionRate: asNumber(item.completionRate)
  }));
  return {
    days: asNumber(data.days, fallbackDays) || fallbackDays,
    totalRuns: asNumber(data.totalRuns),
    successRuns: asNumber(data.successRuns),
    alreadyRuns: asNumber(data.alreadyRuns),
    failedRuns: asNumber(data.failedRuns),
    completionRate: asNumber(data.completionRate),
    todayRuns: asNumber(data.todayRuns),
    todaySuccess: asNumber(data.todaySuccess),
    todayAlready: asNumber(data.todayAlready),
    byScript,
    daily,
    retentionDays: data.retentionDays !== undefined ? asNumber(data.retentionDays) : undefined,
    oldestRunAt: typeof data.oldestRunAt === "string" ? data.oldestRunAt : null
  };
}

function normalizeTasks(raw: unknown): TaskItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isRecord).map(taskFrom);
}

function normalizeRuns(raw: unknown): RunItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isRecord).map(runFrom);
}

function paramFieldFrom(raw: Record<string, unknown>): ScriptParamField {
  return {
    key: asString(raw.key),
    label: asString(raw.label) || undefined,
    type: asString(raw.type) || "text",
    required: raw.required === true,
    options: Array.isArray(raw.options) ? raw.options.map(asString).filter(Boolean) : undefined,
    placeholder: asString(raw.placeholder) || undefined
  };
}

function credentialFieldFrom(raw: Record<string, unknown>): ScriptCredentialField {
  return {
    key: asString(raw.key),
    label: asString(raw.label) || undefined,
    type: asString(raw.type) || "password",
    required: raw.required === true
  };
}

function normalizeScripts(raw: unknown): ScriptItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isRecord).map((item) => ({
    id: asString(item.id),
    name: asString(item.name) || asString(item.id),
    mode: asString(item.mode) || "http",
    summary: asString(item.summary),
    builtin: item.builtin === true,
    params: Array.isArray(item.params) ? item.params.filter(isRecord).map(paramFieldFrom).filter((field) => field.key) : [],
    credentials: Array.isArray(item.credentials) ? item.credentials.filter(isRecord).map(credentialFieldFrom).filter((field) => field.key) : []
  }));
}

function normalizeSecrets(raw: unknown): SecretItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isRecord).map((item) => ({
    id: asString(item.id),
    name: asString(item.name) || asString(item.id),
    keys: Array.isArray(item.keys) ? item.keys.map(asString).filter(Boolean) : [],
    usedBy: Array.isArray(item.usedBy) ? item.usedBy.map(asString) : []
  }));
}

function hasAnyData(): boolean {
  return !!state.stats || state.tasks.length > 0 || state.runs.length > 0 || state.scripts.length > 0;
}

/* ------------------------------------------------------------------ */
/* 工具调用                                                            */
/* ------------------------------------------------------------------ */

async function tool(name: string, args: Record<string, unknown> = {}): Promise<ToolCallResponse> {
  if (mode === "demo") return demoCall(name, args);
  const result = (await app.callServerTool({ name, arguments: args })) as unknown as {
    structuredContent?: unknown;
    content?: unknown;
    isError?: boolean;
  };
  const sc = isRecord(result.structuredContent) ? result.structuredContent : null;
  if (result.isError || sc?.ok === false) {
    const err = isRecord(sc?.error) ? sc.error : null;
    let text = "";
    if (Array.isArray(result.content)) {
      text = result.content
        .map((part) => (isRecord(part) && typeof part.text === "string" ? part.text : ""))
        .filter(Boolean)
        .join("\n");
    }
    throw new Error((err && asString(err.message)) || (sc && asString(sc.summary)) || text || "工具调用失败。");
  }
  return {
    data: sc && isRecord(sc.data) ? sc.data : {},
    summary: sc ? asString(sc.summary) : "",
    hint: sc && typeof sc.hint === "string" ? sc.hint : undefined
  };
}

async function refreshAll(silent = false): Promise<void> {
  const seq = ++refreshSeq;
  if (!silent) state.refreshing = true;
  if (!hasAnyData()) state.loading = true;
  render();
  const days = state.days;
  const results = await Promise.allSettled([
    tool("paopao_stats_get", { days }),
    tool("paopao_task_list", { limit: 100, offset: 0 }),
    tool("paopao_run_list", { limit: 30, offset: 0 }),
    tool("paopao_script_list", { limit: 100 }),
    tool("paopao_secret_list", { limit: 100 })
  ]);
  if (seq !== refreshSeq) return;
  const errors: string[] = [];
  const [statsR, tasksR, runsR, scriptsR, secretsR] = results;
  if (statsR && statsR.status === "fulfilled") {
    state.stats = normalizeStats(statsR.value.data, days);
    state.statsDays = state.stats.days;
  } else if (statsR) {
    errors.push(errorMessage(statsR.reason));
  }
  if (tasksR && tasksR.status === "fulfilled") {
    const d = tasksR.value.data;
    state.tasks = normalizeTasks(d.items);
    state.tasksTotal = asNumber(d.total, state.tasks.length);
    state.engineOnline = true;
  } else if (tasksR) {
    errors.push(errorMessage(tasksR.reason));
  }
  if (runsR && runsR.status === "fulfilled") {
    const d = runsR.value.data;
    state.runs = normalizeRuns(d.items);
    state.runsTotal = asNumber(d.total, state.runs.length);
  } else if (runsR) {
    errors.push(errorMessage(runsR.reason));
  }
  if (scriptsR && scriptsR.status === "fulfilled") {
    state.scripts = normalizeScripts(scriptsR.value.data.items);
    if (form.mode === "create" && !form.script) {
      const first = state.scripts[0];
      if (first) form.script = first.id;
    }
  } else if (scriptsR) {
    errors.push(errorMessage(scriptsR.reason));
  }
  if (secretsR && secretsR.status === "fulfilled") {
    state.secrets = normalizeSecrets(secretsR.value.data.items);
  }
  if (state.demo) state.engineOnline = true;
  state.error = errors.length > 0 ? errors[0] || "加载数据失败。" : "";
  state.loading = false;
  state.refreshing = false;
  state.lastRefresh = Date.now();
  render();
  if (state.view === "form" && form.scheduleType === "cron" && form.cron && form.cronPreview.state === "idle") {
    schedulePreview();
  }
}

async function loadStatsForRange(): Promise<void> {
  const seq = ++statsSeq;
  state.refreshing = true;
  render();
  try {
    const res = await tool("paopao_stats_get", { days: state.days });
    if (seq !== statsSeq) return;
    state.stats = normalizeStats(res.data, state.days);
    state.statsDays = state.stats.days;
    state.lastTrendWidth = 0;
  } catch (error) {
    if (seq === statsSeq) showToast("error", errorMessage(error));
  }
  if (seq === statsSeq) {
    state.refreshing = false;
    render();
  }
}

/* ------------------------------------------------------------------ */
/* 视图渲染：外壳                                                      */
/* ------------------------------------------------------------------ */

function renderTopbar(): string {
  let pill: string;
  if (state.loading && !hasAnyData()) {
    pill = '<span class="pill pill--neutral"><i class="dot dot--pulse"></i>正在连接</span>';
  } else if (state.demo) {
    pill = '<span class="pill pill--demo">' + ic("zap", 13) + "演示数据</span>";
  } else if (state.engineOnline) {
    pill = '<span class="pill pill--online"><i class="dot"></i>引擎在线</span>';
  } else {
    pill = '<span class="pill pill--offline"><i class="dot"></i>引擎离线</span>';
  }
  const themeButton = state.demo
    ? '<button type="button" class="icon-btn" data-action="toggle-theme" aria-label="切换明暗主题" title="切换明暗主题">' +
      ic(state.demoTheme === "dark" ? "sun" : "moon", 17) +
      "</button>"
    : "";
  return (
    '<header class="topbar">' +
    '<div class="brand"><span class="brand-mark">' + BRAND_MARK + "</span>" +
    '<div class="brand-text"><h1>泡泡之手</h1><p>自动化签到控制台</p></div></div>' +
    '<div class="topbar-right">' +
    pill +
    themeButton +
    '<button type="button" class="icon-btn' + (state.refreshing ? " is-spinning" : "") + '" data-action="refresh" aria-label="刷新数据" title="刷新数据"' +
    (state.refreshing ? " disabled" : "") + ">" + ic("refresh", 17) + "</button>" +
    "</div></header>"
  );
}

function renderTabs(): string {
  const failedCount = state.tasks.filter((task) => task.enabled && task.status === "failed").length;
  const items: Array<{ view: View; label: string; iconName: string; badge?: string; count?: boolean }> = [
    { view: "dashboard", label: "总览", iconName: "dashboard" },
    { view: "tasks", label: "任务", iconName: "tasks", badge: state.tasksTotal ? String(state.tasksTotal) : undefined },
    { view: "runs", label: "运行", iconName: "runs" },
    { view: "form", label: form.mode === "edit" ? "编辑" : "新建", iconName: form.mode === "edit" ? "edit" : "plus" }
  ];
  const buttons = items
    .map((item) => {
      const active = state.view === item.view;
      return (
        '<button type="button" role="tab" class="tab' + (active ? " is-active" : "") + '" aria-selected="' + active +
        '" data-action="tab" data-view="' + item.view + '">' +
        ic(item.iconName, 16) + "<span>" + item.label + "</span>" +
        (item.badge ? '<span class="tab-badge">' + esc(item.badge) + "</span>" : "") +
        (item.view === "tasks" && failedCount > 0 && !active ? '<span class="tab-alert" title="有任务最近失败"></span>' : "") +
        "</button>"
      );
    })
    .join("");
  return '<nav class="tabs" role="tablist" aria-label="控制台导航">' + buttons + "</nav>";
}

function renderMain(): string {
  if (state.loading && !hasAnyData()) return renderSkeleton();
  if (!hasAnyData() && state.error) return renderLoadError();
  let body = "";
  if (state.view === "dashboard") body = renderDashboard();
  else if (state.view === "tasks") body = renderTasks();
  else if (state.view === "runs") body = renderRuns();
  else body = renderForm();
  const banner =
    state.error && hasAnyData()
      ? '<div class="banner banner--error" role="alert">' + ic("alert", 16) + "<span>" + esc(state.error) +
        '</span><button type="button" class="btn btn-ghost btn-sm" data-action="refresh">重试</button></div>'
      : "";
  return '<main class="view">' + banner + body + "</main>";
}

function renderSkeleton(): string {
  return (
    '<main class="view" aria-busy="true">' +
    '<div class="view-head"><div><div class="skeleton skeleton--title"></div><div class="skeleton skeleton--sub"></div></div></div>' +
    '<div class="kpi-grid">' +
    Array.from({ length: 4 }, () => '<div class="kpi"><div class="skeleton skeleton--line"></div><div class="skeleton skeleton--num"></div><div class="skeleton skeleton--sub"></div></div>').join("") +
    "</div>" +
    '<div class="card card--skeleton"><div class="skeleton skeleton--line"></div><div class="skeleton skeleton--chart"></div></div>' +
    '<div class="rows-card"><div class="skeleton-row"></div><div class="skeleton-row"></div><div class="skeleton-row"></div></div>' +
    "</main>"
  );
}

function renderLoadError(): string {
  return (
    '<main class="view"><div class="empty-state empty-state--card">' +
    '<span class="empty-icon tone-danger">' + ic("alert", 24) + "</span>" +
    "<h3>无法加载泡泡之手数据</h3>" +
    "<p>" + esc(state.error || "请确认引擎地址和 Token 配置正确。") + "</p>" +
    '<button type="button" class="btn btn-primary" data-action="refresh">' + ic("refresh", 15) + "重新加载</button>" +
    "</div></main>"
  );
}

function renderEmptyState(title: string, text: string, actionHtml = "", iconName = "inbox"): string {
  return (
    '<div class="empty-state">' +
    '<span class="empty-icon">' + ic(iconName, 26) + "</span>" +
    "<h3>" + esc(title) + "</h3><p>" + esc(text) + "</p>" + actionHtml +
    "</div>"
  );
}

function spinner(size = 16): string {
  return '<span class="spinner" style="width:' + size + "px;height:" + size + 'px" aria-hidden="true"></span>';
}

/** 与网页端 StatusLabel 一致的状态胶囊：成功/已签到蓝色、失败危险色、运行中信息色。 */
function statusPill(status: unknown): string {
  const value = asString(status);
  const info = statusInfo(value);
  let icon = ic("pause", 13);
  let tone = "status--idle";
  if (value === "success") {
    icon = ic("check", 13);
    tone = "status--success";
  } else if (value === "already") {
    icon = ic("minus", 13);
    tone = "status--success";
  } else if (value === "failed") {
    icon = ic("x", 13);
    tone = "status--failed";
  } else if (value === "running") {
    icon = ic("play", 13);
    tone = "status--running";
  } else if (value === "queued") {
    icon = '<i class="status-dot"></i>';
    tone = "status--running";
  }
  return '<span class="status ' + tone + '">' + icon + "<span>" + esc(info.label) + "</span></span>";
}

/** 把常见 5 段 cron 转成网页端「每天 08:05」的简短描述，无法识别时保留原表达式。 */
function scheduleText(task: TaskItem): string {
  const once = task.scheduleType === "once" || (!task.cron && !!task.runAt);
  if (once) return "一次性 · " + formatShortDateTime(task.runAt || task.nextRunAt, task.timezone);
  const parts = task.cron.trim().split(/\s+/);
  if (parts.length !== 5) return task.cron;
  const min = parts[0] || "";
  const hour = parts[1] || "";
  const dom = parts[2] || "";
  const mon = parts[3] || "";
  const dow = parts[4] || "";
  const digits = (value: string): boolean => /^\d+$/.test(value);
  if (digits(min) && digits(hour) && dom === "*" && mon === "*") {
    const hm = hour.padStart(2, "0") + ":" + min.padStart(2, "0");
    if (dow === "*") return "每天 " + hm;
    if (dow === "1-5") return "工作日 " + hm;
    const weekdays: Record<string, string> = { "0": "周日", "1": "周一", "2": "周二", "3": "周三", "4": "周四", "5": "周五", "6": "周六", "7": "周日" };
    if (weekdays[dow]) return "每" + weekdays[dow] + " " + hm;
  }
  if (min === "0" && hour === "*" && dom === "*" && mon === "*" && dow === "*") return "每小时整点";
  return task.cron;
}

/* ------------------------------------------------------------------ */
/* 视图渲染：总览仪表盘                                                */
/* ------------------------------------------------------------------ */

function renderDashboard(): string {
  const stats = state.stats;
  if (!stats) {
    if (state.error) return renderLoadError();
    return renderEmptyState("还没有运行统计", "创建并运行任务后，这里会出现趋势与分布。", '<button type="button" class="btn btn-primary" data-action="new-task">' + ic("plus", 15) + "新建任务</button>");
  }
  const daily = stats.daily;
  const completion = Math.round(ratePercent(stats.completionRate));
  const avg = stats.days > 0 ? (stats.totalRuns / stats.days).toFixed(1) : "0";
  const failed = stats.failedRuns;
  const todayFailed = Math.max(0, stats.todayRuns - stats.todaySuccess - stats.todayAlready);
  const rangeButtons = [7, 14, 30]
    .map(
      (days) =>
        '<button type="button" class="seg-btn' + (state.days === days ? " is-active" : "") + '" data-action="range" data-days="' + days +
        '" aria-pressed="' + (state.days === days) + '">' + days + " 天</button>"
    )
    .join("");

  const maxDay = daily.reduce((highest, day) => Math.max(highest, day.total), 0);
  const kpis =
    '<section class="kpi-grid" aria-label="核心指标">' +
    '<div class="kpi"><div class="kpi-label">运行总数</div>' +
    '<div class="kpi-value">' + formatCount(stats.totalRuns) + '</div><div class="kpi-note">日均 ' + avg + " 次 · 最近 " + stats.days + " 天</div></div>" +
    '<div class="kpi"><div class="kpi-label">完成率</div>' +
    '<div class="kpi-value">' + completion + '<span class="kpi-unit">%</span></div>' +
    '<div class="kpi-note">成功 ' + stats.successRuns + " · 已签到 " + stats.alreadyRuns + "</div></div>" +
    '<div class="kpi' + (failed > 0 ? " kpi--alert" : "") + '"><div class="kpi-label">失败次数</div>' +
    '<div class="kpi-value">' + formatCount(failed) + "</div>" +
    '<div class="kpi-note">' + (failed > 0 ? "最近 " + stats.days + " 天有失败记录" : "最近没有失败记录") + "</div></div>" +
    '<div class="kpi"><div class="kpi-label">今日运行</div>' +
    '<div class="kpi-value">' + formatCount(stats.todayRuns) + '</div><div class="kpi-note">成功 ' + stats.todaySuccess + " · 已签到 " + stats.todayAlready +
    (todayFailed > 0 ? " · 失败 " + todayFailed : "") + "</div></div>" +
    "</section>";
  const failureBanner = failed > 0
    ? '<div class="failure-banner" role="status">' +
      '<span class="failure-icon">' + ic("alert", 15) + "</span>" +
      '<div class="failure-copy"><strong>有 ' + formatCount(failed) + " 次运行失败</strong><span>失败的任务不会影响其它任务，查看记录定位登录信息或脚本问题。</span></div>" +
      '<button type="button" class="btn btn-secondary btn-sm" data-action="view-failed-runs">查看失败记录' + ic("arrowRight", 14) + "</button></div>"
    : "";

  const tableRows = daily
    .slice()
    .reverse()
    .map(
      (day) =>
        "<tr><td>" + esc(day.date) + "</td><td>" + day.total + "</td><td>" + day.success + "</td><td>" + day.already + "</td><td" +
        (day.failed > 0 ? ' class="cell-danger"' : "") + ">" + day.failed + "</td></tr>"
    )
    .join("");
  const dataTable =
    '<details class="stat-panel-data data-details"><summary>查看每天的数据表' + ic("chevronDown", 14) + "</summary>" +
    '<div class="table-wrap"><table class="data-table"><thead><tr><th scope="col">日期</th><th scope="col">运行</th><th scope="col">成功</th><th scope="col">已签到</th><th scope="col">失败</th></tr></thead>' +
    "<tbody>" + (tableRows || '<tr><td colspan="5">暂无数据</td></tr>') + "</tbody></table></div></details>";

  const trendCard =
    '<section class="stat-panel stat-panel--trend">' +
    '<header class="stat-panel-head"><div><div class="stat-kicker">最近 ' + stats.days + " 天</div>" +
    '<h3 class="stat-panel-title">共 ' + formatCount(stats.totalRuns) + " 次运行</h3></div>" +
    '<div class="stat-panel-facts"><span><b>' + avg + "</b>日均</span><span><b>" + formatCount(maxDay) +
    "</b>单日最高</span><span><b>" + formatCount(stats.todayRuns) + "</b>今天</span></div></header>" +
    '<div class="stat-panel-legend">' + renderMiniLegend() + "</div>" +
    '<div id="trend-chart" class="trend-chart"></div>' +
    dataTable +
    "</section>";

  const mixCard =
    '<section class="stat-panel stat-panel--mix"><header class="stat-panel-head"><div>' +
    '<div class="stat-kicker">结果分布</div><h3 class="stat-panel-title">完成 ' + (stats.successRuns + stats.alreadyRuns) + " 次</h3></div></header>" +
    '<div class="stat-mix-body">' +
    '<div class="donut-wrap">' + renderDonutSvg(stats) +
    '<div class="donut-center"><strong>' + completion + '<span>%</span></strong><span>完成率</span></div></div>' +
    renderMixLegend(stats) +
    "</div></section>";

  const scriptCard =
    '<section class="stat-panel stat-panel--perf"><header class="stat-panel-head"><div>' +
    '<div class="stat-kicker">各脚本表现</div><h3 class="stat-panel-title">脚本完成率</h3>' +
    '<p class="stat-panel-note">使用同一脚本的任务合并统计；条形长度表示结果占比，右侧是完成率。</p></div></header>' +
    renderScriptBars(stats.byScript, 6) +
    "</section>";

  const recent = state.runs.slice(0, 5);
  const recentRows = recent
    .map((run) => {
      const message = run.achievedValue || run.message || statusInfo(run.status).label;
      return (
        "<tr>" +
        '<td class="cell-name"><span class="row-link">' + esc(run.taskName) + "</span>" +
        '<span class="cell-sub">' + esc(formatShortDateTime(run.startedAt)) + " · " + esc(durationText(run.durationMs)) + "</span></td>" +
        '<td><div class="result-line">' + statusPill(run.status) +
        '<span class="result-text' + (run.status === "failed" ? " is-danger" : "") + '">' + esc(message) + "</span></div></td>" +
        '<td class="cell-time">' + esc(formatRelative(run.startedAt)) + "</td>" +
        "</tr>"
      );
    })
    .join("");
  const recentCard =
    '<section class="table-card recent-card"><header class="table-card-head">' +
    '<div><div class="stat-kicker">最近运行</div><h3 class="section-title">' +
    (recent.length ? "最新 " + recent.length + " 条结果" : "还没有运行记录") + "</h3></div>" +
    '<button type="button" class="btn btn-text btn-sm" data-action="tab" data-view="runs">查看全部' + ic("arrowRight", 13) + "</button>" +
    "</header>" +
    (recent.length
      ? '<div class="table-wrap"><table class="data-table data-table--recent"><thead><tr><th scope="col">任务</th><th scope="col">结果</th><th scope="col" class="cell-right">时间</th></tr></thead><tbody>' +
        recentRows + "</tbody></table></div>"
      : '<div class="empty-line">运行一次任务后，结果会出现在这里。</div>') +
    "</section>";

  return (
    '<div class="view-head"><div><h2 class="view-title">运行总览</h2><p class="view-sub">最近 ' + stats.days +
    (stats.retentionDays ? " 天 · 运行记录保留 " + stats.retentionDays + " 天" : " 天") + "</p></div>" +
    '<div class="segmented" role="group" aria-label="统计范围">' + rangeButtons + "</div></div>" +
    kpis +
    failureBanner +
    '<div class="stat-overview">' + trendCard + mixCard + "</div>" +
    scriptCard +
    recentCard
  );
}

function drawTrendChart(): void {
  const el = document.getElementById("trend-chart");
  if (!el || !state.stats) return;
  const daily = state.stats.daily;
  const width = Math.floor(el.clientWidth || 640);
  if (width <= 0) return;
  state.lastTrendWidth = width;
  const result = renderTrendChart(daily, width);
  el.style.height = result.height + "px";
  let emptyHtml = "";
  if (result.empty) {
    emptyHtml = '<div class="chart-empty">' + esc(daily.length === 0 ? "每天运行后，这里会显示趋势" : "最近 " + state.stats.days + " 天还没有运行记录") + "</div>";
  }
  el.innerHTML = result.svg + emptyHtml;
}

/* ------------------------------------------------------------------ */
/* 视图渲染：任务列表                                                  */
/* ------------------------------------------------------------------ */

function filteredTasks(): TaskItem[] {
  const keyword = state.taskQuery.trim().toLowerCase();
  return state.tasks.filter((task) => {
    if (state.taskFilter === "enabled" && !task.enabled) return false;
    if (state.taskFilter === "disabled" && task.enabled) return false;
    if (state.taskFilter === "failed" && task.status !== "failed") return false;
    if (!keyword) return true;
    return task.name.toLowerCase().includes(keyword) || task.scriptId.toLowerCase().includes(keyword);
  });
}

function renderTaskRows(items: TaskItem[]): string {
  return items
    .map((task) => {
      const failed = task.status === "failed";
      const runBusy = state.busy.has("run:" + task.id);
      const toggleBusy = state.busy.has("toggle:" + task.id);
      const nextText = task.enabled
        ? "下次 " + formatNextRun(task.nextRunAt, task.timezone)
        : "已停用，不再排期";
      const rawSchedule = scheduleText(task);
      const scheduleHtml = rawSchedule === task.cron
        ? '<code class="schedule-cron">' + esc(rawSchedule) + "</code>"
        : esc(rawSchedule);
      return (
        '<tr data-task-id="' + esc(task.id) + '">' +
        '<td class="cell-name"><button type="button" class="row-link" data-action="edit-task" data-id="' + esc(task.id) + '">' +
        esc(task.name) + "</button>" +
        '<span class="cell-sub"><i class="mini-dot' + (task.enabled ? " is-on" : "") + '"></i>' +
        (task.enabled ? "使用中" : "已停用") + " · " + esc(task.scriptId) + "</span></td>" +
        '<td><div class="result-line">' + statusPill(task.status) +
        '<span class="result-text' + (failed ? " is-danger" : "") + '" title="' + esc(task.lastMessage) + '">' +
        esc(task.lastMessage || "还没有运行记录") + "</span>" +
        (task.lastRunAt ? '<span class="cell-sub">最近 ' + esc(formatRelative(task.lastRunAt)) + "</span>" : "") +
        "</div></td>" +
        '<td class="cell-schedule"><span class="schedule-main">' + scheduleHtml + '</span><span class="cell-sub">' + esc(nextText) + "</span></td>" +
        '<td class="cell-right"><div class="cell-actions">' +
        '<button type="button" class="btn btn-run btn-sm" data-action="run-task" data-id="' + esc(task.id) + '"' + (runBusy ? " disabled" : "") + ">" +
        (runBusy ? spinner(12) + "运行中" : ic("play", 12) + "运行") + "</button>" +
        '<button type="button" class="icon-btn icon-btn--sm" data-action="edit-task" data-id="' + esc(task.id) + '" aria-label="编辑任务「' + esc(task.name) + '" title="编辑任务">' +
        ic("edit", 15) + "</button>" +
        '<button type="button" class="switch' + (task.enabled ? " is-on" : "") + '" role="switch" aria-checked="' + task.enabled +
        '" aria-label="' + (task.enabled ? "停用" : "启用") + "任务「" + esc(task.name) + '" title="' + (task.enabled ? "点击停用" : "点击启用") +
        '" data-action="toggle-task" data-id="' + esc(task.id) + '"' + (toggleBusy ? " disabled" : "") + '><span class="switch-thumb"></span></button>' +
        "</div></td></tr>"
      );
    })
    .join("");
}

function renderTasks(): string {
  const counts = {
    all: state.tasks.length,
    enabled: state.tasks.filter((task) => task.enabled).length,
    disabled: state.tasks.filter((task) => !task.enabled).length,
    failed: state.tasks.filter((task) => task.status === "failed").length
  };
  const chips: Array<{ key: TaskFilter; label: string; count: number }> = [
    { key: "all", label: "全部", count: counts.all },
    { key: "enabled", label: "正在使用", count: counts.enabled },
    { key: "disabled", label: "已暂停", count: counts.disabled },
    { key: "failed", label: "上次失败", count: counts.failed }
  ];
  const chipHtml = chips
    .map(
      (chip) =>
        '<button type="button" class="filter-tab" aria-pressed="' + (state.taskFilter === chip.key) + '" data-action="task-filter" data-filter="' + chip.key + '">' +
        chip.label + '<span class="filter-count">' + chip.count + "</span></button>"
    )
    .join("");
  const items = filteredTasks();
  const limitNote =
    state.tasksTotal > state.tasks.length
      ? '<p class="list-note">共 ' + state.tasksTotal + " 个任务，这里显示前 " + state.tasks.length + ' 个；更多任务可以在对话里让 AI 分页查询。</p>'
      : "";
  let tableBody: string;
  if (state.tasks.length === 0) {
    tableBody = renderEmptyState(
      "还没有自动任务",
      "选择脚本并设置定时，泡泡之手会按时替你完成签到。",
      '<button type="button" class="btn btn-primary" data-action="new-task">' + ic("plus", 15) + "新建任务</button>",
      "inbox"
    );
  } else if (items.length === 0) {
    tableBody = renderEmptyState(
      "没有符合条件的任务",
      "换个关键词，或者清除筛选条件后再看。",
      '<button type="button" class="btn btn-secondary" data-action="clear-task-filter">清除筛选</button>',
      "search"
    );
  } else {
    tableBody =
      '<div class="table-wrap"><table class="data-table data-table--tasks">' +
      '<thead><tr><th scope="col">任务</th><th scope="col">上次结果</th><th scope="col">运行计划</th><th scope="col" class="cell-right">操作</th></tr></thead>' +
      '<tbody id="task-rows">' + renderTaskRows(items) + "</tbody></table></div>";
  }
  return (
    '<div class="view-head"><div><h2 class="view-title">自动任务</h2><p class="view-sub">' + state.tasksTotal + " 个任务 · " + counts.enabled +
    " 个已启用" + (counts.failed > 0 ? " · " + counts.failed + " 个上次失败" : "") + "</p></div>" +
    '<div class="view-actions">' +
    '<label class="search-box">' + ic("search", 15) +
    '<input type="search" data-role="task-search" placeholder="搜索任务名称或脚本" value="' + esc(state.taskQuery) +
    '" autocomplete="off" spellcheck="false" aria-label="搜索任务"></label>' +
    '<button type="button" class="btn btn-primary" data-action="new-task">' + ic("plus", 15) + "新建任务</button></div></div>" +
    '<div class="filter-tabs" role="group" aria-label="任务筛选">' + chipHtml + "</div>" +
    '<section class="table-card tasks-card">' + tableBody + "</section>" +
    limitNote
  );
}

/* ------------------------------------------------------------------ */
/* 视图渲染：运行记录                                                  */
/* ------------------------------------------------------------------ */

function renderRuns(): string {
  const filters: Array<{ key: RunFilter; label: string }> = [
    { key: "all", label: "全部" },
    { key: "success", label: "成功" },
    { key: "already", label: "已签到" },
    { key: "failed", label: "失败" }
  ];
  const chipHtml = filters
    .map(
      (filter) =>
        '<button type="button" class="filter-tab" aria-pressed="' + (state.runFilter === filter.key) +
        '" data-action="run-filter" data-filter="' + filter.key + '">' + filter.label + "</button>"
    )
    .join("");
  const items = state.runs.filter((run) => state.runFilter === "all" || run.status === state.runFilter);

  let listHtml: string;
  if (state.runs.length === 0) {
    listHtml = renderEmptyState("还没有运行记录", "任务运行后，每次结果与日志都会保留在这里。", "", "runs");
  } else if (items.length === 0) {
    listHtml = renderEmptyState(
      "没有该状态的运行记录",
      "最近 " + state.runs.length + " 条记录里没有符合筛选条件的运行。",
      '<button type="button" class="btn btn-secondary" data-action="clear-run-filter">查看全部</button>',
      "search"
    );
  } else {
    listHtml = items
      .map((run) => {
        const expanded = state.expandedRun === run.id;
        const detail = state.runDetails.get(run.id);
        let detailHtml = "";
        if (expanded) {
          if (!detail || detail.loading) {
            detailHtml = '<div class="run-log-state">' + spinner(15) + "<span>正在读取日志…</span></div>";
          } else if (detail.error) {
            detailHtml =
              '<div class="run-log-error">' + ic("alert", 15) + "<span>" + esc(detail.error) + "</span>" +
              '<button type="button" class="btn btn-ghost btn-sm" data-action="load-run" data-id="' + esc(run.id) + '">重试</button></div>';
          } else if (!detail.logs.trim()) {
            detailHtml = '<div class="run-log-state">这次运行没有日志。</div>';
          } else {
            detailHtml =
              '<div class="log-block"><div class="log-head"><span>运行日志</span><span class="log-meta">' + esc(formatDateTime(run.startedAt)) + " · " +
              esc(run.id) + "</span></div><pre>" + esc(detail.logs) + "</pre></div>";
          }
        }
        return (
          '<article class="row run-row' + (expanded ? " is-open" : "") + '" data-run-id="' + esc(run.id) + '">' +
          '<div class="run-head">' +
          statusPill(run.status) +
          '<div class="run-main"><h3 class="run-task">' + esc(run.taskName) + "</h3>" +
          '<p class="run-msg"' + (run.message ? ' title="' + esc(run.message) + '"' : "") + ">" + esc(run.achievedValue || run.message || "—") + "</p></div>" +
          '<div class="run-right"><div class="run-when"><span class="run-time" title="' + esc(formatDateTime(run.startedAt)) + '">' +
          esc(formatRelative(run.startedAt)) + '</span><span class="run-dur">' + esc(durationText(run.durationMs)) + "</span></div>" +
          '<button type="button" class="btn btn-text btn-sm" data-action="toggle-run" data-id="' + esc(run.id) + '" aria-expanded="' + expanded + '">' +
          ic("terminal", 13) + (expanded ? "收起" : "日志") + "</button></div>" +
          "</div>" +
          (expanded ? '<div class="run-detail">' + detailHtml + "</div>" : "") +
          "</article>"
        );
      })
      .join("");
  }

  const totalNote = state.runsTotal > state.runs.length ? " · 共 " + state.runsTotal + " 次，这里显示最近 " + state.runs.length + " 次" : "";
  const hasItems = state.runs.length > 0 && items.length > 0;
  return (
    '<div class="view-head"><div><h2 class="view-title">运行记录</h2><p class="view-sub">最近 ' + state.runs.length + " 次运行" + totalNote + "</p></div></div>" +
    '<div class="filter-tabs" role="group" aria-label="运行结果筛选">' + chipHtml + "</div>" +
    '<section class="table-card runs-card">' +
    (hasItems ? '<div class="run-table-head" aria-hidden="true"><span>结果</span><span>任务</span><span class="run-head-end">时间与日志</span></div>' : "") +
    '<div class="rows">' + listHtml + "</div></section>"
  );
}

/* ------------------------------------------------------------------ */
/* 视图渲染：任务表单                                                  */
/* ------------------------------------------------------------------ */

function selectedScript(): ScriptItem | undefined {
  return state.scripts.find((script) => script.id === form.script);
}

function timezoneOptions(): string[] {
  const list = TIMEZONES.slice();
  if (form.timezone && !list.includes(form.timezone)) list.unshift(form.timezone);
  return list;
}

function renderTimezoneSelect(): string {
  return (
    '<select id="f-timezone" class="input select" data-field="timezone">' +
    timezoneOptions()
      .map((zone) => '<option value="' + esc(zone) + '"' + (form.timezone === zone ? " selected" : "") + ">" + esc(zone) + "</option>")
      .join("") +
    "</select>"
  );
}

function renderScriptOptions(): string {
  if (state.scripts.length === 0) return '<option value="">暂无可选脚本</option>';
  return state.scripts
    .map(
      (script) =>
        '<option value="' + esc(script.id) + '"' + (form.script === script.id ? " selected" : "") + ">" + esc(script.name) +
        " · " + esc(modeLabel(script.mode)) + (script.builtin ? " · 内置" : "") + "</option>"
    )
    .join("");
}

function renderSecretOptions(): string {
  let html = '<option value="">自动匹配登录信息</option>';
  for (const secret of state.secrets) {
    html += '<option value="' + esc(secret.id) + '"' + (form.secret === secret.id ? " selected" : "") + ">" + esc(secret.name) +
      "（" + esc(secret.keys.join("、") || "无字段") + "）</option>";
  }
  if (form.secret && !state.secrets.some((secret) => secret.id === form.secret)) {
    html += '<option value="' + esc(form.secret) + '" selected>当前登录信息（' + esc(form.secret) + "）</option>";
  }
  return html;
}

function credentialHintHtml(script: ScriptItem | undefined): string {
  if (!script) return "";
  const credentials = script.credentials || [];
  if (credentials.length === 0) return '<p class="field-hint">这个脚本不需要登录信息。</p>';
  const parts = credentials.map((field) => {
    const label = esc(field.label || field.key) + " " + esc(field.key);
    return field.required === true ? label + "（必填）" : label + "（可选）";
  });
  let warn = "";
  if (form.secret) {
    const selected = state.secrets.find((secret) => secret.id === form.secret);
    if (selected) {
      const missing = credentials.filter((field) => field.required === true && !selected.keys.includes(field.key)).map((field) => field.key);
      if (missing.length > 0) warn = '<p class="field-hint field-hint--warn">' + ic("alert", 13) + "所选登录信息缺少字段：" + esc(missing.join("、")) + "</p>";
    }
  }
  return '<p class="field-hint">需要登录信息字段：' + parts.join("、") + "</p>" + warn;
}

function renderParamFields(): string {
  const script = selectedScript();
  const fields = script?.params || [];
  if (fields.length === 0) return "";
  const inputs = fields
    .map((field) => {
      const id = "p-" + field.key;
      const value = form.params[field.key] ?? "";
      const label =
        '<label for="' + esc(id) + '">' + esc(field.label || field.key) + (field.required === true ? ' <span class="req">*</span>' : "") +
        ' <span class="field-key">' + esc(field.key) + "</span></label>";
      const common =
        'id="' + esc(id) + '" data-param="' + esc(field.key) + '"' + (field.required === true ? " required" : "");
      let control: string;
      if (field.type === "select") {
        const options = (field.options || [])
          .map((option) => '<option value="' + esc(option) + '"' + (value === option ? " selected" : "") + ">" + esc(option) + "</option>")
          .join("");
        control = '<select class="input select" ' + common + '><option value="">请选择</option>' + options + "</select>";
      } else if (field.type === "boolean") {
        control =
          '<select class="input select" ' + common + '><option value=""' + (!value ? " selected" : "") + '>默认</option><option value="true"' +
          (value === "true" ? " selected" : "") + '>是</option><option value="false"' + (value === "false" ? " selected" : "") + ">否</option></select>";
      } else if (field.type === "number") {
        control = '<input class="input" type="number" ' + common + ' value="' + esc(value) + '" placeholder="' + esc(field.placeholder || "") + '" autocomplete="off">';
      } else {
        control = '<input class="input" type="text" ' + common + ' value="' + esc(value) + '" placeholder="' + esc(field.placeholder || "") + '" autocomplete="off" spellcheck="false">';
      }
      return '<div class="field">' + label + control + "</div>";
    })
    .join("");
  return (
    '<section class="card form-card"><div class="form-section-title">' + ic("tag", 15) + "<span>脚本参数</span></div>" +
    '<div class="field-grid">' + inputs + "</div></section>"
  );
}

function renderCronPreview(): string {
  const preview = form.cronPreview;
  if (preview.state === "loading") {
    return '<div class="cron-state">' + spinner(14) + "<span>正在校验 cron…</span></div>";
  }
  if (preview.state === "error") {
    return '<div class="cron-state cron-state--error">' + ic("alert", 15) + "<span>" + esc(preview.message) + "</span></div>";
  }
  if (preview.state === "ok") {
    if (preview.times.length === 0) {
      return '<div class="cron-state cron-state--idle">' + ic("clock", 15) + "<span>没有可预览的运行时间。</span></div>";
    }
    return (
      '<div class="cron-ok"><div class="cron-ok-head">' + ic("checkCircle", 15) + "<span>cron 有效 · 接下来 " + preview.times.length + " 次运行</span></div>" +
      '<ol class="cron-times">' +
      preview.times.map((time) => "<li>" + esc(formatDateTime(time, form.timezone || "Asia/Shanghai")) + "</li>").join("") +
      "</ol></div>"
    );
  }
  return '<div class="cron-state cron-state--idle">' + ic("clock", 15) + "<span>" +
    esc(preview.message || "填写 cron 后自动预览接下来的运行时间。") + "</span></div>";
}

function renderForm(): string {
  const script = selectedScript();
  const editing = form.mode === "edit";
  const scheduleBlock =
    form.scheduleType === "cron"
      ? '<div class="field-grid">' +
        '<div class="field"><label for="f-cron">cron 表达式 <span class="req">*</span></label>' +
        '<input id="f-cron" class="input mono" type="text" data-field="cron" value="' + esc(form.cron) +
        '" placeholder="0 9 * * *" autocomplete="off" spellcheck="false" aria-describedby="cron-preview">' +
        '<div class="preset-row">' +
        CRON_PRESETS.map(
          (preset) =>
            '<button type="button" class="chip chip--sm' + (form.cron.trim() === preset.cron ? " is-active" : "") +
            '" data-action="preset-cron" data-cron="' + esc(preset.cron) + '">' + esc(preset.label) + "</button>"
        ).join("") +
        '</div><p class="field-hint">5 段格式：分 时 日 月 周，例如 <code>0 9 * * *</code> 表示每天 09:00。</p></div>' +
        '<div class="field"><label for="f-timezone">时区</label>' + renderTimezoneSelect() + "</div>" +
        "</div>" +
        '<div id="cron-preview" class="cron-preview" aria-live="polite">' + renderCronPreview() + "</div>"
      : '<div class="field-grid">' +
        '<div class="field"><label for="f-runat">执行时间 <span class="req">*</span></label>' +
        '<input id="f-runat" class="input" type="datetime-local" data-field="runAt" value="' + esc(form.runAt) + '">' +
        '<p class="field-hint">到点后只运行一次，完成后任务自动结束。</p></div>' +
        '<div class="field"><label for="f-timezone">时区</label>' + renderTimezoneSelect() + "</div>" +
        "</div>";

  const basicCard =
    '<section class="card form-card"><div class="form-section-title">' + ic("edit", 15) + "<span>基本信息</span></div>" +
    '<div class="field-grid">' +
    '<div class="field"><label for="f-name">任务名称 <span class="req">*</span></label>' +
    '<input id="f-name" class="input" type="text" data-field="name" value="' + esc(form.name) +
    '" placeholder="例如：MiniMax 每日签到" maxlength="80" autocomplete="off" required></div>' +
    '<div class="field"><label for="f-script">脚本 <span class="req">*</span></label>' +
    '<select id="f-script" class="input select" data-field="script"' + (editing ? " disabled" : "") + ">" + renderScriptOptions() + "</select>" +
    (editing ? '<p class="field-hint">任务创建后不能更换脚本。</p>' : "") + "</div>" +
    '<div class="field"><label for="f-secret">登录信息</label>' +
    '<select id="f-secret" class="input select" data-field="secret">' + renderSecretOptions() + "</select></div>" +
    '<div class="field field--notes">' +
    (script && script.summary ? '<p class="field-hint field-hint--strong">' + ic(modeLabel(script.mode) === "浏览器" ? "zap" : "activity", 13) +
      esc(modeLabel(script.mode)) + " · " + esc(script.summary) + "</p>" : "") +
    credentialHintHtml(script) +
    (state.scripts.length === 0 ? '<p class="field-hint field-hint--warn">' + ic("alert", 13) + "脚本列表还没有加载出来，请先点击右上角刷新。</p>" : "") +
    "</div></div></section>";

  const scheduleCard =
    '<section class="card form-card"><div class="form-section-title">' + ic("clock", 15) + "<span>执行时间</span></div>" +
    '<div class="segmented seg-radio" role="radiogroup" aria-label="调度方式">' +
    '<label class="seg-btn' + (form.scheduleType === "cron" ? " is-active" : "") + '"><input type="radio" name="scheduleType" value="cron" data-field="scheduleType"' +
    (form.scheduleType === "cron" ? " checked" : "") + '><span>周期任务</span></label>' +
    '<label class="seg-btn' + (form.scheduleType === "once" ? " is-active" : "") + '"><input type="radio" name="scheduleType" value="once" data-field="scheduleType"' +
    (form.scheduleType === "once" ? " checked" : "") + '><span>一次性任务</span></label>' +
    "</div>" + scheduleBlock + "</section>";

  const paramsCard = renderParamFields();

  const goalCard =
    '<section class="card form-card"><div class="form-section-title">' + ic("shield", 15) + "<span>目标与高级选项</span></div>" +
    '<div class="field-grid">' +
    '<div class="field"><label for="f-target">期望目标</label><input id="f-target" class="input" type="text" data-field="targetValue" value="' +
    esc(form.targetValue) + '" placeholder="例如：获得 5 积分" autocomplete="off"></div>' +
    '<div class="field"><label for="f-keyword">成功证据关键词</label><input id="f-keyword" class="input" type="text" data-field="targetKeyword" value="' +
    esc(form.targetKeyword) + '" placeholder="例如：签到成功" autocomplete="off"></div>' +
    "</div>" +
    '<details class="adv"' + (form.error ? " open" : "") + "><summary>高级设置" + ic("chevronDown", 14) + "</summary>" +
    '<div class="field-grid field-grid--3">' +
    '<div class="field"><label for="f-timeout">单次超时（秒）</label><input id="f-timeout" class="input" type="number" data-field="timeoutSec" min="5" max="600" step="5" value="' +
    esc(form.timeoutSec) + '"></div>' +
    '<div class="field"><label for="f-retries">失败重试次数</label><input id="f-retries" class="input" type="number" data-field="retries" min="0" max="10" step="1" value="' +
    esc(form.retries) + '"></div>' +
    '<div class="field"><label for="f-delay">重试间隔（秒）</label><input id="f-delay" class="input" type="number" data-field="retryDelaySec" min="0" max="3600" step="10" value="' +
    esc(form.retryDelaySec) + '"></div>' +
    "</div>" +
    '<div class="field-grid">' +
    '<div class="field"><label for="f-notify">通知策略</label><select id="f-notify" class="input select" data-field="notify">' +
    '<option value=""' + (form.notify === "" ? " selected" : "") + ">默认（沿用系统设置）</option>" +
    '<option value="always"' + (form.notify === "always" ? " selected" : "") + ">每次运行都通知</option>" +
    '<option value="failure"' + (form.notify === "failure" ? " selected" : "") + ">仅失败时通知</option>" +
    "</select></div>" +
    '<div class="field"><label>任务状态</label><label class="check-line"><input type="checkbox" data-field="enabled"' + (form.enabled ? " checked" : "") +
    "><span>" + (editing ? "启用这个任务" : "创建后立即启用") + '</span></label><p class="field-hint">停用后保留配置，但不会自动运行。</p></div>' +
    "</div></details></section>";

  const errorBlock = form.error
    ? '<div class="form-error" role="alert">' + ic("alert", 16) + "<span>" + esc(form.error) + "</span></div>"
    : "";
  const submitLabel = form.submitting
    ? spinner(15) + (editing ? "正在保存…" : "正在创建…")
    : ic(editing ? "check" : "plus", 15) + (editing ? "保存修改" : "创建任务");

  return (
    '<div class="view-head"><div><h2 class="view-title">' + (editing ? "编辑任务" : "新建任务") + "</h2>" +
    '<p class="view-sub">' + (editing ? "修改后立即生效，下次运行按新配置执行。" : "选择脚本、设置定时，剩下的交给泡泡之手。") + "</p></div></div>" +
    '<form id="task-form" class="form" novalidate>' +
    basicCard +
    scheduleCard +
    paramsCard +
    goalCard +
    errorBlock +
    '<div class="form-actions">' +
    '<button type="button" class="btn btn-secondary" data-action="cancel-form"' + (form.submitting ? " disabled" : "") + ">取消</button>" +
    '<button type="submit" class="btn btn-primary"' + (form.submitting ? " disabled" : "") + ">" + submitLabel + "</button>" +
    "</div></form>"
  );
}

/* ------------------------------------------------------------------ */
/* 渲染入口与视图状态                                                  */
/* ------------------------------------------------------------------ */

function persistViewState(): void {
  if (mode !== "host") return;
  try {
    const ctx = app.getHostContext() as { viewState?: unknown } | undefined;
    if (!ctx) return;
    void app.setViewState({ view: state.view, days: state.days }).catch(() => {});
  } catch {
    /* 宿主不支持保存视图状态时忽略 */
  }
}

function render(): void {
  hideTip();
  root.innerHTML = renderTopbar() + renderTabs() + renderMain();
  if (state.view === "dashboard" && state.stats) drawTrendChart();
}

function setView(view: View): void {
  state.view = view;
  persistViewState();
  render();
  window.scrollTo({ top: 0 });
}

/* ------------------------------------------------------------------ */
/* 表单动作                                                            */
/* ------------------------------------------------------------------ */

function resetFormForCreate(): void {
  const keepScript = state.scripts.find((script) => script.id === form.script)?.id || state.scripts[0]?.id || "";
  form = { ...createEmptyForm(), script: keepScript };
}

function loadFormFromTask(task: TaskItem): void {
  const params: Record<string, string> = {};
  for (const [key, value] of Object.entries(task.params || {})) {
    if (value === null || value === undefined) params[key] = "";
    else params[key] = String(value);
  }
  const once = task.scheduleType === "once" || (!task.cron && !!task.runAt);
  form = {
    mode: "edit",
    taskId: task.id,
    name: task.name,
    script: task.scriptId,
    secret: task.secretId || "",
    scheduleType: once ? "once" : "cron",
    cron: task.cron || "0 9 * * *",
    runAt: isoToLocalInput(task.runAt),
    timezone: task.timezone || "Asia/Shanghai",
    params,
    targetValue: task.targetValue || "",
    targetKeyword: task.targetKeyword || "",
    timeoutSec: String(Math.max(5, Math.round((task.timeoutMs || 60000) / 1000))),
    retries: String(task.retries ?? 0),
    retryDelaySec: String(Math.max(0, Math.round((task.retryDelayMs ?? 60000) / 1000))),
    notify: task.notify || "",
    enabled: task.enabled !== false,
    submitting: false,
    error: "",
    cronPreview: { state: "idle", times: [], message: "" }
  };
}

function updateCronPreviewDom(): void {
  const el = document.getElementById("cron-preview");
  if (el) el.innerHTML = renderCronPreview();
}

function queuePreview(delay = 400): void {
  window.clearTimeout(previewTimer);
  previewTimer = window.setTimeout(() => {
    void schedulePreview();
  }, delay);
}

async function schedulePreview(): Promise<void> {
  const seq = ++previewSeq;
  if (form.scheduleType !== "cron") {
    form.cronPreview = { state: "idle", times: [], message: "" };
    return;
  }
  const cron = form.cron.trim();
  if (!cron) {
    form.cronPreview = { state: "idle", times: [], message: "填写 cron 后自动预览接下来的运行时间。" };
    updateCronPreviewDom();
    return;
  }
  if (cron.split(/\s+/).filter(Boolean).length !== 5) {
    form.cronPreview = { state: "error", times: [], message: "cron 需要 5 段：分 时 日 月 周，例如 0 9 * * *。" };
    updateCronPreviewDom();
    return;
  }
  const current: CronPreviewState = { state: "loading", times: [], message: "" };
  form.cronPreview = current;
  updateCronPreviewDom();
  try {
    const res = await tool("paopao_cron_preview", { cron, timezone: form.timezone || "Asia/Shanghai", count: 3 });
    if (seq !== previewSeq) return;
    const rawTimes = Array.isArray(res.data.times) ? res.data.times : [];
    form.cronPreview = { state: "ok", times: rawTimes.map(asString).filter(Boolean), message: "" };
  } catch (error) {
    if (seq !== previewSeq) return;
    form.cronPreview = { state: "error", times: [], message: errorMessage(error) };
  }
  updateCronPreviewDom();
}

function buildParams(script: ScriptItem | undefined): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const field of script?.params || []) {
    const raw = (form.params[field.key] ?? "").trim();
    if (raw === "") continue;
    if (field.type === "number") {
      const numeric = Number(raw);
      out[field.key] = Number.isFinite(numeric) ? numeric : raw;
    } else if (field.type === "boolean") {
      out[field.key] = raw === "true";
    } else {
      out[field.key] = raw;
    }
  }
  return out;
}

function validateForm(): string {
  if (!form.name.trim()) return "请填写任务名称。";
  if (!form.script) return "请选择脚本。";
  if (form.scheduleType === "cron") {
    const parts = form.cron.trim().split(/\s+/).filter(Boolean);
    if (parts.length !== 5) return "cron 表达式需要 5 段（分 时 日 月 周），例如 0 9 * * *。";
    if (form.cronPreview.state === "error") return form.cronPreview.message || "cron 表达式无效。";
  } else {
    if (!form.runAt) return "请选择一次性任务的执行时间。";
    if (Number.isNaN(new Date(form.runAt).getTime())) return "执行时间格式无效。";
  }
  const script = selectedScript();
  if (form.mode === "create" && !script) return "找不到所选脚本，请刷新后重试。";
  for (const field of script?.params || []) {
    const raw = (form.params[field.key] ?? "").trim();
    if (field.required === true && !raw) return "请填写参数「" + (field.label || field.key) + "」。";
    if (field.type === "number" && raw !== "" && !Number.isFinite(Number(raw))) {
      return "参数「" + (field.label || field.key) + "」需要填写数字。";
    }
  }
  const timeout = Number(form.timeoutSec);
  if (!Number.isFinite(timeout) || timeout < 5 || timeout > 600) return "单次超时需要在 5 到 600 秒之间。";
  const retries = Number(form.retries);
  if (!Number.isInteger(retries) || retries < 0 || retries > 10) return "失败重试次数需要是 0 到 10 的整数。";
  const delay = Number(form.retryDelaySec);
  if (!Number.isFinite(delay) || delay < 0 || delay > 3600) return "重试间隔需要在 0 到 3600 秒之间。";
  return "";
}

function showFormError(message: string): void {
  form.submitting = false;
  form.error = message;
  render();
  const el = document.querySelector(".form-error");
  if (el && typeof (el as HTMLElement).scrollIntoView === "function") {
    (el as HTMLElement).scrollIntoView({ block: "nearest" });
  }
}

async function submitTaskForm(): Promise<void> {
  if (form.submitting) return;
  form.error = "";
  const validation = validateForm();
  if (validation) {
    showFormError(validation);
    return;
  }
  form.submitting = true;
  render();
  try {
    const script = selectedScript();
    const params = buildParams(script);
    const timeoutMs = clamp(Number(form.timeoutSec) || 60, 5, 600) * 1000;
    const retries = clamp(Math.round(Number(form.retries) || 0), 0, 10);
    const retryDelayMs = clamp(Math.round(Number(form.retryDelaySec) || 0), 0, 3600) * 1000;
    const editing = form.mode === "edit" && form.taskId !== "";
    let res: ToolCallResponse;
    if (editing) {
      const args: Record<string, unknown> = {
        task: form.taskId,
        name: form.name.trim(),
        timezone: form.timezone || "Asia/Shanghai",
        enabled: form.enabled,
        secret: form.secret || "",
        params,
        targetValue: form.targetValue.trim(),
        targetKeyword: form.targetKeyword.trim(),
        timeoutMs,
        retries,
        retryDelayMs,
        scheduleType: form.scheduleType
      };
      if (form.scheduleType === "cron") args.cron = form.cron.trim();
      else args.runAt = new Date(form.runAt).toISOString();
      if (form.notify) args.notify = form.notify;
      res = await tool("paopao_task_update", args);
    } else {
      const args: Record<string, unknown> = {
        name: form.name.trim(),
        script: form.script,
        scheduleType: form.scheduleType,
        timezone: form.timezone || "Asia/Shanghai",
        enabled: form.enabled,
        timeoutMs,
        retries,
        retryDelayMs
      };
      if (form.scheduleType === "cron") args.cron = form.cron.trim();
      else args.runAt = new Date(form.runAt).toISOString();
      if (form.secret) args.secret = form.secret;
      if (Object.keys(params).length > 0) args.params = params;
      if (form.targetValue.trim()) args.targetValue = form.targetValue.trim();
      if (form.targetKeyword.trim()) args.targetKeyword = form.targetKeyword.trim();
      if (form.notify) args.notify = form.notify;
      res = await tool("paopao_task_create", args);
    }
    form.submitting = false;
    showToast("ok", res.summary || (editing ? "任务已更新。" : "任务已创建。"));
    resetFormForCreate();
    state.view = "tasks";
    persistViewState();
    await refreshAll(true);
    window.scrollTo({ top: 0 });
  } catch (error) {
    showFormError(errorMessage(error));
  }
}

/* ------------------------------------------------------------------ */
/* 任务与运行动作                                                      */
/* ------------------------------------------------------------------ */

async function runTask(id: string): Promise<void> {
  const key = "run:" + id;
  if (state.busy.has(key)) return;
  state.busy.add(key);
  render();
  try {
    const res = await tool("paopao_task_run", { task: id, waitSeconds: 30 });
    const run = isRecord(res.data.run) ? res.data.run : null;
    const ok = !run || asString(run.status) !== "failed";
    showToast(ok ? "ok" : "error", res.summary || (ok ? "任务已开始运行。" : "任务运行失败。"));
  } catch (error) {
    showToast("error", errorMessage(error));
  }
  state.busy.delete(key);
  await refreshAll(true);
}

async function toggleTask(id: string): Promise<void> {
  const task = state.tasks.find((item) => item.id === id);
  if (!task) return;
  const key = "toggle:" + id;
  if (state.busy.has(key)) return;
  state.busy.add(key);
  render();
  try {
    const res = await tool("paopao_task_set_enabled", { task: id, enabled: !task.enabled });
    showToast("ok", res.summary || "任务状态已更新。");
  } catch (error) {
    showToast("error", errorMessage(error));
  }
  state.busy.delete(key);
  await refreshAll(true);
}

async function loadRun(id: string): Promise<void> {
  state.runDetails.set(id, { loading: true, logs: "", error: "" });
  if (state.expandedRun === id) render();
  try {
    const res = await tool("paopao_run_get", { runId: id, logChars: 4000 });
    state.runDetails.set(id, { loading: false, logs: asString(res.data.logs), error: "" });
  } catch (error) {
    state.runDetails.set(id, { loading: false, logs: "", error: errorMessage(error) });
  }
  if (state.expandedRun === id) render();
}

async function toggleRun(id: string): Promise<void> {
  if (!id) return;
  if (state.expandedRun === id) {
    state.expandedRun = null;
    render();
    return;
  }
  state.expandedRun = id;
  render();
  const existing = state.runDetails.get(id);
  if (!existing || existing.error) await loadRun(id);
}

/* ------------------------------------------------------------------ */
/* 宿主工具结果                                                        */
/* ------------------------------------------------------------------ */

function hostToolName(): string {
  try {
    const ctx = app.getHostContext() as { toolInfo?: { tool?: { name?: string } } } | undefined;
    return ctx?.toolInfo?.tool?.name || "";
  } catch {
    return "";
  }
}

function inferToolName(data: Record<string, unknown>): string {
  if (Array.isArray(data.items)) {
    const first = data.items.find(isRecord);
    if (first) {
      if ("cron" in first || "scriptId" in first) return "paopao_task_list";
      if ("taskId" in first && "startedAt" in first) return "paopao_run_list";
      if ("keys" in first && "usedBy" in first) return "paopao_secret_list";
      if ("mode" in first && ("credentials" in first || "script" in first || "builtin" in first)) return "paopao_script_list";
    }
  }
  if ("byScript" in data && "totalRuns" in data) return "paopao_stats_get";
  if ("times" in data && "cron" in data) return "paopao_cron_preview";
  if ("run" in data && "logs" in data) return "paopao_run_get";
  if ("task" in data && "nextRuns" in data) return "paopao_task_create";
  if ("task" in data) return "paopao_task_get";
  if ("serverUrl" in data && "tasksTotal" in data) return "paopao_system_status";
  if ("queued" in data) return "paopao_task_run";
  if ("deleted" in data) return "paopao_task_delete";
  return "";
}

function applySeed(toolName: string, data: Record<string, unknown>): void {
  if (toolName === "paopao_stats_get" || "byScript" in data && "totalRuns" in data) {
    state.stats = normalizeStats(data, asNumber(data.days, state.days) || state.days);
    state.statsDays = state.stats.days;
    state.loading = false;
    state.error = "";
    state.view = "dashboard";
    state.lastTrendWidth = 0;
    return;
  }
  if (toolName === "paopao_system_status") {
    state.loading = false;
    state.view = "dashboard";
    return;
  }
  if (toolName === "paopao_task_list" || Array.isArray(data.items)) {
    if (Array.isArray(data.items)) {
      const items = normalizeTasks(data.items);
      const looksLikeTasks = items.length === 0 || toolName === "paopao_task_list" || ("cron" in (data.items.find(isRecord) || {}));
      if (looksLikeTasks) {
        state.tasks = items;
        state.tasksTotal = asNumber(data.total, items.length);
        state.loading = false;
        state.error = "";
        state.view = "tasks";
        return;
      }
    }
  }
  if (toolName === "paopao_run_list") {
    state.runs = normalizeRuns(data.items);
    state.runsTotal = asNumber(data.total, state.runs.length);
    state.loading = false;
    state.error = "";
    state.view = "runs";
    return;
  }
  if (toolName === "paopao_run_get" && isRecord(data.run)) {
    const run = runFrom(data.run);
    state.runs = [run, ...state.runs.filter((item) => item.id !== run.id)];
    state.expandedRun = run.id;
    state.runDetails.set(run.id, { loading: false, logs: asString(data.logs), error: "" });
    state.loading = false;
    state.error = "";
    state.view = "runs";
    return;
  }
  if (toolName === "paopao_cron_preview") {
    if (form.mode !== "create") resetFormForCreate();
    const cron = asString(data.cron);
    if (cron) form.cron = cron;
    const zone = asString(data.timezone);
    if (zone) form.timezone = zone;
    form.scheduleType = "cron";
    const rawTimes = Array.isArray(data.times) ? data.times : [];
    form.cronPreview = { state: "ok", times: rawTimes.map(asString).filter(Boolean), message: "" };
    state.loading = false;
    state.view = "form";
    return;
  }
  if (
    toolName === "paopao_task_get" ||
    toolName === "paopao_task_create" ||
    toolName === "paopao_task_update" ||
    toolName === "paopao_task_set_enabled" ||
    toolName === "paopao_task_run" ||
    toolName === "paopao_task_delete"
  ) {
    state.loading = false;
    state.error = "";
    state.view = "tasks";
  }
}

function handleToolResult(params: unknown): void {
  window.clearTimeout(initialTimer);
  const result = isRecord(params) ? params : {};
  const sc = isRecord(result.structuredContent) ? result.structuredContent : null;
  const isError = result.isError === true || sc?.ok === false;
  if (isError) {
    const err = sc && isRecord(sc.error) ? sc.error : null;
    showToast("error", (err && asString(err.message)) || (sc && asString(sc.summary)) || "工具调用失败。");
  } else if (sc && asString(sc.summary)) {
    const seedData = isRecord(sc.data) ? sc.data : {};
    const name = inferToolName(seedData) || hostToolName();
    if (
      name === "paopao_task_create" ||
      name === "paopao_task_update" ||
      name === "paopao_task_set_enabled" ||
      name === "paopao_task_run" ||
      name === "paopao_task_delete"
    ) {
      const failedRun = name === "paopao_task_run" && asString(sc.summary).includes("失败");
      showToast(failedRun ? "error" : "ok", asString(sc.summary));
    }
  }
  const data = sc && isRecord(sc.data) ? sc.data : {};
  // 数据形状比宿主上下文里的工具名更可靠（宿主可能在切换工具的瞬间仍带着旧 toolInfo）。
  const name = inferToolName(data) || hostToolName();
  try {
    applySeed(name, data);
  } catch {
    /* 无法识别结果结构时保持当前界面，稍后刷新数据 */
  }
  render();
  void refreshAll(true);
}

/* ------------------------------------------------------------------ */
/* 事件绑定                                                            */
/* ------------------------------------------------------------------ */

function setFormField(field: string, value: string): void {
  if (field === "name") form.name = value;
  else if (field === "targetValue") form.targetValue = value;
  else if (field === "targetKeyword") form.targetKeyword = value;
  else if (field === "timeoutSec") form.timeoutSec = value;
  else if (field === "retries") form.retries = value;
  else if (field === "retryDelaySec") form.retryDelaySec = value;
  else if (field === "runAt") form.runAt = value;
}

function onClick(event: MouseEvent): void {
  const target = event.target as Element | null;
  const trigger = target && typeof target.closest === "function" ? (target.closest("[data-action]") as HTMLElement | null) : null;
  if (!trigger || trigger.hasAttribute("disabled")) return;
  const action = trigger.getAttribute("data-action") || "";
  if (!action) return;
  const data = trigger.dataset;

  switch (action) {
    case "dismiss-toast": {
      state.toast = null;
      renderToast();
      break;
    }
    case "refresh": {
      if (!state.refreshing) {
        state.lastTrendWidth = 0;
        void refreshAll();
      }
      break;
    }
    case "toggle-theme": {
      if (!state.demo) break;
      state.demoTheme = state.demoTheme === "dark" ? "light" : "dark";
      applyTheme();
      state.lastTrendWidth = 0;
      render();
      break;
    }
    case "tab": {
      const view = data.view as View | undefined;
      if (!view) break;
      if (view === "form") {
        if (state.view === "form") break;
        resetFormForCreate();
        form.cronPreview = { state: "idle", times: [], message: "" };
        setView("form");
        schedulePreview();
        break;
      }
      if (state.view === view) break;
      setView(view);
      break;
    }
    case "range": {
      const days = Number(data.days);
      if (![7, 14, 30].includes(days) || days === state.days) break;
      state.days = days;
      state.lastTrendWidth = 0;
      persistViewState();
      void loadStatsForRange();
      break;
    }
    case "view-failed-runs": {
      state.runFilter = "failed";
      setView("runs");
      break;
    }
    case "task-filter": {
      const filter = data.filter as TaskFilter | undefined;
      if (!filter) break;
      state.taskFilter = filter;
      render();
      break;
    }
    case "clear-task-filter": {
      state.taskFilter = "all";
      state.taskQuery = "";
      render();
      break;
    }
    case "run-filter": {
      const filter = data.filter as RunFilter | undefined;
      if (!filter) break;
      state.runFilter = filter;
      render();
      break;
    }
    case "clear-run-filter": {
      state.runFilter = "all";
      render();
      break;
    }
    case "new-task": {
      resetFormForCreate();
      setView("form");
      schedulePreview();
      break;
    }
    case "edit-task": {
      const id = data.id || "";
      const task = state.tasks.find((item) => item.id === id);
      if (!task) break;
      loadFormFromTask(task);
      setView("form");
      if (form.scheduleType === "cron") schedulePreview();
      break;
    }
    case "cancel-form": {
      resetFormForCreate();
      setView("tasks");
      break;
    }
    case "preset-cron": {
      const cron = data.cron || "";
      if (!cron) break;
      form.cron = cron;
      form.error = "";
      render();
      const input = document.getElementById("f-cron") as HTMLInputElement | null;
      if (input) {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }
      schedulePreview();
      break;
    }
    case "run-task": {
      void runTask(data.id || "");
      break;
    }
    case "toggle-task": {
      void toggleTask(data.id || "");
      break;
    }
    case "toggle-run": {
      void toggleRun(data.id || "");
      break;
    }
    case "load-run": {
      const id = data.id || "";
      if (id) void loadRun(id);
      break;
    }
    default:
      break;
  }
}

function onSubmit(event: SubmitEvent): void {
  const target = event.target as Element | null;
  if (!target || target.id !== "task-form") return;
  event.preventDefault();
  void submitTaskForm();
}

function onInput(event: Event): void {
  const target = event.target as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null;
  if (!target) return;
  const role = target.dataset ? target.dataset.role : undefined;
  if (role === "task-search") {
    state.taskQuery = (target as HTMLInputElement).value;
    const rows = document.getElementById("task-rows");
    if (rows) rows.innerHTML = renderTaskRows(filteredTasks());
    return;
  }
  const tag = target.tagName;
  const type = (target as HTMLInputElement).type;
  if (tag === "SELECT" || type === "radio" || type === "checkbox") return;
  const paramKey = target.dataset ? target.dataset.param : undefined;
  if (paramKey) {
    form.params[paramKey] = target.value;
    return;
  }
  const field = target.dataset ? target.dataset.field : undefined;
  if (!field) return;
  if (field === "cron") {
    form.cron = target.value;
    queuePreview(450);
    return;
  }
  setFormField(field, target.value);
}

function onChange(event: Event): void {
  const target = event.target as HTMLInputElement | HTMLSelectElement | null;
  if (!target) return;
  const paramKey = target.dataset ? target.dataset.param : undefined;
  if (paramKey) {
    form.params[paramKey] = target.value;
    return;
  }
  const field = target.dataset ? target.dataset.field : undefined;
  if (!field) return;
  if (field === "script") {
    if (form.mode === "edit") return;
    form.script = target.value;
    form.params = {};
    form.error = "";
    render();
    if (form.scheduleType === "cron") schedulePreview();
    return;
  }
  if (field === "secret") {
    form.secret = target.value;
    render();
    return;
  }
  if (field === "scheduleType") {
    const next = target.value === "once" ? "once" : "cron";
    if (form.scheduleType === next) return;
    form.scheduleType = next;
    form.error = "";
    if (next === "once" && !form.runAt) form.runAt = toLocalInputValue(new Date(Date.now() + 30 * 60_000));
    render();
    if (next === "cron") schedulePreview();
    return;
  }
  if (field === "timezone") {
    form.timezone = target.value;
    render();
    if (form.scheduleType === "cron") schedulePreview();
    return;
  }
  if (field === "enabled") {
    form.enabled = (target as HTMLInputElement).checked;
    return;
  }
  if (field === "notify") {
    form.notify = target.value;
    return;
  }
}

function onResize(): void {
  if (state.view !== "dashboard" || !state.stats) return;
  window.cancelAnimationFrame(resizeRaf);
  resizeRaf = window.requestAnimationFrame(() => {
    const el = document.getElementById("trend-chart");
    if (!el) return;
    if (Math.abs(el.clientWidth - state.lastTrendWidth) < 1) return;
    drawTrendChart();
  });
}

function bindEvents(): void {
  document.addEventListener("click", onClick);
  document.addEventListener("submit", onSubmit);
  document.addEventListener("input", onInput);
  document.addEventListener("change", onChange);
  document.addEventListener("pointermove", onPointerMove);
  document.addEventListener("pointerdown", onPointerMove);
  document.addEventListener("focusin", onFocusIn);
  document.addEventListener("scroll", hideTip, true);
  window.addEventListener("resize", onResize);
  if (typeof ResizeObserver !== "undefined") {
    new ResizeObserver(onResize).observe(root);
  }
}

/* ------------------------------------------------------------------ */
/* 启动                                                                */
/* ------------------------------------------------------------------ */

async function boot(): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  const themeParam = params.get("theme");
  if (themeParam === "dark" || themeParam === "light") state.demoTheme = themeParam;
  else if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) state.demoTheme = "dark";
  applyTheme();
  bindEvents();
  render();

  const forceDemo = params.has("demo");
  const standalone = window.parent === window;
  if (forceDemo || standalone) {
    mode = "demo";
    state.demo = true;
    state.hostTheme = state.demoTheme;
    applyTheme();
    await refreshAll();
    return;
  }

  app.addEventListener("hostcontextchanged", (context) => {
    applyHostContext(context);
    render();
  });
  app.addEventListener("toolresult", (result) => {
    handleToolResult(result);
  });

  try {
    let timer = 0;
    await Promise.race([
      app.connect(new PostMessageTransport(window.parent, window.parent)),
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => reject(new Error("connect timeout")), 3500);
      })
    ]);
    window.clearTimeout(timer);
    mode = "host";
    const context = app.getHostContext();
    applyHostContext(context);
    if (isRecord(context) && isRecord(context.viewState)) {
      const saved = context.viewState;
      if (saved.view === "dashboard" || saved.view === "tasks" || saved.view === "runs") state.view = saved.view;
      const savedDays = Number(saved.days);
      if (savedDays === 7 || savedDays === 14 || savedDays === 30) state.days = savedDays;
    }
    render();
    initialTimer = window.setTimeout(() => {
      void refreshAll();
    }, 350);
  } catch {
    mode = "demo";
    state.demo = true;
    state.hostTheme = state.demoTheme;
    applyTheme();
    showToast("info", "未检测到 MCP 宿主，已切换到本地演示数据。");
    await refreshAll();
  }
}

void boot();
