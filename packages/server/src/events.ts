import type { ServerResponse } from "node:http"
import type { ServerEvent } from "@oac/shared"

type Listener = (event: ServerEvent) => void

export class EventBus {
  private readonly listeners = new Set<Listener>()
  private readonly clients = new Set<ServerResponse>()

  on(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  emit(event: ServerEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event)
      } catch {
        // 单个订阅者失败不影响其他订阅者
      }
    }
    const payload = `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`
    for (const client of this.clients) {
      client.write(payload)
    }
  }

  attach(res: ServerResponse): void {
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no"
    })
    res.write(": connected\n\n")
    this.clients.add(res)
    res.on("close", () => this.clients.delete(res))
  }
}
