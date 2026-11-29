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

/** 复制给外部 AI 的提示词：自包含，要求只输出 JS 代码。 */
export const GENERATION_PROMPT: string = [
  "请为「泡泡之手」签到引擎编写一个脚本。严格遵循下面的规范，只输出可直接运行的 JavaScript 代码：不要 Markdown 代码块，不要解释，不要多余文字。",
  "",
  SCRIPT_SPEC,
  "",
  "现在根据上面的规范输出脚本代码。再次强调：只输出 JS 代码本身，不要用代码块包裹，不要写任何说明。"
].join("\n")

/** 供粘贴脚本的描述符预览使用，避免在组件里散落魔法字符串。 */
export const DESCRIPTOR_PATTERNS = {
  id: /\bid\s*:\s*["']([^"']+)["']/,
  name: /\bname\s*:\s*["']([^"']+)["']/,
  mode: /\bmode\s*:\s*["'](http|browser)["']/
} as const
