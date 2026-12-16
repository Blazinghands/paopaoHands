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
  "- ctx.http.request(method, url, body?, options?)：发起 HTTP 请求，返回 { status, data, headers }，其中 data 是响应文本；method 只能是 \"GET\" 或 \"POST\"，options 支持 { headers?, timeoutMs? }。",
  "- ctx.http.get(url, options?) / ctx.http.post(url, body?, options?)：request 的快捷方法。",
  "- ctx.browser()：mode 为 browser 时使用，返回 BrowserSession 对象 { browser, context, page, close() }。先 const session = await ctx.browser()，再用 session.page（Playwright Page）操作，最后务必在 finally 中 await session.close()。它启动的是服务器内置的无头 Chromium，由脚本自动执行固定步骤：不是 AI Agent，也不依赖用户本机浏览器或用户本机登录状态；每次运行都是全新会话，需要登录时必须在凭证里提供 COOKIE / STORAGE_STATE / USERNAME / PASSWORD 等并由脚本注入或自行登录。",
  "- ctx.secrets：已关联凭证的明文键值对象，例如 ctx.secrets.COOKIE。",
  "- ctx.params：任务表单参数键值对象，例如 ctx.params.url。",
  "- ctx.log(...args)：写入运行日志，可多次调用；失败时保留证据文本。",
  "- ctx.state：跨运行持久化的键值存储，使用 await ctx.state.get(key) / await ctx.state.set(key, value)。",
  "- ctx.signal：AbortSignal；长时间操作应检查 ctx.signal.aborted 以支持取消。",
  "- ctx.goal(value)：记录本次实际达成值（achievedValue），返回 void；它不是 return 值，调用后仍需 return { status: \"success\", message, achievedValue }。引擎会用它和任务配置的 targetValue / targetKeyword 比对，决定 goalAchieved。",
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
  "    const text = res.data ?? \"\"",
  "    ctx.log(res.status, text)",
  "    if (/success|成功/i.test(text)) {",
  "      const goal = text.slice(0, 120)",
  "      ctx.goal(goal)",
  "      return { status: \"success\", message: \"签到成功\", logs: text, achievedValue: goal }",
  "    }",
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
  "    const session = await ctx.browser()",
  "    try {",
  "      const page = session.page",
  "      await page.goto(ctx.params.url)",
  "      await page.getByText(\"签到\").click()",
  "      const text = await page.locator(\"body\").innerText()",
  "      ctx.log(text)",
  "      if (/Check-in successful/i.test(text)) {",
  "        ctx.goal(\"Check-in successful\")",
  "        return { status: \"success\", message: \"签到成功\", logs: text, achievedValue: \"Check-in successful\" }",
  "      }",
  "      if (/already signed/i.test(text)) return { status: \"already\", message: \"今日已签\", logs: text }",
  "      return { status: \"failed\", message: \"未找到成功标志，请检查页面结构或登录状态\", logs: text }",
  "    } finally {",
  "      await session.close()",
  "    }",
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
  '  "task": {"name":"任务名称","params":{"url":"..."},"targetValue":"预期结果，例如 $5 或 签到成功","targetKeyword":"稳定出现的短文字，例如 签到成功（不要写整句）"},',
  '  "credentialHelp": "一句话说明用户需要准备什么登录信息（已经在首次运行时自动获取的，也要写清楚用的是哪种登录方式）",',
  '  "generatedSecrets": {"COOKIE": "首次实际运行时从浏览器/接口自动获取到的登录凭证；没拿到就留空，不要编造"},',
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
  "4. credentials 只声明字段，不要把真实凭证写死在代码、descriptor 或 notes 里；你在首次实际运行中获取到的凭证值放进 meta.generatedSecrets（键名与 credentials 的 key 一致），面板会加密保存并自动关联到任务。",
  "5. 无法确定的接口地址、选择器不要编造；在 notes 中说明，并让失败信息给出下一步排查建议。",
  "6. 只返回 success / already / failed 三种状态；失败时 message 必须包含「发生了什么 + 怎么修」。",
  "7. 返回前必须按「首次真实运行与自测」执行：先用你的工具实际运行并通过，再把凭证放进 meta.generatedSecrets；在 meta.notes 中写明实际运行/自测了哪些步骤，以及未能实际运行的部分。",
  "8. meta.task.targetKeyword 只写一段能在结果里稳定命中的短文字（尽量不超过 20 字，如「签到成功」「已领取」）；不要写解释句、不要带「或 / 例如」；无法确定时留空字符串。",
  "9. 用户可能不懂技术，也可能是第一次用：缺少登录信息、网址或页面元素时，必须返回 failed，并用大白话写清「缺什么、去哪里找、怎么填」，不要只写技术报错。",
  "10. generatedSecrets 没有获取到时必须留空对象 {}，绝不编造；不要要求用户自己去开发者工具里翻 Cookie，需要登录时优先由你在浏览器工具里带着用户完成一次登录并自动保存凭证。"
].join("\n")

/**
 * 根据用户填写的任务信息生成自包含提示词。
 * 只描述目标与约束，具体的页面选择器、接口地址由 AI 阅读页面后决定。
 */
export function buildGenerationPrompt(input: PromptInput): string {
  const lines = [
    "请为「泡泡之手」自动签到引擎编写一个可直接运行的脚本，并先在你自己的工具里实际运行通过。",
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
    "2. 需要登录时，不要写死账号密码。在 descriptor.credentials 中声明 USERNAME、PASSWORD、COOKIE、STORAGE_STATE 等字段，运行时通过 ctx.secrets 读取；真实值不要写进代码，而是按下面流程放进 meta.generatedSecrets。",
    "3. 所有可能变化的地址、参数放进 descriptor.params，并给出合理默认值。",
    "4. 成功与「今天已经签到」要分开返回 success 和 already；失败时 message 写清发生了什么、用户该怎么修。",
    "5. 不要编造页面文案、接口地址或选择器；不确定的地方在注释里说明，并让失败信息可排查。",
    "6. 脚本只负责站点动作；定时、重试、通知由引擎处理，不要在代码里写定时器。",
    "7. 把用户当成不懂技术的长辈：运行失败时用大白话告诉用户「缺什么、去哪里找、复制什么、填到哪里」，不要只输出 HTTP 状态码或技术术语。",
    "",
    "## 首次真实运行并自动获取登录凭证（必须优先做）",
    "1. 不要只做 mock 自测：请用你可用的终端执行工具、浏览器自动化工具或浏览器操作工具，实际跑一遍你写的脚本（或等价步骤）访问目标网站，完成一次真实签到/领取，确认能得到 success 或 already。",
    "2. 如果网站需要登录：用你的浏览器工具打开登录页，先看是否已经是登录状态；需要用户操作时（例如扫码、输验证码、账密），就在你打开的这个浏览器里请用户完成一次登录，用户登录后你继续，不要让用户自己去开开发者工具翻 Cookie。",
    "3. 登录后，从你的浏览器会话里取出脚本需要的凭证（Cookie、Storage State、token 等，键名与 descriptor.credentials 一致），保存下来并实际运行脚本确认通过。",
    "4. 把真实获取到的凭证值写入 meta.generatedSecrets（对象，键名与 credentials 的 key 一致）；不要写进代码、descriptor、notes 或解释文字。面板会自动加密保存并关联到任务，用户不需要再手动复制。",
    "5. 如果你没有可用的浏览器/执行工具、无法联网、用户没完成登录或网站拒绝访问：如实把拿不到的凭证留空，不要编造，并在 meta.notes 里用大白话写清卡在哪一步、用户还需要做什么；仍然交付可以直接运行的脚本。",
    "",
    "## 信息不全或无法访问网站时（必须遵守）",
    "1. 用户可能不知道网站地址、登录方式、页面结构或成功文案。不要要求用户先回答技术问题，也不要因此拒绝生成；请基于已有信息生成最稳妥、可以直接试运行的脚本。",
    "2. 目标网站为空时，先从任务描述推断站点；仍无法确定就在 descriptor.params 里保留 url 参数并给出合理默认值，脚本缺少网址时用大白话提示用户补充。",
    "3. 用户没说明登录方式或选择「不确定」时，请你自行判断：能公开访问就不登录，优先用 HTTP；页面必须由浏览器渲染或点击时用 browser 模式（服务器内置 Chromium 自动执行固定脚本，不是 AI Agent，每次全新会话、不会读取用户本机浏览器的登录状态；需要登录或反爬时必须声明 COOKIE、STORAGE_STATE 或 USERNAME/PASSWORD 等凭证字段并从 ctx.secrets 读取）。首次登录和凭证获取优先由你在「首次真实运行」里自动完成并放进 meta.generatedSecrets；只有你确实拿不到时，才在 notes 里用大白话说明脚本在服务器自动运行、不需要用户开着浏览器，以及用户需要准备或补填什么登录信息。",
    "4. 缺少关键凭证或参数时，脚本必须返回 failed，并告诉用户去哪里找、复制什么、填到哪个字段；避免让用户看到吓人的英文报错。",
    "5. 不要编造接口地址、页面文案或选择器；只使用用户明确给出的信息。选择器不确定时使用语义定位（getByRole / getByText / 输入框 name），并让失败信息提示用户把页面截图、接口响应或运行日志发回来。",
    "6. 在 meta.notes 里用通俗中文列出所有需要用户确认或补充的事项，不要假装已经看过页面。",
    ...(input.noBrowser
      ? ["7. 用户已说明你无法访问目标网站。请严格按以上限制输出，不要要求用户先补充技术信息；必要时先给一个可试运行的最小脚本，并在 notes 里用大白话说明用户还需要做什么。"]
      : []),
    "",
    "## 首次真实运行与返回前自测（必须）",
    "1. 先完成上面的「首次真实运行并自动获取登录凭证」：用你可用的执行或浏览器工具实际跑通脚本、完成一次真实签到，并拿到需要的登录凭证。只有确实没有执行/浏览器工具时才退而求其次，并且必须如实说明。",
    "2. 真实运行通过后，再用 mock 的 ctx（ctx.secrets / ctx.params / ctx.http / ctx.browser / ctx.log / ctx.state / ctx.signal）检查其余分支：请求拼接、参数缺失、success / already / failed 返回路径。不要只肉眼检查就声称已测试。",
    "3. 自测至少确认：代码语法正确且 default export 为 { descriptor, async run(ctx) }；descriptor 与 meta 一致；所有必填参数和凭证字段都能正确读取；HTTP 响应字段使用 res.status / res.data（不是 res.text / res.json）；browser 模式使用 const session = await ctx.browser(); session.page 并在 finally 中 session.close()；ctx.goal(value) 后 return { status, message, logs, achievedValue }；失败路径返回 failed 且 message 包含「发生了什么 + 怎么修」。",
    "4. 如果当前环境无法真实运行（例如不能联网、没有执行工具或无法访问目标网站），必须如实说明哪些部分没有实际运行、原因和风险，generatedSecrets 留空 {}，并在 meta.notes 中列出「未自测/需用户试运行确认」的具体项；绝对不要谎称测试已通过或编造凭证。",
    "5. 自测过程中发现并修正的问题，在 meta.notes 里简短记录；首次真实运行结果（成功/已签到/未执行）和自测结果也必须写进 meta.notes。",
    "6. 完成首次真实运行与自测，或按第 4 条说明限制后，再按下方格式只输出最终两段内容。",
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

/** 成功标志必须是可以直接 includes 匹配的短文字；描述句（含标点/「或」/过长）不应当作关键词保存。 */
function literalKeyword(value: unknown): string {
  const text = textValue(value)
  if (!text || text.length > 24) return ""
  if (/[。！？；，,;!?]|或者|或|例如/.test(text)) return ""
  return text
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
  generatedSecrets?: Record<string, string>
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
    const credentials = normalizeFields(meta.credentials)
    const rawSecrets = isObject(meta.generatedSecrets) ? meta.generatedSecrets : {}
    const generatedSecrets: Record<string, string> = {}
    for (const field of credentials) {
      const value = textValue(rawSecrets[field.key])
      if (value) generatedSecrets[field.key] = value
    }
    const task = isObject(meta.task) ? meta.task : {}
    const taskParams = isObject(task.params) ? task.params : undefined
    return {
      name: textValue(meta.name) || fallbackName,
      mode: textValue(meta.mode) === "browser" ? "browser" : "http",
      summary: textValue(meta.summary),
      description: textValue(meta.description) || textValue(meta.summary),
      credentials,
      params,
      code,
      ...(textValue(task.name) ? { taskName: textValue(task.name) } : {}),
      ...(taskParams ? { taskParams } : {}),
      ...(textValue(task.targetValue) ? { targetValue: textValue(task.targetValue) } : {}),
      ...(literalKeyword(task.targetKeyword) ? { targetKeyword: literalKeyword(task.targetKeyword) } : {}),
      ...(textValue(meta.credentialHelp) ? { credentialHelp: textValue(meta.credentialHelp) } : {}),
      ...(Object.keys(generatedSecrets).length > 0 ? { generatedSecrets } : {}),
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
