import { execFile } from "node:child_process"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { promisify } from "node:util"
import type {
  FieldDescriptor,
  FieldType,
  GeneratedScript,
  GeneratedTask,
  ScriptDescriptor,
  ScriptParamSchema,
  TaskMode
} from "@oac/shared"
import type { Config } from "../config.js"

const execFileAsync = promisify(execFile)

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function text(value: unknown, fallback = ""): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback
}

function slug(value: string, fallback: string): string {
  const cleaned = value.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64)
  return cleaned || fallback
}

function fieldType(value: unknown): FieldType {
  if (value === "password" || value === "secret") return "password"
  if (value === "number") return "number"
  if (value === "boolean") return "boolean"
  if (value === "select") return "select"
  return "text"
}

function normalizeField(raw: unknown, index: number): FieldDescriptor | undefined {
  if (typeof raw === "string") {
    const key = slug(raw, `field${index}`)
    return { key, label: key, type: "text" }
  }
  if (!isObject(raw)) return undefined
  const key = slug(text(raw.key), `field${index}`)
  if (!key) return undefined
  const field: FieldDescriptor = { key, label: text(raw.label, key), type: fieldType(raw.type) }
  if (typeof raw.required === "boolean") field.required = raw.required
  if (Array.isArray(raw.options)) {
    field.options = raw.options.filter((item): item is string => typeof item === "string")
  }
  if (typeof raw.placeholder === "string") field.placeholder = raw.placeholder
  return field
}

function schemaFromFields(fields: FieldDescriptor[]): ScriptParamSchema[] {
  return fields.map((field) => {
    const type: ScriptParamSchema["type"] =
      field.type === "password" ? "secret"
        : field.type === "number" ? "number"
          : field.type === "boolean" ? "boolean"
            : "string"
    const item: ScriptParamSchema = { key: field.key, label: field.label, type }
    if (field.required !== undefined) item.required = field.required
    if (field.placeholder !== undefined) item.placeholder = field.placeholder
    return item
  })
}

function normalizeSchema(raw: unknown, fallback: FieldDescriptor[]): ScriptParamSchema[] {
  if (Array.isArray(raw)) {
    const items: ScriptParamSchema[] = []
    for (const entry of raw) {
      if (!isObject(entry)) continue
      const key = slug(text(entry.key), "")
      if (!key) continue
      const type = entry.type
      const item: ScriptParamSchema = {
        key,
        label: text(entry.label, key),
        type: type === "number" || type === "boolean" || type === "secret" ? type : "string"
      }
      if (typeof entry.required === "boolean") item.required = entry.required
      if (typeof entry.default === "string" || typeof entry.default === "number" || typeof entry.default === "boolean") {
        item.default = entry.default
      }
      if (typeof entry.placeholder === "string") item.placeholder = entry.placeholder
      if (typeof entry.help === "string") item.help = entry.help
      items.push(item)
    }
    if (items.length > 0) return items
  }
  return schemaFromFields(fallback)
}

function normalizeDescriptor(raw: unknown, fallbackMode: TaskMode, fallbackText: string, fallbackId: string): ScriptDescriptor {
  const input = isObject(raw) ? raw : {}
  const mode: TaskMode = input.mode === "browser" ? "browser" : "http"
  const id = slug(text(input.id), fallbackId)
  const name = text(input.name, id)
  const summary = text(input.summary, text(input.description, fallbackText)) || name
  const credentials = Array.isArray(input.credentials)
    ? input.credentials.map(normalizeField).filter((item): item is FieldDescriptor => item !== undefined)
    : []
  const params = Array.isArray(input.params)
    ? input.params.map(normalizeField).filter((item): item is FieldDescriptor => item !== undefined)
    : []
  return {
    id,
    name,
    mode: mode === "http" && fallbackMode === "browser" && input.mode === undefined ? fallbackMode : mode,
    summary,
    description: text(input.description, summary),
    credentials,
    params,
    paramsSchema: normalizeSchema(input.paramsSchema, params),
    builtin: false
  }
}

function normalizeTask(raw: unknown, descriptor: ScriptDescriptor, fallbackName: string): GeneratedTask {
  const input = isObject(raw) ? raw : {}
  const secretFields = Array.isArray(input.secretFields)
    ? input.secretFields.filter((item): item is string => typeof item === "string" && item.length > 0)
    : descriptor.credentials.map((field) => field.key)
  return {
    name: text(input.name, fallbackName),
    cron: text(input.cron, "0 9 * * *"),
    timezone: text(input.timezone, "Asia/Shanghai"),
    params: isObject(input.params) ? input.params : {},
    secretFields
  }
}

function parseContent(content: string): unknown {
  const trimmed = content.trim()
  const fenced = trimmed.match(/^```(?:json)?s*([sS]*?)s*```$/)
  return JSON.parse(fenced?.[1] ?? trimmed) as unknown
}

function normalizeGenerated(raw: unknown, fallbackText: string, fallbackMode: TaskMode): GeneratedScript {
  const input = isObject(raw) ? raw : {}
  const fallbackId = `generated-${fallbackMode}-${Date.now().toString(36)}`
  const descriptor = normalizeDescriptor(input.descriptor, fallbackMode, fallbackText, fallbackId)
  const code = text(input.code)
  if (!code) throw new Error("生成结果缺少脚本代码")
  const notice = typeof input.notice === "string" && input.notice.trim() ? input.notice.trim() : undefined
  return {
    descriptor,
    code,
    task: normalizeTask(input.task, descriptor, descriptor.name),
    ...(notice ? { notice } : {})
  }
}

const SYSTEM_PROMPT = [
  "你是一名自动化脚本工程师。请为用户需求生成一个可直接运行的签到/自动化脚本。",
  "只输出一个 JSON 对象，不要输出解释文字或 Markdown 代码块。JSON 结构：",
  '{"descriptor":{"id":"safe-slug","name":"名称","mode":"http 或 browser","summary":"一句话说明","description":"可选说明","credentials":[{"key":"COOKIE","label":"Cookie","type":"password","required":true}],"params":[{"key":"url","label":"请求地址","type":"text","required":true}] ,"paramsSchema":[{"key":"url","label":"请求地址","type":"string","required":true}],"builtin":false},"code":"...","task":{"name":"任务名","cron":"0 9 * * *","timezone":"Asia/Shanghai","params":{"url":"..."},"secretFields":["COOKIE"]},"notice":"可选提醒"}',
  "code 必须是完整的 JavaScript ESM 模块，使用 export default 导出对象：",
  "export default { descriptor: {...}, async run(ctx) { ... } }。",
  "descriptor 必须包含 id/name/mode/summary/credentials/params；credentials 与 params 的元素为 {key,label,type,required?,options?,placeholder?}。",
  "run(ctx) 可用 ctx.http.request(method,url,body,options)、ctx.http.get(url)、ctx.http.post(url,body)、ctx.http.setCookieHeader(cookie)、ctx.secrets（对象）、ctx.params（对象）、ctx.log(line)、ctx.state.get(key)/set(key,value)、ctx.signal、ctx.goal(value)。",
  "browser 模式用 const session = await ctx.browser()（服务器内置无头 Chromium，按脚本自动点击，不是 AI Agent，不依赖用户本机浏览器或已保存登录态；每次全新会话，需要登录时必须声明凭证字段并从 ctx.secrets 读取），通过 session.page / session.context 操作，最后在 finally 中 await session.close()。",
  "返回 { status: 'success'|'already'|'failed', message: string }；若能从响应中读出可验证收益（如额度、积分、金额），可选调用 ctx.goal('可验证目标值')。禁止 import 任何本地模块，禁止顶层副作用，禁止写入日志中的密钥或 Cookie。",
  "id 只能是小写字母、数字、连字符或下划线；不要使用内置 id http-generic、browser-generic、ping。"
].join("\n")

function combineSignals(signals: AbortSignal[]): AbortSignal {
  const anyFn = (AbortSignal as unknown as { any?: (list: AbortSignal[]) => AbortSignal }).any
  if (typeof anyFn === "function") return anyFn.call(AbortSignal, signals)
  const controller = new AbortController()
  for (const signal of signals) {
    if (signal.aborted) controller.abort(signal.reason)
    else signal.addEventListener("abort", () => controller.abort(signal.reason), { once: true })
  }
  return controller.signal
}

async function fromLlm(
  config: Config,
  description: string,
  mode: TaskMode,
  signal: AbortSignal | undefined
): Promise<GeneratedScript> {
  const endpoint = config.llmBaseUrl.replace(/\/+$/, "") + "/chat/completions"
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error("LLM 请求超时")), 90_000)
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.llmApiKey}`,
        ...(config.llmSessionId ? { "x-opencode-session": config.llmSessionId } : {})
      },
      body: JSON.stringify({
        model: config.llmModel,
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: `用户需求：${description}\n期望模式：${mode}\n只输出 JSON。` }
        ]
      }),
      // 不使用请求信号：Fastify 请求体读取完成后 signal 可能立即中止，会误杀生成请求。
      // 这里仅使用自身的 30 秒超时保护。
      signal: controller.signal
    })
    if (!response.ok) throw new Error(`LLM 请求失败：HTTP ${response.status} ${(await response.text()).slice(0, 400)}`)
    const payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>
    }
    const rawContent = payload.choices?.[0]?.message?.content
    if (typeof rawContent !== "string" || !rawContent.trim()) throw new Error("LLM 未返回内容")
    const generated = normalizeGenerated(parseContent(rawContent), description, mode)
    await validateScriptCode(generated.code)
    return {
      ...generated,
      notice: generated.notice ?? "由 LLM 生成，已通过语法与导出校验，请审阅后使用。"
    }
  } finally {
    clearTimeout(timer)
  }
}

/** 校验 ESM 语法并确认默认导出形态，临时文件在执行后立即删除。 */
export async function validateScriptCode(code: string): Promise<ScriptDescriptor | undefined> {
  if (typeof code !== "string" || !code.trim()) throw new Error("脚本代码不能为空")
  const dir = await mkdtemp(join(tmpdir(), "oac-script-"))
  const file = join(dir, "script.mjs")
  try {
    await writeFile(file, code, "utf8")
    await execFileAsync(process.execPath, ["--check", file], { timeout: 5_000 })
    const module = (await import(`${pathToFileURL(file).href}?t=${Date.now()}`)) as {
      default?: { descriptor?: unknown; run?: unknown }
    }
    if (typeof module.default?.run !== "function" || !isObject(module.default?.descriptor)) {
      throw new Error("脚本必须默认导出包含 descriptor 与 run 的对象")
    }
    const descriptor = module.default.descriptor
    if (!text(descriptor.id)) throw new Error("脚本 descriptor.id 无效")
    return descriptor as unknown as ScriptDescriptor
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

function detect(url: string, description: string, mode: TaskMode): { name: string; summary: string; successText: string; alreadyText: string } {
  const lower = description.toLowerCase()
  const action = /签到|checkin/.test(lower) ? "签到"
    : /领取|claim/.test(lower) ? "领取"
      : /登录|login/.test(lower) ? "登录"
        : "执行"
  const successText = /成功|success/.test(lower) ? "成功" : "成功"
  const alreadyText = /已签到|已完成|already/.test(lower) ? (/已完成|already/.test(lower) ? "已完成" : "已签到") : "已签到"
  const host = (() => {
    try { return new URL(url).hostname } catch { return "" }
  })()
  const target = host || "自定义站点"
  return {
    name: `自动${action} · ${target}`,
    summary: `自动${action}：请求指定地址并根据响应关键字判定结果`,
    successText,
    alreadyText
  }
}

function buildHttpCode(args: {
  id: string; name: string; summary: string; description: string; url: string; successText: string; alreadyText: string
}): string {
  const q = JSON.stringify
  return [
    "export default {",
    "  descriptor: {",
    `    id: ${q(args.id)},`,
    `    name: ${q(args.name)},`,
    '    mode: "http",',
    `    summary: ${q(args.summary)},`,
    `    description: ${q(args.description)},`,
    '    credentials: [{ key: "COOKIE", label: "Cookie", type: "password", required: true }],',
    "    params: [",
    '      { key: "url", label: "请求地址", type: "text", required: true },',
    '      { key: "method", label: "请求方法", type: "select", options: ["POST", "GET"] },',
    '      { key: "successText", label: "成功关键字", type: "text" },',
    '      { key: "alreadyText", label: "已签到关键字", type: "text" },',
    '      { key: "cookieSecret", label: "Cookie 密钥字段", type: "text" }',
    "    ],",
    "    paramsSchema: [",
    `      { key: "url", label: "请求地址", type: "string", required: true, placeholder: ${q(args.url)} },`,
    `      { key: "method", label: "请求方法", type: "string", default: ${q("POST")} },`,
    `      { key: "successText", label: "成功关键字", type: "string", default: ${q(args.successText)} },`,
    `      { key: "alreadyText", label: "已签到关键字", type: "string", default: ${q(args.alreadyText)} },`,
    `      { key: "cookieSecret", label: "Cookie 密钥字段", type: "secret", default: ${q("COOKIE")} }`,
    "    ],",
    "    builtin: false",
    "  },",
    "  async run(ctx) {",
    '    const url = String(ctx.params.url || "");',
    '    if (!url) return { status: "failed", message: "缺少请求地址 url" };',
    '    const method = String(ctx.params.method || "POST").toUpperCase() === "GET" ? "GET" : "POST";',
    '    const secretKey = String(ctx.params.cookieSecret || "COOKIE");',
    '    const cookie = ctx.secrets[secretKey] || ctx.secrets.COOKIE || ctx.secrets.cookie || "";',
    '    if (cookie) ctx.http.setCookieHeader(cookie);',
    '    const successText = String(ctx.params.successText || "成功");',
    '    const alreadyText = String(ctx.params.alreadyText || "已签到");',
    '    const today = new Date().toISOString().slice(0, 10);',
    '    if ((await ctx.state.get("lastRunDate")) === today) ctx.log("提醒：今天已执行过一次");',
    '    await ctx.state.set("lastRunDate", today);',
    '    ctx.log(method + " " + url);',
    '    const res = method === "GET" ? await ctx.http.get(url) : await ctx.http.post(url, {});',
    '    const body = String(res.data == null ? "" : res.data);',
    '    ctx.log("HTTP " + res.status + " · " + body.replace(/\\s+/g, " ").slice(0, 200));',
    '    if (alreadyText && body.includes(alreadyText)) return { status: "already", message: "今日已完成" };',
    '    if (successText && body.includes(successText)) return { status: "success", message: "执行成功" };',
    '    if (res.status >= 200 && res.status < 300) return { status: "success", message: "请求成功（HTTP " + res.status + "）" };',
    '    return { status: "failed", message: "HTTP " + res.status + "：" + body.slice(0, 200) };',
    "  }",
    "}",
    ""
  ].join("\n")
}

function buildBrowserCode(args: {
  id: string; name: string; summary: string; description: string; url: string; successText: string; alreadyText: string
}): string {
  const q = JSON.stringify
  return [
    "export default {",
    "  descriptor: {",
    `    id: ${q(args.id)},`,
    `    name: ${q(args.name)},`,
    '    mode: "browser",',
    `    summary: ${q(args.summary)},`,
    `    description: ${q(args.description)},`,
    '    credentials: [{ key: "COOKIE", label: "Cookie", type: "password" }],',
    "    params: [",
    '      { key: "url", label: "页面地址", type: "text", required: true },',
    '      { key: "clickSelector", label: "点击选择器", type: "text" },',
    '      { key: "successText", label: "成功关键字", type: "text" },',
    '      { key: "alreadyText", label: "已签到关键字", type: "text" },',
    '      { key: "cookieSecret", label: "Cookie 密钥字段", type: "text" }',
    "    ],",
    "    paramsSchema: [",
    `      { key: "url", label: "页面地址", type: "string", required: true, placeholder: ${q(args.url)} },`,
    '      { key: "clickSelector", label: "点击选择器", type: "string", placeholder: "button.sign-in" },',
    `      { key: "successText", label: "成功关键字", type: "string", default: ${q(args.successText)} },`,
    `      { key: "alreadyText", label: "已签到关键字", type: "string", default: ${q(args.alreadyText)} },`,
    `      { key: "cookieSecret", label: "Cookie 密钥字段", type: "secret", default: ${q("COOKIE")} }`,
    "    ],",
    "    builtin: false",
    "  },",
    "  async run(ctx) {",
    '    const url = String(ctx.params.url || "");',
    '    if (!url) return { status: "failed", message: "缺少页面地址 url" };',
    '    const secretKey = String(ctx.params.cookieSecret || "COOKIE");',
    '    const cookie = ctx.secrets[secretKey] || ctx.secrets.COOKIE || ctx.secrets.cookie || "";',
    '    const successText = String(ctx.params.successText || "成功");',
    '    const alreadyText = String(ctx.params.alreadyText || "已签到");',
    '    const clickSelector = String(ctx.params.clickSelector || "");',
    '    const session = await ctx.browser();',
    '    try {',
    '      if (cookie) {',
    '        let hostname = "";',
    '        try { hostname = new URL(url).hostname; } catch (_) {}',
    '        const cookies = cookie.split(";").map(function (part) {',
    '          const i = part.indexOf("=");',
    '          if (i <= 0) return null;',
    '          return { name: part.slice(0, i).trim(), value: part.slice(i + 1).trim(), domain: hostname, path: "/" };',
    '        }).filter(function (item) { return item && item.name && item.value && item.domain; });',
    '        if (cookies.length > 0) await session.context.addCookies(cookies);',
    '      }',
    '      const today = new Date().toISOString().slice(0, 10);',
    '      if ((await ctx.state.get("lastRunDate")) === today) ctx.log("提醒：今天已执行过一次");',
    '      await ctx.state.set("lastRunDate", today);',
    '      ctx.log("打开 " + url);',
    '      await session.page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });',
    '      if (clickSelector) {',
    '        ctx.log("点击 " + clickSelector);',
    '        await session.page.locator(clickSelector).first().click({ timeout: 10000 });',
    '        await session.page.waitForTimeout(1000);',
    '      }',
    '      const body = await session.page.locator("body").innerText();',
    '      ctx.log("页面文本：" + body.replace(/\\s+/g, " ").slice(0, 200));',
    '      if (alreadyText && body.includes(alreadyText)) return { status: "already", message: "今日已完成" };',
    '      if (successText && body.includes(successText)) return { status: "success", message: "执行成功" };',
    '      return { status: "success", message: "页面已打开并完成操作" };',
    '    } finally {',
    '      await session.close();',
    '    }',
    "  }",
    "}",
    ""
  ].join("\n")
}

function heuristicGenerate(description: string, mode: TaskMode): GeneratedScript {
  const urlMatch = description.match(/https?:\/\/[^\s"'<>]+/)
  const url = urlMatch ? urlMatch[0].replace(/[.,;:!?)\]}>，。；：！？]+$/, "") : ""
  const detected = detect(url, description, mode)
  const id = `generated-${mode}-${Date.now().toString(36)}`
  const args = {
    id,
    name: detected.name,
    summary: detected.summary,
    description,
    url: url || "https://example.com/api/checkin",
    successText: detected.successText,
    alreadyText: detected.alreadyText
  }
  const code = mode === "browser" ? buildBrowserCode(args) : buildHttpCode(args)
  const paramsSchema: ScriptParamSchema[] = [
    { key: "url", label: "请求地址", type: "string", required: true, placeholder: args.url },
    ...(mode === "browser"
      ? [{ key: "clickSelector", label: "点击选择器", type: "string" as const, placeholder: "button.sign-in" }]
      : [{ key: "method", label: "请求方法", type: "string" as const, default: "POST" }]),
    { key: "successText", label: "成功关键字", type: "string", default: args.successText },
    { key: "alreadyText", label: "已签到关键字", type: "string", default: args.alreadyText },
    { key: "cookieSecret", label: "Cookie 密钥字段", type: "secret", default: "COOKIE" }
  ]
  const descriptor: ScriptDescriptor = {
    id,
    name: args.name,
    mode,
    summary: args.summary,
    description,
    credentials: [{ key: "COOKIE", label: "Cookie", type: "password", required: true }],
    params: [
      { key: "url", label: mode === "browser" ? "页面地址" : "请求地址", type: "text", required: true, placeholder: args.url },
      ...(mode === "browser"
        ? [{ key: "clickSelector", label: "点击选择器", type: "text" as const }]
        : [{ key: "method", label: "请求方法", type: "select" as const, options: ["POST", "GET"] }]),
      { key: "successText", label: "成功关键字", type: "text" },
      { key: "alreadyText", label: "已签到关键字", type: "text" },
      { key: "cookieSecret", label: "Cookie 密钥字段", type: "text" }
    ],
    paramsSchema,
    builtin: false
  }
  const task: GeneratedTask = {
    name: args.name,
    cron: "0 9 * * *",
    timezone: "Asia/Shanghai",
    params: {
      url: args.url,
      ...(mode === "browser" ? { clickSelector: "" } : { method: "POST" }),
      successText: args.successText,
      alreadyText: args.alreadyText,
      cookieSecret: "COOKIE"
    },
    secretFields: ["COOKIE"]
  }
  return {
    descriptor,
    code,
    task,
    notice: "未配置 OAC_LLM_*，已使用内置启发式生成器；请检查地址、关键字与凭证后保存。"
  }
}

export async function generateScript(
  config: Config,
  description: string,
  mode: TaskMode,
  signal?: AbortSignal
): Promise<GeneratedScript> {
  if (config.llmBaseUrl && config.llmApiKey && config.llmModel) {
    try {
      return await fromLlm(config, description, mode, signal)
    } catch (error) {
      // LLM 不可用时回退到本地生成器，保证功能始终可用；不输出密钥或请求体。
      console.warn(`[generate] LLM 生成失败，回退启发式：${error instanceof Error ? error.message : String(error)}`)
    }
  }
  const generated = heuristicGenerate(description, mode)
  await validateScriptCode(generated.code)
  return generated
}
