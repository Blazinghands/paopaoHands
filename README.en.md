# PaopaoHands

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

PaopaoHands is a self-hosted check-in and automation engine. It runs HTTP or browser scripts on a schedule (or on demand), records each run's goal, actual result and evidence, and exposes three entry points: a web dashboard, an MCP server, and an OpenCode plugin.

- **Your data stays on your server.** Tasks, runs and credentials live in a local SQLite database.
- **No code required to create a task.** A 5-step click-through wizard builds the prompt for AI; paste the reply back and the dashboard recognizes it, creates the script and runs a trial automatically.
- **Failures are explained.** Every run states what happened, what was actually obtained, whether the goal was met, and what to fix.

## Features

- Tasks: scheduled / one-time / manual runs, enable/disable, duplicate, batch run, retries, notification policy
- Scripts: built-in HTTP/browser scripts, custom ESM scripts, trial runs, source view; script library shown as one row per script with mode, parameters, credentials and task usage
- Credentials: AES-256-GCM encrypted, never returned by logs or MCP; detects credential expiry and estimates the next manual login time, shown both on the task detail drawer and the Credentials page
- Failure recovery: failed runs link to the target site and offer login recovery — with consent, an embedded login page captures username/password and Cookie and saves them encrypted; otherwise fill them in manually
- Runs: status, duration, actual result, evidence and logs
- Stats: completion rate, daily trend, per-script performance, timezone-aware bucketing
- UI: Chinese / English, light / dark themes. Body and normal text stay black/dark ink; icons, selected states, KPI tiles and card sections use restrained blue, sky, amber, coral, plum and rose accents, while failed/expired/expiring-soon states stand out clearly; green is reserved for buttons (deep-green primary / light-green outlined run / cinnabar-red danger); scroll-wheel schedules, scenario-based prompts; the MCP App console shares the same serif type, porcelain cards, pill buttons and table styling as the web dashboard
- Interfaces: web dashboard, MCP server (stdio + interactive MCP App console), OpenCode plugin, DeepSeek Harness plugin

## Preview

Screenshots use local test data; sites, accounts and tokens are fictional.

### Web dashboard

| Home | Tasks |
|---|---|
| ![Home](docs/screenshots/overview-2026-12.png) | ![Tasks](docs/screenshots/tasks-2026-12.png) |

| New task | Stats |
|---|---|
| ![New task](docs/screenshots/task-wizard-2026-12.png) | ![Stats](docs/screenshots/execution-stats-2026-12.png) |

| Scroll-wheel schedule | Credentials |
|---|---|
| ![Schedule](docs/screenshots/task-schedule-2026-12.png) | ![Credentials](docs/screenshots/credentials-2026-12.png) |

### MCP App console

In hosts that support MCP Apps, the 12 task / run / stats tools render as an interactive console with the same visual language as the web dashboard: serif type, porcelain cards with pearl top borders, pill buttons, KPI ribbon and data tables. Preview locally with `packages/mcp/dist/paopao-app.html?demo=1`.

| Overview (light) | Overview (dark) |
|---|---|
| ![MCP App overview light](docs/screenshots/mcp-app-overview-2026-12.png) | ![MCP App overview dark](docs/screenshots/mcp-app-dark-2026-12.png) |

| Tasks | Run logs |
|---|---|
| ![MCP App tasks](docs/screenshots/mcp-app-tasks-2026-12.png) | ![MCP App runs](docs/screenshots/mcp-app-runs-2026-12.png) |

![MCP App new task](docs/screenshots/mcp-app-form-2026-12.png)

## Packages

| Package | Description |
|---|---|
| `packages/server` | Fastify API, cron scheduler, runner, SQLite, SSE, static dashboard |
| `packages/dashboard` | React 19 + Vite 7 dashboard, built into `packages/server/dist/public` |
| `packages/mcp` | MCP server with 22 tools over stdio |
| `packages/plugin` | OpenCode plugin |
| `packages/dsh-plugin` | DeepSeek Harness plugin: tasks, scripts, runs and stats as native tools |
| `packages/shared` | Shared types and API path constants |

## Requirements

- Node.js **>= 22.5** (uses `node:sqlite`)
- npm 10+
- Docker + Docker Compose (for server deployment)
- Chromium (only for `mode: "browser"` scripts)

## Quick start

### Docker Compose (recommended)

```bash
git clone https://github.com/Blazinghands/paopaoHands.git
cd paopaoHands

cp deploy/.env.example deploy/.env
# Set OAC_AUTH_TOKEN in deploy/.env

openssl rand -hex 32   # generate a token

docker compose -f deploy/docker-compose.yml up -d --build
```

Image builds install Chromium from Debian. On mainland China servers set `OAC_APT_MIRROR=mirrors.cloud.tencent.com` in `deploy/.env` to speed up the download; the default is `deb.debian.org`.

Open `http://localhost:8787/paopao/?token=YOUR_TOKEN`. The dashboard removes the token from the address bar immediately and keeps it locally; later requests use the `Authorization` header.

The container binds to `127.0.0.1:8787`; put Nginx or Caddy in front for HTTPS.

### Local Node.js

```bash
npm install
npm run build
OAC_AUTH_TOKEN=your-token npm start
```

PowerShell:

```powershell
$env:OAC_AUTH_TOKEN = "your-token"
npm start
```

Startup fails when `OAC_AUTH_TOKEN` is unset. For local debugging only, run `OAC_ALLOW_NO_AUTH=1 npm start`.

## Configuration

### Engine environment variables

| Variable | Default | Required | Description |
|---|---|---|---|
| `OAC_AUTH_TOKEN` | empty | yes | Bearer token for dashboard and API; startup fails when unset |
| `OAC_ALLOW_NO_AUTH` | empty | no | Local debugging only; set to `1` to allow startup without a token |
| `OAC_ENCRYPTION_KEY` | generated | no | 64-char hex (32 bytes) for encrypting credentials; stored in `<data>/.key` when omitted |
| `OAC_HOST` | `0.0.0.0` | no | Listen address |
| `OAC_PORT` | `8787` | no | Listen port |
| `OAC_DATA_DIR` | `./data` | no | Database, custom scripts and key directory |
| `OAC_TIMEZONE` | `Asia/Shanghai` | no | IANA timezone for schedules and daily stats |
| `OAC_CONCURRENCY` | `2` | no | Maximum concurrent runs |
| `OAC_BROWSER_CONCURRENCY` | `1` | no | Browser-run limit; Chromium is memory-heavy, so browser runs are serialized by default |
| `OAC_RUN_RETENTION_DAYS` | `7` | no | Run retention in days (1–365), cleaned hourly |
| `OAC_WEBHOOK_URL` | empty | no | Optional run-completion webhook |
| `CHROMIUM_PATH` | empty | no | Chromium executable for browser scripts |
| `OAC_LLM_BASE_URL` | empty | no | OpenAI-compatible `/chat/completions` endpoint |
| `OAC_LLM_API_KEY` | empty | no | LLM API key |
| `OAC_LLM_MODEL` | empty | no | LLM model name |
| `OAC_LLM_SESSION_ID` | empty | no | Session routing header for gateways such as OpenCode Zen |

Run lists return summaries only; full logs are fetched when a single record is opened. Docker Compose also caps the Node heap at 256MB and rotates container logs (10MB × 3).

### `deploy/.env` example

```dotenv
OAC_AUTH_TOKEN=replace-with-a-random-token
OAC_TIMEZONE=Asia/Shanghai
OAC_CONCURRENCY=2
OAC_BROWSER_CONCURRENCY=1
OAC_RUN_RETENTION_DAYS=7
OAC_WEBHOOK_URL=

# Optional: LLM script generation
# OAC_LLM_BASE_URL=https://api.openai.com/v1
# OAC_LLM_API_KEY=sk-...
# OAC_LLM_MODEL=gpt-4o-mini
```

### Nginx reverse proxy

The dashboard is built for the `/paopao/` sub-path:

```nginx
location /paopao/ {
    proxy_pass http://127.0.0.1:8787/;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;

    proxy_buffering off;          # SSE for live logs
    proxy_read_timeout 3600s;
}
```

Never expose port `8787` directly to the internet.

## Using the dashboard

1. **Overview**: today's successes/failures, running tasks, next run, 7-day chart, recent runs.
2. **Tasks → New task**: a full-page workspace with the form on the left and the AI assistant on the right.
   - 5 clickable steps: Task → Script → Credentials → Schedule → Success. Jump to any step from the top bar; entered values are kept. Every step has Back / Next buttons at the bottom. New tasks save and restore a local draft automatically; editing an existing task always loads the configuration saved on the server.
   - Step 1 only requires "What should this task do?". Task name, site URL and extra notes are optional — leave them blank and AI will decide. Scenario templates (check-in, quota, daily tasks, balance, sync, monitor, reminder, other) can prefill a common example.
   - Choose an existing script or let AI generate one. In the right-hand assistant, click **Copy prompt** on the Prompt tab to send the text to any AI, then paste its whole reply into the **Paste script** tab; the dashboard recognizes it, creates the script and runs a trial automatically.
   - The prompt asks AI to do a real first run with its own terminal / browser tools: if login is required, AI opens the login page in its browser and walks the user through signing in once, then returns the captured credentials in `generatedSecrets`; the dashboard encrypts and attaches them to the task automatically, so users do not need to dig cookies out of devtools. If AI cannot actually run, it must leave them empty and say so.
   - **Browser mode**: browser scripts are fixed programs run by the built-in headless Chromium on the server. They are not an AI agent working on the fly, do not need the user's computer or browser to be open, and never read the user's local browser session. Provide credentials such as cookies or username/password when the site needs login; they are encrypted and attached on save.
   - Enabling a task checks that the required credentials for its script are filled and non-empty.
3. **Runs**: filter by task/result, open a run to see actual result, expected goal, goal status and evidence.
4. **Scripts**: one row per script showing mode, parameters, sign-in fields and task usage; generate by scenario, write by hand, trial run, duplicate as a new script, view source.
5. **Credentials**: a single-column row list with compact overview stats for cookies, accounts and tokens; each row shows fields, task usage, credential expiry and the estimated next manual login, with values masked by default.
6. **Settings**: Chinese / English, light/dark/system theme, dashboard URL and token status. Body and normal text stay black/dark ink, with restrained accent colors for icons, selections, card sections and problem states, and green reserved for buttons; dark mode has its own adapted colors.

Schedules use a scroll wheel: once, daily, weekly, monthly, hourly, every N minutes, or a custom expression. A one-time task disables itself after it runs.

## DeepSeek Harness plugin

`packages/dsh-plugin` registers the same engine as native [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (`dsh`) tools: status, task CRUD and toggle, scripts and trial runs, credentials, runs, stats and a usage guide (14 tools).

```bash
npm run build -w paopao-hands-dsh-plugin
```

Create `paopao.cordis.yml`:

```yaml
- insert:
    - id: paopao-hands
      name: '/absolute/path/to/paopaoHands/packages/dsh-plugin/dist/index.js'
      config:
        serverUrl: 'https://paopao666.art/paopao'
        token: 'your-token'
        timeoutMs: 20000
```

```bash
npx @deepseek-ai/dsh web --patch ./paopao.cordis.yml
```

The plugin only returns credential field names, never values. See [packages/dsh-plugin/README.md](packages/dsh-plugin/README.md) for the tool table and examples. DeepSeek Harness is in developer preview, so its plugin API may change.

## MCP server

The package is not published to the npm registry yet. The examples below run the tarball attached to the GitHub release (`mcp-v0.4.0`), so nothing needs to be preinstalled; alternatively run `npm install -g https://github.com/Blazinghands/paopaoHands/releases/download/mcp-v0.4.0/paopao-hands-mcp-0.4.0.tgz` and use `paopao-hands-mcp` as the command. In hosts that support MCP Apps, task, run and stats tools render as an interactive console matching the web dashboard (see "MCP App console" above).

### Environment variables

| Variable | Default | Required | Description |
|---|---|---|---|
| `PAOPAO_HANDS_SERVER_URL` | `http://localhost:8787` | no | Engine URL, including the sub-path if reverse-proxied |
| `PAOPAO_HANDS_TOKEN` | empty | yes | Same value as `OAC_AUTH_TOKEN` |
| `PAOPAO_HANDS_TIMEOUT_MS` | `20000` | no | Request timeout, 1000–120000 ms |

### Claude Code

```bash
claude mcp add paopao-hands \
  --env PAOPAO_HANDS_SERVER_URL=http://localhost:8787 \
  --env PAOPAO_HANDS_TOKEN=your-token \
  -- npx -y https://github.com/Blazinghands/paopaoHands/releases/download/mcp-v0.4.0/paopao-hands-mcp-0.4.0.tgz
```

### Claude Desktop / Cursor

```json
{
  "mcpServers": {
    "paopao-hands": {
      "command": "npx",
      "args": ["-y", "https://github.com/Blazinghands/paopaoHands/releases/download/mcp-v0.4.0/paopao-hands-mcp-0.4.0.tgz"],
      "env": {
        "PAOPAO_HANDS_SERVER_URL": "http://localhost:8787",
        "PAOPAO_HANDS_TOKEN": "your-token"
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
    "paopao-hands": {
      "type": "local",
      "command": ["npx", "-y", "https://github.com/Blazinghands/paopaoHands/releases/download/mcp-v0.4.0/paopao-hands-mcp-0.4.0.tgz"],
      "environment": {
        "PAOPAO_HANDS_SERVER_URL": "http://localhost:8787",
        "PAOPAO_HANDS_TOKEN": "your-token"
      }
    }
  }
}
```

### Tools

Tools follow `paopao_<resource>_<action>`.

**Read**: `paopao_system_status`, `paopao_task_list`, `paopao_task_get`, `paopao_script_list`, `paopao_script_get`, `paopao_secret_list`, `paopao_secret_get`, `paopao_run_list`, `paopao_run_get`, `paopao_stats_get`, `paopao_cron_preview`, `paopao_script_guide`.

**Write**: `paopao_task_create`, `paopao_task_update`, `paopao_task_set_enabled`, `paopao_task_run`, `paopao_task_delete`, `paopao_script_save`, `paopao_script_trial`, `paopao_script_delete`, `paopao_secret_save`, `paopao_secret_delete`.

List tools accept `limit` (default 50, runs 20) and `offset`; responses contain `total`, `count`, `offset`, `hasMore`, `nextOffset` and `items`.

Failures return `isError: true` with `error.code` (`CONFIG_ERROR`, `UNAUTHORIZED`, `NOT_FOUND`, `AMBIGUOUS`, `INVALID_INPUT`, `ENGINE_UNAVAILABLE`, `ENGINE_ERROR`, `INTERNAL`) and `error.retryable`.

See [`packages/mcp/README.md`](packages/mcp/README.md) for the full catalog and the 0.2.x → 0.3.0 rename table.

## Scripts

A script is an ESM module that default-exports `{ descriptor, async run(ctx) }`:

```js
export default {
  descriptor: {
    id: "example-http",
    name: "Example HTTP check-in",
    mode: "http",
    summary: "POST a check-in endpoint with a cookie",
    credentials: [{ key: "COOKIE", label: "Cookie", type: "password", required: true }],
    params: []
  },
  async run(ctx) {
    ctx.http.setCookieHeader(ctx.secrets.COOKIE)
    const res = await ctx.http.post("https://example.com/api/checkin", {})
    const text = res.text ?? JSON.stringify(res.json ?? {})
    ctx.log(text)
    if (/success/i.test(text)) {
      ctx.goal("check-in succeeded") // records the value; returns void
      return { status: "success", message: "Check-in succeeded", logs: text }
    }
    return { status: "failed", message: "Success marker not found; check the cookie", logs: text }
  }
}
```

Statuses are `success`, `already` and `failed`. `ctx.goal(value)` only records the achieved value — always return an explicit result object.

## Development

```bash
npm install
npm run build
npm run typecheck
npm run dev:server
npm run dev:dashboard
```

The dashboard dev server proxies `/paopao/api` to `http://127.0.0.1:8787`.

## License

MIT
