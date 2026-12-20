# PaopaoHands（泡泡之手）

[简体中文](README.md) | [English](README.en.md)

[![M8ven Score](https://m8ven.ai/badge/mcp/blazinghands/paopaohands)](https://m8ven.ai/mcp/blazinghands/paopaohands?s=readme)

[![License: MIT](https://img.shields.io/badge/license-MIT-147A69?style=flat-square)](LICENSE)
[![Node](https://img.shields.io/badge/node-%E2%89%A522.5-4E63C8?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org/)
[![Docker](https://img.shields.io/badge/docker-compose-2496ED?style=flat-square&logo=docker&logoColor=white)](deploy/)
[![MCP](https://img.shields.io/badge/MCP-22_tools-B87B32?style=flat-square)](packages/mcp/README.md)
[![dsh plugin](https://img.shields.io/badge/DeepSeek_Harness-plugin-4D6BFE?style=flat-square)](packages/dsh-plugin/README.md)
[![GitHub stars](https://img.shields.io/github/stars/Blazinghands/paopaoHands?style=flat-square&color=147A69)](https://github.com/Blazinghands/paopaoHands/stargazers)
[![Last commit](https://img.shields.io/github/last-commit/Blazinghands/paopaoHands?style=flat-square&color=4E63C8)](https://github.com/Blazinghands/paopaoHands/commits/main)
[![Issues](https://img.shields.io/github/issues/Blazinghands/paopaoHands?style=flat-square&color=B87B32)](https://github.com/Blazinghands/paopaoHands/issues)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-B87B32?style=flat-square)](https://github.com/Blazinghands/paopaoHands/pulls)

PaopaoHands 是一个自托管的网页签到与自动化任务引擎。它按计划或手动执行 HTTP / 浏览器脚本，记录每次运行的目标、实际结果和证据，并提供 Web 面板、MCP Server 和 OpenCode 插件三种入口。

- **数据在自己的服务器上**：任务、运行记录和登录信息只存在本地 SQLite，不经过第三方服务。
- **不用写代码也能建任务**：面板用 5 步点选式向导提问，自动生成给 AI 的提示词；把 AI 的回复粘贴回来即可识别、创建脚本并自动试运行。
- **失败能解释**：运行结果会说明发生了什么、实际拿到什么、是否达成，以及下一步怎么修。

## 功能

- 任务：定时 / 一次性 / 手动运行、启停、复制、批量运行、失败重试、通知策略
- 脚本：内置 HTTP / 浏览器脚本，自定义 ESM 脚本，试运行，源码查看；脚本库逐行展示模式、参数、凭证与任务使用情况
- 登录信息：AES-256-GCM 加密保存，日志和 MCP 均不返回值；自动识别凭证过期时间并预估下次手动登录时间，自动任务详情与登录信息页均展示凭证状态与到期时间
- 失败恢复：运行失败时提供目标网站链接；经用户同意后在内嵌登录页完成登录并自动抓取账号密码和 Cookie 加密保存，不同意也可手动填写
- 记录：每次运行的状态、耗时、实际结果、证据和日志
- 统计：完成率、每日趋势、各脚本表现，按配置时区归日
- 界面：中性瓷白底 + 黑色正文（浅色 / 深色 / 跟随系统）。正文与常规信息保持黑 / 深灰；图标、选中态、KPI 与卡片分区使用蓝、天蓝、琥珀、珊瑚、梅紫、玫瑰等点缀，失败 / 过期 / 即将到期等问题状态用醒目色提示；绿色只用于按钮（深松绿主按钮 / 淡绿描边运行按钮 / 朱砂红危险按钮）；中文 / English 切换、滚筒式运行计划、按场景生成脚本；MCP App 控制台与 Web 面板共用同一套衬线字体、瓷白卡片、胶囊按钮与表格样式
- 入口：Web 面板、MCP Server（Stdio + MCP App 交互控制台）、OpenCode 插件、DeepSeek Harness 插件

## 组成

| 包 | 说明 |
|---|---|
| `packages/server` | 常驻引擎：Fastify REST API、cron 调度、执行器、SQLite、SSE、静态面板 |
| `packages/dashboard` | Web 面板：React 19 + Vite 7，构建到 `packages/server/dist/public` |
| `packages/mcp` | MCP Server：22 个工具 + 交互式 MCP App 控制台（仪表盘、图表、任务表单与运行日志），Stdio 传输 |
| `packages/plugin` | OpenCode 插件：对话式工具与命令 |
| `packages/dsh-plugin` | DeepSeek Harness 插件：把任务、脚本、记录与统计注册为原生工具 |
| `packages/shared` | 共享类型与 API 路径常量 |

```
浏览器 / MCP 客户端 / OpenCode / DeepSeek Harness
              │
              ▼
       Fastify API（Bearer Token）
              │
   ┌──────────┼──────────┐
   ▼          ▼          ▼
调度器      执行器      SQLite
(croner)  (HTTP/浏览器)  (任务/记录/加密登录信息)
```

## 界面预览

截图来自本地测试实例，使用模拟数据；站点、账号和令牌均为虚构。

### Web 面板

| 首页 | 自动任务 |
|---|---|
| ![首页](docs/screenshots/overview-2026-12.png) | ![自动任务](docs/screenshots/tasks-2026-12.png) |

| 新建任务 | 执行统计 |
|---|---|
| ![新建任务](docs/screenshots/task-wizard-2026-12.png) | ![执行统计](docs/screenshots/execution-stats-2026-12.png) |

| 滚筒式运行计划 | 登录信息 |
|---|---|
| ![运行计划](docs/screenshots/task-schedule-2026-12.png) | ![登录信息](docs/screenshots/credentials-2026-12.png) |

### MCP App 控制台

在支持 MCP Apps 的宿主里，12 个任务 / 运行 / 统计工具会直接渲染成可交互控制台；界面与 Web 面板共用同一套衬线字体、瓷白卡片与珠光顶线、胶囊按钮、KPI 丝带和表格行，字体分片内联在单文件资源中。也可以直接打开 `packages/mcp/dist/paopao-app.html?demo=1` 本地预览。

| 总览（浅色） | 总览（深色） |
|---|---|
| ![MCP App 总览（浅色）](docs/screenshots/mcp-app-overview-2026-12.png) | ![MCP App 总览（深色）](docs/screenshots/mcp-app-dark-2026-12.png) |

| 自动任务 | 运行日志 |
|---|---|
| ![MCP App 自动任务](docs/screenshots/mcp-app-tasks-2026-12.png) | ![MCP App 运行日志](docs/screenshots/mcp-app-runs-2026-12.png) |

![MCP App 新建任务](docs/screenshots/mcp-app-form-2026-12.png)

## 环境要求

- Node.js **>= 22.5**（使用内置 `node:sqlite`）
- npm 10+
- Docker + Docker Compose（服务器部署时）
- Chromium（仅 `mode: "browser"` 的脚本需要）

## 快速开始

### 方式一：Docker Compose（推荐）

```bash
git clone https://github.com/Blazinghands/paopaoHands.git
cd paopaoHands

cp deploy/.env.example deploy/.env
# 编辑 deploy/.env，至少填写 OAC_AUTH_TOKEN
```

生成一个随机令牌：

```bash
openssl rand -hex 32
```

启动：

```bash
docker compose -f deploy/docker-compose.yml up -d --build
docker compose -f deploy/docker-compose.yml ps
```

镜像构建会从 Debian 源安装 Chromium。中国大陆服务器可在 `deploy/.env` 设置 `OAC_APT_MIRROR=mirrors.cloud.tencent.com` 加速下载，默认使用 `deb.debian.org`。

打开：

```
http://localhost:8787/paopao/?token=你的OAC_AUTH_TOKEN
```

面板会立即把令牌从地址栏移除并保存在本机，后续请求统一走 `Authorization` 头。

容器只监听 `127.0.0.1:8787`，请通过 Nginx / Caddy 反向代理对外提供 HTTPS。

### 方式二：本机 Node.js

```bash
npm install
npm run build
OAC_AUTH_TOKEN=你的令牌 npm start
```

未设置 `OAC_AUTH_TOKEN` 时服务会拒绝启动；仅本机调试可显式使用 `OAC_ALLOW_NO_AUTH=1 npm start`。
```

PowerShell：

```powershell
$env:OAC_AUTH_TOKEN = "你的令牌"
npm start
```

面板地址同上。自定义脚本、数据库和加密密钥默认放在当前目录的 `data/`。

## 配置

### 引擎环境变量

| 变量 | 默认值 | 必填 | 说明 |
|---|---|---|---|
| `OAC_AUTH_TOKEN` | 空 | 是 | 面板与 API 的 Bearer Token；未设置时服务拒绝启动 |
| `OAC_ALLOW_NO_AUTH` | 空 | 否 | 仅本机调试使用；设为 `1` 才允许无令牌启动 |
| `OAC_ENCRYPTION_KEY` | 自动生成 | 否 | 64 位十六进制（32 字节），加密登录信息；不填会写入 `<data>/.key` |
| `OAC_HOST` | `0.0.0.0` | 否 | 监听地址 |
| `OAC_PORT` | `8787` | 否 | 监听端口 |
| `OAC_DATA_DIR` | `./data` | 否 | 数据库、自定义脚本、加密密钥目录 |
| `OAC_TIMEZONE` | `Asia/Shanghai` | 否 | 定时任务与统计归日使用的 IANA 时区 |
| `OAC_CONCURRENCY` | `2` | 否 | 同时执行的任务总数 |
| `OAC_BROWSER_CONCURRENCY` | `1` | 否 | 浏览器任务并发上限；Chromium 内存占用较高，默认串行 |
| `OAC_RUN_RETENTION_DAYS` | `7` | 否 | 运行记录保留天数，范围 1–365；每小时清理一次 |
| `OAC_WEBHOOK_URL` | 空 | 否 | 运行完成后的通知地址（可选） |
| `CHROMIUM_PATH` | 空 | 否 | 浏览器模式使用的 Chromium 可执行文件 |
| `OAC_LLM_BASE_URL` | 空 | 否 | OpenAI 兼容 `/chat/completions` 地址 |
| `OAC_LLM_API_KEY` | 空 | 否 | LLM API Key |
| `OAC_LLM_MODEL` | 空 | 否 | LLM 模型名 |
| `OAC_LLM_SESSION_ID` | 空 | 否 | OpenCode Zen 等网关需要的会话路由头 |

> `OAC_LLM_*` 四项用于面板的「AI 生成脚本」；不配置时使用内置启发式生成器。不要把真实密钥提交到 Git。

运行列表接口默认只返回摘要，不返回完整日志；打开单条记录时再读取日志。Docker Compose 还会把 Node 堆限制在 256MB，并轮转容器日志（10MB × 3）。

### Docker 配置示例

`deploy/.env`：

```dotenv
OAC_AUTH_TOKEN=请替换为随机生成的令牌
OAC_TIMEZONE=Asia/Shanghai
OAC_CONCURRENCY=2
OAC_BROWSER_CONCURRENCY=1
OAC_RUN_RETENTION_DAYS=7
OAC_WEBHOOK_URL=

# 可选：LLM 生成脚本
# OAC_LLM_BASE_URL=https://api.openai.com/v1
# OAC_LLM_API_KEY=sk-...
# OAC_LLM_MODEL=gpt-4o-mini
```

`deploy/docker-compose.yml` 默认映射：

- `127.0.0.1:8787:8787`：仅本机可访问
- `./data:/app/data`：数据库与密钥
- `./scripts:/app/data/scripts:rw`：自定义脚本

### 反向代理示例（Nginx）

面板按 `/paopao/` 子路径构建，反代时保留子路径：

```nginx
location /paopao/ {
    proxy_pass http://127.0.0.1:8787/;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;

    # SSE：实时日志
    proxy_buffering off;
    proxy_read_timeout 3600s;
}
```

申请证书后可强制 HTTPS。不要把 `8787` 端口直接暴露到公网。

## 使用面板

1. **首页**：今天完成 / 失败、正在运行、下次运行、7 天趋势和最近结果。
2. **自动任务 → 新建任务**：整页工作区，左侧填写、右侧 AI 助手实时联动。
   - 5 步点击切换：任务 → 脚本 → 登录 → 计划 → 成功。点顶部步骤可随时跳转，已填内容会自动保留；每一步底部都有「上一步 / 下一步」按钮。新建任务时填写内容会自动暂存为本地草稿，可恢复或放弃；编辑已有任务时始终加载服务器上保存的原始配置。
   - 第 1 步只需要填「要做什么？」；任务名字、网站地址、补充说明都标为「可不填」，不知道可以留空，AI 会自己判断。可先选场景模板（签到、领取额度、完成任务、查询余额、同步数据、监控变化、定时提醒、其他）快速带入常见例子。
   - 脚本来源可选「用现成脚本」或「让 AI 按场景生成」。选择 AI 时，右侧「提示词」页点「复制提示词」发给任意 AI，再把 AI 回复整段贴到「粘贴脚本」页；系统会识别内容、创建脚本并自动试运行，结果直接显示在右侧。
   - 提示词要求 AI 先用自己可用的终端 / 浏览器工具完成首次真实运行：需要登录时由 AI 在浏览器里带着用户登录一次，并把获取到的登录凭证放进回复的 `generatedSecrets`；面板会自动加密保存为登录信息并关联到任务，用户不需要自己开开发者工具复制 Cookie。AI 无法实际运行时必须留空并如实说明。
   - **浏览器模式说明**：浏览器脚本由服务器内置的 Chromium 按固定脚本自动打开网页并点击，只是普通程序脚本，不是 AI Agent 临时操作；用户不需要开着自己的电脑或浏览器，也不会读取用户本机浏览器的登录状态。需要登录的站点请填写 Cookie、账号密码等登录信息（保存时自动加密并关联）。
   - 启用任务前会检查脚本要求的必填登录信息是否已填写且非空。
3. **执行记录**：按任务 / 结果筛选，打开详情查看实际结果、预期目标、达成情况和关键过程。
4. **脚本库**：一行一个脚本的列表，展示模式、参数、登录信息与在用任务数；支持按场景生成、手写脚本、试运行、复制为新脚本、查看源码。
5. **登录信息**：单列逐行列表与轻量概览统计，集中管理 Cookie、账号密码、令牌；每行直接展示字段、在用任务数、凭证到期与预计下次手动登录时间，字段值默认遮挡。
6. **设置**：中文 / English 切换，浅色 / 深色 / 跟随系统主题，面板地址与令牌状态。全站正文与常规信息保持黑色 / 深灰，图标、选中态、卡片分区与问题状态用克制的强调色点缀，绿色仅用于按钮；暗色主题有独立适配的配色。

### 定时与重试

- 运行计划用滚筒选择：一次、每天、每周、每月、按小时、按分钟或自定义，不需要手写 cron；高级用户仍可输入原始表达式。
- 「一次」按指定日期和时间执行，完成后任务自动停用，不会重复触发。
- 重试次数可选 0/1/2/3/5 次，间隔可选 30 秒到 10 分钟；失败信息会写明「共尝试 N 次」。
- 通知策略：每次运行后通知，或仅失败时通知。

## 使用 MCP Server

MCP Server 通过 Stdio 启动，每个使用者连接自己的引擎。包尚未发布到 npm registry，下面的示例直接用 GitHub Release（`mcp-v0.4.0`）的打包文件运行，无需预装；也可以先 `npm install -g https://github.com/Blazinghands/paopaoHands/releases/download/mcp-v0.4.0/paopao-hands-mcp-0.4.0.tgz`，再把命令换成 `paopao-hands-mcp`。在支持 MCP Apps 的宿主里，任务、运行与统计相关工具会渲染成可交互控制台（界面与 Web 面板一致，见上方「MCP App 控制台」）。

### 环境变量

| 变量 | 默认值 | 必填 | 说明 |
|---|---|---|---|
| `PAOPAO_HANDS_SERVER_URL` | `http://localhost:8787` | 否 | 引擎地址；反代在子路径时填完整前缀，如 `https://example.com/paopao` |
| `PAOPAO_HANDS_TOKEN` | 空 | 是 | 与服务端 `OAC_AUTH_TOKEN` 相同；缺失时服务仍启动，工具返回配置提示 |
| `PAOPAO_HANDS_TIMEOUT_MS` | `20000` | 否 | 单次 HTTP 超时，1000–120000 毫秒 |

### Claude Code

```bash
claude mcp add paopao-hands \
  --env PAOPAO_HANDS_SERVER_URL=http://localhost:8787 \
  --env PAOPAO_HANDS_TOKEN=你的令牌 \
  -- npx -y https://github.com/Blazinghands/paopaoHands/releases/download/mcp-v0.4.0/paopao-hands-mcp-0.4.0.tgz
```

### Claude Desktop

编辑 `claude_desktop_config.json`：

```json
{
  "mcpServers": {
    "paopao-hands": {
      "command": "npx",
      "args": ["-y", "https://github.com/Blazinghands/paopaoHands/releases/download/mcp-v0.4.0/paopao-hands-mcp-0.4.0.tgz"],
      "env": {
        "PAOPAO_HANDS_SERVER_URL": "http://localhost:8787",
        "PAOPAO_HANDS_TOKEN": "你的令牌"
      }
    }
  }
}
```

### OpenCode

`opencode.json`：

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "paopao-hands": {
      "type": "local",
      "command": ["npx", "-y", "https://github.com/Blazinghands/paopaoHands/releases/download/mcp-v0.4.0/paopao-hands-mcp-0.4.0.tgz"],
      "environment": {
        "PAOPAO_HANDS_SERVER_URL": "http://localhost:8787",
        "PAOPAO_HANDS_TOKEN": "你的令牌"
      }
    }
  }
}
```

### Cursor / 其他 Stdio 客户端

新建 `.cursor/mcp.json`：

```json
{
  "mcpServers": {
    "paopao-hands": {
      "command": "npx",
      "args": ["-y", "https://github.com/Blazinghands/paopaoHands/releases/download/mcp-v0.4.0/paopao-hands-mcp-0.4.0.tgz"],
      "env": {
        "PAOPAO_HANDS_SERVER_URL": "http://localhost:8787",
        "PAOPAO_HANDS_TOKEN": "你的令牌"
      }
    }
  }
}
```

从源码运行 MCP：

```bash
npm run build -w paopao-hands-mcp
node packages/mcp/dist/index.js
```

构建会同时生成单文件控制台 `packages/mcp/dist/paopao-app.html`，在支持 MCP Apps 的宿主中由 12 个任务 / 运行 / 统计工具自动渲染；用浏览器直接打开 `packages/mcp/dist/paopao-app.html?demo=1` 可以用内置演示数据本地预览。

## 使用 DeepSeek Harness 插件

`packages/dsh-plugin` 把同一套能力注册为 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（`dsh`）的原生工具，共 14 个：状态、任务增删改查与启停、脚本与试运行、登录信息、运行记录、统计和使用引导。

```bash
npm run build -w paopao-hands-dsh-plugin
```

新建 `paopao.cordis.yml`，把插件插入 dsh：

```yaml
- insert:
    - id: paopao-hands
      name: '/absolute/path/to/paopaoHands/packages/dsh-plugin/dist/index.js'
      config:
        serverUrl: 'https://paopao666.art/paopao'
        token: '你的令牌'
        timeoutMs: 20000
```

```bash
npx @deepseek-ai/dsh web --patch ./paopao.cordis.yml
```

插件只返回登录信息的字段名，不返回值；详细参数、工具表和示例见 [packages/dsh-plugin/README.md](packages/dsh-plugin/README.md)。DeepSeek Harness 仍处于 developer preview，插件 API 可能随版本变化。

## MCP 工具

工具命名统一为 `paopao_<资源>_<动作>`。任务、脚本、登录信息都可以用名称或 ID 指定；名称有歧义时会返回候选列表。

### 查询

| 工具 | 说明 |
|---|---|
| `paopao_system_status` | 引擎在线状态、任务总数、失败任务、下次运行 |
| `paopao_task_list` | 列出任务，支持关键字、状态、分页 |
| `paopao_task_get` | 查看单个任务详情 |
| `paopao_script_list` | 列出脚本，支持关键字、模式、分页 |
| `paopao_script_get` | 查看脚本参数、登录信息和源码 |
| `paopao_secret_list` | 列出登录信息及引用任务，永不返回值 |
| `paopao_secret_get` | 查看单个登录信息的字段 |
| `paopao_run_list` | 列出运行记录，支持任务、结果、分页 |
| `paopao_run_get` | 查看单次运行结果与日志末尾 |
| `paopao_stats_get` | 完成率、按日与按脚本统计 |
| `paopao_cron_preview` | 预览 cron 未来 1–10 次运行时间 |
| `paopao_script_guide` | 获取脚本规范与最小示例 |

### 写入

| 工具 | 说明 | 风险 |
|---|---|---|
| `paopao_task_create` | 创建任务，自动匹配脚本模式和唯一登录信息 | 低 |
| `paopao_task_update` | 修改任务字段，参数合并 | 低 |
| `paopao_task_set_enabled` | 明确启用 / 停用 | 低 |
| `paopao_task_run` | 立即运行，可等待结果 | 低 |
| `paopao_task_delete` | 删除任务 | 高，不可恢复 |
| `paopao_script_save` | 新建或覆盖自定义脚本，服务端校验语法 | 低 |
| `paopao_script_trial` | 不创建任务，直接试跑脚本 | 低 |
| `paopao_script_delete` | 删除自定义脚本 | 高 |
| `paopao_secret_save` | 新建或合并更新登录信息 | 中 |
| `paopao_secret_delete` | 删除登录信息（被引用时拒绝） | 高 |

### 分页

列表类工具统一支持：

| 参数 | 默认 | 说明 |
|---|---|---|
| `limit` | 50（运行记录 20） | 本页条数，1–100 |
| `offset` | 0 | 跳过条数 |

返回的 `data` 统一包含 `total`、`count`、`offset`、`hasMore`、`nextOffset`、`items`。

### 返回结构

所有工具同时返回一段可读文本和 `structuredContent`：

```json
{
  "ok": true,
  "summary": "共 4 个任务，本页 4 个。",
  "data": {
    "total": 4,
    "count": 4,
    "offset": 0,
    "hasMore": false,
    "nextOffset": null,
    "items": []
  },
  "hint": "需要立即验证时调用 paopao_task_run。"
}
```

失败时 `isError: true`，并返回机器可读的错误：

```json
{
  "ok": false,
  "summary": "任务「示例」匹配到多个任务：...",
  "data": {},
  "error": {
    "code": "AMBIGUOUS",
    "message": "任务「示例」匹配到多个任务：...",
    "retryable": false
  }
}
```

| 错误码 | 含义 | 是否可重试 |
|---|---|---|
| `CONFIG_ERROR` | 地址或 Token 未配置 / 格式错误 | 否 |
| `UNAUTHORIZED` | Token 无效或无权限 | 否 |
| `NOT_FOUND` | 资源不存在 | 否 |
| `AMBIGUOUS` | 名称匹配到多个资源 | 否 |
| `INVALID_INPUT` | 参数缺失或格式不对 | 否 |
| `ENGINE_UNAVAILABLE` | 引擎离线、超时、429/5xx | 是 |
| `ENGINE_ERROR` | 引擎返回其他 4xx/5xx | 否 |
| `INTERNAL` | MCP 自身异常 | 否 |

> 从 0.2.x 升级：旧工具名已改为规范命名，完整对照见 [`packages/mcp/README.md`](packages/mcp/README.md#从-02x-升级)。

## 编写脚本

脚本是 ESM 模块，`default export` 一个 `{ descriptor, async run(ctx) }` 对象。不依赖外部包，不读写文件，所有输入来自 `ctx`。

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
      ctx.goal("签到成功") // 只记录实际结果，不返回
      return { status: "success", message: "签到成功", logs: text }
    }
    if (/already|已签/i.test(text)) {
      return { status: "already", message: "今天已签到" }
    }
    return { status: "failed", message: "未识别成功标志，请检查 Cookie 是否过期", logs: text }
  }
}
```

要点：

- `ctx.goal(value)` 只记录实际达成值，本身是 `void`；必须显式 `return { status: "success", ... }`。
- 状态只有三种：`success`、`already`、`failed`。
- 失败时 `message` 写清「发生了什么 + 怎么修」，`logs` 保留证据。
- 完整规范和 AI 提示词可通过面板「脚本库 → 按场景生成脚本」或 MCP `paopao_script_guide` 获取。

## REST API

所有 `/api` 接口都需要：

```
Authorization: Bearer <OAC_AUTH_TOKEN>
```

SSE 例外：先 `POST /api/events/ticket` 获取一次性票据，再用 `/api/events?ticket=...` 建立连接。

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | 健康检查 |
| GET/POST | `/api/tasks` | 任务列表 / 创建 |
| GET/PATCH/DELETE | `/api/tasks/:id` | 任务详情 / 修改 / 删除 |
| POST | `/api/tasks/:id/run` | 立即运行 |
| POST | `/api/tasks/:id/toggle` | 启停 |
| POST | `/api/tasks/batch-run` | 批量运行 |
| GET | `/api/runs` | 运行记录 |
| GET | `/api/runs/:id` | 单次运行详情 |
| GET | `/api/stats` | 统计 |
| GET/POST | `/api/scripts` | 脚本列表 / 保存 |
| POST | `/api/scripts/:id/trial` | 试运行 |
| DELETE | `/api/scripts/:id` | 删除脚本 |
| GET/POST | `/api/secrets` | 登录信息列表 / 创建 |
| GET/PATCH/DELETE | `/api/secrets/:id` | 详情 / 更新 / 删除 |
| GET | `/api/secrets/:id/values` | 读取字段值 |
| POST | `/api/cron/preview` | 预览 cron |
| POST | `/api/events/ticket` | 获取一次性 SSE 票据（需 Bearer Token） |
| GET | `/api/events` | SSE 实时事件（`?ticket=`，票据 60 秒内单次有效） |
| GET/PATCH | `/api/settings` | 面板设置 |

创建或修改任务时：周期任务传 `cron`；一次性任务传 `scheduleType: "once"` 和 `runAt`（ISO 时间），执行后任务自动停用。

## 开发

```bash
npm install
npm run build        # shared → dashboard → server → plugin → mcp → dsh
npm run typecheck    # 逐包 tsc --noEmit
npm run dev:server   # 引擎（tsx watch，端口 8787）
npm run dev:dashboard # 面板（Vite，端口 5173）
```

- 面板开发服务器把 `/paopao/api` 代理到 `http://127.0.0.1:8787`。
- 构建产物写入 `packages/server/dist/public`，由引擎静态托管。
- `npm run build -w paopao-hands-mcp` 单独构建 MCP。
- `npm run build:dsh` 单独构建 DeepSeek Harness 插件。

## 部署更新与备份

```bash
cd paopaoHands
git pull
docker compose -f deploy/docker-compose.yml up -d --build
```

升级前建议备份：

```bash
tar czf paopao-data-$(date +%F).tgz deploy/data deploy/scripts deploy/.env
```

`deploy/data/oac.db` 是 SQLite 数据库；`deploy/scripts/` 存放自定义脚本；`deploy/.env` 保存令牌。三者都不要提交到 Git。

## 故障排查

| 现象 | 处理 |
|---|---|
| 打开面板空白或 401 | 确认地址带 `?token=`，Token 与 `OAC_AUTH_TOKEN` 一致；反代是否保留 `/paopao/` 前缀 |
| MCP 工具返回配置提示 | 检查 MCP 客户端的 `PAOPAO_HANDS_TOKEN`，修改后重启客户端 |
| 浏览器脚本失败 | 确认 `CHROMIUM_PATH` 指向可执行文件，容器内是否安装了 Chromium |
| 登录信息失效 | 在「登录信息」更新 Cookie / 密码，再试运行一次 |
| 定时没触发 | 查看任务下次运行时间与 `OAC_TIMEZONE`；服务器时钟是否准确 |
| 日志过大 | 调低 `OAC_RUN_RETENTION_DAYS`，或在执行记录中清理 |

## 安全

- 生产必须设置强随机 `OAC_AUTH_TOKEN`，并通过 HTTPS 访问。
- `8787` 只绑定 `127.0.0.1`，由反向代理对外。
- 登录信息使用 AES-256-GCM 加密；MCP 与日志都不会返回值。
- 不要在脚本里硬编码账号、Cookie 或令牌。
- 定期备份 `deploy/data` 和 `deploy/.env`，但不要把它们提交到仓库。

## 项目结构

```
packages/
  shared/      共享类型与 API 常量
  server/      引擎、调度、执行、REST API、SQLite
  dashboard/   Web 面板
  plugin/      OpenCode 插件
  dsh-plugin/  DeepSeek Harness 插件
  mcp/         MCP Server
deploy/
  Dockerfile
  docker-compose.yml
  .env.example
  scripts/     自定义脚本示例
docs/
  SCRIPT_SPEC.md
  screenshots/
```

## M8ven

本项目收录于 [M8ven MCP Trust Index](https://m8ven.ai/mcp/blazinghands/paopaohands)。目录会读取公开源码并列出 MCP 工具、环境变量和静态检查结果；评级反映项目成熟度与可验证程度，不等同于安全认证。

## License

MIT，详见 [LICENSE](LICENSE)。
