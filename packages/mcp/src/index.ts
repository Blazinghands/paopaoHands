#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import type { CallToolResult } from "@modelcontextprotocol/server";
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as z from "zod/v4";

/** 交互式控制台（图表 / 表单 / 仪表盘）的 MCP App 资源地址。 */
const APP_RESOURCE_URI = "ui://paopao-hands/console.html";
const APP_HTML_NAME = "paopao-app.html";
const APP_HTML_PATH = findAppHtml();
let cachedAppHtml: string | null = null;

function findAppHtml(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [path.join(here, APP_HTML_NAME), path.join(here, "..", "dist", APP_HTML_NAME)];
  return candidates.find((candidate) => existsSync(candidate)) || candidates[0]!;
}

function readAppHtml(): string {
  if (cachedAppHtml === null) cachedAppHtml = readFileSync(APP_HTML_PATH, "utf8");
  return cachedAppHtml;
}

const RAW_SERVER_URL = (process.env.PAOPAO_HANDS_SERVER_URL || "http://localhost:8787").replace(/\/+$/, "");
const TOKEN = process.env.PAOPAO_HANDS_TOKEN || "";
const TIMEOUT_MS = clampNumber(Number(process.env.PAOPAO_HANDS_TIMEOUT_MS || 20000), 1000, 120000, 20000);

let SERVER_URL = RAW_SERVER_URL;
let CONFIG_ERROR = "";

try {
  const parsed = new URL(RAW_SERVER_URL);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("只支持 http/https");
  }
} catch {
  CONFIG_ERROR = "PAOPAO_HANDS_SERVER_URL 不是有效的地址：" + RAW_SERVER_URL + "。请填写完整地址，例如 http://localhost:8787。";
}

if (!TOKEN) {
  console.error("[paopao-hands-mcp] 未配置 PAOPAO_HANDS_TOKEN，工具调用会返回配置提示。");
}

type Json = Record<string, unknown>;

class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
    this.name = "ApiError";
  }
}

function clampNumber(value: number, min: number, max: number, fallback: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isJson(value: unknown): value is Json {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function asJson(value: unknown): Json {
  return isJson(value) ? value : {};
}

function asArray(value: unknown): Json[] {
  if (Array.isArray(value)) return value.filter(isJson);
  if (isJson(value)) {
    for (const key of ["tasks", "runs", "scripts", "secrets", "items", "times"]) {
      if (Array.isArray(value[key])) return (value[key] as unknown[]).filter(isJson);
    }
  }
  return [];
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : value === undefined || value === null ? "" : String(value);
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.map(stringValue).filter(Boolean) : [];
}

function encode(value: string): string {
  return encodeURIComponent(value);
}

const RETRY_STATUS = new Set([429, 502, 503, 504]);

async function api(method: "GET" | "POST" | "PATCH" | "DELETE", path: string, body?: unknown, attempt = 0): Promise<unknown> {
  if (CONFIG_ERROR) throw new Error(CONFIG_ERROR);
  if (!TOKEN) {
    throw new Error("未配置 PAOPAO_HANDS_TOKEN。请在 MCP 客户端的环境变量里填入面板 Token（对应服务端 OAC_AUTH_TOKEN），然后重启客户端。");
  }

  let response: Response;
  const headers: Record<string, string> = {
    Authorization: "Bearer " + TOKEN,
    Accept: "application/json"
  };
  // 只有真的带请求体时才声明 JSON，避免 DELETE 空请求体被 Fastify 判为 400。
  if (body !== undefined) headers["Content-Type"] = "application/json";
  try {
    response = await fetch(SERVER_URL + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    if (method !== "POST" && attempt < 2) {
      await sleep(attempt === 0 ? 250 : 750);
      return api(method, path, body, attempt + 1);
    }
    throw new Error(
      "无法连接泡泡之手引擎（" + SERVER_URL + "）：" + reason + "。请确认引擎正在运行、地址正确、网络可达。"
    );
  }

  const raw = await response.text();
  let value: unknown = raw;
  try {
    value = JSON.parse(raw);
  } catch {
    value = raw;
  }

  if (!response.ok) {
    const detail =
      isJson(value) && typeof value.error === "string"
        ? value.error
        : isJson(value) && typeof value.message === "string"
          ? value.message
          : raw.slice(0, 300) || response.statusText;
    if (RETRY_STATUS.has(response.status) && method !== "POST" && attempt < 2) {
      await sleep(attempt === 0 ? 250 : 750);
      return api(method, path, body, attempt + 1);
    }
    throw new ApiError(response.status, "引擎返回 HTTP " + response.status + "：" + detail);
  }

  return value;
}

/* ------------------------------------------------------------------ */
/* 输出：同时给 AI 一段可读摘要和一份结构化数据，错误不抛协议异常。   */
/* ------------------------------------------------------------------ */

const ERROR_SCHEMA = z.object({
  code: z.enum([
    "CONFIG_ERROR",
    "UNAUTHORIZED",
    "NOT_FOUND",
    "AMBIGUOUS",
    "INVALID_INPUT",
    "ENGINE_UNAVAILABLE",
    "ENGINE_ERROR",
    "INTERNAL"
  ]),
  message: z.string(),
  retryable: z.boolean(),
  status: z.number().optional()
});

const OUTPUT = z.object({
  ok: z.boolean(),
  summary: z.string(),
  data: z.record(z.string(), z.unknown()).optional(),
  hint: z.string().optional(),
  error: ERROR_SCHEMA.optional()
});

type ResultOptions = {
  data?: Json;
  table?: string;
  hint?: string;
  body?: string;
};

function success(summary: string, options: ResultOptions = {}): CallToolResult {
  const output = {
    ok: true,
    summary,
    data: options.data || {},
    ...(options.hint ? { hint: options.hint } : {})
  };
  const text = [summary, options.body, options.table, options.hint ? "提示：" + options.hint : ""]
    .filter((part) => typeof part === "string" && part.trim().length > 0)
    .join("\n\n");
  return {
    content: [{ type: "text", text }],
    structuredContent: output as unknown as Record<string, unknown>
  };
}

function errorCode(error: unknown): { code: z.infer<typeof ERROR_SCHEMA>["code"]; retryable: boolean; status?: number } {
  if (error instanceof ApiError) {
    if (error.status === 401 || error.status === 403) return { code: "UNAUTHORIZED", retryable: false, status: error.status };
    if (error.status === 404) return { code: "NOT_FOUND", retryable: false, status: error.status };
    if (error.status === 429 || error.status >= 500) return { code: "ENGINE_UNAVAILABLE", retryable: true, status: error.status };
    return { code: "ENGINE_ERROR", retryable: false, status: error.status };
  }
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes("未配置 PAOPAO_HANDS_TOKEN") || message.includes("不是有效的地址")) {
    return { code: "CONFIG_ERROR", retryable: false };
  }
  if (message.includes("无法连接泡泡之手引擎")) return { code: "ENGINE_UNAVAILABLE", retryable: true };
  if (/没有找到|不存在|未找到/.test(message)) return { code: "NOT_FOUND", retryable: false };
  if (message.includes("匹配到多个")) return { code: "AMBIGUOUS", retryable: false };
  if (/请提供|需要提供|不能为空|无效|必须|不是合法/.test(message)) return { code: "INVALID_INPUT", retryable: false };
  return { code: "INTERNAL", retryable: false };
}

function failure(error: unknown, hint?: string): CallToolResult {
  const message = error instanceof Error ? error.message : String(error);
  const { code, retryable, status } = errorCode(error);
  const output = {
    ok: false,
    summary: message,
    data: {},
    ...(hint ? { hint } : {}),
    error: { code, message, retryable, ...(status !== undefined ? { status } : {}) }
  };
  return {
    content: [{ type: "text", text: hint ? message + "\n\n提示：" + hint : message }],
    structuredContent: output as unknown as Record<string, unknown>,
    isError: true
  };
}

async function wrapped(handler: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await handler();
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      return failure(
        new Error("引擎拒绝了请求：Token 无效或没有权限。"),
        "请核对 MCP 配置里的 PAOPAO_HANDS_TOKEN 是否与服务端 OAC_AUTH_TOKEN 一致。"
      );
    }
    return failure(error);
  }
}

/* ------------------------------------------------------------------ */
/* 格式化                                                              */
/* ------------------------------------------------------------------ */

function cell(value: unknown, max = 120): string {
  let text = stringValue(value).replace(/\r?\n/g, " ").replace(/\|/g, "／").trim();
  if (!text) text = "—";
  return text.length > max ? text.slice(0, max) + "…" : text;
}

function table(headers: string[], rows: unknown[][]): string {
  if (rows.length === 0) return "暂无记录。";
  const head = "| " + headers.join(" | ") + " |";
  const divider = "| " + headers.map(() => "---").join(" | ") + " |";
  return [head, divider, ...rows.map((row) => "| " + row.map((value) => cell(value)).join(" | ") + " |")].join("\n");
}

function when(value: unknown, timezone?: unknown): string {
  const raw = stringValue(value);
  if (!raw) return "—";
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw;
  try {
    return new Intl.DateTimeFormat("zh-CN", {
      timeZone: stringValue(timezone) || "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    }).format(date);
  } catch {
    return raw.replace("T", " ").slice(0, 16);
  }
}

function percent(value: unknown): string {
  const number = Number(value);
  if (!Number.isFinite(number)) return "—";
  const normalized = number > 0 && number <= 1 ? number * 100 : number;
  return Math.round(normalized) + "%";
}

function statusLabel(value: unknown): string {
  const status = stringValue(value);
  if (status === "success") return "成功";
  if (status === "already") return "已签到";
  if (status === "failed") return "失败";
  if (status === "running") return "运行中";
  if (status === "queued") return "排队中";
  if (status === "idle") return "未开始";
  return status || "—";
}

function tail(value: unknown, maxChars: number): string {
  const text = stringValue(value);
  if (text.length <= maxChars) return text;
  return "…（前面 " + (text.length - maxChars) + " 字已省略）\n" + text.slice(-maxChars);
}

function modeLabel(value: unknown): string {
  return stringValue(value) === "browser" ? "浏览器" : "HTTP";
}

/** 所有列表工具共用的分页结构，避免各工具自己定义 limit/offset 语义。 */
function paginate<T>(items: T[], limit: number, offset: number): {
  total: number;
  count: number;
  offset: number;
  hasMore: boolean;
  nextOffset: number | null;
  items: T[];
} {
  const total = items.length;
  const start = Math.min(offset, total);
  const page = items.slice(start, start + limit);
  const nextOffset = start + page.length < total ? start + page.length : null;
  return { total, count: page.length, offset: start, hasMore: nextOffset !== null, nextOffset, items: page };
}

/* ------------------------------------------------------------------ */
/* 名称 / ID 解析                                                      */
/* ------------------------------------------------------------------ */

function candidatesError(items: Json[], ref: string, label: string): Error {
  const list = items
    .map((item) => "「" + stringValue(item.name || item.id) + "」（" + stringValue(item.id) + "）")
    .join("、");
  return new Error("「" + ref + "」匹配到多个" + label + "：" + list + "。请改用完整名称或 ID。");
}

function resolveOne(items: Json[], ref: string, label: string): Json {
  const needle = ref.trim();
  if (!needle) throw new Error("请提供" + label + "名称或 ID。");

  const byId = items.find((item) => stringValue(item.id) === needle);
  if (byId) return byId;

  const lower = needle.toLowerCase();
  const exact = items.filter((item) => stringValue(item.name).toLowerCase() === lower);
  if (exact.length === 1) {
    const only = exact[0];
    if (only) return only;
  }
  if (exact.length > 1) throw candidatesError(exact, needle, label);

  const partial = items.filter((item) => stringValue(item.name).toLowerCase().includes(lower));
  if (partial.length === 1) {
    const only = partial[0];
    if (only) return only;
  }
  if (partial.length > 1) throw candidatesError(partial, needle, label);

  return failNotFound(items, needle, label);
}

function failNotFound(items: Json[], needle: string, label: string): never {
  const names = items
    .slice(0, 12)
    .map((item) => "「" + stringValue(item.name || item.id) + "」")
    .join("、");
  throw new Error(
    "没有找到" + label + "「" + needle + "」。" +
      (names ? "现有的" + label + "有：" + names + (items.length > 12 ? " 等。" : "。") : "当前列表为空。")
  );
}

async function fetchTasks(): Promise<Json[]> {
  return asArray(await api("GET", "/api/tasks"));
}

async function fetchScripts(): Promise<Json[]> {
  return asArray(await api("GET", "/api/scripts"));
}

async function fetchSecrets(): Promise<Json[]> {
  return asArray(await api("GET", "/api/secrets"));
}

function secretKeys(secret: Json): string[] {
  return stringArray(secret.keys);
}

async function resolveSecretForScript(script: Json, ref?: string): Promise<string | null> {
  const credentials = Array.isArray(script.credentials) ? script.credentials.filter(isJson) : [];
  const requiredKeys = credentials
    .filter((field) => field.required === true)
    .map((field) => stringValue(field.key))
    .filter(Boolean);

  if (ref) {
    const secret = resolveOne(await fetchSecrets(), ref, "登录信息");
    const keys = secretKeys(secret);
    const missing = requiredKeys.filter((key) => !keys.includes(key));
    if (missing.length > 0) {
      throw new Error(
        "登录信息「" + stringValue(secret.name) + "」缺少脚本需要的字段：" + missing.join("、") + "。请补全该登录信息后再试。"
      );
    }
    return stringValue(secret.id);
  }

  if (requiredKeys.length === 0) {
    // 登录信息字段全部可选时，也尽量自动关联：唯一一个包含全部字段的登录信息直接使用。
    const allKeys = credentials.map((field) => stringValue(field.key)).filter(Boolean);
    if (allKeys.length === 0) return null;
    const matches = (await fetchSecrets()).filter((secret) => {
      const keys = secretKeys(secret);
      return allKeys.every((key) => keys.includes(key));
    });
    return matches.length === 1 ? stringValue(matches[0]?.id) : null;
  }

  const matches = (await fetchSecrets()).filter((secret) => {
    const keys = secretKeys(secret);
    return requiredKeys.every((key) => keys.includes(key));
  });

  if (matches.length === 1) {
    const only = matches[0];
    if (only) return stringValue(only.id);
  }
  if (matches.length > 1) {
    throw new Error(
      "多个登录信息都包含该脚本需要的字段（" + requiredKeys.join("、") + "）：" +
        matches.map((secret) => "「" + stringValue(secret.name) + "」").join("、") +
        "。请用 secret 参数指定其中一个。"
    );
  }

  throw new Error(
    "这个脚本需要登录信息字段：" + requiredKeys.join("、") + "，但登录信息里没有匹配项。请先用 paopao_secret_save 保存登录信息。"
  );
}

function checkRequiredParams(script: Json, params: Json): void {
  const fields = Array.isArray(script.params) ? script.params.filter(isJson) : [];
  const missing = fields
    .filter((field) => field.required === true)
    .map((field) => stringValue(field.key))
    .filter((key) => key && (params[key] === undefined || params[key] === null || params[key] === ""));
  if (missing.length > 0) {
    throw new Error("缺少必填参数：" + missing.join("、") + "。请在 params 里提供后再试。");
  }
}

async function previewCron(cron: string, timezone?: string, count = 3): Promise<string[]> {
  try {
    const result = asJson(await api("POST", "/api/cron/preview", { cron, timezone, count }));
    return stringArray(result.times);
  } catch (error) {
    if (error instanceof ApiError && error.status === 400) {
      throw new Error(error.message + "。请检查 cron 是否为 5 段（分 时 日 月 周）。");
    }
    throw error;
  }
}

function taskItem(task: Json): Json {
  return {
    id: task.id,
    name: task.name,
    scriptId: task.scriptId,
    mode: task.mode,
    scheduleType: task.scheduleType === "once" ? "once" : "cron",
    runAt: task.runAt || null,
    cron: task.cron,
    timezone: task.timezone,
    enabled: task.enabled,
    status: task.status,
    nextRunAt: task.nextRunAt,
    lastRunAt: task.lastRunAt,
    lastMessage: task.lastMessage,
    secretId: task.secretId,
    targetValue: task.targetValue,
    targetKeyword: task.targetKeyword,
    params: task.params,
    timeoutMs: task.timeoutMs,
    retries: task.retries,
    retryDelayMs: task.retryDelayMs,
    notify: task.notify
  };
}

function runItem(run: Json): Json {
  return {
    id: run.id,
    taskId: run.taskId,
    taskName: run.taskName,
    status: run.status,
    message: run.message,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
    durationMs: run.durationMs,
    achievedValue: run.achievedValue,
    goalAchieved: run.goalAchieved
  };
}

async function waitForRun(runId: string, seconds: number): Promise<Json | null> {
  const deadline = Date.now() + seconds * 1000;
  let last: Json | null = null;
  while (true) {
    try {
      const run = asJson(await api("GET", "/api/runs/" + encode(runId)));
      last = run;
      const status = stringValue(run.status);
      if (status === "success" || status === "already" || status === "failed") return run;
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 404)) throw error;
    }
    if (Date.now() >= deadline) return last;
    await sleep(1000);
  }
}

/* ------------------------------------------------------------------ */
/* 脚本规范                                                            */
/* ------------------------------------------------------------------ */

const GUIDE = `泡泡之手脚本规范

脚本是一个 ESM 模块，必须 default export：{ descriptor, async run(ctx) }。
不要引入 npm 依赖，不要读写本地文件或 process.env；所有输入都从 ctx 获取。

descriptor 必填：
- id：稳定且唯一，建议小写加连字符
- name：给人看的中文名
- mode："http" 或 "browser"
- summary：一句话说明这个脚本做什么
- credentials：需要的登录信息字段，例如 [{ key: "COOKIE", label: "登录 Cookie", type: "password", required: true }]
- params：任务参数，例如 [{ key: "pageUrl", label: "页面地址", type: "text", required: false }]

ctx 能力：
- ctx.http.get(url, options?) / ctx.http.post(url, body?, options?)
- ctx.http.setCookieHeader(value)
- ctx.http.request(options) → { status, text, json, headers }
- ctx.browser()：仅 browser 模式可用，返回 Playwright page
- ctx.secrets：登录信息明文键值
- ctx.params：任务参数键值
- ctx.log(...args)：写入运行日志
- ctx.state.get(key) / ctx.state.set(key, value)：跨运行持久化（适合缓存 Cookie）
- ctx.signal：AbortSignal
- ctx.goal(value)：记录「实际达成值」。注意：它没有返回值（void）。

返回值必须是：
{ status: "success" | "already" | "failed", message: string, logs?: string }
- success：本次执行成功
- already：今天已经完成，不算失败
- failed：失败，message 必须说明发生了什么、下一步怎么修

正确写法（重点）：
ctx.goal("签到成功，获得 5 积分");
return { status: "success", message: "签到成功，获得 5 积分", logs: "..." };
不要写 return ctx.goal(...)，那样会返回 undefined，运行会被判为失败。

HTTP 模式最小示例：
export default {
  descriptor: {
    id: "example-http",
    name: "示例 HTTP 签到",
    mode: "http",
    summary: "带 Cookie 请求签到接口并识别成功标志",
    credentials: [{ key: "COOKIE", label: "登录 Cookie", type: "password", required: true }],
    params: []
  },
  async run(ctx) {
    ctx.http.setCookieHeader(ctx.secrets.COOKIE);
    const res = await ctx.http.post("https://example.com/api/checkin", {});
    const body = res.text ?? JSON.stringify(res.json ?? {});
    ctx.log(body);
    if (/success|成功/i.test(body)) {
      ctx.goal("签到成功");
      return { status: "success", message: "签到成功", logs: body };
    }
    if (/already|已签/i.test(body)) {
      return { status: "already", message: "今天已经签到过了", logs: body };
    }
    return { status: "failed", message: "未识别到成功标志，请检查 Cookie 是否过期", logs: body };
  }
};

浏览器模式要点：
- const page = await ctx.browser();
- await page.goto(url, { waitUntil: "domcontentloaded" });
- 用 page.locator(...) / page.fill / page.click / page.waitForSelector
- 需要调用页面接口时可用 await page.evaluate(async () => { ... fetch ... })
- Cookie 过期时用账号密码自动登录，把登录态写入 ctx.state，下次优先复用。

稳定性要求：
1. 成功标志要具体，不要只看 HTTP 200。
2. 登录失效、验证码、风控页要写进 failed 的 message。
3. 日志保留关键响应片段，不要打印整页 HTML。
4. 重试只放在明确可重试的 GET 上，不要重复提交签到。
5. 登录信息字段标 required: true，任务创建时会自动匹配登录信息。
`;

/* ------------------------------------------------------------------ */
/* 工具                                                                */
/* ------------------------------------------------------------------ */

const server = new McpServer(
  { name: "paopao-hands", version: "0.4.0" },
  {
    capabilities: {
      extensions: {
        "io.modelcontextprotocol/ui": { mimeTypes: [RESOURCE_MIME_TYPE] }
      }
    }
  }
);

registerAppResource(
  server,
  "paopao-hands-console",
  APP_RESOURCE_URI,
  {
    title: "泡泡之手控制台",
    description: "交互式仪表盘、图表、任务表单与运行记录",
    mimeType: RESOURCE_MIME_TYPE,
    _meta: {
      ui: {
        prefersBorder: true,
        availableDisplayModes: ["inline", "fullscreen"]
      }
    }
  },
  async () => {
    let html: string;
    try {
      html = readAppHtml();
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error("找不到控制台界面文件（" + APP_HTML_PATH + "）：" + reason + "。请先在 packages/mcp 运行 npm run build。");
    }
    return {
      contents: [
        {
          uri: APP_RESOURCE_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: html,
          _meta: {
            ui: {
              prefersBorder: true,
              availableDisplayModes: ["inline", "fullscreen"]
            }
          }
        }
      ]
    };
  }
);

registerAppTool(
  server,
  "paopao_system_status",
  {
    title: "引擎状态",
    _meta: { ui: { resourceUri: APP_RESOURCE_URI } },
    description: "查看泡泡之手引擎是否在线、任务总数、启用数、失败任务和下次运行时间。排查问题前先调用。",
    inputSchema: z.object({}),
    outputSchema: OUTPUT,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  },
  async () =>
    wrapped(async () => {
      const [healthRaw, tasksRaw] = await Promise.all([api("GET", "/api/health"), api("GET", "/api/tasks")]);
      const health = asJson(healthRaw);
      const tasks = asArray(tasksRaw);
      const enabled = tasks.filter((task) => task.enabled === true);
      const failed = tasks.filter(
        (task) =>
          task.enabled === true &&
          (task.status === "failed" || (typeof task.lastMessage === "string" && task.lastMessage.includes("失败")))
      );
      const next = enabled
        .map((task) => stringValue(task.nextRunAt))
        .filter(Boolean)
        .sort()[0];

      const summary =
        "引擎在线：" + tasks.length + " 个任务，其中 " + enabled.length + " 个已启用" +
        (failed.length ? "，" + failed.length + " 个最近失败" : "") +
        "。下次运行：" + (next ? when(next) : "暂无排期") + "。";

      return success(summary, {
        data: {
          serverUrl: SERVER_URL,
          health,
          tasksTotal: tasks.length,
          tasksEnabled: enabled.length,
          failedTasks: failed.slice(0, 8).map(taskItem),
          nextRunAt: next || null
        },
        table: failed.length
          ? table(
              ["失败任务", "最近结果", "下次", "任务 ID"],
              failed.slice(0, 8).map((task) => [task.name, task.lastMessage, when(task.nextRunAt, task.timezone), task.id])
            )
          : undefined,
        hint: failed.length ? "可对这些任务调用 paopao_task_run 立即重试，或调用 paopao_run_list 查看失败日志。" : undefined
      });
    })
);

registerAppTool(
  server,
  "paopao_task_list",
  {
    title: "列出任务",
    _meta: { ui: { resourceUri: APP_RESOURCE_URI } },
    description: "列出自动任务。可按名称搜索，或按启用状态筛选。返回任务 ID、定时、下次运行和最近结果。",
    inputSchema: z.object({
      query: z.string().optional().describe("按任务名称或脚本 ID 搜索"),
      status: z.enum(["all", "enabled", "disabled", "failed"]).optional().describe("筛选状态，默认 all"),
      limit: z.number().int().min(1).max(100).optional().describe("本页条数，默认 50"),
      offset: z.number().int().min(0).optional().describe("跳过条数，默认 0")
    }),
    outputSchema: OUTPUT,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  },
  async ({ query, status, limit, offset }) =>
    wrapped(async () => {
      const all = await fetchTasks();
      const keyword = (query || "").trim().toLowerCase();
      const matched = all.filter((task) => {
        if (status === "enabled" && task.enabled !== true) return false;
        if (status === "disabled" && task.enabled === true) return false;
        if (status === "failed" && task.status !== "failed") return false;
        if (!keyword) return true;
        return (
          stringValue(task.name).toLowerCase().includes(keyword) ||
          stringValue(task.scriptId).toLowerCase().includes(keyword)
        );
      });
      const page = paginate(matched, clampNumber(limit ?? 50, 1, 100, 50), offset ?? 0);

      return success(
        matched.length ? "共 " + matched.length + " 个任务，本页 " + page.count + " 个。" : "没有符合条件的任务。",
        {
          data: {
            total: page.total,
            count: page.count,
            offset: page.offset,
            hasMore: page.hasMore,
            nextOffset: page.nextOffset,
            items: page.items.map(taskItem)
          },
          table: table(
            ["任务", "状态", "定时", "下次运行", "最近结果", "任务 ID"],
            page.items.map((task) => [
              task.name,
              (task.enabled === true ? "启用" : "停用") + " / " + statusLabel(task.status),
              task.cron,
              when(task.nextRunAt, task.timezone),
              task.lastMessage,
              task.id
            ])
          )
        }
      );
    })
);

registerAppTool(
  server,
  "paopao_task_get",
  {
    title: "查看任务详情",
    _meta: { ui: { resourceUri: APP_RESOURCE_URI } },
    description: "查看单个任务的完整配置、最近结果和下次运行时间。任务可用名称或 ID 指定。",
    inputSchema: z.object({
      task: z.string().min(1).describe("任务名称或 ID")
    }),
    outputSchema: OUTPUT,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  },
  async ({ task: taskRef }) =>
    wrapped(async () => {
      const found = resolveOne(await fetchTasks(), taskRef, "任务");
      const task = asJson(await api("GET", "/api/tasks/" + encode(stringValue(found.id))));
      return success("任务「" + stringValue(task.name || found.name) + "」：" + statusLabel(task.status) + "。", {
        data: { task: taskItem(task) },
        table: table(
          ["字段", "值"],
          [
            ["名称", task.name],
            ["脚本", task.scriptId],
            ["状态", (task.enabled === true ? "启用" : "停用") + " / " + statusLabel(task.status)],
            ["定时", when(task.nextRunAt, task.timezone) === "—" ? task.cron : task.cron + "（下次 " + when(task.nextRunAt, task.timezone) + "）"],
            ["预期目标", task.targetValue],
            ["成功标志", task.targetKeyword],
            ["重试", String(task.retries ?? 0) + " 次 / 间隔 " + String(task.retryDelayMs ?? 60000) + " ms"],
            ["最近结果", task.lastMessage]
          ]
        )
      });
    })
);

server.registerTool(
  "paopao_script_list",
  {
    title: "列出脚本",
    description: "列出可用脚本。返回脚本 ID、运行模式、参数数量、需要哪些登录信息，供创建任务时选择。",
    inputSchema: z.object({
      query: z.string().optional().describe("按脚本名称或 ID 搜索"),
      mode: z.enum(["all", "http", "browser"]).optional().describe("按运行方式筛选，默认 all"),
      limit: z.number().int().min(1).max(100).optional().describe("本页条数，默认 50"),
      offset: z.number().int().min(0).optional().describe("跳过条数，默认 0")
    }),
    outputSchema: OUTPUT,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  },
  async ({ query, mode, limit, offset }) =>
    wrapped(async () => {
      const all = await fetchScripts();
      const keyword = (query || "").trim().toLowerCase();
      const matched = all.filter((script) => {
        if (mode && mode !== "all" && stringValue(script.mode) !== mode) return false;
        if (!keyword) return true;
        return (
          stringValue(script.name).toLowerCase().includes(keyword) ||
          stringValue(script.id).toLowerCase().includes(keyword)
        );
      });
      const page = paginate(matched, clampNumber(limit ?? 50, 1, 100, 50), offset ?? 0);
      const scripts = page.items;

      const rows = scripts.map((script) => {
        const params = Array.isArray(script.params) ? script.params : [];
        const credentials = Array.isArray(script.credentials) ? script.credentials : [];
        const credentialLabels = credentials
          .map((field) => (isJson(field) ? stringValue(field.label || field.key) : stringValue(field)))
          .filter(Boolean)
          .join("、");
        return [
          script.name,
          modeLabel(script.mode),
          params.length + " 个",
          credentials.length === 0 ? "不需要" : credentialLabels || credentials.length + " 个",
          script.builtin === true ? "内置" : "自定义",
          script.id
        ];
      });

      return success(
        matched.length ? "共 " + matched.length + " 个脚本，本页 " + scripts.length + " 个。" : "没有符合条件的脚本。",
        {
          data: {
            total: page.total,
            count: page.count,
            offset: page.offset,
            hasMore: page.hasMore,
            nextOffset: page.nextOffset,
            items: scripts.map((script) => ({
              id: script.id,
              name: script.name,
              mode: script.mode,
              summary: script.summary || script.description,
              builtin: script.builtin === true,
              params: script.params,
              credentials: script.credentials
            }))
          },
          table: table(["脚本", "运行方式", "参数", "需要的登录信息", "来源", "脚本 ID"], rows)
        }
      );
    })
);

server.registerTool(
  "paopao_script_get",
  {
    title: "查看脚本详情",
    description: "查看单个脚本的描述、参数、登录信息要求；可选返回源码，便于修改后重新保存。",
    inputSchema: z.object({
      script: z.string().min(1).describe("脚本名称或 ID"),
      includeCode: z.boolean().optional().describe("是否返回源码，默认 true"),
      codeChars: z.number().int().min(1000).max(30000).optional().describe("源码保留字符数，默认 8000")
    }),
    outputSchema: OUTPUT,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  },
  async ({ script, includeCode, codeChars }) =>
    wrapped(async () => {
      const found = resolveOne(await fetchScripts(), script, "脚本");
      const chars = clampNumber(codeChars ?? 8000, 1000, 30000, 8000);
      const code = includeCode === false ? "" : tail(found.code, chars);
      const params = Array.isArray(found.params) ? found.params : [];
      const credentials = Array.isArray(found.credentials) ? found.credentials : [];
      return success("脚本「" + stringValue(found.name) + "」，" + modeLabel(found.mode) + "，需要 " + credentials.length + " 项登录信息。", {
        data: {
          script: {
            id: found.id,
            name: found.name,
            mode: found.mode,
            summary: found.summary || found.description,
            builtin: found.builtin === true,
            params,
            credentials,
            ...(code ? { code } : {})
          }
        },
        body: code ? "源码：\n```js\n" + code + "\n```" : undefined,
        hint: found.builtin === true ? "内置脚本不能覆盖；如需修改，先复制成新脚本再保存。" : undefined
      });
    })
);

server.registerTool(
  "paopao_script_save",
  {
    title: "保存脚本",
    description:
      "新建或更新自定义脚本。代码会先做语法与默认导出校验；id 已存在时覆盖同名脚本。内置脚本不可覆盖。",
    inputSchema: z.object({
      name: z.string().min(1).describe("脚本名称"),
      code: z.string().min(1).describe("完整的 ESM 代码：export default { descriptor, async run(ctx) }"),
      id: z.string().optional().describe("脚本 ID；更新已有脚本时传入"),
      mode: z.enum(["http", "browser"]).optional().describe("运行方式；不传时以代码 descriptor.mode 为准"),
      summary: z.string().optional().describe("一句话说明"),
      description: z.string().optional().describe("详细说明"),
      replace: z.boolean().optional().describe("更新时保留原 ID 覆盖，默认 true")
    }),
    outputSchema: OUTPUT,
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false }
  },
  async ({ name, code, id, mode, summary, description, replace }) =>
    wrapped(async () => {
      if (replace === false && id) throw new Error("replace=false 不是合法用法；更新脚本请直接覆盖。");
      const body: Json = { name, code };
      if (id) body.id = id;
      if (mode) body.mode = mode;
      if (summary) body.summary = summary;
      if (description) body.description = description;
      const result = asJson(await api("POST", "/api/scripts", body));
      const descriptor = asJson(result.descriptor);
      return success("脚本「" + stringValue(descriptor.name || name) + "」已保存。", {
        data: {
          script: {
            id: descriptor.id,
            name: descriptor.name,
            mode: descriptor.mode,
            summary: descriptor.summary || descriptor.description,
            credentials: descriptor.credentials,
            params: descriptor.params
          }
        },
        hint: "调用 paopao_script_trial 可以先用参数试跑，再创建任务。"
      });
    })
);

server.registerTool(
  "paopao_script_delete",
  {
    title: "删除脚本",
    description: "删除一个自定义脚本。内置脚本不可删除；仍被任务引用时请先更换任务脚本。",
    inputSchema: z.object({
      script: z.string().min(1).describe("脚本名称或 ID")
    }),
    outputSchema: OUTPUT,
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false }
  },
  async ({ script }) =>
    wrapped(async () => {
      const found = resolveOne(await fetchScripts(), script, "脚本");
      if (found.builtin === true) throw new Error("内置脚本不可删除：" + stringValue(found.id));
      try {
        await api("DELETE", "/api/scripts/" + encode(stringValue(found.id)));
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 404)) throw error;
      }
      return success("脚本「" + stringValue(found.name) + "」已删除。", {
        data: { deleted: { id: found.id, name: found.name } }
      });
    })
);

server.registerTool(
  "paopao_secret_list",
  {
    title: "列出登录信息",
    description: "列出登录信息中的名称、字段和被哪些任务使用。永远不会返回密钥值。",
    inputSchema: z.object({
      query: z.string().optional().describe("按名称或字段搜索"),
      limit: z.number().int().min(1).max(100).optional().describe("本页条数，默认 50"),
      offset: z.number().int().min(0).optional().describe("跳过条数，默认 0")
    }),
    outputSchema: OUTPUT,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  },
  async ({ query, limit, offset }) =>
    wrapped(async () => {
      const [secrets, tasks] = await Promise.all([fetchSecrets(), fetchTasks()]);
      const keyword = (query || "").trim().toLowerCase();
      const matched = keyword
        ? secrets.filter(
            (secret) =>
              stringValue(secret.name).toLowerCase().includes(keyword) ||
              secretKeys(secret).some((key) => key.toLowerCase().includes(keyword))
          )
        : secrets;
      const page = paginate(matched, clampNumber(limit ?? 50, 1, 100, 50), offset ?? 0);
      const items = page.items;

      const rows = items.map((secret) => {
        const used = tasks.filter((task) => task.secretId === secret.id).map((task) => stringValue(task.name));
        return [
          secret.name,
          secretKeys(secret).join("、") || "—",
          used.length ? used.join("、") : "未被使用",
          secret.updatedAt,
          secret.id
        ];
      });

      return success(
        matched.length ? "共 " + matched.length + " 个登录信息（值已加密，不会显示）。" : "没有符合条件的登录信息。",
        {
          data: {
            total: page.total,
            count: page.count,
            offset: page.offset,
            hasMore: page.hasMore,
            nextOffset: page.nextOffset,
            items: items.map((secret) => ({
              id: secret.id,
              name: secret.name,
              keys: secretKeys(secret),
              usedBy: tasks.filter((task) => task.secretId === secret.id).map((task) => task.name)
            }))
          },
          table: table(["登录信息", "字段", "被哪些任务使用", "更新时间", "登录信息 ID"], rows),
          hint: "需要新增或更新时调用 paopao_secret_save；不要把密钥写进任务参数，也不要把明文写进日志。"
        }
      );
    })
);

server.registerTool(
  "paopao_secret_get",
  {
    title: "查看登录信息",
    description: "查看单个登录信息的名称、字段和引用任务。只返回字段名，不会返回任何密钥值。",
    inputSchema: z.object({
      secret: z.string().min(1).describe("登录信息名称或 ID")
    }),
    outputSchema: OUTPUT,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  },
  async ({ secret }) =>
    wrapped(async () => {
      const [secrets, tasks] = await Promise.all([fetchSecrets(), fetchTasks()]);
      const found = resolveOne(secrets, secret, "登录信息");
      const usedBy = tasks.filter((task) => task.secretId === found.id).map((task) => task.name);
      return success("登录信息「" + stringValue(found.name) + "」包含字段：" + (secretKeys(found).join("、") || "无") + "。", {
        data: {
          secret: {
            id: found.id,
            name: found.name,
            keys: secretKeys(found),
            usedBy,
            updatedAt: found.updatedAt
          }
        },
        hint: "密钥值不会返回。需要核对时在面板「登录信息 → 详情」查看。"
      });
    })
);

server.registerTool(
  "paopao_secret_delete",
  {
    title: "删除登录信息",
    description: "删除一个登录信息，不可恢复。仍有任务引用时请先把任务切换到其他登录信息或解除关联。",
    inputSchema: z.object({
      secret: z.string().min(1).describe("登录信息名称或 ID")
    }),
    outputSchema: OUTPUT,
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false }
  },
  async ({ secret }) =>
    wrapped(async () => {
      const [secrets, tasks] = await Promise.all([fetchSecrets(), fetchTasks()]);
      const found = resolveOne(secrets, secret, "登录信息");
      const usedBy = tasks.filter((task) => task.secretId === found.id).map((task) => stringValue(task.name));
      if (usedBy.length > 0) {
        throw new Error("登录信息仍被 " + usedBy.length + " 个任务使用：" + usedBy.join("、") + "。请先解除关联。");
      }
      try {
        await api("DELETE", "/api/secrets/" + encode(stringValue(found.id)));
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 404)) throw error;
      }
      return success("登录信息「" + stringValue(found.name) + "」已删除。", {
        data: { deleted: { id: found.id, name: found.name } }
      });
    })
);

registerAppTool(
  server,
  "paopao_run_list",
  {
    title: "查看运行记录",
    _meta: { ui: { resourceUri: APP_RESOURCE_URI } },
    description: "按任务和结果列出最近的运行。列表只给结果摘要；单次运行的完整日志请调用 paopao_run_get。",
    inputSchema: z.object({
      task: z.string().optional().describe("任务名称或 ID；不传则看所有任务"),
      status: z.enum(["all", "success", "already", "failed"]).optional().describe("按结果筛选，默认 all"),
      limit: z.number().int().min(1).max(100).optional().describe("本页条数，默认 20"),
      offset: z.number().int().min(0).optional().describe("跳过条数，默认 0")
    }),
    outputSchema: OUTPUT,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  },
  async ({ task, status, limit, offset }) =>
    wrapped(async () => {
      let taskId: string | null = null;
      let taskName = "";
      if (task) {
        const found = resolveOne(await fetchTasks(), task, "任务");
        taskId = stringValue(found.id);
        taskName = stringValue(found.name);
      }

      const count = clampNumber(limit ?? 20, 1, 100, 20);
      const filtered = status && status !== "all";
      // 状态筛选时先多取一些再过滤，避免最近 N 条里刚好没有目标状态而误报「没有记录」。
      const queryLimit = filtered ? 100 : count + (offset ?? 0);
      const query = "/api/runs?limit=" + queryLimit + (taskId ? "&taskId=" + encode(taskId) : "");
      let runs = asArray(await api("GET", query));
      if (filtered) runs = runs.filter((run) => run.status === status);
      const page = paginate(runs, count, offset ?? 0);

      const summary = taskName
        ? "任务「" + taskName + "」共 " + page.total + " 次运行，本页 " + page.count + " 次。"
        : "共 " + page.total + " 次运行，本页 " + page.count + " 次。";

      return success(summary, {
        data: {
          total: page.total,
          count: page.count,
          offset: page.offset,
          hasMore: page.hasMore,
          nextOffset: page.nextOffset,
          items: page.items.map(runItem)
        },
        table: table(
          ["任务", "结果", "结果说明", "开始时间", "耗时", "运行 ID"],
          page.items.map((run) => [
            run.taskName,
            statusLabel(run.status),
            run.achievedValue || run.message,
            when(run.startedAt),
            run.durationMs + " ms",
            run.id
          ])
        ),
        hint: page.items.length ? "把 runId 传给 paopao_run_get 可以查看某次运行的完整结果和日志末尾。" : undefined
      });
    })
);

registerAppTool(
  server,
  "paopao_run_get",
  {
    title: "查看单次运行",
    _meta: { ui: { resourceUri: APP_RESOURCE_URI } },
    description: "查看一次运行的完整结果、证据和日志末尾。日志过长时只保留最后 N 个字符。",
    inputSchema: z.object({
      runId: z.string().min(1).describe("运行 ID"),
      logChars: z.number().int().min(500).max(30000).optional().describe("日志保留末尾字符数，默认 4000")
    }),
    outputSchema: OUTPUT,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  },
  async ({ runId, logChars }) =>
    wrapped(async () => {
      const chars = clampNumber(logChars ?? 4000, 500, 30000, 4000);
      const run = asJson(await api("GET", "/api/runs/" + encode(runId)));
      const logs = tail(run.logs, chars);
      return success("运行 " + statusLabel(run.status) + "：" + (stringValue(run.message) || "没有结果说明"), {
        data: { run: runItem(run), logs },
        table: table(
          ["任务", "结果", "开始", "耗时", "实际结果"],
          [[run.taskName, statusLabel(run.status), when(run.startedAt), run.durationMs + " ms", run.achievedValue || run.message]]
        ),
        body: logs ? "日志（末尾 " + chars + " 字）：\n```\n" + logs + "\n```" : undefined,
        hint:
          run.status === "failed"
            ? "失败时优先检查登录信息是否过期；Cookie 失效的站点可在 paopao_secret_save 更新后重跑。"
            : undefined
      });
    })
);

registerAppTool(
  server,
  "paopao_stats_get",
  {
    title: "运行统计",
    _meta: { ui: { resourceUri: APP_RESOURCE_URI } },
    description: "查看最近 N 天的完成率、成功/已签到/失败数量和每个脚本的表现。完成率 =（成功 + 已签到）/ 总运行。",
    inputSchema: z.object({
      days: z.number().int().min(1).max(365).optional().describe("统计天数，默认 7")
    }),
    outputSchema: OUTPUT,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  },
  async ({ days }) =>
    wrapped(async () => {
      const span = clampNumber(days ?? 7, 1, 365, 7);
      const stats = asJson(await api("GET", "/api/stats?days=" + span));
      const byScript = Array.isArray(stats.byScript) ? stats.byScript.filter(isJson) : [];
      const daily = Array.isArray(stats.daily)
        ? stats.daily.filter(isJson).map((day) => ({
            date: stringValue(day.date),
            total: Number(day.total) || 0,
            success: Number(day.success) || 0,
            failed: Number(day.failed) || 0,
            already: Number(day.already) || 0
          }))
        : [];
      const total = Number(stats.totalRuns) || 0;
      const successCount = Number(stats.successRuns) || 0;
      const already = Number(stats.alreadyRuns) || 0;
      const failed = Number(stats.failedRuns) || 0;

      const summary =
        "最近 " + span + " 天共运行 " + total + " 次，完成率 " + percent(stats.completionRate) +
        "（成功 " + successCount + "、已签到 " + already + "、失败 " + failed + "）。今天运行 " +
        (Number(stats.todayRuns) || 0) + " 次。";

      return success(summary, {
        data: {
          days: span,
          totalRuns: total,
          successRuns: successCount,
          alreadyRuns: already,
          failedRuns: failed,
          completionRate: stats.completionRate,
          todayRuns: stats.todayRuns,
          todaySuccess: stats.todaySuccess,
          todayAlready: stats.todayAlready,
          byScript,
          daily,
          retentionDays: stats.retentionDays,
          oldestRunAt: stats.oldestRunAt ?? null
        },
        table: table(
          ["脚本", "运行", "成功", "已签到", "失败", "完成率"],
          byScript.map((item) => [
            item.scriptName,
            item.total,
            item.success,
            item.already,
            item.failed,
            percent(item.completionRate)
          ])
        )
      });
    })
);

registerAppTool(
  server,
  "paopao_cron_preview",
  {
    title: "预览定时",
    _meta: { ui: { resourceUri: APP_RESOURCE_URI } },
    description: "预览 cron 表达式未来几次运行时间。创建或修改任务前先用它校验，避免写错定时。",
    inputSchema: z.object({
      cron: z.string().min(1).describe("5 段 cron：分 时 日 月 周，例如 0 9 * * *"),
      timezone: z.string().optional().describe("IANA 时区，例如 Asia/Shanghai"),
      count: z.number().int().min(1).max(10).optional().describe("预览次数，默认 5")
    }),
    outputSchema: OUTPUT,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  },
  async ({ cron, timezone, count }) =>
    wrapped(async () => {
      const times = await previewCron(cron, timezone, clampNumber(count ?? 5, 1, 10, 5));
      return success("cron 有效，接下来 " + times.length + " 次运行时间如下。", {
        data: { cron, timezone: timezone || null, times },
        table: table(["第几次", "运行时间"], times.map((time, index) => [index + 1, when(time, timezone)]))
      });
    })
);

registerAppTool(
  server,
  "paopao_task_create",
  {
    title: "创建任务",
    _meta: { ui: { resourceUri: APP_RESOURCE_URI } },
    description:
      "创建自动任务。先选脚本（ID 或名称），运行模式会从脚本自动取。周期任务填写 cron；一次性任务填写 scheduleType=once 和 runAt。会校验必填参数和登录信息，并自动匹配唯一登录信息。",
    inputSchema: z.object({
      name: z.string().min(1).describe("任务名称"),
      script: z.string().min(1).describe("脚本 ID 或名称，可用 paopao_script_list 查看"),
      cron: z.string().optional().describe("周期任务的 5 段 cron，例如 0 9 * * *；scheduleType=once 时不需要"),
      scheduleType: z.enum(["cron", "once"]).optional().describe("cron 周期任务或 once 一次性任务，默认 cron"),
      runAt: z.string().optional().describe("一次性任务的执行时间，ISO 字符串，例如 2026-12-12T01:00:00.000Z"),
      timezone: z.string().optional().describe("IANA 时区，默认 Asia/Shanghai"),
      secret: z.string().optional().describe("登录信息名称或 ID；不传时会自动匹配唯一登录信息"),
      params: z
        .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
        .optional()
        .describe("脚本参数键值"),
      targetValue: z.string().optional().describe("期望目标，例如 获得 5 积分"),
      targetKeyword: z.string().optional().describe("成功证据关键词，例如 余额"),
      timeoutMs: z.number().int().min(5000).max(600000).optional().describe("单次运行超时毫秒，默认 60000"),
      retries: z.number().int().min(0).max(10).optional().describe("失败重试次数，默认 0"),
      retryDelayMs: z.number().int().min(0).max(3600000).optional().describe("重试间隔毫秒，默认 60000"),
      notify: z.enum(["always", "failure"]).optional().describe("通知策略：总是通知或仅失败时通知"),
      enabled: z.boolean().optional().describe("创建后是否启用，默认 true")
    }),
    outputSchema: OUTPUT,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
  },
  async ({ name, script, cron, scheduleType, runAt, timezone, secret, params, targetValue, targetKeyword, timeoutMs, retries, retryDelayMs, notify, enabled }) =>
    wrapped(async () => {
      const scriptRecord = resolveOne(await fetchScripts(), script, "脚本");
      const scriptId = stringValue(scriptRecord.id);
      const mode = stringValue(scriptRecord.mode) === "browser" ? "browser" : "http";
      const values = params || {};
      const once = scheduleType === "once";
      if (once && !runAt) throw new Error("一次性任务需要提供 runAt（ISO 时间）。");
      if (!once && !cron) throw new Error("周期任务需要提供 cron 表达式。");

      checkRequiredParams(scriptRecord, values);
      const secretId = await resolveSecretForScript(scriptRecord, secret);
      const times = once ? [runAt!] : await previewCron(cron!, timezone, 3);

      const body: Json = {
        name,
        scriptId,
        mode,
        scheduleType: once ? "once" : "cron",
        runAt: once ? runAt : null,
        cron: once ? "" : cron!,
        enabled: enabled !== false,
        params: values
      };
      if (timezone) body.timezone = timezone;
      if (secretId) body.secretId = secretId;
      if (targetValue) body.targetValue = targetValue;
      if (targetKeyword) body.targetKeyword = targetKeyword;
      if (timeoutMs !== undefined) body.timeoutMs = clampNumber(timeoutMs, 5000, 600000, 60000);
      if (retries !== undefined) body.retries = clampNumber(retries, 0, 10, 0);
      if (retryDelayMs !== undefined) body.retryDelayMs = clampNumber(retryDelayMs, 0, 3600000, 60000);
      if (notify !== undefined) body.notify = notify;

      const task = asJson(await api("POST", "/api/tasks", body));
      return success(
        "任务「" + name + "」已创建，" + (body.enabled ? "已启用" : "暂未启用") + "，接下来运行：" +
          times.map((time) => when(time, timezone)).join("、") + "。",
        {
          data: { task: taskItem(task), nextRuns: times },
          hint: "需要立即验证时调用 paopao_task_run，并传 waitSeconds: 30 等待结果。"
        }
      );
    })
);

registerAppTool(
  server,
  "paopao_task_update",
  {
    title: "修改任务",
    _meta: { ui: { resourceUri: APP_RESOURCE_URI } },
    description:
      "修改已有任务的名称、脚本、定时、登录信息、参数或目标值。只需传要改的字段；参数会与现有参数合并。改 cron 会先校验。",
    inputSchema: z.object({
      task: z.string().min(1).describe("任务名称或 ID"),
      name: z.string().min(1).optional().describe("新任务名称"),
      script: z.string().optional().describe("新脚本 ID 或名称；一般不需要改"),
      cron: z.string().optional().describe("新 cron 表达式"),
      scheduleType: z.enum(["cron", "once"]).optional().describe("改为周期任务或一次性任务"),
      runAt: z.string().optional().describe("一次性任务的执行时间，ISO 字符串"),
      timezone: z.string().optional().describe("新时区"),
      secret: z.string().optional().describe("登录信息名称或 ID；传空字符串表示解除关联"),
      params: z
        .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
        .optional()
        .describe("要更新的参数，会与现有参数合并"),
      targetValue: z.string().optional().describe("新的期望目标"),
      targetKeyword: z.string().optional().describe("新的证据关键词"),
      timeoutMs: z.number().int().min(5000).max(600000).optional().describe("单次运行超时毫秒"),
      retries: z.number().int().min(0).max(10).optional().describe("失败重试次数"),
      retryDelayMs: z.number().int().min(0).max(3600000).optional().describe("重试间隔毫秒"),
      notify: z.enum(["always", "failure"]).optional().describe("通知策略"),
      enabled: z.boolean().optional().describe("启用或停用")
    }),
    outputSchema: OUTPUT,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  },
  async ({ task: taskRef, name, script, cron, scheduleType, runAt, timezone, secret, params, targetValue, targetKeyword, timeoutMs, retries, retryDelayMs, notify, enabled }) =>
    wrapped(async () => {
      const existing = resolveOne(await fetchTasks(), taskRef, "任务");
      const taskId = stringValue(existing.id);
      const body: Json = {};

      if (name !== undefined) body.name = name;
      if (timezone !== undefined) body.timezone = timezone;
      if (enabled !== undefined) body.enabled = enabled;
      if (targetValue !== undefined) body.targetValue = targetValue;
      if (targetKeyword !== undefined) body.targetKeyword = targetKeyword;
      if (timeoutMs !== undefined) body.timeoutMs = clampNumber(timeoutMs, 5000, 600000, 60000);
      if (retries !== undefined) body.retries = clampNumber(retries, 0, 10, 0);
      if (retryDelayMs !== undefined) body.retryDelayMs = clampNumber(retryDelayMs, 0, 3600000, 60000);
      if (notify !== undefined) body.notify = notify;

      let scriptRecord: Json | null = null;
      if (script !== undefined) {
        scriptRecord = resolveOne(await fetchScripts(), script, "脚本");
        body.scriptId = stringValue(scriptRecord.id);
        body.mode = stringValue(scriptRecord.mode) === "browser" ? "browser" : "http";
      }

      if (scheduleType !== undefined) body.scheduleType = scheduleType;
      if (runAt !== undefined) body.runAt = runAt || null;
      if (cron !== undefined) {
        if (cron.trim() !== "") await previewCron(cron, timezone || stringValue(existing.timezone), 3);
        body.cron = cron;
      }

      if (secret !== undefined) {
        if (secret === "") {
          body.secretId = null;
        } else {
          const scriptForSecret = scriptRecord || (await fetchScripts()).find((item) => item.id === existing.scriptId) || {};
          body.secretId = await resolveSecretForScript(scriptForSecret, secret);
        }
      } else if (scriptRecord) {
        const secretId = await resolveSecretForScript(scriptRecord, undefined);
        if (secretId) body.secretId = secretId;
      }

      if (params !== undefined || scriptRecord) {
        const current = isJson(existing.params) ? existing.params : {};
        body.params = scriptRecord ? params || {} : { ...current, ...(params || {}) };
      }

      if (Object.keys(body).length === 0) {
        return success("没有需要修改的字段，任务保持原样。", { data: { task: taskItem(existing) } });
      }

      const updated = asJson(await api("PATCH", "/api/tasks/" + encode(taskId), body));
      return success("任务「" + stringValue(updated.name || existing.name) + "」已更新。", {
        data: { task: taskItem(updated) }
      });
    })
);

registerAppTool(
  server,
  "paopao_task_set_enabled",
  {
    title: "启用或停用任务",
    _meta: { ui: { resourceUri: APP_RESOURCE_URI } },
    description: "明确设置任务为启用或停用。与旧版盲目切换不同，重复调用不会把状态反转。",
    inputSchema: z.object({
      task: z.string().min(1).describe("任务名称或 ID"),
      enabled: z.boolean().describe("true 启用，false 停用")
    }),
    outputSchema: OUTPUT,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  },
  async ({ task: taskRef, enabled }) =>
    wrapped(async () => {
      const task = resolveOne(await fetchTasks(), taskRef, "任务");
      const taskId = stringValue(task.id);
      const name = stringValue(task.name);
      if (task.enabled === enabled) {
        return success("任务「" + name + "」已经是" + (enabled ? "启用" : "停用") + "状态，无需修改。", {
          data: { task: taskItem(task) }
        });
      }
      await api("POST", "/api/tasks/" + encode(taskId) + "/toggle");
      const updated = resolveOne(await fetchTasks(), taskId, "任务");
      return success("任务「" + name + "」已" + (enabled ? "启用" : "停用") + "。", {
        data: { task: taskItem(updated) }
      });
    })
);

registerAppTool(
  server,
  "paopao_task_run",
  {
    title: "立即运行任务",
    _meta: { ui: { resourceUri: APP_RESOURCE_URI } },
    description:
      "立即触发一次任务。默认只返回运行 ID；传 waitSeconds 会等待结果（最多 120 秒）。失败时返回日志末尾，便于直接诊断。",
    inputSchema: z.object({
      task: z.string().min(1).describe("任务名称或 ID"),
      waitSeconds: z.number().int().min(0).max(120).optional().describe("等待结果的秒数，0 表示只入队，默认 0"),
      logChars: z.number().int().min(500).max(12000).optional().describe("失败时日志末尾字符数，默认 4000")
    }),
    outputSchema: OUTPUT,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true }
  },
  async ({ task: taskRef, waitSeconds, logChars }) =>
    wrapped(async () => {
      const task = resolveOne(await fetchTasks(), taskRef, "任务");
      const taskId = stringValue(task.id);
      const queued = asJson(await api("POST", "/api/tasks/" + encode(taskId) + "/run"));
      const runId = stringValue(queued.runId);
      const seconds = clampNumber(waitSeconds ?? 0, 0, 120, 0);
      const chars = clampNumber(logChars ?? 4000, 500, 12000, 4000);

      if (!runId || seconds === 0) {
        return success("任务「" + stringValue(task.name) + "」已开始运行。", {
          data: { queued, task: taskItem(task) },
          hint: "用 paopao_run_get 传 runId 查看结果；下次可传 waitSeconds: 30 直接等待结果。"
        });
      }

      const run = await waitForRun(runId, seconds);
      if (!run) {
        return success("任务「" + stringValue(task.name) + "」已开始运行，等待 " + seconds + " 秒后仍在排队或执行。", {
          data: { runId, queued },
          hint: "稍后用 paopao_run_get 传 runId 查看结果。"
        });
      }

      const finalStatus = stringValue(run.status);
      const done = finalStatus === "success" || finalStatus === "already" || finalStatus === "failed";
      const logs = tail(run.logs, chars);
      return success(
        done
          ? "任务「" + stringValue(task.name) + "」运行" + statusLabel(finalStatus) + "：" + stringValue(run.message)
          : "任务「" + stringValue(task.name) + "」仍在运行，已等待 " + seconds + " 秒。",
        {
          data: { run: runItem(run), logs },
          body: logs ? "日志（末尾 " + chars + " 字）：\n```\n" + logs + "\n```" : undefined,
          hint: finalStatus === "failed" ? "检查登录信息是否过期、参数是否正确；修复后重新运行。" : undefined
        }
      );
    })
);

registerAppTool(
  server,
  "paopao_task_delete",
  {
    title: "删除任务",
    _meta: { ui: { resourceUri: APP_RESOURCE_URI } },
    description: "删除一个任务，不可恢复。会先解析名称或 ID，并返回被删除任务的信息。",
    inputSchema: z.object({
      task: z.string().min(1).describe("任务名称或 ID")
    }),
    outputSchema: OUTPUT,
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false }
  },
  async ({ task: taskRef }) =>
    wrapped(async () => {
      const task = resolveOne(await fetchTasks(), taskRef, "任务");
      try {
        await api("DELETE", "/api/tasks/" + encode(stringValue(task.id)));
      } catch (error) {
        // 删除请求若在响应前断开，重试可能得到 404；此时任务其实已经删掉了，按成功处理。
        if (!(error instanceof ApiError && error.status === 404)) throw error;
      }
      return success("任务「" + stringValue(task.name) + "」已删除。", {
        data: { deleted: taskItem(task) }
      });
    })
);

server.registerTool(
  "paopao_secret_save",
  {
    title: "保存登录信息",
    description:
      "新建或更新登录信息。更新时默认与现有字段合并，避免漏传字段导致其他值被清空；值会加密保存，返回值只给字段名。",
    inputSchema: z.object({
      name: z.string().optional().describe("登录信息名称；新建时必填，更新时可省略"),
      values: z.record(z.string(), z.string()).describe("字段名到值的映射，例如 { USERNAME, PASSWORD }"),
      secret: z.string().optional().describe("要更新的登录信息名称或 ID；不传则新建"),
      replace: z.boolean().optional().describe("true 时用 values 完全替换现有字段，默认合并")
    }),
    outputSchema: OUTPUT,
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false }
  },
  async ({ name, values, secret, replace }) =>
    wrapped(async () => {
      if (!values || Object.keys(values).length === 0) {
        throw new Error("values 不能为空。请提供至少一个字段名和值。");
      }

      if (secret) {
        const existing = resolveOne(await fetchSecrets(), secret, "登录信息");
        const secretId = stringValue(existing.id);
        const current = asJson(await api("GET", "/api/secrets/" + encode(secretId) + "/values"));
        const merged = replace === true ? values : { ...asJson(current.values), ...values };
        const updated = asJson(
          await api("PATCH", "/api/secrets/" + encode(secretId), {
            name: name || stringValue(existing.name),
            values: merged
          })
        );
        return success("登录信息「" + stringValue(updated.name || existing.name) + "」已更新，字段：" + stringArray(updated.keys).join("、") + "。", {
          data: { id: updated.id, name: updated.name, keys: updated.keys },
          hint: "登录信息值不会返回。需要核对时在面板「登录信息 → 详情」中查看。"
        });
      }

      if (!name) throw new Error("新建登录信息时必须提供 name。");
      const created = asJson(await api("POST", "/api/secrets", { name, values }));
      return success("登录信息「" + name + "」已创建，字段：" + stringArray(created.keys).join("、") + "。", {
        data: { id: created.id, name: created.name, keys: created.keys },
        hint: "把登录信息名称或 ID 传给 paopao_task_create 的 secret 参数即可使用。"
      });
    })
);

server.registerTool(
  "paopao_script_trial",
  {
    title: "试运行脚本",
    description:
      "不创建任务，直接用参数和登录信息试跑一次脚本。用于验证新脚本或登录态。返回结果和日志末尾；最长可能等待 timeoutMs。",
    inputSchema: z.object({
      script: z.string().min(1).describe("脚本 ID 或名称"),
      params: z
        .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
        .optional()
        .describe("脚本参数键值"),
      secret: z.string().optional().describe("登录信息名称或 ID；不传时自动匹配唯一登录信息"),
      targetValue: z.string().optional().describe("期望目标"),
      targetKeyword: z.string().optional().describe("证据关键词"),
      timeoutMs: z.number().int().min(5000).max(600000).optional().describe("试运行超时，默认 60000"),
      logChars: z.number().int().min(500).max(12000).optional().describe("日志末尾字符数，默认 4000")
    }),
    outputSchema: OUTPUT,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true }
  },
  async ({ script, params, secret, targetValue, targetKeyword, timeoutMs, logChars }) =>
    wrapped(async () => {
      const scriptRecord = resolveOne(await fetchScripts(), script, "脚本");
      const values = params || {};
      checkRequiredParams(scriptRecord, values);
      const secretId = await resolveSecretForScript(scriptRecord, secret);
      const chars = clampNumber(logChars ?? 4000, 500, 12000, 4000);

      const body: Json = {
        params: values,
        timeoutMs: clampNumber(timeoutMs ?? 60000, 5000, 600000, 60000)
      };
      if (secretId) body.secretId = secretId;
      if (targetValue) body.targetValue = targetValue;
      if (targetKeyword) body.targetKeyword = targetKeyword;

      const result = asJson(
        await api("POST", "/api/scripts/" + encode(stringValue(scriptRecord.id)) + "/trial", body)
      );
      const logs = tail(result.logs, chars);
      return success(
        "脚本「" + stringValue(scriptRecord.name) + "」试运行" + statusLabel(result.status) + "：" +
          (stringValue(result.message) || "没有结果说明"),
        {
          data: {
            status: result.status,
            message: result.message,
            achievedValue: result.achievedValue,
            goalAchieved: result.goalAchieved,
            logs
          },
          table: table(
            ["脚本", "结果", "实际拿到", "是否达成"],
            [[scriptRecord.name, statusLabel(result.status), result.achievedValue || result.message, result.goalAchieved === true ? "是" : "否"]]
          ),
          body: logs ? "日志（末尾 " + chars + " 字）：\n```\n" + logs + "\n```" : undefined,
          hint: result.status === "failed" ? "根据日志修复脚本或登录信息，再试一次。" : undefined
        }
      );
    })
);

server.registerTool(
  "paopao_script_guide",
  {
    title: "脚本规范",
    description: "获取编写泡泡之手脚本的完整规范与最小示例。重点说明 ctx.goal 是 void，以及 HTTP/浏览器模式、登录信息和成功判定。",
    inputSchema: z.object({}),
    outputSchema: OUTPUT,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  },
  async () =>
    wrapped(async () =>
      success("脚本规范如下。按它生成的脚本可以直接粘贴到面板「脚本库 → 手写脚本」。", {
        data: { guide: GUIDE },
        body: GUIDE
      })
    )
);

await server.connect(new StdioServerTransport());
