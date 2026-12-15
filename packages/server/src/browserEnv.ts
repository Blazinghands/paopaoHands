import { accessSync, constants, mkdirSync, mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

function isWritable(dir: string | undefined): boolean {
  if (!dir) return false
  try {
    accessSync(dir, constants.W_OK)
    return true
  } catch {
    return false
  }
}

/**
 * Chromium 启动时需要可写的 HOME 存放配置与崩溃数据库；
 * 非 root 或容器环境下 HOME 可能指向不可写目录，这里回退到临时目录。
 */
export function browserLaunchEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env }
  try {
    const uid = typeof process.getuid === "function" ? process.getuid() : "user"
    let home = env.HOME
    if (!isWritable(home)) {
      let fallback = join(tmpdir(), `oac-browser-${uid}`)
      mkdirSync(fallback, { recursive: true, mode: 0o700 })
      if (!isWritable(fallback)) fallback = mkdtempSync(join(tmpdir(), "oac-browser-"))
      home = fallback
      env.HOME = fallback
    }
    if (!isWritable(env.XDG_CACHE_HOME)) {
      const cache = join(home ?? tmpdir(), ".cache")
      mkdirSync(cache, { recursive: true, mode: 0o700 })
      env.XDG_CACHE_HOME = cache
    }
  } catch {
    /* 临时目录也不可写时保持原环境，让浏览器启动报出明确错误 */
  }
  return env
}
