# PaopaoHands

[English](README.en.md) | [简体中文](README.md)

[![M8ven Score](https://m8ven.ai/badge/mcp/blazinghands/paopaohands)](https://m8ven.ai/mcp/blazinghands/paopaohands?s=readme)

PaopaoHands is a self-hosted engine for daily check-ins and other scheduled web tasks. It runs HTTP and browser scripts on a schedule or on demand, records what each task was supposed to achieve and what it actually got, and gives you a web dashboard plus an MCP server.

- It runs on your own machine or server. Your tasks run on your engine.
- The dashboard is where you create, inspect and run tasks.
- The MCP server lets an agent query, create and run tasks on that same engine.
- The MCP server connects to your engine only. It does not use a shared third-party service or token.

## Packages

| Package | What it does |
| --- | --- |
| `packages/server` | Long-running engine: REST API, scheduler, runner, SQLite storage, SSE events, dashboard hosting |
| `packages/dashboard` | Web dashboard: React and Vite, built into `packages/server/dist/public` |
| `packages/mcp` | MCP server over stdio: task, script and credential tools for agents |
| `packages/plugin` | OpenCode plugin: chat tools and commands as a second entry point |
| `packages/shared` | Shared types and API path constants |

## Screenshots

These screenshots come from a local test instance. All data is simulated. The sample sites, accounts, tokens and email addresses are fictional; no real credentials appear in the images.

### Overview

Today's results, failed-task warning, seven-day trend and recent results.

![Overview](docs/screenshots/overview-2026-12.png)

### Tasks

Task status, next run, latest result and quick actions.

![Tasks](docs/screenshots/tasks-2026-12.png)

### New task

A two-step wizard: pick a script, then fill in the task, parameters, credentials and schedule.

![New task](docs/screenshots/task-wizard-2026-12.png)

### Script library

Scripts are shown as cards. Open a card for parameters, credentials, sample parameters and source code.

![Script library](docs/screenshots/script-library-2026-12.png)

### Script detail

Runtime parameters, required credentials and the source of a custom script.

![Script detail](docs/screenshots/script-detail-2026-12.png)

### Run history

Filter by task and result. Open a run to see what it got, whether the goal was met, and the key steps.

![Run history](docs/screenshots/run-history-2026-12.png)

### Execution stats

Completion rate, success / already checked in / failure split, seven-day trend and per-script results.

![Execution stats](docs/screenshots/execution-stats-2026-12.png)

### Credentials

Credentials are shown as cards. Passwords and cookies are masked by default.

![Credentials](docs/screenshots/credentials-2026-12.png)

### Credential detail

Open a credential to see each field. The eye button reveals only that field, and you can copy or edit it.

![Credential detail](docs/screenshots/credential-detail-2026-12.png)

## Requirements

- Node.js 22.5 or newer, because the engine uses `node:sqlite`
- npm
- Docker and Docker Compose for the server deployment
- Chromium for scripts that run in `mode: "browser"`

## Deployment

### Docker Compose

1. Clone the repository:

```bash
git clone https://github.com/Blazinghands/paopaoHands.git
cd paopaoHands
```

2. Create the environment file:

```bash
cp deploy/.env.example deploy/.env
```

Edit `deploy/.env` and set at least:

- `OAC_AUTH_TOKEN`: the token for the dashboard and API. Use a long random string.
- `OAC_ENCRYPTION_KEY`: optional. If empty, the engine creates one in the data directory.

3. Start the container:

```bash
docker compose -f deploy/docker-compose.yml up -d --build
```

The container binds port `8787` to `127.0.0.1` by default. For public access, put Nginx or Caddy in front with HTTPS. Do not expose the API directly to the internet. The dashboard is built for the `/paopao/` subpath, so proxy `/paopao/` to `http://127.0.0.1:8787`.

4. Open the dashboard:

```text
https://your-domain.example.com/paopao/?token=YOUR_OAC_AUTH_TOKEN
```

For local access:

```text
http://localhost:8787/paopao/?token=YOUR_OAC_AUTH_TOKEN
```

### Local Node.js

```bash
npm install
npm run build
```

Start the engine with a token:

```bash
OAC_AUTH_TOKEN=your-token npm start
```

Windows PowerShell:

```powershell
$env:OAC_AUTH_TOKEN="your-token"
npm start
```

Dashboard address:

```text
http://localhost:8787/paopao/?token=YOUR_OAC_AUTH_TOKEN
```

For browser-mode scripts, install Chromium and set `CHROMIUM_PATH` to its executable.

## Configuration

The engine reads these environment variables:

| Variable | Default | What it does |
| --- | --- | --- |
| `OAC_AUTH_TOKEN` | none | Required. Bearer token for the dashboard and API |
| `OAC_ENCRYPTION_KEY` | generated | 64-character hex string used to encrypt credentials |
| `OAC_HOST` | `0.0.0.0` | Listen address |
| `OAC_PORT` | `8787` | Listen port |
| `OAC_DATA_DIR` | `data` | Database, credentials and custom scripts |
| `OAC_TIMEZONE` | `Asia/Shanghai` | Time zone for scheduled tasks |
| `OAC_CONCURRENCY` | `4` | Maximum concurrent runs |
| `OAC_RUN_RETENTION_DAYS` | `3` | Days to keep run records |
| `CHROMIUM_PATH` | none | Chromium executable for browser-mode scripts |
| `OAC_LLM_BASE_URL` / `OAC_LLM_API_KEY` / `OAC_LLM_MODEL` | none | Optional. Script generation in the dashboard |

Credentials are encrypted in the database and are never written to run logs.

## Using the dashboard

- **Overview**: today's successes, including already-checked-in runs; failures; running tasks; next run.
- **Tasks**: create tasks, see recent results and site links, run or enable/disable a task.
- **Run history**: browse past runs and open a result to see what was achieved, whether the goal was met and the key steps.
- **Execution stats**: completion rate, daily trend and per-script results.
- **Script library** and **Credentials**: browse scripts and credentials. Open a detail panel for parameters, source code or field values.
- **Settings**: switch between system, light and dark themes; check the dashboard address and token status.

Creating a task takes two steps: choose a script, then set the task and save. The task's target value and evidence keyword decide whether a run counts as achieved.

## MCP server

The MCP server uses stdio and is started by the agent client. Each user connects it to their own PaopaoHands engine.

Environment variables:

| Variable | Default | What it does |
| --- | --- | --- |
| `PAOPAO_HANDS_SERVER_URL` | `http://localhost:8787` | Your engine address. Include the subpath if the dashboard is mounted under one |
| `PAOPAO_HANDS_TOKEN` | none | Required for tool calls. Same value as `OAC_AUTH_TOKEN`. The server still starts without it and returns a clear configuration message |
| `PAOPAO_HANDS_TIMEOUT_MS` | `20000` | HTTP timeout in milliseconds, from 1000 to 120000 |

OpenCode config:

```json
{
  "mcp": {
    "servers": {
      "paopao-hands": {
        "type": "local",
        "command": ["node", "<project>/packages/mcp/dist/index.js"],
        "environment": {
          "PAOPAO_HANDS_SERVER_URL": "http://localhost:8787",
          "PAOPAO_HANDS_TOKEN": "your-token"
        }
      }
    }
  }
}
```

Claude Desktop config:

```json
{
  "mcpServers": {
    "paopao-hands": {
      "command": "node",
      "args": ["<project>/packages/mcp/dist/index.js"],
      "env": {
        "PAOPAO_HANDS_SERVER_URL": "http://localhost:8787",
        "PAOPAO_HANDS_TOKEN": "your-token"
      }
    }
  }
}
```

`paopao_status` returns engine health, a task summary and the engine address. The agent can pass the dashboard address to the user for direct inspection.

### MCP tools

| Tool | What it does |
| --- | --- |
| `paopao_status` | Engine status, failed tasks, task summary and next run |
| `paopao_list_tasks` | List tasks by name or status |
| `paopao_list_scripts` | List scripts with mode, parameters and credential requirements |
| `paopao_list_secrets` | List credential names, fields and the tasks that use them. Never returns values |
| `paopao_list_runs` | List recent runs, or open one run by `runId` with the tail of its log |
| `paopao_stats` | Completion rate, success / already checked in / failed counts, and per-script results |
| `paopao_preview_cron` | Preview the next run times for a cron expression |
| `paopao_create_task` | Create a task. Script name or ID works; mode and matching credentials are filled automatically |
| `paopao_update_task` | Change parameters, schedule, credentials or target |
| `paopao_set_task_enabled` | Set a task to enabled or disabled explicitly |
| `paopao_run_task` | Run a task now, optionally wait for the result and return the log tail |
| `paopao_delete_task` | Delete a task |
| `paopao_save_secret` | Create a credential or merge new values into an existing one. Values are encrypted |
| `paopao_trial_script` | Trial-run a script with parameters, without creating a task |
| `paopao_script_guide` | Return the script specification and a minimal example |

Every tool returns both a readable summary and structured content. Failures come back as tool errors with a fix to try, so the MCP connection stays up. Tasks, scripts and credentials can be addressed by name or ID; an ambiguous name returns the candidates.

## Writing a script

A script is an ESM module that default-exports `{ descriptor, async run(ctx) }`. It does not import external packages or read files. Everything it needs comes from `ctx`. The full specification is available from the dashboard prompt generator or the `paopao_script_guide` MCP tool.

Minimal example:

```js
export default {
  descriptor: {
    id: "example-http",
    name: "Example HTTP check-in",
    mode: "http",
    summary: "Send a cookie to a check-in endpoint and read the result",
    credentials: [{ key: "COOKIE", label: "Cookie", type: "password", required: true }],
    params: []
  },
  async run(ctx) {
    ctx.http.setCookieHeader(ctx.secrets.COOKIE)
    const res = await ctx.http.post("https://example.com/api/checkin", {})
    const text = res.text ?? JSON.stringify(res.json ?? {})
    ctx.log(text)
    if (/success|成功/i.test(text)) {
      ctx.goal("check-in succeeded")
      return { status: "success", message: "check-in succeeded", logs: text }
    }
    if (/already|已签/i.test(text)) return { status: "already", message: "already checked in today" }
    return { status: "failed", message: "No success marker; check the cookie", logs: text }
  }
}
```

`ctx.goal(value)` records the value this run actually achieved. It returns nothing. Call it, then explicitly return `{ status: "success", ... }` so the engine marks the run as successful and compares the achieved value with the task's target and evidence keyword.

## Development

```bash
npm install
npm run build
npm run typecheck
npm run dev:server
npm run dev:dashboard
```

`npm run build` builds shared, dashboard, server, plugin and mcp in that order. The dashboard output goes to `packages/server/dist/public` and is served by the engine.

## Project structure

```text
packages/
  shared/      Shared types and API constants
  server/      Engine, scheduler, runner, REST API, storage
  dashboard/   Web dashboard
  plugin/      OpenCode plugin
  mcp/         MCP server
deploy/
  Dockerfile
  docker-compose.yml
  scripts/     Example check-in scripts
docs/
  SCRIPT_SPEC.md
  UI_RESEARCH.md
```

## M8ven

This project is listed on the [M8ven MCP Trust Index](https://m8ven.ai/mcp/blazinghands/paopaohands). M8ven reads the public GitHub source and lists the tools, environment variables and static checks it finds. Its grade reflects project maturity and how much can be verified, not a security certification. The badge updates after each scan.

## License

MIT. See `LICENSE`.
