# paopao-hands-mcp

[![M8ven Score](https://m8ven.ai/badge/mcp/blazinghands/paopaohands)](https://m8ven.ai/mcp/blazinghands/paopaohands?s=readme)

PaopaoHands（泡泡之手）的 Model Context Protocol 服务端。
它把远程签到引擎的 REST API 封装成 MCP 工具，让 Claude Desktop、OpenCode、Cursor 等 MCP 客户端直接用自然语言管理签到任务。

## 前置条件

- Node.js >= 22.5
- 一个正在运行的 PaopaoHands 引擎（默认 `http://localhost:8787`）
- 引擎面板 Token（`OAC_AUTH_TOKEN`）

> 本 MCP 只连接你自己的引擎：默认本机 `http://localhost:8787`。请部署自己的 PaopaoHands 引擎后，填写你自己的地址和令牌，不要使用开发者的服务器。

## 安装

```bash
npm install -g paopao-hands-mcp
```

或从源码构建：

```bash
git clone https://github.com/<你的用户名>/paopaoHands.git
cd paopaoHands
npm install
npm run build -w paopao-hands-mcp
```

## 环境变量

| 变量 | 必需 | 默认值 | 说明 |
|---|---|---|---|
| `PAOPAO_HANDS_SERVER_URL` | 否 | `http://localhost:8787` | 引擎地址；若面板部署在子路径，填完整路径，例如 `https://your-domain.example.com/paopao` |
| `PAOPAO_HANDS_TOKEN` | 是 | - | 引擎面板 Token，对应服务端 `OAC_AUTH_TOKEN`。缺失时服务仍可启动，工具会返回配置提示 |
| `PAOPAO_HANDS_TIMEOUT_MS` | 否 | `20000` | 单次请求超时（毫秒），范围 1000–120000 |

> Token 只通过环境变量传递，不要写进配置文件或提交到 Git。

## MCP 客户端配置

### Claude Desktop / Claude Code

```json
{
  "mcpServers": {
    "paopao-hands": {
      "command": "npx",
      "args": ["-y", "paopao-hands-mcp"],
      "env": {
        "PAOPAO_HANDS_SERVER_URL": "http://localhost:8787",
        "PAOPAO_HANDS_TOKEN": "你的面板Token"
      }
    }
  }
}
```

### OpenCode

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "paopao": {
      "type": "local",
      "command": ["npx", "-y", "paopao-hands-mcp"],
      "environment": {
        "PAOPAO_HANDS_SERVER_URL": "http://localhost:8787",
        "PAOPAO_HANDS_TOKEN": "你的面板Token"
      }
    }
  }
}
```

### Cursor / 其他 Stdio MCP 客户端

命令：`paopao-hands-mcp`，环境变量同上。

## 工具列表

| 工具 | 说明 |
|---|---|
| `paopao_status` | 引擎健康状态、启用任务数、失败任务、下次运行时间 |
| `paopao_list_tasks` | 按名称或状态列出任务 |
| `paopao_list_scripts` | 列出脚本、模式、参数与凭证要求 |
| `paopao_list_secrets` | 列出凭证名称、字段和引用任务（不返回值） |
| `paopao_list_runs` | 查看最近运行，或按 runId 查看单次结果与日志末尾 |
| `paopao_stats` | 完成率、成功/已签到/失败和按脚本表现 |
| `paopao_preview_cron` | 预览 cron 未来 1–10 次运行时间 |
| `paopao_create_task` | 创建任务，自动匹配脚本模式与唯一凭证 |
| `paopao_update_task` | 修改任务参数、定时、凭证或目标 |
| `paopao_set_task_enabled` | 明确启用或停用任务 |
| `paopao_run_task` | 立即触发任务，可等待完成并返回日志末尾 |
| `paopao_delete_task` | 删除任务 |
| `paopao_save_secret` | 新建或合并更新凭证（值加密存储） |
| `paopao_trial_script` | 用参数试运行脚本，不创建任务 |
| `paopao_script_guide` | 返回自包含脚本规范与最小示例 |

## 稳定性设计

- **不会因配置错误崩溃**：缺少 Token、引擎地址不合法或网络暂时不可用时，服务保持运行，工具返回中文修复建议。
- **结构化输出**：每个工具同时返回可读摘要和 `structuredContent`，Agent 不必解析大段文本。列表只返回关键字段。
- **名称或 ID 均可**：任务、脚本、凭证支持精确名称和模糊名称；有歧义时返回候选，避免误操作。
- **写操作可预测**：`paopao_set_task_enabled` 使用明确的布尔值，不再盲目切换；创建任务会自动使用脚本的浏览器/HTTP 模式。
- **日志有上限**：单次运行默认只返回末尾 4000 字（可调至 12000），防止上下文被日志淹没。
- **失败不中断会话**：API 错误以 `isError` 结果返回，不会变成协议错误；读取类请求对 429/502/503/504 自动重试。

## 典型用法

在 MCP 客户端中直接说：

- “列出泡泡之手上的任务”
- “帮我新建一个每天 8 点的易破解签到任务，目标值是获得积分”
- “看一下 AI.atyou 最近一次运行的结果和证据”
- “给我一份写签到脚本的规范”

## License

MIT