import { existsSync, readFileSync, readdirSync } from "node:fs"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import type { FieldDescriptor, ScriptDescriptor, ScriptParamSchema } from "@oac/shared"
import { browserGeneric, httpGeneric, ping } from "./builtins.js"
import type { CheckinScript } from "./types.js"

function schemaFromFields(fields: FieldDescriptor[]): ScriptParamSchema[] {
  return fields.map((field) => {
    const type: ScriptParamSchema["type"] =
      field.type === "password" ? "secret"
        : field.type === "number" ? "number"
          : field.type === "boolean" ? "boolean"
            : "string"
    const schema: ScriptParamSchema = { key: field.key, label: field.label, type }
    if (field.required !== undefined) schema.required = field.required
    if (field.placeholder !== undefined) schema.placeholder = field.placeholder
    return schema
  })
}

export class ScriptRegistry {
  private readonly scripts = new Map<string, CheckinScript>()
  private readonly builtinIds = new Set<string>()
  private readonly sources = new Map<string, string>()
  private customDir = ""

  constructor() {
    this.register(httpGeneric)
    this.register(browserGeneric)
    this.register(ping)
    for (const id of this.scripts.keys()) this.builtinIds.add(id)
  }

  register(script: CheckinScript): void {
    const id = script?.descriptor?.id
    if (!id) throw new Error("脚本缺少 descriptor.id")
    if (this.scripts.has(id)) throw new Error(`脚本 id 重复：${id}`)
    this.scripts.set(id, script)
  }

  isBuiltin(id: string): boolean {
    return this.builtinIds.has(id)
  }

  has(id: string): boolean {
    return this.scripts.has(id)
  }

  get(id: string): CheckinScript | undefined {
    return this.scripts.get(id)
  }

  /** 对外统一的描述：保留旧字段，同时补充新的可选字段。 */
  list(): ScriptDescriptor[] {
    return Array.from(this.scripts.values(), (script) => {
      const descriptor = script.descriptor
      return {
        ...descriptor,
        description: descriptor.description ?? descriptor.summary,
        builtin: this.builtinIds.has(descriptor.id),
        paramsSchema: descriptor.paramsSchema ?? schemaFromFields(descriptor.params),
        ...(this.sources.has(descriptor.id) ? { code: this.sources.get(descriptor.id) } : {})
      }
    })
  }

  async loadFromDir(directory: string): Promise<number> {
    this.customDir = resolve(directory)
    if (!existsSync(directory)) return 0
    let loaded = 0
    for (const name of readdirSync(directory)) {
      if (!name.endsWith(".js") && !name.endsWith(".mjs")) continue
      const file = resolve(directory, name)
      try {
        // 追加查询参数，避免覆盖同名脚本后复用 ESM 模块缓存。
        const url = `${pathToFileURL(file).href}?t=${Date.now()}`
        const module = (await import(url)) as { default?: CheckinScript }
        const script = module.default
        if (!script?.descriptor?.id || typeof script.run !== "function") {
          console.warn(`[scripts] 跳过无效脚本：${name}`)
          continue
        }
        this.register(script)
        this.sources.set(script.descriptor.id, readFileSync(file, "utf8"))
        loaded += 1
        console.log(`[scripts] 已加载自定义脚本 ${script.descriptor.id}（${name}）`)
      } catch (error) {
        console.warn(`[scripts] 加载失败 ${name}：${String(error)}`)
      }
    }
    return loaded
  }

  /** 清空已加载的自定义脚本（保留内置脚本），再从磁盘重新加载。 */
  async reload(directory?: string): Promise<number> {
    for (const id of Array.from(this.scripts.keys())) {
      if (!this.builtinIds.has(id)) {
        this.scripts.delete(id)
        this.sources.delete(id)
      }
    }
    const target = directory ? resolve(directory) : this.customDir
    if (!target) return 0
    return this.loadFromDir(target)
  }
}
