import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import * as z from "zod/v4";

const SERVER_URL = (process.env.PAOPAO_HANDS_SERVER_URL || "http://localhost:8787").replace(/\/+$/, "");
const TOKEN = process.env.PAOPAO_HANDS_TOKEN || "";
const TIMEOUT_MS = Number(process.env.PAOPAO_HANDS_TIMEOUT_MS || 20000);

if (!TOKEN) {
  console.error("请在环境变量 PAOPAO_HANDS_TOKEN 中配置面板 Token。");
  process.exit(1);
}

type Json = Record<string, unknown>;

async function api(method: string, path: string, body?: unknown): Promise<unknown> {
  const response = await fetch(SERVER_URL + path, {
    method,
    headers: {
      Authorization: "Bearer " + TOKEN,
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await response.text();
  let value: unknown = text;
  try {
    value = JSON.parse(text);
  } catch {
    value = text;
  }
  if (!response.ok) {
    const detail = typeof value === "string" ? value.slice(0, 600) : JSON.stringify(value).slice(0, 600);
    throw new Error("HTTP " + response.status + ": " + detail);
  }
  return value;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value, null, 2);
}

function out(value: unknown) {
  return { content: [{ type: "text" as const, text: text(value) }] };
}

function asArray(value: unknown): Json[] {
  if (Array.isArray(value)) return value as Json[];
  if (value && typeof value === "object") {
    const record = value as Json;
    for (const key of ["tasks", "runs", "scripts", "secrets", "items"]) {
      if (Array.isArray(record[key])) return record[key] as Json[];
    }
  }
  return [];
}

function pick(record: Json, keys: string[]): string {
  for (const key of keys) {
    const value = record[key];
    if (value !== undefined && value !== null && value !== "") return String(value);
  }
  return "—";
}

function rowsTable(records: Json[], columns: Array<[string, string[]]>): string {
  if (records.length === 0) return "暂无记录。";
  return records
    .map((record) => columns.map(([label, keys]) => label + "：" + pick(record, keys)).join(" ｜ "))
    .join("\n");
}

function encode(value: string): string {
  return encodeURIComponent(value);
}

const GUIDE = `泡泡之手脚本规范（写好后粘贴到面板「脚本库 → 新建脚本」即可运行）

脚本是 ESM 模块，必须 default export 一个对象：{ descriptor, async run(ctx) }。
不要引入外部依赖，不要读写文件或环境变量；所有外部输入通过 ctx 获取。

descriptor 必填：id / name / mode(http|browser) / summary / credentials / params。
credentials 字段：{ key, label, type: "password" | "text", required? }。
params 字段：{ key, label, type: "text" | "number" | "boolean" | "select", required?, options?, placeholder? }。

ScriptContext：
- ctx.http.setCookieHeader(value)
- ctx.http.request(options) 返回 { status, text, json, headers }
- ctx.http.get(url, options?) / ctx.http.post(url, body?, options?)
- ctx.browser()：mode 为 browser 时使用，返回 Playwright page
- ctx.secrets：凭证明文键值
- ctx.params：任务参数键值
- ctx.log(...args)：运行日志
- ctx.state：await get/set，跨运行持久化
- ctx.signal：AbortSignal
- ctx.goal(value)：返回成功结果并写入实际达成值

返回值：{ status, message, logs }
status 只能是 success / already / failed。
success 用 ctx.goal("人话结果")，例如 ctx.goal("获得 $5 额度")；
already 表示今天已完成，不算失败；failed 要写清发生了什么与怎么修。

最小示例：
export default {
  descriptor: {
    id: "example-http",
    name: "示例 HTTP 签到",
    mode: "http",
    summary: "带 Cookie 请求签到接口并识别成功标志",
    credentials: [{ key: "COOKIE", label: "Cookie", type: "password", required: true }],
    params: [],
  },
  async run(ctx) {
    ctx.http.setCookieHeader(ctx.secrets.COOKIE);
    const res = await ctx.http.post("https://example.com/api/checkin", {});
    const body = res.text ?? JSON.stringify(res.json ?? {});
    ctx.log(body);
    if (/success|成功/i.test(body)) return ctx.goal("签到成功");
    if (/already|已签/i.test(body)) return { status: "already", message: "今天已签到", logs: body };
    return { status: "failed", message: "未识别成功标志，请检查 Cookie 是否过期", logs: body };
  },
};
`;

const server = new McpServer({ name: "paopao-hands", version: "0.1.0" });

server.registerTool(
  "paopao_status",
  {
    description: "查看泡泡之手引擎健康状态、启用任务数与下次运行时间。",
    inputSchema: z.object({}),
  },
  async () => {
    const health = await api("GET", "/api/health");
    const tasks = asArray(await api("GET", "/api/tasks"));
    const enabled = tasks.filter((task) => task.enabled === true).length;
    const next = tasks
      .map((task) => task.nextRunAt)
      .filter((value): value is string => typeof value === "string")
      .sort()[0];
    return out({
      服务地址: SERVER_URL,
      健康状态: health,
      任务总数: tasks.length,
      启用任务数: enabled,
      下次运行: next || "—",
    });
  }
);

server.registerTool(
  "paopao_list_tasks",
  {
    description: "列出所有自动任务，含状态、定时、下次运行与最近结果。",
    inputSchema: z.object({}),
  },
  async () => {
    const tasks = asArray(await api("GET", "/api/tasks"));
    return out(
      rowsTable(tasks, [
        ["任务", ["name", "id"]],
        ["状态", ["status"]],
        ["定时", ["cron"]],
        ["下次", ["nextRunAt"]],
        ["最近结果", ["lastMessage", "achievedValue"]],
        ["ID", ["id"]],
      ])
    );
  }
);

server.registerTool(
  "paopao_list_scripts",
  {
    description: "列出引擎中的内置脚本与自定义脚本。",
    inputSchema: z.object({}),
  },
  async () => {
    const scripts = asArray(await api("GET", "/api/scripts"));
    return out(
      rowsTable(scripts, [
        ["脚本", ["name", "id"]],
        ["ID", ["id"]],
        ["模式", ["mode"]],
        ["说明", ["summary", "description"]],
        ["来源", ["builtin"]],
      ])
    );
  }
);

server.registerTool(
  "paopao_create_task",
  {
    description: "创建一个自动任务。cron 使用 5 段表达式（分 时 日 月 周）。",
    inputSchema: z.object({
      name: z.string().min(1).describe("任务名称"),
      scriptId: z.string().min(1).describe("脚本 ID，可用 paopao_list_scripts 查看"),
      cron: z.string().min(1).describe("cron 表达式，例如 0 9 * * *"),
      mode: z.enum(["http", "browser"]).optional(),
      timezone: z.string().optional(),
      secretId: z.string().optional(),
      params: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
      targetValue: z.string().optional().describe("期望目标，例如 获得 $5 额度"),
      targetKeyword: z.string().optional().describe("证据关键词，例如 余额"),
      timeoutMs: z.number().optional(),
      retries: z.number().optional(),
      enabled: z.boolean().optional(),
    }),
  },
  async (args: Record<string, unknown>) => {
    const task = await api("POST", "/api/tasks", args);
    return out(task);
  }
);

server.registerTool(
  "paopao_run_task",
  {
    description: "立即触发一次任务运行，返回运行 ID。",
    inputSchema: z.object({ taskId: z.string().min(1).describe("任务 ID") }),
  },
  async ({ taskId }: { taskId: string }) => {
    const result = await api("POST", "/api/tasks/" + encode(taskId) + "/run");
    return out(result);
  }
);

server.registerTool(
  "paopao_toggle_task",
  {
    description: "启用或停用任务。",
    inputSchema: z.object({ taskId: z.string().min(1).describe("任务 ID") }),
  },
  async ({ taskId }: { taskId: string }) => {
    const result = await api("POST", "/api/tasks/" + encode(taskId) + "/toggle");
    return out(result);
  }
);

server.registerTool(
  "paopao_delete_task",
  {
    description: "删除任务（不可恢复）。",
    inputSchema: z.object({ taskId: z.string().min(1).describe("任务 ID") }),
  },
  async ({ taskId }: { taskId: string }) => {
    await api("DELETE", "/api/tasks/" + encode(taskId));
    return out("任务已删除：" + taskId);
  }
);

server.registerTool(
  "paopao_task_logs",
  {
    description: "查看某任务的运行记录，或查看单次运行的详细日志。",
    inputSchema: z.object({
      taskId: z.string().optional().describe("任务 ID；与 runId 二选一"),
      runId: z.string().optional().describe("运行 ID；与 taskId 二选一"),
      limit: z.number().optional().describe("按任务查询时的条数，默认 10"),
    }),
  },
  async ({ taskId, runId, limit }: { taskId?: string; runId?: string; limit?: number }) => {
    if (runId) {
      const run = await api("GET", "/api/runs/" + encode(runId));
      return out(run);
    }
    if (!taskId) throw new Error("请提供 taskId 或 runId。");
    const query = "?taskId=" + encode(taskId) + "&limit=" + encode(String(limit || 10));
    const runs = asArray(await api("GET", "/api/runs" + query));
    return out(
      rowsTable(runs, [
        ["运行", ["id"]],
        ["状态", ["status"]],
        ["结果", ["message", "achievedValue"]],
        ["时间", ["startedAt"]],
        ["耗时", ["durationMs"]],
      ])
    );
  }
);

server.registerTool(
  "paopao_save_secret",
  {
    description: "保存或更新凭证，例如 Cookie、Refresh Token。",
    inputSchema: z.object({
      name: z.string().min(1).describe("凭证名称"),
      values: z.record(z.string(), z.string()).describe("键名到密钥值的映射"),
      secretId: z.string().optional().describe("传入则更新已有凭证"),
    }),
  },
  async ({ name, values, secretId }: { name: string; values: Record<string, string>; secretId?: string }) => {
    if (secretId) {
      const result = await api("PATCH", "/api/secrets/" + encode(secretId), { name, values });
      return out(result);
    }
    const result = await api("POST", "/api/secrets", { name, values });
    return out(result);
  }
);

server.registerTool(
  "paopao_list_secrets",
  {
    description: "列出凭证库中的凭证名称与字段（不返回密钥值）。",
    inputSchema: z.object({}),
  },
  async () => {
    const secrets = asArray(await api("GET", "/api/secrets"));
    return out(
      rowsTable(secrets, [
        ["名称", ["name", "id"]],
        ["ID", ["id"]],
        ["字段", ["keys", "fields"]],
      ])
    );
  }
);

server.registerTool(
  "paopao_stats",
  {
    description: "查看运行统计：总运行、成功率、今日运行与脚本表现。",
    inputSchema: z.object({ days: z.number().optional().describe("统计天数，默认 7") }),
  },
  async ({ days }: { days?: number }) => {
    const stats = await api("GET", "/api/stats?days=" + encode(String(days || 7)));
    return out(stats);
  }
);

server.registerTool(
  "paopao_preview_cron",
  {
    description: "预览 cron 表达式未来几次运行时间，避免写错定时。",
    inputSchema: z.object({
      cron: z.string().min(1).describe("5 段 cron 表达式"),
      count: z.number().optional().describe("预览次数，默认 5"),
    }),
  },
  async ({ cron, count }: { cron: string; count?: number }) => {
    const result = await api("POST", "/api/cron/preview", { cron, count: count || 5 });
    return out(result);
  }
);

server.registerTool(
  "paopao_script_guide",
  {
    description: "获取泡泡之手脚本规范与最小示例，用于自己写脚本后粘贴到面板执行。",
    inputSchema: z.object({}),
  },
  async () => out(GUIDE)
);

await server.connect(new StdioServerTransport());
