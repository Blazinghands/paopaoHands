# paopao-hands-mcp

[![M8ven Score](https://m8ven.ai/badge/mcp/blazinghands/paopaohands)](https://m8ven.ai/mcp/blazinghands/paopaohands?s=readme)

PaopaoHands（泡泡之手）的 Model Context Protocol 服务端。它把自托管签到引擎的 REST API 封装成 **22 个规范工具**，让 Claude Desktop、Claude Code、OpenCode、Cursor 等 MCP 客户端直接用自然语言管理任务、脚本和登录信息，并内置一个可交互的 **MCP App 控制台**（仪表盘、图表、任务表单与运行日志）。

- 只连接你自己的引擎，不经过任何共享服务。
- 命名统一为 `paopao_<资源>_<动作>`，参数、分页、错误结构一致。
- 所有工具同时返回可读摘要和 `structuredContent`，失败不会中断 MCP 会话。
- 12 个任务 / 运行 / 统计工具带 `_meta.ui.resourceUri`，在支持 MCP Apps 的宿主里会渲染成可视化控制台。

## 界面预览

MCP App 控制台与网页端使用同一套设计语言：衬线字体、瓷白卡片与珠光顶线、胶囊按钮、KPI 丝带和表格行；界面所需的 Noto Serif SC 字体分片会内联进单文件资源，在宿主 iframe 中离线渲染也能保持一致。以下截图使用内置演示数据（`?demo=1`）。

| 总览（浅色） | 总览（深色） |
|---|---|
| ![MCP App 总览（浅色）](../../docs/screenshots/mcp-app-overview-2026-12.png) | ![MCP App 总览（深色）](../../docs/screenshots/mcp-app-dark-2026-12.png) |

| 自动任务 | 运行日志 |
|---|---|
| ![MCP App 自动任务](../../docs/screenshots/mcp-app-tasks-2026-12.png) | ![MCP App 运行日志](../../docs/screenshots/mcp-app-runs-2026-12.png) |

![MCP App 新建任务](../../docs/screenshots/mcp-app-form-2026-12.png)

## 前置条件

- Node.js >= 22.5
- 一个正在运行的 PaopaoHands 引擎
- 引擎面板 Token（服务端的 `OAC_AUTH_TOKEN`）

## 安装

推荐直接用 GitHub Release 的打包文件，无需克隆仓库：

```bash
npm install -g https://github.com/Blazinghands/paopaoHands/releases/download/mcp-v0.4.0/paopao-hands-mcp-0.4.0.tgz
```

安装后命令为 `paopao-hands-mcp`。也可以不安装，让 MCP 客户端通过 `npx` 直接运行同一个文件：

```bash
npx -y https://github.com/Blazinghands/paopaoHands/releases/download/mcp-v0.4.0/paopao-hands-mcp-0.4.0.tgz
```

> 该包尚未发布到 npm registry，`npm install -g paopao-hands-mcp` 目前会返回 404，请使用上面的 Release 或源码方式。
>
> `mcp-v0.4.0` Release 的打包文件已包含交互式 MCP App 控制台（`dist/paopao-app.html`）与全部 22 个工具；也可以从下方源码方式构建（`npm run build -w paopao-hands-mcp` 会先构建界面再编译服务端）。

或从源码构建：

```bash
git clone https://github.com/Blazinghands/paopaoHands.git
cd paopaoHands
npm install
npm run build -w paopao-hands-mcp
node packages/mcp/dist/index.js
```

## 环境变量

| 变量 | 必需 | 默认值 | 说明 |
|---|---|---|---|
| `PAOPAO_HANDS_SERVER_URL` | 否 | `http://localhost:8787` | 引擎地址；反代在子路径时填写完整前缀，例如 `https://example.com/paopao` |
| `PAOPAO_HANDS_TOKEN` | 是 | — | 与服务端 `OAC_AUTH_TOKEN` 相同；缺失时服务仍可启动，工具会返回配置提示 |
| `PAOPAO_HANDS_TIMEOUT_MS` | 否 | `20000` | 单次请求超时，范围 1000–120000 毫秒 |

> Token 只通过环境变量传递，不要写进仓库、日志或截图。

## 客户端配置

### Claude Code

```bash
claude mcp add paopao-hands \
  --env PAOPAO_HANDS_SERVER_URL=http://localhost:8787 \
  --env PAOPAO_HANDS_TOKEN=你的令牌 \
  -- npx -y https://github.com/Blazinghands/paopaoHands/releases/download/mcp-v0.4.0/paopao-hands-mcp-0.4.0.tgz
```

### Claude Desktop

`claude_desktop_config.json`：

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

`.cursor/mcp.json`：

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

从源码运行：

```bash
node packages/mcp/dist/index.js
```

## 交互式控制台（MCP App）

服务端按 [MCP Apps 扩展](https://github.com/modelcontextprotocol/ext-apps)（`io.modelcontextprotocol/ui`，资源类型 `text/html;profile=mcp-app`）注册了一体化界面资源 `ui://paopao-hands/console.html`，并把以下工具关联到该界面：

- 总览：`paopao_system_status`、`paopao_stats_get`（每日趋势堆叠柱状图、结果分布环形图、任务表现横向条、核心指标）
- 任务：`paopao_task_list`、`paopao_task_get`、`paopao_task_create`、`paopao_task_update`、`paopao_task_set_enabled`、`paopao_task_run`、`paopao_task_delete`
- 运行：`paopao_run_list`、`paopao_run_get`（可展开查看日志末尾）
- 定时：`paopao_cron_preview`（自动打开新建任务表单并回填 cron 与未来运行时间）

界面支持：

- **总览仪表盘**：7 / 14 / 30 天切换；KPI 丝带展示运行总数、完成率、失败次数与今日运行；失败时显示提示条并可一键查看失败记录；趋势面板包含每日运行堆叠柱状图（成功 / 已签到 / 失败，悬停或键盘聚焦显示明细）、日均 / 单日最高 / 今天三项概览与可展开的数据表；结果分布面板包含完成率环形图与图例；各脚本表现以排名卡片展示完成率与结果占比；最近运行以表格列出最新 5 条结果。
- **任务列表**：与网页端一致的表格行（任务 / 上次结果 / 运行计划 / 操作），支持按状态筛选（全部 / 正在使用 / 已暂停 / 上次失败）与搜索；每行可直接运行、编辑或启用 / 停用任务。
- **运行记录**：按结果筛选，表格行展示状态胶囊、任务、实际结果、时间与耗时；展开后通过 `paopao_run_get` 读取日志末尾。
- **任务表单**：新建或编辑任务；选择脚本后自动渲染脚本参数与登录信息提示；cron 输入实时调用 `paopao_cron_preview` 预览未来 3 次运行；支持周期 / 一次性任务与高级设置。
- **主题与宿主**：跟随宿主 `hostcontextchanged` 的明暗主题，自动上报尺寸；字体、配色与组件样式和网页端保持一致；宿主调用某个工具后，界面会按工具结果自动切到对应视图并通过 `app.callServerTool` 刷新其余数据。不支持 MCP Apps 的客户端会照常看到工具的文字摘要与 `structuredContent`。

本地预览（不需要宿主或引擎，使用内置演示数据）：

```bash
# 用浏览器直接打开构建产物
packages/mcp/dist/paopao-app.html?demo=1&theme=dark
```

前端源码在 `packages/mcp/web/`（TypeScript + 原生 SVG 图表 + CSS），由 `scripts/build-app.mjs`（esbuild）打包并内联成单文件 `dist/paopao-app.html`；构建时会把界面用到的 Noto Serif SC 分片以 data URI 内联，避免宿主沙箱里缺少字体导致字形不一致。`npm run build -w paopao-hands-mcp` 会先构建界面再编译服务端。

## 工具

### 查询

| 工具 | 参数 | 说明 |
|---|---|---|
| `paopao_system_status` | — | 引擎在线、任务数、失败任务、下次运行 |
| `paopao_task_list` | `query?` `status?` `limit?` `offset?` | 任务列表 |
| `paopao_task_get` | `task` | 单个任务详情 |
| `paopao_script_list` | `query?` `mode?` `limit?` `offset?` | 脚本列表 |
| `paopao_script_get` | `script` `includeCode?` `codeChars?` | 脚本详情与源码 |
| `paopao_secret_list` | `query?` `limit?` `offset?` | 登录信息列表，永不返回值 |
| `paopao_secret_get` | `secret` | 单个登录信息的字段 |
| `paopao_run_list` | `task?` `status?` `limit?` `offset?` | 运行记录 |
| `paopao_run_get` | `runId` `logChars?` | 单次运行与日志末尾 |
| `paopao_stats_get` | `days?` | 完成率与按脚本统计 |
| `paopao_cron_preview` | `cron` `timezone?` `count?` | 预览未来运行时间 |
| `paopao_script_guide` | — | 脚本规范与最小示例 |

### 写入

| 工具 | 参数 | 说明 |
|---|---|---|
| `paopao_task_create` | `name` `script` `cron?` `scheduleType?` `runAt?` 等 | 创建任务；周期任务用 `cron`，一次性任务用 `scheduleType: "once"` + `runAt` |
| `paopao_task_update` | `task` + 要改的字段 | 修改任务；参数合并，cron 先校验；也可切换为一次性任务 |
| `paopao_task_set_enabled` | `task` `enabled` | 明确启用 / 停用 |
| `paopao_task_run` | `task` `waitSeconds?` `logChars?` | 立即运行，可等待结果 |
| `paopao_task_delete` | `task` | 删除任务，不可恢复 |
| `paopao_script_save` | `name` `code` `id?` `mode?` | 新建或覆盖自定义脚本，服务端校验 |
| `paopao_script_trial` | `script` `params?` `secret?` | 试运行脚本，不建任务 |
| `paopao_script_delete` | `script` | 删除自定义脚本 |
| `paopao_secret_save` | `values` `secret?` `name?` `replace?` | 新建或合并更新登录信息 |
| `paopao_secret_delete` | `secret` | 删除登录信息；被任务引用时拒绝 |

任务、脚本、登录信息都支持名称或 ID；名称匹配到多个时会返回候选列表，不会猜。

## 返回结构

成功：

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

失败：`isError: true`，`error` 提供机器可读原因。

```json
{
  "ok": false,
  "summary": "引擎返回 HTTP 401：Unauthorized",
  "data": {},
  "error": {
    "code": "UNAUTHORIZED",
    "message": "引擎拒绝了请求：Token 无效或没有权限。",
    "retryable": false,
    "status": 401
  }
}
```

| 错误码 | 含义 | 可重试 |
|---|---|---|
| `CONFIG_ERROR` | 地址或 Token 未配置 / 格式错误 | 否 |
| `UNAUTHORIZED` | 401 / 403 | 否 |
| `NOT_FOUND` | 资源不存在 | 否 |
| `AMBIGUOUS` | 名称匹配到多个资源 | 否 |
| `INVALID_INPUT` | 参数缺失或格式错误 | 否 |
| `ENGINE_UNAVAILABLE` | 连接失败、超时、429/5xx | 是 |
| `ENGINE_ERROR` | 其他 4xx/5xx | 否 |
| `INTERNAL` | MCP 自身异常 | 否 |

## 分页

列表类工具统一使用 `limit` 和 `offset`：

| 参数 | 默认 | 范围 |
|---|---|---|
| `limit` | 50（运行记录 20） | 1–100 |
| `offset` | 0 | ≥ 0 |

`data` 中返回 `total`、`count`、`offset`、`hasMore`、`nextOffset`，可直接把 `nextOffset` 作为下一页的 `offset`。

## 稳定性设计

- **配置错误不崩溃**：缺少 Token、地址不合法或引擎暂时不可用时，服务保持运行，工具返回中文修复建议和错误码。
- **写操作不盲目切换**：`paopao_task_set_enabled` 使用明确的布尔值，重复调用不会反转状态。
- **日志有上限**：单次运行默认只返回末尾 4000 字，可在 500–30000 之间调整。
- **读取自动重试**：GET 请求遇到 429/502/503/504 或连接失败时最多重试 2 次；写操作不自动重试，避免重复执行。
- **敏感值不返回**：登录信息只返回字段名与引用任务；`paopao_secret_get` 也不返回字段值。

## 典型用法

- “列出泡泡之手上的任务，只看上次失败的。”
- “新建一个每天 8 点的签到任务，用 AI.atyou 脚本，目标值 5 积分。”
- “看一下 AI.atyou 最近一次运行的日志末尾。”
- “把这个脚本的 Cookie 更新一下，然后跑一次看看。”
- “给我一份写签到脚本的规范。”

## 0.4.0

- 新增交互式 MCP App 控制台：总览仪表盘（KPI 丝带、失败提示条、趋势柱状图、结果环形图、脚本表现卡片、最近运行表格）、任务表格快捷操作、运行日志展开、新建 / 编辑任务表单与 cron 实时预览，支持明暗主题与响应式布局。
- 界面视觉与网页端统一：同一套衬线字体栈、明暗 tokens、环境背景、瓷白卡片与珠光顶线、胶囊按钮、状态胶囊和表格行；品牌标记与站点 favicon 一致；构建时内联界面用到的 Noto Serif SC 字体分片，在宿主 iframe 中离线渲染也能保持字形一致。
- 服务端声明 `io.modelcontextprotocol/ui` 扩展能力，注册 `ui://paopao-hands/console.html`；12 个工具通过 `_meta.ui.resourceUri` 关联界面。
- `paopao_stats_get` 的 `structuredContent.data` 新增 `daily`（按天统计）、`retentionDays`、`oldestRunAt`；任务对象新增 `scheduleType`、`runAt`、`retryDelayMs`、`notify`，供界面完整回显配置。
- 构建流程新增 `build:app`（esbuild 单文件内联），`dist/paopao-app.html` 随包发布。

## 0.3.1

- 为全部 22 个工具补齐 MCP 注解：`readOnlyHint`、`destructiveHint`、`idempotentHint`、`openWorldHint`，并按实际行为校正幂等与开放世界标记。

## 从 0.2.x 升级

0.3.0 统一了工具命名，旧名称不再注册：

| 0.2.x | 0.3.0 |
|---|---|
| `paopao_status` | `paopao_system_status` |
| `paopao_list_tasks` | `paopao_task_list` |
| `paopao_list_scripts` | `paopao_script_list` |
| `paopao_list_secrets` | `paopao_secret_list` |
| `paopao_list_runs` | `paopao_run_list` / `paopao_run_get` |
| `paopao_stats` | `paopao_stats_get` |
| `paopao_preview_cron` | `paopao_cron_preview` |
| `paopao_create_task` | `paopao_task_create` |
| `paopao_update_task` | `paopao_task_update` |
| `paopao_set_task_enabled` | `paopao_task_set_enabled` |
| `paopao_run_task` | `paopao_task_run` |
| `paopao_delete_task` | `paopao_task_delete` |
| `paopao_save_secret` | `paopao_secret_save` |
| `paopao_trial_script` | `paopao_script_trial` |
| `paopao_script_guide` | 不变 |

新增：`paopao_task_get`、`paopao_script_get`、`paopao_script_save`、`paopao_script_delete`、`paopao_secret_get`、`paopao_secret_delete`、`paopao_run_get`。

## License

MIT
