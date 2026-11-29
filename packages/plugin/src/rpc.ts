import { Rpc } from "@opencode/plugin/rpc"

/**
 * Task[] 的 JSON Schema（形状与 @oac/shared 的 Task 对齐）。
 * 使用 JSON Schema 而不是 zod，避免引入额外依赖。
 */
const taskSchema = {
  type: "object",
  properties: {
    id: { type: "string" },
    name: { type: "string" },
    scriptId: { type: "string" },
    mode: { type: "string", enum: ["http", "browser"] },
    cron: { type: "string" },
    timezone: { type: "string" },
    enabled: { type: "boolean" },
    secretId: { type: ["string", "null"] },
    params: { type: "object" },
    timeoutMs: { type: "number" },
    retries: { type: "number" },
    status: { type: "string", enum: ["idle", "running", "success", "failed"] },
    lastRunAt: { type: ["string", "null"] },
    nextRunAt: { type: ["string", "null"] },
    lastMessage: { type: ["string", "null"] },
    createdAt: { type: "string" },
    updatedAt: { type: "string" },
  },
  required: ["id", "name", "scriptId", "mode", "cron", "enabled", "status"],
  additionalProperties: true,
} as const

/**
 * 签到插件的 RPC 契约。
 * server part 在 index.ts 中用 ctx.rpc.register(AutoCheckin, ...) 实现；
 * 其他插件或外部客户端可用 client.rpc(AutoCheckin) 调用。
 */
export const AutoCheckin = Rpc.define({
  id: "auto-checkin",
  methods: {
    /** 任务摘要；无输入。 */
    status: {
      input: { type: "object", additionalProperties: false },
      output: {
        type: "object",
        properties: {
          count: { type: "number" },
          enabled: { type: "number" },
          failed: { type: "number" },
          summary: { type: "string" },
        },
        required: ["count", "enabled", "failed", "summary"],
        additionalProperties: false,
      },
    },
    /** 完整任务列表，形状为 Task[]。 */
    list: {
      input: { type: "object", additionalProperties: false },
      output: {
        type: "array",
        items: taskSchema,
      },
    },
    /** 手动触发运行；返回 runId。 */
    run: {
      input: {
        type: "object",
        properties: {
          taskId: { type: "string" },
        },
        required: ["taskId"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          runId: { type: "string" },
          taskId: { type: "string" },
          queued: { type: "boolean" },
        },
        required: ["runId", "taskId"],
        additionalProperties: false,
      },
    },
  },
  events: {
    /** 运行完成通知；事件数据必须是 object。 */
    runFinished: {
      schema: {
        type: "object",
        properties: {
          taskId: { type: "string" },
          status: { type: "string" },
          message: { type: "string" },
        },
        required: ["taskId", "status", "message"],
        additionalProperties: false,
      },
    },
  },
})
