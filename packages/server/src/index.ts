import { existsSync } from "node:fs"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"
import fastifyStatic from "@fastify/static"
import Fastify from "fastify"
import { registerApi } from "./api.js"
import { loadConfig } from "./config.js"
import { Store } from "./db.js"
import { EventBus } from "./events.js"
import { Runner } from "./runner.js"
import { Scheduler } from "./scheduler.js"
import { ScriptRegistry } from "./scripts/registry.js"

async function main(): Promise<void> {
  const config = loadConfig()
  const store = new Store(config.dbPath, config.encryptionKey)
  const registry = new ScriptRegistry()
  await registry.loadFromDir(resolve(config.dataDir, "scripts"))
  const events = new EventBus()
  const runner = new Runner(config, store, registry, events)
  const scheduler = new Scheduler(store, runner, config, events)

  const app = Fastify({ logger: { level: process.env.OAC_LOG_LEVEL ?? "info" } })
  await registerApi(app, { config, store, registry, runner, scheduler, events })

  const publicDir = resolve(fileURLToPath(new URL(".", import.meta.url)), "public")
  if (existsSync(publicDir)) {
    await app.register(fastifyStatic, {
      root: publicDir,
      prefix: "/",
      cacheControl: false,
      setHeaders(reply, path) {
        const normalized = path.replace(/\\/g, "/")
        if (normalized.includes("/assets/") || normalized.includes("/fonts/")) {
          reply.setHeader("Cache-Control", "public, max-age=31536000, immutable")
        } else if (normalized.endsWith("index.html")) {
          reply.setHeader("Cache-Control", "no-cache")
        }
      }
    })
    app.setNotFoundHandler(async (request, reply) => {
      if (request.method === "GET" && !request.url.startsWith("/api/")) {
        return reply.type("text/html; charset=utf-8").sendFile("index.html")
      }
      return reply.code(404).send({ error: "不存在" })
    })
  }

  const shutdown = async (): Promise<void> => {
    await app.close()
    store.close()
    process.exit(0)
  }
  process.once("SIGINT", () => void shutdown())
  process.once("SIGTERM", () => void shutdown())

  await app.listen({ host: config.host, port: config.port })
  console.log(`[server] 签到自动化引擎已启动：http://${config.host}:${config.port}`)
}

void main().catch((error) => {
  console.error(error)
  process.exit(1)
})
