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

function ensureDir(dir: string): boolean {
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    return isWritable(dir)
  } catch {
    return false
  }
}

/**
 * Chromium 会往 HOME 下的 .config/.cache 写配置。共享 /tmp 可能残留其它用户创建的目录，
 * 导致非 root 服务无法启动浏览器；这里始终改用按用户隔离且可写的目录。
 */
export function browserLaunchEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env }
  try {
    const uid = typeof process.getuid === "function" ? process.getuid() : "user"
    const subdirs = [".config", ".cache", ".local/share"]
    let home = join(tmpdir(), `oac-browser-${uid}`)
    const ready = (base: string): boolean =>
      isWritable(base) && subdirs.every((sub) => ensureDir(join(base, sub)))
    if (!ensureDir(home) || !ready(home)) {
      home = mkdtempSync(join(tmpdir(), "oac-browser-"))
      for (const sub of subdirs) ensureDir(join(home, sub))
    }
    env.HOME = home
    env.XDG_CONFIG_HOME = join(home, ".config")
    env.XDG_CACHE_HOME = join(home, ".cache")
    env.XDG_DATA_HOME = join(home, ".local", "share")
  } catch {
    /* 临时目录也不可写时保持原环境，让浏览器启动报出明确错误 */
  }
  return env
}
