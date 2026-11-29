# opencode-auto-checkin-plugin

OpenCode V2 插件：在本地 OpenCode 中用工具与命令，通过 HTTP 管理**部署在服务器上的签到自动化引擎**。
插件本身运行在本地 OpenCode server 内，不会启动本地引擎进程。

## 加载

在 `opencode.jsonc` 中用对象形式配置（可传 `serverUrl` / `token`）：

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    {
      "package": "./plugins/opencode-auto-checkin-plugin",
      "options": {
        "serverUrl": "https://your-engine.example.com",
        "token": "your-bearer-token"
      }
    }
  ]
}
```

也可以用相对路径直接加载插件目录（此时没有 `options`，使用默认值）：

```jsonc
{
  "plugins": ["./plugins/opencode-auto-checkin-plugin"]
}
```

配置说明：

- `serverUrl`：远程签到引擎地址，默认 `http://127.0.0.1:8787`。
- `token`：可选。非空时会以 `Authorization: Bearer <token>` 发送到远程引擎。
- 所有请求都使用 `@oac/shared` 中定义的 `API` 路径（`/api/health`、`/api/tasks` 等）。

## 工具（Code Mode 命名空间 `checkin`）

| 工具 | 作用 |
| --- | --- |
| `checkin.status` | GET `/api/health` + `/api/tasks`，返回启用数、失败数、下次运行等中文摘要；远程不可用时回退到 `ctx.storage` 缓存 |
| `checkin.list` | GET `/api/tasks`，列出全部任务 |
| `checkin.scripts` | GET `/api/scripts`，列出可用脚本及其凭证/参数字段 |
| `checkin.create` | POST `/api/tasks`，入参 `name` / `scriptId` / `cron`（必填），可选 `mode` / `timezone` / `enabled` / `secretId` / `params` / `timeoutMs` / `retries` / `targetValue` / `targetKeyword`（目标值与目标关键字，便于在日志里验证执行结果） |
| `checkin.run` | POST `/api/tasks/:id/run`，手动触发；触发后会发出 `runFinished` RPC 事件 |
| `checkin.toggle` | POST `/api/tasks/:id/toggle`，启用/停用任务 |
| `checkin.remove` | DELETE `/api/tasks/:id`，删除任务 |
| `checkin.logs` | 传 `runId` 查单次运行日志，或传 `taskId` 查该任务运行记录（`limit` 可选） |
| `checkin.secret` | POST `/api/secrets`，保存凭证（`name` + `values`） |
| `checkin.generate` | POST `/api/ai/generate`，获取生成脚本的提示词/规范或（若服务端配置了 LLM）生成脚本草稿；可 `save` / `createTask` 一步落地 |

所有工具都会把 HTTP/网络错误转成可读的中文文本返回（不抛裸异常），并把 `context.signal` 传给 `fetch` 以支持取消。

## 命令

| 命令 | 说明 |
| --- | --- |
| `/checkin-status` | 查看引擎状态与任务列表、下次运行时间 |
| `/checkin-run` | 手动触发任务；可带任务 ID，未带时先从状态里选择 |
| `/checkin-create` | 按脚本引导收集信息并新建签到任务 |
| `/checkin-script` | 一句话描述任务，生成可执行脚本（可选保存并建任务） |

命令只向当前会话注入指令文本，由模型调用上面的工具完成实际操作（`ctx.session.prompt`）。

## RPC

`./rpc` 导出 `AutoCheckin` 契约（`Rpc.define`）：

- 方法 `status`（摘要）、`list`（`Task[]` 形状）、`run`（入参 `taskId`，出参 `runId`）。
- 事件 `runFinished`（`taskId` / `status` / `message`，事件数据为 object）。

外部客户端可用 `client.rpc(AutoCheckin)` 调用，其他插件可用 `context.client.rpc(AutoCheckin)`。


## Desktop GUI 入口（./gui-experimental）

插件提供 OpenCode Desktop GUI part，把**服务器上的完整 Web 面板直接内嵌到侧边栏**，不是只有一个跳转按钮：

- **侧边面板**：固定「泡泡之手」标签，面板内嵌真实 Web 面板，可直接查看任务、运行日志、密钥，创建/触发/启停/删除签到任务。
- **标题栏胶囊**：「签到 / Check-in」按钮，点击用系统浏览器打开同一面板。
- **会话面板菜单**：侧栏 `+` 菜单中的「泡泡之手」。
- **命令面板**：`Paopao Hand: Open dashboard`（中文「打开签到面板」）。

实现方式：GUI 的 `main(ctx)` 用 Electron `WebContentsView` 创建嵌入页，窗口侧 `ctx.embeds.View` 显示；两端通过 `Ipc` 同步 embed id。URL 由 `serverUrl` / `token` 选项生成，token 不会写入日志。
