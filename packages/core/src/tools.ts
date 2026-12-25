/**
 * Tool registry and the built-in toolset. Every tool declares a JSON Schema,
 * validates its input and returns a structured ToolResult. Higher layers
 * (memory, skills, kanban, adia, subagents) register extra tools here.
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import { dirname, isAbsolute, join, relative, resolve } from "node:path"
import type { JsonSchema, ToolContext, ToolDefinition, ToolResult } from "./types"
import { id, now, truncate } from "./util"
import { queryAll, run } from "./db"
import {
  vcsBranches,
  vcsCheckout,
  vcsCreateBranch,
  vcsDiff,
  vcsLog,
  vcsStatus,
  vcsWorktreeAdd,
  vcsWorktreeRemove,
  vcsWorktrees,
} from "./vcs"

export const TOOL_SEARCH_ID = "tool_search"

export class ToolRegistry {
  private readonly tools = new Map<string, ToolDefinition>()

  register(...tools: ToolDefinition[]): this {
    for (const tool of tools) this.tools.set(tool.id, tool)
    return this
  }

  unregister(toolID: string): void {
    this.tools.delete(toolID)
  }

  get(toolID: string): ToolDefinition | undefined {
    return this.tools.get(toolID)
  }

  has(toolID: string): boolean {
    return this.tools.has(toolID)
  }

  list(filter?: string[]): ToolDefinition[] {
    const all = [...this.tools.values()]
    return filter ? all.filter((tool) => filter.includes(tool.id)) : all
  }

  toProviderTools(filter?: string[]): Array<{ name: string; description: string; parameters: JsonSchema }> {
    return this.list(filter).map((tool) => ({
      name: tool.id,
      description: tool.description,
      parameters: tool.parameters,
    }))
  }
}

/** Validate a JSON Schema subset; returns human readable errors. */
export function validateArguments(schema: JsonSchema, input: unknown): string[] {
  const errors: string[] = []
  if (schema.type === "object") {
    if (typeof input !== "object" || input === null || Array.isArray(input)) {
      return ["se esperaba un objeto"]
    }
    const record = input as Record<string, unknown>
    for (const required of schema.required ?? []) {
      if (record[required] === undefined) errors.push(`falta el campo requerido "${required}"`)
    }
    for (const [key, value] of Object.entries(record)) {
      const prop = schema.properties?.[key]
      if (!prop) {
        if (schema.additionalProperties === false) errors.push(`campo no permitido "${key}"`)
        continue
      }
      for (const error of validateArguments(prop, value)) errors.push(`${key}: ${error}`)
    }
    return errors
  }
  if (input === undefined) return errors
  switch (schema.type) {
    case "string":
      if (typeof input !== "string") errors.push("se esperaba un string")
      break
    case "number":
      if (typeof input !== "number") errors.push("se esperaba un número")
      break
    case "integer":
      if (!Number.isInteger(input)) errors.push("se esperaba un entero")
      break
    case "boolean":
      if (typeof input !== "boolean") errors.push("se esperaba un booleano")
      break
    case "array":
      if (!Array.isArray(input)) errors.push("se esperaba un array")
      else if (schema.items) {
        input.forEach((item, index) => {
          for (const error of validateArguments(schema.items!, item)) errors.push(`[${index}]: ${error}`)
        })
      }
      break
  }
  if (schema.enum && !schema.enum.includes(input)) errors.push(`valor fuera de ${JSON.stringify(schema.enum)}`)
  return errors
}

export function resolveToolPath(directory: string, path: string): string {
  return isAbsolute(path) ? path : resolve(directory, path)
}

function displayPath(directory: string, absolute: string): string {
  const rel = relative(directory, absolute)
  return rel && !rel.startsWith("..") ? rel.replace(/\\/g, "/") : absolute.replace(/\\/g, "/")
}

// ── Argument schemas ────────────────────────────────────────────────────────

const pathArg: JsonSchema = { type: "string", description: "Ruta del archivo o directorio, relativa al directorio de trabajo o absoluta." }

// ── Tools ──────────────────────────────────────────────────────────────────

export function fileTools(): ToolDefinition[] {
  const read: ToolDefinition = {
    id: "read",
    description: "Lee un archivo de texto y devuelve su contenido con números de línea. Usa offset/limit para archivos grandes.",
    parameters: {
      type: "object",
      properties: {
        path: pathArg,
        offset: { type: "number", description: "Línea inicial (1-based)." },
        limit: { type: "number", description: "Máximo de líneas a devolver." },
      },
      required: ["path"],
    },
    async execute(input, ctx) {
      const path = resolveToolPath(ctx.directory, String(input.path))
      try {
        const stat = statSync(path)
        if (stat.isDirectory()) return { output: listDirectory(path, 1), title: displayPath(ctx.directory, path) }
        if (stat.size > 5_000_000) return { output: `Archivo demasiado grande (${stat.size} bytes). Usa grep o offset.`, isError: true }
        const buffer = await readFile(path)
        if (buffer.includes(0)) return { output: "El archivo parece binario.", isError: true }
        const lines = buffer.toString("utf8").split(/\r?\n/)
        const offset = Math.max(1, Number(input.offset ?? 1))
        const limit = Math.max(1, Number(input.limit ?? 2000))
        const selected = lines.slice(offset - 1, offset - 1 + limit)
        const width = String(offset + selected.length - 1).length
        const body = selected
          .map((line, index) => `${String(offset + index).padStart(width, "0")}| ${line}`)
          .join("\n")
        const suffix = offset - 1 + selected.length < lines.length ? `\n... (${lines.length} líneas en total)` : ""
        return { output: `<file path="${displayPath(ctx.directory, path)}">\n${body}${suffix}\n</file>`, title: displayPath(ctx.directory, path) }
      } catch (error) {
        return { output: `No se pudo leer ${displayPath(ctx.directory, path)}: ${String(error)}`, isError: true }
      }
    },
  }

  const write: ToolDefinition = {
    id: "write",
    description: "Escribe un archivo completo (crea directorios si faltan). Sobrescribe si existe.",
    parameters: {
      type: "object",
      properties: { path: pathArg, content: { type: "string", description: "Contenido completo del archivo." } },
      required: ["path", "content"],
    },
    async execute(input, ctx) {
      const path = resolveToolPath(ctx.directory, String(input.path))
      try {
        await mkdir(dirname(path), { recursive: true })
        const content = String(input.content ?? "")
        const temp = `${path}.tmp-${process.pid}`
        await writeFile(temp, content, "utf8")
        await rename(temp, path)
        return { output: `Archivo escrito: ${displayPath(ctx.directory, path)} (${content.length} caracteres)`, title: displayPath(ctx.directory, path) }
      } catch (error) {
        return { output: `No se pudo escribir: ${String(error)}`, isError: true }
      }
    },
  }

  const edit: ToolDefinition = {
    id: "edit",
    description: "Reemplaza texto exacto dentro de un archivo. oldString debe aparecer una vez, salvo replaceAll.",
    parameters: {
      type: "object",
      properties: {
        path: pathArg,
        oldString: { type: "string", description: "Texto exacto a reemplazar." },
        newString: { type: "string", description: "Texto de reemplazo." },
        replaceAll: { type: "boolean", description: "Reemplaza todas las ocurrencias." },
      },
      required: ["path", "oldString", "newString"],
    },
    async execute(input, ctx) {
      const path = resolveToolPath(ctx.directory, String(input.path))
      try {
        const original = await readFile(path, "utf8")
        const oldString = String(input.oldString)
        const newString = String(input.newString)
        if (oldString === newString) return { output: "oldString y newString son idénticos.", isError: true }
        const occurrences = original.split(oldString).length - 1
        if (occurrences === 0) return { output: "oldString no aparece en el archivo.", isError: true }
        if (occurrences > 1 && input.replaceAll !== true) {
          return { output: `oldString aparece ${occurrences} veces; añade contexto o usa replaceAll.`, isError: true }
        }
        const updated = input.replaceAll === true ? original.split(oldString).join(newString) : original.replace(oldString, newString)
        await writeFile(path, updated, "utf8")
        return { output: `Editado ${displayPath(ctx.directory, path)} (${occurrences} ocurrencia(s)).`, title: displayPath(ctx.directory, path) }
      } catch (error) {
        return { output: `No se pudo editar: ${String(error)}`, isError: true }
      }
    },
  }

  const patch: ToolDefinition = {
    id: "patch",
    description: "Aplica un diff unificado a uno o más archivos.",
    parameters: {
      type: "object",
      properties: { diff: { type: "string", description: "Diff unificado (---/+++/@@)." } },
      required: ["diff"],
    },
    async execute(input, ctx) {
      try {
        const results = applyUnifiedDiff(String(input.diff ?? ""), ctx.directory)
        return { output: results.join("\n") || "Diff vacío.", title: "patch" }
      } catch (error) {
        return { output: `No se pudo aplicar el patch: ${String(error)}`, isError: true }
      }
    },
  }

  const glob: ToolDefinition = {
    id: "glob",
    description: "Busca archivos por patrón glob (**, *, ?) dentro del proyecto.",
    parameters: {
      type: "object",
      properties: { pattern: { type: "string", description: "Patrón, p. ej. src/**/*.ts" }, path: { type: "string", description: "Directorio base opcional." } },
      required: ["pattern"],
    },
    async execute(input, ctx) {
      try {
        const cwd = input.path ? resolveToolPath(ctx.directory, String(input.path)) : ctx.directory
        const scanner = new Bun.Glob(String(input.pattern)).scan({ cwd, onlyFiles: true, dot: false })
        const matches: string[] = []
        for await (const match of scanner) {
          matches.push(match.replace(/\\/g, "/"))
          if (matches.length >= 200) break
        }
        matches.sort()
        return { output: matches.length ? matches.join("\n") : "Sin coincidencias.", title: String(input.pattern) }
      } catch (error) {
        return { output: `Glob inválido: ${String(error)}`, isError: true }
      }
    },
  }

  const grep: ToolDefinition = {
    id: "grep",
    description: "Busca una expresión regular en el contenido de los archivos del proyecto.",
    parameters: {
      type: "object",
      properties: {
        pattern: { type: "string", description: "Expresión regular." },
        path: { type: "string", description: "Archivo o directorio donde buscar." },
        include: { type: "string", description: "Glob de archivos, p. ej. *.ts" },
        literal: { type: "boolean", description: "Tratar el patrón como texto literal." },
      },
      required: ["pattern"],
    },
    async execute(input, ctx) {
      try {
        const root = input.path ? resolveToolPath(ctx.directory, String(input.path)) : ctx.directory
        const raw = String(input.pattern)
        const regex = new RegExp(input.literal ? raw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : raw, "i")
        const includeGlob = input.include ? new Bun.Glob(String(input.include)) : undefined
        const matches: string[] = []
        const limit = 100
        const walk = async (dir: string) => {
          if (matches.length >= limit) return
          let entries
          try {
            entries = readdirSync(dir, { withFileTypes: true })
          } catch {
            return
          }
          for (const entry of entries) {
            if (matches.length >= limit) return
            if (entry.name === "node_modules" || entry.name === ".git" || entry.name === "dist") continue
            const full = join(dir, entry.name)
            if (entry.isDirectory()) {
              await walk(full)
              continue
            }
            if (includeGlob && !includeGlob.match(entry.name)) continue
            const stat = statSync(full)
            if (stat.size > 2_000_000) continue
            let text: string
            try {
              text = await readFile(full, "utf8")
            } catch {
              continue
            }
            if (text.includes("\u0000")) continue
            text.split(/\r?\n/).forEach((line, index) => {
              if (matches.length < limit && regex.test(line)) {
                matches.push(`${displayPath(ctx.directory, full)}:${index + 1}: ${line.trim().slice(0, 240)}`)
              }
            })
          }
        }
        const stat = statSync(root)
        if (stat.isFile()) {
          const text = await readFile(root, "utf8")
          text.split(/\r?\n/).forEach((line, index) => {
            if (matches.length < limit && regex.test(line)) matches.push(`${displayPath(ctx.directory, root)}:${index + 1}: ${line.trim()}`)
          })
        } else {
          await walk(root)
        }
        return { output: matches.length ? matches.join("\n") : "Sin coincidencias.", title: raw }
      } catch (error) {
        return { output: `Error en grep: ${String(error)}`, isError: true }
      }
    },
  }

  const list: ToolDefinition = {
    id: "list",
    description: "Lista el contenido de un directorio.",
    parameters: {
      type: "object",
      properties: { path: { type: "string", description: "Directorio (por defecto el de trabajo)." } },
    },
    async execute(input, ctx) {
      const path = input.path ? resolveToolPath(ctx.directory, String(input.path)) : ctx.directory
      try {
        return { output: listDirectory(path, 1), title: displayPath(ctx.directory, path) }
      } catch (error) {
        return { output: `No se pudo listar: ${String(error)}`, isError: true }
      }
    },
  }

  return [read, write, edit, patch, glob, grep, list]
}

export function shellTool(): ToolDefinition {
  return {
    id: "bash",
    description:
      "Ejecuta un comando de shell en el directorio de trabajo. En Windows usa PowerShell. Devuelve salida y código de salida.",
    parameters: {
      type: "object",
      properties: {
        command: { type: "string", description: "Comando a ejecutar." },
        timeout: { type: "number", description: "Timeout en ms (máx 600000)." },
        workdir: { type: "string", description: "Directorio de ejecución opcional." },
      },
      required: ["command"],
    },
    async execute(input, ctx) {
      const command = String(input.command)
      const timeoutMs = Math.min(600_000, Math.max(1_000, Number(input.timeout ?? 120_000)))
      const cwd = input.workdir ? resolveToolPath(ctx.directory, String(input.workdir)) : ctx.directory
      const isWindows = process.platform === "win32"
      const argv = isWindows
        ? ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", command]
        : ["/bin/sh", "-c", command]
      const proc = Bun.spawn({ cmd: argv, cwd, stdout: "pipe", stderr: "pipe", env: { ...process.env } })
      let timedOut = false
      const timer = setTimeout(() => {
        timedOut = true
        proc.kill()
      }, timeoutMs)
      const onAbort = () => proc.kill()
      ctx.abort.addEventListener("abort", onAbort, { once: true })
      try {
        const [stdout, stderr, exitCode] = await Promise.all([
          new Response(proc.stdout).text(),
          new Response(proc.stderr).text(),
          proc.exited,
        ])
        const output = [
          `<bash exit="${exitCode}"${timedOut ? ' timeout="true"' : ""}>`,
          truncate(stdout, 60_000),
          stderr ? `[stderr]\n${truncate(stderr, 20_000)}` : "",
          "</bash>",
        ]
          .filter(Boolean)
          .join("\n")
        return { output, title: command.slice(0, 80), isError: exitCode !== 0, metadata: { exitCode, timedOut } }
      } finally {
        clearTimeout(timer)
        ctx.abort.removeEventListener("abort", onAbort)
      }
    },
  }
}

export interface SearchResult {
  title: string
  url: string
  snippet: string
}

/** Parse DuckDuckGo HTML/Lite result pages into structured results. */
export function parseSearchResults(html: string): SearchResult[] {
  const anchors: Array<{ url: string; title: string }> = []
  for (const match of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const attrs = match[1] ?? ""
    if (!/class=["'][^"']*(result__a|result-link)/i.test(attrs)) continue
    const href = /href=["']([^"']+)["']/i.exec(attrs)?.[1] ?? ""
    const url = normalizeSearchHref(href)
    if (!url) continue
    const title = htmlToText(match[2] ?? "").replace(/\s+/g, " ").trim()
    if (title) anchors.push({ url, title })
  }
  const snippets: string[] = []
  for (const match of html.matchAll(/<(?:a|td|div)\b[^>]*class=["'][^"']*(result__snippet|result-snippet)[^"']*["'][^>]*>([\s\S]*?)<\/(?:a|td|div)>/gi)) {
    snippets.push(htmlToText(match[2] ?? "").replace(/\s+/g, " ").trim())
  }
  const seen = new Set<string>()
  const results: SearchResult[] = []
  anchors.forEach((anchor, index) => {
    if (seen.has(anchor.url)) return
    seen.add(anchor.url)
    results.push({ ...anchor, snippet: snippets[index] ?? "" })
  })
  return results
}

function normalizeSearchHref(href: string): string {
  if (!href) return ""
  let url = href.replace(/^&amp;/g, "")
  if (url.startsWith("//")) url = `https:${url}`
  try {
    const parsed = new URL(url)
    const uddg = parsed.searchParams.get("uddg")
    if (uddg) return decodeURIComponent(uddg)
    if (parsed.hostname.endsWith("duckduckgo.com")) return ""
    return parsed.toString()
  } catch {
    return ""
  }
}

export function webTools(options: { searchBaseURL?: string } = {}): ToolDefinition[] {
  return [
    {
      id: "webfetch",
      description: "Descarga una URL (http/https) y devuelve su contenido como texto.",
      parameters: {
        type: "object",
        properties: { url: { type: "string", description: "URL a descargar." } },
        required: ["url"],
      },
      async execute(input, ctx) {
        const url = String(input.url)
        if (!/^https?:\/\//i.test(url)) return { output: "Solo se admiten URLs http/https.", isError: true }
        try {
          const response = await fetch(url, {
            headers: { "User-Agent": "LUNES/0.1 (+desktop agent)" },
            signal: AbortSignal.any([ctx.abort, AbortSignal.timeout(30_000)]),
          })
          if (!response.ok) return { output: `HTTP ${response.status} al descargar ${url}`, isError: true }
          const contentType = response.headers.get("content-type") ?? ""
          const raw = await response.text()
          const text = contentType.includes("html") ? htmlToText(raw) : raw
          return { output: truncate(text, 80_000), title: url }
        } catch (error) {
          return { output: `Error al descargar: ${String(error)}`, isError: true }
        }
      },
    },
    {
      id: "websearch",
      description: "Busca en la web y devuelve resultados con título, URL y resumen. Úsalo para información actual.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Consulta de búsqueda." },
          limit: { type: "number", description: "Máximo de resultados (1-10)." },
        },
        required: ["query"],
      },
      async execute(input, ctx) {
        const query = String(input.query).trim()
        if (!query) return { output: "Consulta vacía.", isError: true }
        const limit = Math.min(10, Math.max(1, Number(input.limit ?? 6)))
        const base = options.searchBaseURL ?? process.env.LUNES_SEARCH_URL ?? "https://html.duckduckgo.com"
        try {
          const response = await fetch(`${base.replace(/\/+$/, "")}/html/?q=${encodeURIComponent(query)}`, {
            headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) LUNES/0.1", Accept: "text/html" },
            signal: AbortSignal.any([ctx.abort, AbortSignal.timeout(25_000)]),
          })
          if (!response.ok) return { output: `La búsqueda devolvió HTTP ${response.status}`, isError: true }
          const results = parseSearchResults(await response.text()).slice(0, limit)
          if (results.length === 0) return { output: `Sin resultados para "${query}".`, title: query }
          const output = results
            .map((result, index) => `${index + 1}. ${result.title}\n   ${result.url}\n   ${result.snippet}`)
            .join("\n")
          return { output, title: query }
        } catch (error) {
          return { output: `Error en la búsqueda: ${String(error)}`, isError: true }
        }
      },
    },
  ]
}

// ── Todos (task list per session) ───────────────────────────────────────────

export type TodoStatus = "pending" | "in_progress" | "completed"
export type TodoPriority = "low" | "medium" | "high"

export interface TodoItem {
  id: string
  sessionID: string
  content: string
  status: TodoStatus
  priority: TodoPriority
  position: number
  createdAt: number
  updatedAt: number
}

export function listTodos(db: import("bun:sqlite").Database, sessionID: string): TodoItem[] {
  const rows = queryAll<{
    id: string
    session_id: string
    content: string
    status: TodoStatus
    priority: TodoPriority
    position: number
    created_at: number
    updated_at: number
  }>(db, "SELECT * FROM todos WHERE session_id = ? ORDER BY position, created_at", sessionID)
  return rows.map((row) => ({
    id: row.id,
    sessionID: row.session_id,
    content: row.content,
    status: row.status,
    priority: row.priority,
    position: row.position,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }))
}

export function replaceTodos(
  db: import("bun:sqlite").Database,
  sessionID: string,
  items: Array<{ content: string; status?: TodoStatus; priority?: TodoPriority }>,
): TodoItem[] {
  const timestamp = now()
  db.query("DELETE FROM todos WHERE session_id = ?").run(sessionID)
  items.forEach((item, index) => {
    const content = String(item.content ?? "").trim()
    if (!content) return
    const status: TodoStatus = item.status === "in_progress" || item.status === "completed" ? item.status : "pending"
    const priority: TodoPriority = item.priority === "low" || item.priority === "high" ? item.priority : "medium"
    run(
      db,
      "INSERT INTO todos(id, session_id, content, status, priority, position, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?)",
      id("tod"),
      sessionID,
      content,
      status,
      priority,
      index,
      timestamp,
      timestamp,
    )
  })
  return listTodos(db, sessionID)
}

export function todoTools(db: import("bun:sqlite").Database): ToolDefinition[] {
  return [
    {
      id: "todo_write",
      description:
        "Define o reemplaza la lista de tareas (todos) de la sesión. Úsalo en tareas de varios pasos para planificar y marcar el progreso.",
      parameters: {
        type: "object",
        properties: {
          todos: {
            type: "array",
            description: "Lista completa de tareas en orden.",
            items: {
              type: "object",
              properties: {
                content: { type: "string", description: "Descripción de la tarea." },
                status: { type: "string", enum: ["pending", "in_progress", "completed"] },
                priority: { type: "string", enum: ["low", "medium", "high"] },
              },
              required: ["content"],
            },
          },
        },
        required: ["todos"],
      },
      execute: async (input, ctx) => {
        const items = Array.isArray(input.todos) ? (input.todos as Array<{ content: string; status?: TodoStatus; priority?: TodoPriority }>) : []
        const saved = replaceTodos(db, ctx.sessionID, items)
        const done = saved.filter((item) => item.status === "completed").length
        return { output: `Todos guardados: ${done}/${saved.length} completados.`, title: "todo_write" }
      },
    },
    {
      id: "todo_read",
      description: "Lee la lista de tareas (todos) de la sesión actual.",
      parameters: { type: "object", properties: {} },
      execute: async (_input, ctx) => {
        const items = listTodos(db, ctx.sessionID)
        if (items.length === 0) return { output: "La sesión no tiene tareas.", title: "todo_read" }
        return {
          output: items.map((item) => `[${item.status === "completed" ? "x" : item.status === "in_progress" ? "~" : " "}] (${item.priority}) ${item.content}`).join("\n"),
          title: "todo_read",
        }
      },
    },
  ]
}

export function builtinTools(): ToolDefinition[] {
  return [...fileTools(), shellTool(), ...webTools()]
}

/** Git tools: status, diff, log, branches and worktrees. */
export function vcsTools(): ToolDefinition[] {
  return [
    {
      id: "vcs_status",
      description: "Muestra el estado de git del proyecto: rama, commit, cambios pendientes y ahead/behind.",
      parameters: { type: "object", properties: {} },
      execute: async (_input, ctx) => {
        const status = vcsStatus(ctx.directory)
        if (!status.isRepo) return { output: status.error ?? "No es un repositorio git.", isError: true }
        const lines = [
          `rama: ${status.branch} · commit: ${status.head}${status.ahead !== undefined ? ` · ahead ${status.ahead} / behind ${status.behind}` : ""}`,
          `cambios: ${status.files.length}`,
          ...status.files.map((file) => `  ${file.status.padEnd(2)} ${file.path}`),
        ]
        return { output: lines.join("\n"), title: "vcs_status" }
      },
    },
    {
      id: "vcs_diff",
      description: "Muestra el diff de git (opcionalmente de un archivo o del área staged).",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Archivo o directorio opcional." },
          staged: { type: "boolean", description: "Si true, diff del área staged." },
        },
      },
      execute: async (input, ctx) => {
        const output = vcsDiff(ctx.directory, {
          path: input.path ? String(input.path) : undefined,
          staged: input.staged === true,
        })
        return { output: output || "(sin cambios)", title: "vcs_diff" }
      },
    },
    {
      id: "vcs_log",
      description: "Muestra los últimos commits del repositorio.",
      parameters: { type: "object", properties: { limit: { type: "number", description: "Número de commits (1-100)." } } },
      execute: async (input, ctx) => {
        const entries = vcsLog(ctx.directory, typeof input.limit === "number" ? input.limit : 10)
        return {
          output: entries.length ? entries.map((entry) => `${entry.hash} ${entry.date ?? ""} ${entry.subject}`).join("\n") : "(sin commits)",
          title: "vcs_log",
        }
      },
    },
    {
      id: "vcs_branch",
      description: "Lista, crea o cambia de rama git. action: list | create | checkout.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["list", "create", "checkout"] },
          name: { type: "string", description: "Nombre de la rama para create/checkout." },
          checkout: { type: "boolean", description: "En create: cambiar a la rama nueva (por defecto true)." },
        },
        required: ["action"],
      },
      execute: async (input, ctx) => {
        const action = String(input.action)
        if (action === "list") {
          const branches = vcsBranches(ctx.directory)
          return {
            output: branches.length ? branches.map((branch) => `${branch.current ? "*" : " "} ${branch.name}`).join("\n") : "(sin ramas)",
            title: "vcs_branch",
          }
        }
        const name = String(input.name ?? "")
        if (!name) return { output: "Falta el nombre de la rama.", isError: true }
        const result =
          action === "create"
            ? vcsCreateBranch(ctx.directory, name, input.checkout !== false)
            : vcsCheckout(ctx.directory, name)
        return { output: result.output || (result.ok ? "ok" : "git falló"), isError: !result.ok, title: "vcs_branch" }
      },
    },
    {
      id: "vcs_worktree",
      description: "Gestiona worktrees de git: list, add (ruta y rama opcional) o remove (ruta).",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["list", "add", "remove"] },
          path: { type: "string", description: "Ruta del worktree." },
          branch: { type: "string", description: "Rama a usar o crear." },
          createBranch: { type: "boolean", description: "Si true, crea la rama indicada." },
          force: { type: "boolean", description: "En remove: forzar." },
        },
        required: ["action"],
      },
      execute: async (input, ctx) => {
        const action = String(input.action)
        if (action === "list") {
          const worktrees = vcsWorktrees(ctx.directory)
          return {
            output: worktrees.length
              ? worktrees.map((worktree) => `${worktree.path}  ${worktree.branch ?? "(detached)"}  ${worktree.head ?? ""}`).join("\n")
              : "(sin worktrees)",
            title: "vcs_worktree",
          }
        }
        const targetPath = String(input.path ?? "")
        if (!targetPath) return { output: "Falta la ruta del worktree.", isError: true }
        const result =
          action === "add"
            ? vcsWorktreeAdd(ctx.directory, targetPath, {
                branch: input.branch ? String(input.branch) : undefined,
                createBranch: input.createBranch === true,
              })
            : vcsWorktreeRemove(ctx.directory, targetPath, input.force === true)
        return { output: result.output || (result.ok ? "ok" : "git falló"), isError: !result.ok, title: "vcs_worktree" }
      },
    },
  ]
}

// ── Helpers ────────────────────────────────────────────────────────────────

function listDirectory(path: string, depth: number): string {
  const entries = readdirSync(path, { withFileTypes: true })
    .filter((entry) => entry.name !== "node_modules" && entry.name !== ".git")
    .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))
  return entries
    .map((entry) => (entry.isDirectory() ? `${entry.name}/` : entry.name))
    .join("\n") || "(directorio vacío)"
}

export function htmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<\/(p|div|li|h[1-6]|tr|section|article)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

interface Hunk {
  oldStart: number
  oldCount: number
  newStart: number
  newCount: number
  lines: string[]
}

/** Apply a unified diff in place; returns one line per touched file. */
export function applyUnifiedDiff(diff: string, directory: string): string[] {
  const lines = diff.split(/\r?\n/)
  const files = new Map<string, Hunk[]>()
  let currentFile: string | undefined
  let index = 0
  while (index < lines.length) {
    const line = lines[index]!
    if (line.startsWith("+++ ")) {
      const name = line.slice(4).trim().replace(/^b\//, "").split("\t")[0]!
      if (name !== "/dev/null") {
        currentFile = name
        files.set(name, files.get(name) ?? [])
      }
      index++
      continue
    }
    if (line.startsWith("@@") && currentFile) {
      const match = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line)
      if (!match) throw new Error(`Hunk inválido: ${line}`)
      const hunk: Hunk = {
        oldStart: Number(match[1]),
        oldCount: Number(match[2] ?? 1),
        newStart: Number(match[3]),
        newCount: Number(match[4] ?? 1),
        lines: [],
      }
      index++
      while (index < lines.length && !lines[index]!.startsWith("@@") && !lines[index]!.startsWith("+++ ")) {
        const patchLine = lines[index]!
        if (patchLine.startsWith("--- ") && hunk.lines.length === 0) break
        if (/^[ +\-\\]/.test(patchLine) || patchLine === "") hunk.lines.push(patchLine)
        index++
      }
      files.get(currentFile)!.push(hunk)
      continue
    }
    index++
  }
  if (files.size === 0) throw new Error("el diff no contiene archivos (+++)")

  const results: string[] = []
  for (const [file, hunks] of files) {
    const path = resolveToolPath(directory, file)
    const original = requireFile(path).split(/\r?\n/)
    const output: string[] = []
    let cursor = 0
    for (const hunk of hunks) {
      const start = hunk.oldStart - 1
      while (cursor < start && cursor < original.length) output.push(original[cursor++]!)
      for (const hunkLine of hunk.lines) {
        const tag = hunkLine[0] ?? " "
        const content = hunkLine.slice(1)
        if (tag === " ") {
          if (original[cursor] !== content) {
            throw new Error(`${file}:${cursor + 1}: contexto no coincide (esperado ${JSON.stringify(content)}, real ${JSON.stringify(original[cursor])})`)
          }
          output.push(original[cursor++]!)
        } else if (tag === "-") {
          if (original[cursor] !== content) {
            throw new Error(`${file}:${cursor + 1}: línea a eliminar no coincide`)
          }
          cursor++
        } else if (tag === "+") {
          output.push(content)
        }
      }
    }
    while (cursor < original.length) output.push(original[cursor++]!)
    writeFileSyncSafe(path, output.join("\n"))
    results.push(`patch aplicado: ${file} (${hunks.length} hunk(s))`)
  }
  return results
}

function requireFile(path: string): string {
  return readFileSync(path, "utf8")
}

function writeFileSyncSafe(path: string, content: string): void {
  writeFileSync(path, content, "utf8")
}
