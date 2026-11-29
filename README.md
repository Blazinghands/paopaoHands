# PaopaoHands（泡泡之手）

一个可自托管的自动化签到引擎：在服务器上不间断执行网页签到任务，提供 Web 面板、OpenCode 插件与 MCP 接口。

## 它解决什么问题

- 站点签到脚本按「任务」配置一次，之后由服务器定时执行。
- 凭证加密存储，不写进日志或代码。
- 每次执行都留下可读结果：想拿到什么、实际拿到什么、是否达成、证据是什么。
- 通过 MCP 接口，任何支持 MCP 的 AI 客户端都能直接管理任务、脚本与凭证。

## 组成

| 包 | 名称 | 作用 |
| --- | --- | --- |
| `packages/server` | `@oac/server` | Fastify + SQLite 调度执行引擎，部署在服务器 |
| `packages/dashboard` | `@oac/dashboard` | React Web 面板，构建后由 server 托管 |
| `packages/plugin` | `opencode-auto-checkin-plugin` | OpenCode 插件：工具、命令与桌面侧栏入口 |
| `packages/mcp` | `paopao-hands-mcp` | MCP Server，供其他 AI 客户端调用 |
| `packages/shared` | `@oac/shared` | 共享类型与 API 路径常量 |

## 快速开始

### 1. 启动引擎

```bash
cp deploy/.env.example deploy/.env
# 编辑 deploy/.env，设置 OAC_AUTH_TOKEN 等
docker compose -f deploy/docker-compose.yml up -d --build
```

面板地址：`http://服务器IP:8787/?token=<OAC_AUTH_TOKEN>`

### 2. 本地开发

```bash
npm install
npm run build
npm run dev:server
```

### 3. 使用 MCP Server

先确认引擎可访问，然后配置环境变量：

- `PAOPAO_HANDS_SERVER_URL`：引擎地址，例如 `http://localhost:8787` 或 `https://example.com/paopao`
- `PAOPAO_HANDS_TOKEN`：面板/API 令牌
- `PAOPAO_HANDS_TIMEOUT_MS`：单次请求超时，默认 20000

> MCP 连接的是使用者自己的引擎，默认本机 `http://localhost:8787`；不要使用开发者的服务器地址或令牌。

在客户端配置中注册 stdio MCP Server：

```json
{
  "mcpServers": {
    "paopao-hands": {
      "command": "npx",
      "args": ["-y", "paopao-hands-mcp"],
      "env": {
        "PAOPAO_HANDS_SERVER_URL": "https://example.com/paopao",
        "PAOPAO_HANDS_TOKEN": "你的令牌"
      }
    }
  }
}
```

如果本地是源码运行：

```json
{
  "mcpServers": {
    "paopao-hands": {
      "command": "node",
      "args": ["<项目目录>/packages/mcp/dist/index.js"],
      "env": {
        "PAOPAO_HANDS_SERVER_URL": "https://example.com/paopao",
        "PAOPAO_HANDS_TOKEN": "你的令牌"
      }
    }
  }
}
```

## MCP 工具

| 工具 | 作用 |
| --- | --- |
| `paopao_status` | 引擎健康状态与任务摘要 |
| `paopao_list_tasks` | 列出全部任务 |
| `paopao_list_scripts` | 列出可用脚本 |
| `paopao_create_task` | 创建任务，支持目标值与证据关键词 |
| `paopao_run_task` | 手动触发任务 |
| `paopao_toggle_task` | 启用/停用任务 |
| `paopao_delete_task` | 删除任务 |
| `paopao_task_logs` | 查看运行日志 |
| `paopao_save_secret` | 保存加密凭证 |
| `paopao_list_secrets` | 列出凭证名称 |
| `paopao_stats` | 执行统计 |
| `paopao_preview_cron` | 预览 cron 未来运行时间 |
| `paopao_script_guide` | 返回脚本规范与最小示例 |

所有写操作都通过远程引擎 API 完成，凭证值不会由 MCP Server 落盘或打印。

## 编写脚本

脚本是 ESM 模块，默认导出 `{ descriptor, async run(ctx) }`。与面板「获取生成提示词」中给出的规范一致。

```js
export default {
  descriptor: {
    id: "example-http",
    name: "示例 HTTP 签到",
    mode: "http",
    summary: "带 Cookie 请求签到接口并识别成功标志",
    credentials: [{ key: "COOKIE", label: "Cookie", type: "password", required: true }],
    params: []
  },
  async run(ctx) {
    ctx.http.setCookieHeader(ctx.secrets.COOKIE);
    const res = await ctx.http.post("https://example.com/api/checkin", {});
    const text = res.text ?? JSON.stringify(res.json ?? {});
    ctx.log(text);
    if (/success|成功/i.test(text)) return ctx.goal(text);
    if (/already|已签/i.test(text)) return { status: "already", message: "今日已签", logs: text };
    return { status: "failed", message: "未识别成功标志，请检查 Cookie 是否过期", logs: text };
  }
};
```

`ctx.goal(value)` 会把 `value` 作为实际达成值写回运行记录，供面板结果卡与目标判定使用。

## 部署建议

- 容器只把 `127.0.0.1:8787` 暴露给本机，通过 Nginx 反向代理到公网域名。
- 面板与 API 使用 Bearer Token 或 `?token=` 鉴权。
- 凭证使用 AES-256-GCM 加密，密钥保存在数据目录的 `.key` 文件中。
- 运行历史默认保留 3 天，可在服务端配置。

## 项目结构

```text
packages/
  shared/     共享类型与 API 路径
  server/     调度执行引擎与 REST API
  dashboard/  Web 面板
  plugin/     OpenCode 插件
  mcp/        MCP Server
deploy/       Dockerfile、compose、systemd、自定义脚本
docs/         脚本规范与 UI 调研
```

## 上传到 GitHub

```bash
git init
git add .
git commit -m "feat: PaopaoHands automated check-in engine"
git branch -M main
git remote add origin https://github.com/<你的账号>/paopaoHands.git
git push -u origin main
```

注意：不要把 `deploy/.env`、`data/`、token 或 Cookie 提交到仓库。

## License

MIT

