/**
 * Code Mode: run a short JavaScript program in a `node:vm` context where every
 * registered tool is exposed as an async function. Calls go through the
 * caller's `callTool`, so permissions, hooks and snapshots still apply.
 */
import vm from "node:vm"
import { truncate } from "./util"
import type { ToolResult } from "./types"

export interface CodeModeDeps {
  callTool: (name: string, args: Record<string, unknown>) => Promise<ToolResult>
  toolNames: () => string[]
  timeoutMs?: number
  abort?: AbortSignal
}

export interface CodeModeOutcome {
  output: string
  isError: boolean
}

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/

function formatValue(value: unknown): string {
  if (typeof value === "string") return value
  try {
    return JSON.stringify(value, null, 2) ?? String(value)
  } catch {
    return String(value)
  }
}

export async function runCodeMode(code: string, deps: CodeModeDeps): Promise<CodeModeOutcome> {
  if (!code.trim()) return { output: "Código vacío.", isError: true }
  const timeoutMs = Math.min(Math.max(deps.timeoutMs ?? 30_000, 100), 300_000)
  const logs: string[] = []
  const capture = (...args: unknown[]) => {
    logs.push(args.map((arg) => formatValue(arg)).join(" "))
  }
  const callableTools = deps
    .toolNames()
    .filter((name) => name !== "execute" && IDENTIFIER.test(name))

  const sandbox: Record<string, unknown> = {
    console: { log: capture, info: capture, warn: capture, error: capture },
    JSON,
    Math,
    Date,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Map,
    Set,
    Promise,
    RegExp,
    Error,
    TypeError,
    RangeError,
    setTimeout: undefined,
    toolNames: [...callableTools],
  }
  for (const name of callableTools) {
    sandbox[name] = async (args: Record<string, unknown> = {}) => {
      if (deps.abort?.aborted) throw new Error("Ejecución cancelada")
      return deps.callTool(name, args)
    }
  }

  const context = vm.createContext(sandbox)
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const script = new vm.Script(`(async () => {\n${code}\n})()`, { filename: "lunes-codemode.js" })
    const execution = script.runInContext(context, { timeout: timeoutMs }) as Promise<unknown>
    const value = await Promise.race([
      execution,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Timeout: el código excedió ${timeoutMs}ms`)), timeoutMs)
      }),
      new Promise<never>((_, reject) => {
        if (!deps.abort) return
        if (deps.abort.aborted) reject(new Error("Ejecución cancelada"))
        deps.abort.addEventListener("abort", () => reject(new Error("Ejecución cancelada")), { once: true })
      }),
    ])
    const parts = [logs.join("\n")]
    if (value !== undefined) parts.push(formatValue(value))
    return { output: truncate(parts.filter(Boolean).join("\n") || "(sin salida)", 60_000), isError: false }
  } catch (error) {
    const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error)
    const parts = [logs.join("\n"), message]
    return { output: truncate(parts.filter(Boolean).join("\n"), 60_000), isError: true }
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export const CODE_MODE_DESCRIPTION = `Ejecuta un programa JavaScript en un entorno aislado (VM) con acceso a las herramientas registradas como funciones asíncronas globales.
- Llama a una herramienta por su nombre: \`const r = await read({ path: "archivo.txt" })\` → devuelve { output, title?, isError? }.
- Usa console.log(...) para imprimir; el último valor de la expresión también se devuelve.
- Las llamadas siguen pasando por permisos, hooks y snapshots.
- Disponible: toolNames (array con los nombres). No hay acceso a red ni a imports.
- Para trabajo secuencial normal prefiere llamar a las herramientas directamente; usa execute cuando necesites bucles, compose o transformar resultados.`
