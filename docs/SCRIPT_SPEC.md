# 签到脚本编写规范（SCRIPT_SPEC）

本文件既是文档，也是可直接复制给外部 AI 的提示词：把「本规范 + 你的任务描述」发给 AI，让它产出一份脚本代码。面板的「脚本库 → 按场景生成脚本」会生成带 `PAOPAO_META_V1` / `PAOPAO_CODE_V1` 标记的完整提示词，AI 按格式返回后可整段粘贴识别；也可以把纯代码粘贴到「脚本库 → 手写脚本」。生成的代码会经过语法与默认导出校验。MCP 客户端可调用 `paopao_script_guide` 获取同一份规范。

## 1. 脚本形态

脚本是一个 ESM 模块（`.mjs` / `.js`），必须默认导出一个包含 `descriptor` 与 `async run(ctx)` 的对象：

```js
export default {
  descriptor: { ... },
  async run(ctx) { ... }
}
```

禁止 import 本地模块、禁止顶层副作用（顶层定义常量和纯函数可以）。每次执行都会重新加载模块。

## 2. descriptor 字段

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | string | 是 | 小写字母、数字、连字符、下划线；不超过 64 字符且以字母/数字开头；不可与内置 `http-generic`、`browser-generic`、`ping` 重名 |
| `name` | string | 是 | 面板显示名称 |
| `mode` | `"http"` 或 `"browser"` | 是 | 执行模式 |
| `summary` | string | 是 | 一句话说明 |
| `credentials` | FieldDescriptor[] | 是 | 需要的密钥字段，每项 `{ key, label, type, required?, options?, placeholder? }`，`type` 常用 `password` |
| `params` | FieldDescriptor[] | 是 | 任务参数，字段结构同上，`type` 可用 `text` / `number` / `boolean` / `select` |

可选字段：`description`、`paramsSchema`、`builtin`（用户脚本不要设置）。密钥值只从 `ctx.secrets[key]` 读取，永远不要写入日志或返回值。

## 3. ScriptContext API

| API | 说明 |
| --- | --- |
| `ctx.http.request(method, url, body?, options?)` | 发起请求，返回 `{ status, data, headers }` |
| `ctx.http.get(url, options?)` / `ctx.http.post(url, body?, options?)` | 快捷方法；`options` 可含 `headers`、`timeoutMs` |
| `ctx.http.setCookieHeader(cookie)` | 为后续请求设置共用 Cookie |
| `ctx.secrets` | 密钥对象，如 `ctx.secrets.COOKIE` |
| `ctx.params` | 任务参数对象，如 `ctx.params.url` |
| `ctx.log(line)` | 写一行运行日志（SSE 实时可见） |
| `ctx.goal(value)` | 可选：上报本次执行达成/获得的「可验证目标值」，如 `"$5"`、`"2500000 额度"`、`"已领 100 积分"`。引擎会写入运行记录的 `achievedValue` |
| `ctx.state.get(key)` / `ctx.state.set(key, value)` | 脚本级持久化状态（异步） |
| `ctx.signal` | `AbortSignal`，用于响应取消与超时 |
| `ctx.browser()` | 仅 `browser` 模式：返回 `{ browser, context, page, close() }`，必须在 `finally` 中 `await session.close()` |

### 目标值判定（`goalAchieved`）

任务可设置「期望目标值」`targetValue` 与「目标关键字」`targetKeyword`。引擎按以下优先级判定：

1. 脚本调用了 `ctx.goal(value)`：`achievedValue = value`；若 `targetValue` 为空、或 `value` 包含 `targetValue`、或 `targetKeyword` 为空、或 `(value + message + logs)` 包含 `targetKeyword`，则 `goalAchieved = true`。
2. 未调用 `ctx.goal` 但 `targetKeyword` 非空且出现在 message 或日志中：`achievedValue = targetValue || targetKeyword`，`goalAchieved = true`。
3. 其余情况：`achievedValue = ""`，`goalAchieved = false`。

## 4. run(ctx) 返回值

`run(ctx)` 返回（或 async 解析为）对象：

```js
{ status: "success" | "already" | "failed", message: string, logs?: string }
```

试运行与运行记录的结果为 `{ status, message, logs, achievedValue, goalAchieved }`：`logs` 由引擎收集 `ctx.log`（以及返回值里可选的 `logs`）自动生成。
`status` 含义：`success` 本次完成；`already` 今天已完成/已签到；`failed` 失败。

## 5. 最小 HTTP 示例

```js
export default {
  descriptor: {
    id: "minimal-http",
    name: "最小 HTTP 示例",
    mode: "http",
    summary: "请求签到接口并按关键字判定结果",
    credentials: [{ key: "COOKIE", label: "Cookie", type: "password", required: true }],
    params: [{ key: "url", label: "签到地址", type: "text", required: true }]
  },
  async run(ctx) {
    const url = String(ctx.params.url || "")
    if (!url) return { status: "failed", message: "缺少签到地址" }
    ctx.http.setCookieHeader(String(ctx.secrets.COOKIE || ""))
    const res = await ctx.http.post(url, {}, { timeoutMs: 20000 })
    const text = String(res.data == null ? "" : res.data)
    ctx.log("HTTP " + res.status + " " + text.replace(/\s+/g, " ").slice(0, 200))
    if (text.includes("已签到")) return { status: "already", message: "今日已签到" }
    if (res.status >= 200 && res.status < 300) {
      ctx.goal("签到成功")
      return { status: "success", message: "签到成功" }
    }
    return { status: "failed", message: "HTTP " + res.status }
  }
}
```

## 6. 最小浏览器示例

```js
export default {
  descriptor: {
    id: "minimal-browser",
    name: "最小浏览器示例",
    mode: "browser",
    summary: "打开页面、点击签到按钮并按页面文字判定结果",
    credentials: [{ key: "COOKIE", label: "Cookie", type: "password" }],
    params: [
      { key: "url", label: "页面地址", type: "text", required: true },
      { key: "clickSelector", label: "点击选择器", type: "text" }
    ]
  },
  async run(ctx) {
    const url = String(ctx.params.url || "")
    if (!url) return { status: "failed", message: "缺少页面地址" }
    const session = await ctx.browser()
    try {
      const cookie = String(ctx.secrets.COOKIE || "")
      if (cookie) {
        let domain = ""
        try { domain = new URL(url).hostname } catch (e) {}
        const cookies = cookie.split(";").map(function (part) {
          const i = part.indexOf("=")
          if (i <= 0) return null
          return { name: part.slice(0, i).trim(), value: part.slice(i + 1).trim(), domain: domain, path: "/" }
        }).filter(Boolean)
        if (cookies.length) await session.context.addCookies(cookies)
      }
      await session.page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 })
      const selector = String(ctx.params.clickSelector || "")
      if (selector) await session.page.locator(selector).first().click({ timeout: 10000 })
      const text = await session.page.locator("body").innerText()
      ctx.log("页面文本：" + text.replace(/\s+/g, " ").slice(0, 200))
      if (text.includes("已签到")) return { status: "already", message: "今日已签到" }
      if (text.includes("签到成功")) {
        ctx.goal("签到成功")
        return { status: "success", message: "签到成功" }
      }
      return { status: "failed", message: "未找到成功关键字" }
    } finally {
      await session.close()
    }
  }
}
```

## 7. 交给外部 AI 生成代码

把本文件全文作为系统提示词，再附上一句任务描述，例如：

```text
任务描述：每天 9 点请求 https://example.com/api/checkin，带 Cookie 签到；响应 JSON 的 data.quota 字段是本次获得的额度，请通过 ctx.goal 上报；响应含「重复」视为已签到。
```

AI 应当只输出一个完整的 ESM 脚本代码块（含 descriptor 与 run）。把该代码原样粘贴到 Web 面板「脚本」页保存，随后在创建任务时填写 cron、关联密钥，并可选填写 targetValue / targetKeyword 以便引擎核验目标是否达成。
