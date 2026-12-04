# PaopaoHands（泡泡之手）

[简体中文](README.md) | [English](README.en.md)

[![M8ven Score](https://m8ven.ai/badge/mcp/blazinghands/paopaohands)](https://m8ven.ai/mcp/blazinghands/paopaohands?s=readme)

PaopaoHands 是一个自托管的网页签到与自动化任务引擎。它按定时或手动方式执行 HTTP / 浏览器脚本，记录任务目标、实际结果和证据，并提供 Web 面板与 MCP Server 两种使用入口。

- 部署在自己服务器或本机，任务由自己的引擎执行。
- 面板用于直接查看、创建和操作任务。
- MCP 用于接入 Agent，让 Agent 查询、创建和运行任务；所有操作都在使用者自己的引擎上执行。
- MCP 默认连接本机引擎，不使用任何第三方共享服务地址或令牌。

## 组成

| 包 | 说明 |
| --- | --- |
| `packages/server` | 常驻引擎：REST API、调度器、执行器、SQLite 存储、SSE 事件、静态面板托管 |
| `packages/dashboard` | Web 面板：React + Vite，构建产物输出到 `packages/server/dist/public` |
| `packages/mcp` | MCP Server：Stdio 传输，向 Agent 暴露任务与脚本管理能力 |
| `packages/plugin` | OpenCode 插件：对话式工具与命令，作为面板之外的补充入口 |
| `packages/shared` | 共享类型与 API 路径常量 |

## 界面预览

以下截图来自本地测试实例，使用模拟数据生成。示例站点、账号、令牌和邮箱均为虚构，不包含真实凭证。

### 总览

今天成功、失败任务提醒、最近 7 天趋势和最近结果。

![总览](docs/screenshots/overview-2026-12.png)

### 自动任务

任务状态、下次运行、最近结果和快捷操作。

![自动任务](docs/screenshots/tasks-2026-12.png)

### 新建任务

两步向导：先选脚本，再填写任务、参数、凭证和运行时间。

![新建任务](docs/screenshots/task-wizard-2026-12.png)

### 脚本库

脚本按卡片展示，详情里查看参数、凭证、示例参数和源码。

![脚本库](docs/screenshots/script-library-2026-12.png)

### 脚本详情

运行参数、需要的凭证和自定义脚本源码。

![脚本详情](docs/screenshots/script-detail-2026-12.png)

### 执行记录

按任务和结果筛选，打开详情查看这次拿到了什么、是否达成以及关键过程。

![执行记录](docs/screenshots/run-history-2026-12.png)

### 执行统计

完成率、成功/已签到/失败分布、最近 7 天趋势和各脚本表现。

![执行统计](docs/screenshots/execution-stats-2026-12.png)

### 凭证库

凭证按卡片展示，密码和 Cookie 默认遮挡。

![凭证库](docs/screenshots/credentials-2026-12.png)

### 凭证详情

点开凭证后逐字段查看，眼睛按钮只显示当前字段，可复制或编辑。

![凭证详情](docs/screenshots/credential-detail-2026-12.png)

## 环境要求

- Node.js >= 22.5（使用 `node:sqlite`）
- npm
- Docker / Docker Compose（服务器部署方式需要）
- Chromium（仅在运行 `mode: "browser"` 的脚本时需要）

## 部署

### 方式一：服务器部署（Docker Compose）

1. 克隆仓库并进入目录：

```bash
git clone https://github.com/Blazinghands/paopaoHands.git
cd paopaoHands
```

2. 准备配置：

```bash
cp deploy/.env.example deploy/.env
```

编辑 `deploy/.env`，至少设置：

- `OAC_AUTH_TOKEN`：面板和 API 的访问令牌，请替换为随机长字符串。
- `OAC_ENCRYPTION_KEY`：可选；不填时引擎会在数据目录自动生成。

3. 启动：

```bash
docker compose -f deploy/docker-compose.yml up -d --build
```

容器默认把 `8787` 绑定到 `127.0.0.1`。如需公网访问，请在前置 Nginx / Caddy 上配置反向代理和 HTTPS，不要把 API 直接暴露到公网。面板静态资源按 `/paopao/` 子路径构建，反向代理时把 `/paopao/` 转发到 `http://127.0.0.1:8787`。

4. 打开面板：

```
https://你的域名/paopao/?token=你的OAC_AUTH_TOKEN
```

如果只是本机访问，使用：

```
http://localhost:8787/paopao/?token=你的OAC_AUTH_TOKEN
```

### 方式二：本地部署（Node.js）

```bash
npm install
npm run build
```

设置环境变量后启动：

```bash
OAC_AUTH_TOKEN=你的令牌 npm start
```

Windows PowerShell：

```powershell
$env:OAC_AUTH_TOKEN="你的令牌"
npm start
```

面板地址：

```
http://localhost:8787/paopao/?token=你的OAC_AUTH_TOKEN
```

如需浏览器模式脚本，安装 Chromium 并设置 `CHROMIUM_PATH` 指向可执行文件。

## 配置

引擎通过环境变量配置：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `OAC_AUTH_TOKEN` | 无 | 必填；面板与 API 的 Bearer Token |
| `OAC_ENCRYPTION_KEY` | 自动生成 | 64 位十六进制字符串；用于加密凭证 |
| `OAC_HOST` | `0.0.0.0` | 监听地址 |
| `OAC_PORT` | `8787` | 监听端口 |
| `OAC_DATA_DIR` | `data` | 数据库、凭证、自定义脚本目录 |
| `OAC_TIMEZONE` | `Asia/Shanghai` | 定时任务时区 |
| `OAC_CONCURRENCY` | `4` | 最大并发执行数 |
| `OAC_RUN_RETENTION_DAYS` | `3` | 运行记录保留天数 |
| `CHROMIUM_PATH` | 无 | 浏览器模式脚本使用的 Chromium 路径 |
| `OAC_LLM_BASE_URL` / `OAC_LLM_API_KEY` / `OAC_LLM_MODEL` | 无 | 可选；面板 AI 生成脚本功能 |

凭证在数据库中加密保存，不会写入运行日志。

## 使用面板

打开面板地址后，可以：

- 在「首页」查看今天成功（含已签到）、失败、正在运行和下次运行。
- 在「自动任务」创建任务，查看最近结果和站点链接，手动运行或启停任务。
- 在「执行记录」查看运行历史，打开结果卡查看这次拿到什么、是否达成和关键过程。
- 在「执行统计」查看完成率、按天运行趋势与各脚本表现。
- 在「脚本库」和「凭证库」浏览脚本与凭证，点开详情查看参数、源码或具体字段值。
- 在「设置」切换跟随系统 / 浅色 / 深色主题，查看面板地址与令牌状态。

创建任务使用两步向导：选择脚本、设置任务并保存。任务表单中的「目标值」和「证据关键词」用于判定结果是否达成。

## 使用 MCP Server

MCP Server 是标准 Stdio 服务，供 Agent 客户端启动。每个使用者连接自己的 PaopaoHands 引擎。

环境变量：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PAOPAO_HANDS_SERVER_URL` | `http://localhost:8787` | 自己的引擎地址；若面板在子路径下，需包含该子路径 |
| `PAOPAO_HANDS_TOKEN` | 无 | 调用工具时必填；与 `OAC_AUTH_TOKEN` 相同。缺失时服务仍会启动，工具会返回明确的配置提示而不是崩溃 |
| `PAOPAO_HANDS_TIMEOUT_MS` | `20000` | 单次 HTTP 请求超时，范围 1000–120000 |

OpenCode 配置示例：

```json
{
  "mcp": {
    "servers": {
      "paopao-hands": {
        "type": "local",
        "command": ["node", "<项目目录>/packages/mcp/dist/index.js"],
        "environment": {
          "PAOPAO_HANDS_SERVER_URL": "http://localhost:8787",
          "PAOPAO_HANDS_TOKEN": "你的令牌"
        }
      }
    }
  }
}
```

Claude Desktop 配置示例：

```json
{
  "mcpServers": {
    "paopao-hands": {
      "command": "node",
      "args": ["<项目目录>/packages/mcp/dist/index.js"],
      "env": {
        "PAOPAO_HANDS_SERVER_URL": "http://localhost:8787",
        "PAOPAO_HANDS_TOKEN": "你的令牌"
      }
    }
  }
}
```

`paopao_status` 工具会返回健康状态、任务摘要和引擎地址。Agent 可以把面板地址提供给用户，用于直接查看和操作。

### MCP 工具

| 工具 | 用途 |
| --- | --- |
| `paopao_status` | 引擎状态、失败任务、任务摘要与下次运行 |
| `paopao_list_tasks` | 按名称或状态列出任务 |
| `paopao_list_scripts` | 列出可用脚本、模式、参数与凭证要求 |
| `paopao_list_secrets` | 列出凭证名称、字段与引用它的任务（永不返回值） |
| `paopao_list_runs` | 查看最近运行，或按 runId 查看单次结果与日志末尾 |
| `paopao_stats` | 查看完成率、成功/已签到/失败与按脚本表现 |
| `paopao_preview_cron` | 预览 cron 的下几次运行时间 |
| `paopao_create_task` | 创建任务：名称或脚本 ID 均可，自动匹配脚本模式与凭证 |
| `paopao_update_task` | 修改任务参数、定时、凭证或目标 |
| `paopao_set_task_enabled` | 明确启用或停用任务（不再盲目切换） |
| `paopao_run_task` | 手动触发任务，可等待执行完成并返回日志末尾 |
| `paopao_delete_task` | 删除任务 |
| `paopao_save_secret` | 新建或合并更新凭证（值加密存储） |
| `paopao_trial_script` | 用参数试运行脚本，不创建任务 |
| `paopao_script_guide` | 获取脚本规范与最小示例 |

所有工具都返回结构化结果和中文摘要；失败时返回可执行的修复建议，不会让 MCP 连接中断。任务、脚本和凭证都可以用名称或 ID 指定，名称有歧义时会列出候选。

## 编写脚本

脚本是 ESM 模块，`default export` 一个 `{ descriptor, async run(ctx) }` 对象。不依赖外部包，不读写文件，所有输入来自 `ctx`。完整规范可通过面板的「获取生成提示词」或 MCP 工具 `paopao_script_guide` 获取。

最小示例：

```js
export default {
  descriptor: {
    id: "example-http",
    name: "示例 HTTP 签到",
    mode: "http",
    summary: "带 Cookie 请求签到接口并识别结果",
    credentials: [{ key: "COOKIE", label: "Cookie", type: "password", required: true }],
    params: []
  },
  async run(ctx) {
    ctx.http.setCookieHeader(ctx.secrets.COOKIE)
    const res = await ctx.http.post("https://example.com/api/checkin", {})
    const text = res.text ?? JSON.stringify(res.json ?? {})
    ctx.log(text)
    if (/success|成功/i.test(text)) {
      ctx.goal("签到成功")
      return { status: "success", message: "签到成功", logs: text }
    }
    if (/already|已签/i.test(text)) return { status: "already", message: "今天已签到" }
    return { status: "failed", message: "未识别成功标志，请检查 Cookie", logs: text }
  }
}
```

`ctx.goal(value)` 用于记录本次实际达成的目标值，本身没有返回值。调用后必须显式 `return { status: "success", ... }`，引擎才会把这次运行标记为成功，并用目标值与证据关键词判断是否达成。

## 开发

```bash
npm install
npm run build
npm run typecheck
npm run dev:server
npm run dev:dashboard
```

`npm run build` 按顺序构建 shared、dashboard、server、plugin、mcp。Dashboard 产物写入 `packages/server/dist/public`，由服务器引擎托管。

## 项目结构

```
packages/
  shared/      共享类型与 API 常量
  server/      引擎、调度、执行、REST API、存储
  dashboard/   Web 面板
  plugin/      OpenCode 插件
  mcp/         MCP Server
deploy/
  Dockerfile
  docker-compose.yml
  scripts/     自定义签到脚本示例
docs/
  SCRIPT_SPEC.md
  UI_RESEARCH.md
```

## M8ven

本项目收录于 [M8ven MCP Trust Index](https://m8ven.ai/mcp/blazinghands/paopaohands)。M8ven 会读取 GitHub 公开源码，列出 MCP 暴露的工具、环境变量和静态检查结果；页面评级反映项目成熟度与可验证程度，不等同于安全认证。徽章会随目录重新扫描自动更新。

## 许可证

MIT。详见 `LICENSE`。
