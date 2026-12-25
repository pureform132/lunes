/**
 * Plugins: local TypeScript/JavaScript modules loaded from `.lunes/plugins/`
 * (project) and `~/.lunes/plugins/` (global). They can register custom tools
 * and hook into tool execution.
 *
 * A plugin module default-exports either a function `(api) => void` or an
 * object `{ name, setup(api) }`.
 */
import { readdir } from "node:fs/promises"
import { basename, join } from "node:path"
import { pathToFileURL } from "node:url"
import type { ToolDefinition, ToolResult } from "./types"
import type { EventBus } from "./events"
import { lunesHome } from "./config"

export interface ToolBeforeContext {
  tool: string
  input: Record<string, unknown>
  sessionID: string
  messageID: string
  directory: string
  agent: string
}

export type ToolBeforeResult = void | { input?: Record<string, unknown> } | { deny: string }

export interface ToolAfterContext {
  tool: string
  input: Record<string, unknown>
  result: ToolResult
  sessionID: string
  messageID: string
  directory: string
}

export type ToolAfterResult = void | { output?: string; metadata?: Record<string, unknown>; isError?: boolean }

export interface SessionEndContext {
  sessionID: string
  directory: string
}

export interface PluginHooks {
  "tool.before": (context: ToolBeforeContext) => ToolBeforeResult | Promise<ToolBeforeResult>
  "tool.after": (context: ToolAfterContext) => ToolAfterResult | Promise<ToolAfterResult>
  "session.end": (context: SessionEndContext) => void | Promise<void>
}

export interface PluginAPI {
  readonly name: string
  readonly directory: string
  on<K extends keyof PluginHooks>(event: K, handler: PluginHooks[K]): void
  registerTool(tool: ToolDefinition): void
  log(...args: unknown[]): void
}

export interface PluginDefinition {
  name?: string
  setup(api: PluginAPI): void | Promise<void>
}

export type PluginModule = ((api: PluginAPI) => void | Promise<void>) | PluginDefinition

export interface PluginInfo {
  name: string
  path: string
  scope: "global" | "project"
  tools: string[]
  hooks: string[]
  error?: string
}

export interface PluginManagerOptions {
  directory: string
  bus?: EventBus
  extraPaths?: string[]
}

const HOOK_NAMES: Array<keyof PluginHooks> = ["tool.before", "tool.after", "session.end"]

export class PluginManager {
  private readonly registry = new Map<string, { info: PluginInfo; hooks: Record<string, Array<(context: never) => unknown>> }>()
  private readonly loadedPaths = new Set<string>()

  constructor(private readonly options: PluginManagerOptions) {}

  /** Discover and load plugins. Reloadable: later calls replace previous state. */
  async load(): Promise<PluginInfo[]> {
    this.registry.clear()
    this.loadedPaths.clear()
    const directories: Array<{ path: string; scope: PluginInfo["scope"] }> = [
      { path: join(lunesHome(), "plugins"), scope: "global" },
      { path: join(this.options.directory, ".lunes", "plugins"), scope: "project" },
      ...(this.options.extraPaths ?? []).map((path) => ({ path, scope: "project" as const })),
    ]
    for (const directory of directories) {
      let entries: string[]
      try {
        entries = (await readdir(directory.path)).sort()
      } catch {
        continue
      }
      for (const entry of entries) {
        if (!/\.(ts|js|mjs|cjs)$/i.test(entry)) continue
        const filePath = join(directory.path, entry)
        await this.loadOne(filePath, directory.scope)
      }
    }
    const list = this.list()
    this.options.bus?.emit("plugin.loaded", { plugins: list.map((plugin) => ({ name: plugin.name, error: plugin.error })) })
    return list
  }

  private async loadOne(filePath: string, scope: PluginInfo["scope"]): Promise<void> {
    const fallbackName = basename(filePath).replace(/\.(ts|js|mjs|cjs)$/i, "")
    const info: PluginInfo = { name: fallbackName, path: filePath, scope, tools: [], hooks: [] }
    const hooks: Record<string, Array<(context: never) => unknown>> = {}
    try {
      // Cache-bust so reload picks up edited plugins.
      const url = `${pathToFileURL(filePath).href}?t=${Date.now()}`
      const module = (await import(url)) as PluginModule & { default?: PluginModule }
      const exported = (module.default ?? module) as PluginModule
      const definition: PluginDefinition =
        typeof exported === "function" ? { setup: exported } : (exported as PluginDefinition)
      if (typeof definition.setup !== "function") throw new Error("el plugin no exporta una función setup(api)")
      if (definition.name) info.name = definition.name
      const api: PluginAPI = {
        name: info.name,
        directory: this.options.directory,
        on: (event, handler) => {
          if (!HOOK_NAMES.includes(event)) throw new Error(`hook desconocido: ${event}`)
          hooks[event] ??= []
          hooks[event]!.push(handler as (context: never) => unknown)
          if (!info.hooks.includes(event)) info.hooks.push(event)
        },
        registerTool: (tool) => {
          if (!tool?.id || typeof tool.execute !== "function") throw new Error("tool inválida: falta id o execute")
          info.tools.push(tool.id)
          this.customTools.set(tool.id, tool)
        },
        log: (...args) => console.log(`[plugin:${info.name}]`, ...args),
      }
      await definition.setup(api)
      this.loadedPaths.add(filePath)
    } catch (error) {
      info.error = error instanceof Error ? error.message : String(error)
    }
    this.registry.set(filePath, { info, hooks })
  }

  private readonly customTools = new Map<string, ToolDefinition>()

  list(): PluginInfo[] {
    return [...this.registry.values()].map((entry) => entry.info)
  }

  tools(): ToolDefinition[] {
    return [...this.customTools.values()]
  }

  async runToolBefore(
    context: ToolBeforeContext,
  ): Promise<{ denied?: string; input: Record<string, unknown> }> {
    let input = context.input
    for (const { info, hooks } of this.registry.values()) {
      for (const handler of hooks["tool.before"] ?? []) {
        try {
          const outcome = (await handler({ ...context, input } as never)) as ToolBeforeResult
          if (outcome && typeof outcome === "object" && "deny" in outcome && typeof outcome.deny === "string") {
            return { denied: outcome.deny, input }
          }
          if (outcome && typeof outcome === "object" && "input" in outcome && outcome.input && typeof outcome.input === "object") {
            input = outcome.input
          }
        } catch (error) {
          return { denied: `plugin ${info.name}: ${error instanceof Error ? error.message : String(error)}`, input }
        }
      }
    }
    return { input }
  }

  async runToolAfter(context: ToolAfterContext): Promise<ToolResult> {
    let result = context.result
    for (const { info, hooks } of this.registry.values()) {
      for (const handler of hooks["tool.after"] ?? []) {
        try {
          const outcome = (await handler({ ...context, result } as never)) as ToolAfterResult
          if (outcome && typeof outcome === "object") {
            result = {
              ...result,
              output: outcome.output ?? result.output,
              metadata: { ...(result.metadata ?? {}), ...(outcome.metadata ?? {}) },
              isError: outcome.isError ?? result.isError,
            }
          }
        } catch (error) {
          console.error(`[plugin:${info.name}] tool.after falló:`, error instanceof Error ? error.message : error)
        }
      }
    }
    return result
  }

  async runSessionEnd(context: SessionEndContext): Promise<void> {
    for (const { info, hooks } of this.registry.values()) {
      for (const handler of hooks["session.end"] ?? []) {
        try {
          await handler(context as never)
        } catch (error) {
          console.error(`[plugin:${info.name}] session.end falló:`, error instanceof Error ? error.message : error)
        }
      }
    }
  }
}
