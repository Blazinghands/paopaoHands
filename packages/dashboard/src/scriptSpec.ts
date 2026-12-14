import type { FieldDescriptor, TaskMode } from "./types"

/**
 * 脚本规范与「获取生成提示词」文案。
 * 单一事实来源：面板弹窗、向导提示词页签都从这里读取，便于维护。
 */

const SPEC_LINES: string[] = [
  "# 泡泡之手脚本规范",
  "",
  "脚本是 ESM 模块，必须 default export 一个对象：{ descriptor, async run(ctx) }。不要引入外部依赖，不要读写文件或环境变量；所有外部输入通过 ctx 获取。",
  "",
  "## descriptor（脚本描述，必填）",
  "- id：脚本唯一标识，小写字母/数字/连字符，例如 example-http。",
  "- name：展示名称，例如 示例 HTTP 签到。",
  "- mode：http 或 browser。",
  "- summary：一句话说明脚本做什么。",
  "- credentials：需要的凭证字段数组，每项 { key, label, type: \"password\" | \"text\", required? }。",
  "- params：任务参数字段数组，每项 { key, label, type: \"text\" | \"number\" | \"boolean\" | \"select\", required?, options?, placeholder? }。",
  "",
  "## ScriptContext（run(ctx) 的参数）",
  "- ctx.http.setCookieHeader(value)：设置请求 Cookie 头，value 来自凭证。",
  "- ctx.http.request(options)：发起 HTTP 请求，返回 { status, text, json, headers }。",
  "- ctx.http.get(url, options?) / ctx.http.post(url, body?, options?)：request 的快捷方法。",
  "- ctx.browser()：mode 为 browser 时使用，返回 Playwright 风格 page（goto / locator / getByText / click / innerText 等）。",
  "- ctx.secrets：已关联凭证的明文键值对象，例如 ctx.secrets.COOKIE。",
  "- ctx.params：任务表单参数键值对象，例如 ctx.params.url。",
  "- ctx.log(...args)：写入运行日志，可多次调用；失败时保留证据文本。",
  "- ctx.state：跨运行持久化的键值存储，使用 await ctx.state.get(key) / await ctx.state.set(key, value)。",
  "- ctx.signal：AbortSignal；长时间操作应检查 ctx.signal.aborted 以支持取消。",
  "- ctx.goal(value)：返回成功结果并把 value 作为实际达成值（achievedValue）；引擎据此判定目标是否达成。",
  "",
  "## run(ctx) 返回值",
  "返回 { status, message, logs }。status 只允许三种值：",
  "- success：目标达成。用 ctx.goal(实际值) 或 { status: \"success\", message, logs, achievedValue? } 回传证据；",
  "  任务配置的目标值 targetValue 与证据关键词 targetKeyword 会与实际值比对，匹配时 goalAchieved = true。",
  "- already：今日已完成/已签到，属于正常结果，不重复计入成功，也不算失败；message 写清原因。",
  "- failed：失败。message 写清「发生了什么 + 怎么修」，logs 保留原始响应或页面文本，便于排查。",
  "",
  "## 最小 HTTP 示例",
  "```js",
  "export default {",
  "  descriptor: {",
  "    id: \"example-http\",",
  "    name: \"示例 HTTP 签到\",",
  "    mode: \"http\",",
  "    summary: \"带 cookie 请求签到接口并识别成功标志\",",
  "    credentials: [{ key: \"COOKIE\", label: \"Cookie\", type: \"password\", required: true }],",
  "    params: []",
  "  },",
  "  async run(ctx) {",
  "    ctx.http.setCookieHeader(ctx.secrets.COOKIE)",
  "    const res = await ctx.http.post(\"https://example.com/api/checkin\", {})",
  "    const text = res.text ?? JSON.stringify(res.json ?? {})",
  "    ctx.log(text)",
  "    if (/success|成功/i.test(text)) return ctx.goal(text)",
  "    if (/already|已签/i.test(text)) return { status: \"already\", message: \"今日已签\", logs: text }",
  "    return { status: \"failed\", message: \"未识别成功标志，请检查 Cookie 是否过期\", logs: text }",
  "  }",
  "}",
  "```",
  "",
  "## 最小浏览器示例",
  "```js",
  "export default {",
  "  descriptor: {",
  "    id: \"example-browser\",",
  "    name: \"示例浏览器签到\",",
  "    mode: \"browser\",",
  "    summary: \"打开页面点击签到并读取成功标志\",",
  "    credentials: [],",
  "    params: [{ key: \"url\", label: \"签到地址\", type: \"text\", required: true }]",
  "  },",
  "  async run(ctx) {",
  "    const page = await ctx.browser()",
  "    await page.goto(ctx.params.url)",
  "    await page.getByText(\"签到\").click()",
  "    const text = await page.locator(\"body\").innerText()",
  "    ctx.log(text)",
  "    if (/Check-in successful/i.test(text)) return ctx.goal(text)",
  "    if (/already signed/i.test(text)) return { status: \"already\", message: \"今日已签\", logs: text }",
  "    return { status: \"failed\", message: \"未找到成功标志，请检查页面结构或登录状态\", logs: text }",
  "  }",
  "}",
  "```"
]

/** 完整规范，供面板内直接阅读。 */
export const SCRIPT_SPEC: string = SPEC_LINES.join("\n")

export const META_START = "<<<PAOPAO_META_V1"
export const META_END = "PAOPAO_META_V1>>>"
export const CODE_START = "<<<PAOPAO_CODE_V1"
export const CODE_END = "PAOPAO_CODE_V1>>>"

export interface PromptInput {
  site: string
  goal: string
  auth: string
  success: string
  extra: string
  scenario?: string
  noBrowser?: boolean
}

const orHint = (value: string, hint: string): string => value.trim() || hint

const OUTPUT_CONTRACT = [
  "## 输出格式（必须严格遵守）",
  "只输出下面两段，不要输出解释、前言、总结或 Markdown 代码围栏。两段的开始与结束标记必须原样保留，且各自独占一行。",
  "",
  META_START,
  "{",
  '  "kind": "paopao-hands.script",',
  '  "version": 1,',
  '  "name": "脚本名称，例如 示例站点每日签到",',
  '  "mode": "http 或 browser",',
  '  "summary": "一句话说明脚本做什么",',
  '  "description": "可选，补充说明",',
  '  "credentials": [{"key":"COOKIE","label":"Cookie","type":"password","required":true,"help":"告诉用户去哪里复制"}],',
  '  "params": [{"key":"url","label":"请求地址","type":"text","required":true,"placeholder":"https://..."}],',
  '  "task": {"name":"任务名称","params":{"url":"..."},"targetValue":"","targetKeyword":""},',
  '  "credentialHelp": "一句话说明用户需要准备什么登录信息",',
  '  "notes": ["使用前需要确认的事项"]',
  "}",
  META_END,
  CODE_START,
  "// 完整的 ESM 脚本代码，default export { descriptor, async run(ctx) }",
  CODE_END,
  "",
  "硬性要求：",
  "1. meta 必须是合法 JSON：双引号、不能有注释、不能有尾逗号。",
  "2. code 段里只放 JavaScript 代码，不要放 Markdown 围栏，不要出现 " + CODE_END + " 这段文字。",
  "3. code 中 descriptor 的 name/mode/credentials/params 必须与 meta 完全一致。",
  "4. credentials 只声明字段，不要填写任何真实值；值由用户在面板里填写。",
  "5. 无法确定的接口地址、选择器不要编造；在 notes 中说明，并让失败信息给出下一步排查建议。",
  "6. 只返回 success / already / failed 三种状态；失败时 message 必须包含「发生了什么 + 怎么修」。"
].join("\n")

/**
 * 根据用户填写的任务信息生成自包含提示词。
 * 只描述目标与约束，具体的页面选择器、接口地址由 AI 阅读页面后决定。
 */
export function buildGenerationPrompt(input: PromptInput): string {
  const lines = [
    "请为「泡泡之手」自动签到引擎编写一个可直接运行的脚本。",
    "",
    "## 这次要完成的事",
    "- 场景：" + orHint(input.scenario ?? "", "每日自动化任务"),
    "- 目标网站：" + orHint(input.site, "（未填写，请根据任务描述判断）"),
    "- 任务目标：" + orHint(input.goal, "（未填写，请根据网站判断最合理的签到或领取动作）"),
    "- 登录方式：" + orHint(input.auth, "（未填写；如果需要登录，请使用 browser 模式并说明需要哪些凭证字段）"),
    "- 成功标志：" + orHint(input.success, "（未填写；请选择页面上稳定、可验证的成功文案或数值变化）"),
    "- 补充说明：" + orHint(input.extra, "无"),
    "",
    "## 实现要求",
    "1. 先判断应该用 http 还是 browser：普通接口优先 http；需要登录、页面由 JavaScript 渲染或存在反爬挑战时用 browser。",
    "2. 需要登录时，不要写死账号密码。在 descriptor.credentials 中声明 USERNAME、PASSWORD 或 COOKIE 等字段，运行时通过 ctx.secrets 读取。",
    "3. 所有可能变化的地址、参数放进 descriptor.params，并给出合理默认值。",
    "4. 成功与「今天已经签到」要分开返回 success 和 already；失败时 message 写清发生了什么、用户该怎么修。",
    "5. 不要编造页面文案、接口地址或选择器；不确定的地方在注释里说明，并让失败信息可排查。",
    "6. 脚本只负责站点动作；定时、重试、通知由引擎处理，不要在代码里写定时器。",
    "",
    "## 无法访问网站时（重要兜底）",
    "1. 不要编造接口地址、页面文案或选择器；只使用用户明确给出的信息。",
    "2. 优先输出 http 模式脚本；需要登录但你看不到登录流程时，在 credentials 中声明字段，并在 notes 里写清需要用户补充什么。",
    "3. 选择器不确定时使用语义定位（getByRole / getByText / 输入框 name），并让失败信息提示用户把页面 HTML、接口响应或运行日志发回来。",
    "4. 在 meta.notes 里列出所有未验证的假设，不要假装已经看过页面。",
    ...(input.noBrowser
      ? ["5. 用户已说明你无法访问目标网站。请严格按以上限制输出，必要时先给一个可试运行的最小脚本，而不是猜测完整流程。"]
      : []),
    "",
    OUTPUT_CONTRACT,
    "",
    SCRIPT_SPEC
  ]
  return lines.join("\n")
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function textValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

function safeKey(value: unknown): string {
  return textValue(value).replace(/[^A-Za-z0-9_]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 48)
}

function toFieldType(value: unknown): FieldDescriptor["type"] {
  if (value === "password" || value === "secret") return "password"
  if (value === "number") return "number"
  if (value === "boolean") return "boolean"
  if (value === "select") return "select"
  return "text"
}

function normalizeFields(raw: unknown): FieldDescriptor[] {
  if (!Array.isArray(raw)) return []
  const result: FieldDescriptor[] = []
  for (const entry of raw) {
    if (!isObject(entry)) continue
    const key = safeKey(entry.key)
    if (!key) continue
    const field: FieldDescriptor = {
      key,
      label: textValue(entry.label) || key,
      type: toFieldType(entry.type)
    }
    if (typeof entry.required === "boolean") field.required = entry.required
    if (Array.isArray(entry.options)) {
      field.options = entry.options.filter((item): item is string => typeof item === "string")
    }
    if (textValue(entry.placeholder)) field.placeholder = textValue(entry.placeholder)
    if (textValue(entry.help)) field.help = textValue(entry.help)
    result.push(field)
  }
  return result
}

export interface ParsedScript {
  name: string
  mode: TaskMode
  summary: string
  description: string
  credentials: FieldDescriptor[]
  params: FieldDescriptor[]
  code: string
  taskName?: string
  taskParams?: Record<string, unknown>
  targetValue?: string
  targetKeyword?: string
  credentialHelp?: string
  notes: string[]
  source: "envelope" | "code"
}

function blockOf(text: string, tag: string): string | undefined {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const pattern = new RegExp(`<<<${escaped}[ \\t]*\\r?\\n([\\s\\S]*?)\\r?\\n${escaped}>>>`, "i")
  const match = pattern.exec(text)
  return match?.[1]?.trim()
}

function parseJsonBlock(raw: string): Record<string, unknown> {
  const trimmed = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "")
  try {
    const parsed = JSON.parse(trimmed) as unknown
    if (!isObject(parsed)) throw new Error("不是对象")
    return parsed
  } catch {
    throw new Error("元信息不是合法 JSON；请确认 AI 按格式返回，没有额外解释或注释")
  }
}

function parseRawCode(text: string, fallbackName: string): ParsedScript {
  const code = text.trim().replace(/^```(?:js|javascript)?\s*/i, "").replace(/\s*```$/, "")
  if (!/export\s+default\s*\{/.test(code)) {
    throw new Error("没有找到脚本。请粘贴完整内容，或重新让 AI 按指定格式输出")
  }
  const name = /\bname\s*:\s*["']([^"']+)["']/.exec(code)?.[1] ?? fallbackName
  const mode = /\bmode\s*:\s*["'](http|browser)["']/.exec(code)?.[1] === "browser" ? "browser" : "http"
  const summary = /\bsummary\s*:\s*["']([^"']+)["']/.exec(code)?.[1] ?? ""
  return {
    name,
    mode,
    summary,
    description: summary,
    credentials: [],
    params: [],
    code,
    notes: ["这段内容没有附带登录信息说明；如果运行提示缺少凭证，请到「登录信息」页补充。"],
    source: "code"
  }
}

/**
 * 解析用户粘贴的 AI 返回内容。
 * 优先读取约定的双段格式；旧版只返回代码时降级为代码解析。
 */
export function parseGenerationOutput(raw: string, fallbackName = "AI 生成的脚本"): ParsedScript {
  const content = raw.trim()
  if (!content) throw new Error("请先粘贴 AI 返回的内容")

  const metaRaw = blockOf(content, "PAOPAO_META_V1")
  const codeRaw = blockOf(content, "PAOPAO_CODE_V1")

  if (metaRaw || codeRaw) {
    if (!metaRaw) throw new Error("缺少元信息块（PAOPAO_META_V1），请让 AI 按完整格式重新输出")
    const meta = parseJsonBlock(metaRaw)
    if (textValue(meta.kind) && textValue(meta.kind) !== "paopao-hands.script") {
      throw new Error("元信息里的 kind 不正确，应为 paopao-hands.script")
    }
    const code = codeRaw ?? textValue(meta.code)
    if (!code) throw new Error("缺少代码块（PAOPAO_CODE_V1），请让 AI 按完整格式重新输出")
    if (!/export\s+default\s*\{/.test(code)) throw new Error("代码段必须以 export default { 开头")
    const params = normalizeFields(meta.params)
    const task = isObject(meta.task) ? meta.task : {}
    const taskParams = isObject(task.params) ? task.params : undefined
    return {
      name: textValue(meta.name) || fallbackName,
      mode: textValue(meta.mode) === "browser" ? "browser" : "http",
      summary: textValue(meta.summary),
      description: textValue(meta.description) || textValue(meta.summary),
      credentials: normalizeFields(meta.credentials),
      params,
      code,
      ...(textValue(task.name) ? { taskName: textValue(task.name) } : {}),
      ...(taskParams ? { taskParams } : {}),
      ...(textValue(task.targetValue) ? { targetValue: textValue(task.targetValue) } : {}),
      ...(textValue(task.targetKeyword) ? { targetKeyword: textValue(task.targetKeyword) } : {}),
      ...(textValue(meta.credentialHelp) ? { credentialHelp: textValue(meta.credentialHelp) } : {}),
      notes: Array.isArray(meta.notes) ? meta.notes.filter((item): item is string => typeof item === "string") : [],
      source: "envelope"
    }
  }

  return parseRawCode(content, fallbackName)
}

/** 供粘贴脚本的描述符预览使用，避免在组件里散落魔法字符串。 */
export const DESCRIPTOR_PATTERNS = {
  id: /\bid\s*:\s*["']([^"']+)["']/,
  name: /\bname\s*:\s*["']([^"']+)["']/,
  mode: /\bmode\s*:\s*["'](http|browser)["']/
} as const
