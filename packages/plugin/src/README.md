# src 说明

- `index.ts`：server part。用 `Plugin.define` 注册 `checkin.*` 工具、`checkin-status` / `checkin-run` / `checkin-create` 命令，以及 `AutoCheckin` RPC 实现。通过 `fetch` 调用远程签到引擎的 REST API。
- `rpc.ts`：用 `Rpc.define` 定义的 RPC 契约（`status` / `list` / `run` 方法与 `runFinished` 事件）。

更完整的加载配置与工具/命令说明见包根目录的 `README.md`。

快速加载示例：

```jsonc
{
  "plugins": [
    {
      "package": "./plugins/opencode-auto-checkin-plugin",
      "options": { "serverUrl": "https://your-engine.example.com", "token": "..." }
    }
  ]
}
```
