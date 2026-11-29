# paopao-hands-mcp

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
| `PAOPAO_HANDS_TOKEN` | 是 | - | 引擎面板 Token，对应服务端 `OAC_AUTH_TOKEN` |
| `PAOPAO_HANDS_TIMEOUT_MS` | 否 | `20000` | 单次请求超时（毫秒） |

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
| `paopao_status` | 引擎健康状态、启用任务数、失败数、下次运行时间 |
| `paopao_list_tasks` | 列出全部任务 |
| `paopao_list_scripts` | 列出可用脚本及其参数、凭证字段 |
| `paopao_create_task` | 创建定时任务（名称/脚本/cron/参数/凭证/目标值） |
| `paopao_run_task` | 立即触发任务 |
| `paopao_toggle_task` | 启用或停用任务 |
| `paopao_delete_task` | 删除任务 |
| `paopao_task_logs` | 查看单次运行或任务最近运行日志 |
| `paopao_save_secret` | 保存或更新凭证（值会加密存储） |
| `paopao_list_secrets` | 列出凭证名称（不返回明文） |
| `paopao_stats` | 运行统计：总数、成功率、按脚本表现 |
| `paopao_preview_cron` | 预览 cron 未来 1-10 次运行时间 |
| `paopao_script_guide` | 返回自包含脚本规范与最小示例，便于生成脚本 |

## 典型用法

在 MCP 客户端中直接说：

- “列出泡泡之手上的任务”
- “帮我新建一个每天 8 点的易破解签到任务，目标值是获得积分”
- “看一下 AI.atyou 最近一次运行的结果和证据”
- “给我一份写签到脚本的规范”

## License

MIT