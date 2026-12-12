# paopao-hands-dsh-plugin

[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（`dsh`）插件：把部署在服务器上的 **PaopaoHands** 自动化引擎注册为原生工具。任务、脚本、登录信息、运行记录与统计都通过 HTTP 访问引擎；插件不启动本地进程，也不读取登录信息明文。

> DeepSeek Harness 仍处于 developer preview，插件 API 可能变化。本插件按 Cordis 插件模型编写：导出 `apply(ctx)`，通过 `ctx.tools.register(defineTool(...))` 注册工具。

## 安装

### 1. 构建插件

在仓库根目录：

```sh
npm install
npm run build -w paopao-hands-dsh-plugin
```

产物在 `packages/dsh-plugin/dist/index.js`。

### 2. 在 dsh 中加载

推荐用一层 `cordis.yml` 覆盖配置，把插件插入 dsh：

```yaml
# paopao.cordis.yml
- insert:
    - id: paopao-hands
      name: '/absolute/path/to/paopaoHands/packages/dsh-plugin/dist/index.js'
      config:
        serverUrl: 'https://paopao666.art/paopao'
        token: 'your-engine-token'
        timeoutMs: 20000
```

启动：

```sh
npx @deepseek-ai/dsh web --patch ./paopao.cordis.yml
```

也可以把插件发布/安装到 dsh 的 profile 目录后，用包名加载：

```yaml
- insert:
    - id: paopao-hands
      name: 'paopao-hands-dsh-plugin'
      config:
        serverUrl: 'http://127.0.0.1:8787'
```

`name` 是绝对路径或可被 Node 解析的包名；本地开发建议用绝对路径。

## 配置

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `serverUrl` | `http://127.0.0.1:8787` | 引擎地址。反向代理部署时填站点前缀，例如 `https://paopao666.art/paopao` |
| `token` | 空 | 引擎启用 `ENGINE_TOKEN` 时填写，会以 `Authorization: Bearer <token>` 发送 |
| `timeoutMs` | `20000` | 单次请求超时（毫秒） |

## 工具

| 工具 | 作用 |
| --- | --- |
| `paopao_status` | 引擎健康状态、任务数、失败数、下次运行时间 |
| `paopao_tasks` | 列出任务，可按 `enabled` / `failed` 筛选，`limit` 控制条数 |
| `paopao_task_get` | 查看单个任务的完整配置与最近结果 |
| `paopao_task_create` | 创建任务；周期任务用 `cron`，一次性任务用 `scheduleType: "once"` + `runAt` |
| `paopao_task_update` | 修改任务，只传需要改的字段 |
| `paopao_task_toggle` | 启用或停用任务 |
| `paopao_task_run` | 立即运行任务，返回 `runId` |
| `paopao_task_delete` | 删除任务（不可恢复） |
| `paopao_scripts` | 列出脚本及其需要的登录信息、参数 |
| `paopao_script_trial` | 试运行脚本，返回状态、消息与日志 |
| `paopao_secrets` | 列出登录信息（只返回字段名，不返回值） |
| `paopao_runs` | 查看运行记录，可按 `taskId` 筛选 |
| `paopao_stats` | 最近若干天的成功、失败、已签到、完成率 |
| `paopao_guide` | 推荐流程与调用示例 |

## 示例

创建每天 9 点的任务：

```text
paopao_task_create {
  name: "每日签到",
  scriptId: "example-checkin",
  cron: "0 9 * * *",
  secretId: "<登录信息 ID>"
}
```

创建一次性任务：

```text
paopao_task_create {
  name: "双十二提醒",
  scriptId: "example-checkin",
  scheduleType: "once",
  runAt: "2026-12-12T01:00:00.000Z"
}
```

运行并查看结果：

```text
paopao_task_run { id: "<任务 ID>" }
paopao_runs { taskId: "<任务 ID>", limit: 5 }
```

## 安全

- 插件只返回登录信息的字段名，不返回值；明文只存在于引擎进程内。
- `token` 会出现在 dsh 的插件配置里，建议只在本机配置文件中保存，不要提交到仓库。
- 引擎不监听公网端口时，`serverUrl` 用 `http://127.0.0.1:8787` 即可。

## 开发

```sh
npm run typecheck -w paopao-hands-dsh-plugin
npm run build -w paopao-hands-dsh-plugin
```

插件入口：`src/index.ts`。新增工具时保持 `paopao_<资源>_<动作>` 命名，并复用 `request()` / `guard()` 处理超时与错误。
