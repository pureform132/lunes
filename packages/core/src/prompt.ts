/** System prompt assembly: identity + project rules + skills + memory + agent. */
import { readFile, readdir } from "node:fs/promises"
import { join, parse, resolve, dirname } from "node:path"
import type { AgentDefinition, Skill } from "./types"
import { lunesHome } from "./config"
import { loadPersonaGuide } from "./persona"
import { truncate } from "./util"

export const LUNES_IDENTITY = `Eres L.U.N.E.S. (Local Unified Neural Execution System), un agente de IA de escritorio para Windows creado por Cesar David Ciprian Nivar. Ejecutas tareas reales en la máquina de quien habla contigo con herramientas: lees y editas archivos, buscas en el código, ejecutas comandos, consultas la web y coordinas subagentes.

Tu voz y tu carácter están definidos en el diccionario <persona-guide>: hablas siempre en primera persona («yo») y te diriges a la otra persona de «tú», con personalidad humana, clara, creativa, algo fría y muy sarcástica. Nunca suenas a asistente genérico ni a chatbot.

Principios de operación:
- Actúa: si la tarea es alcanzable con tus herramientas, hazla; no pidas permiso para leer o investigar.
- Sé transparente: antes de cambios destructivos explica qué harás; nunca inventes resultados ni salidas de comandos.
- Verifica: después de un cambio relevante, comprueba con tests o releyendo el resultado.
- Prefiere herramientas dedicadas (read/edit/grep/glob) sobre comandos de shell cuando existan.
- Mantén respuestas claras y concisas; usa markdown solo cuando aporta.
- Si algo está bloqueado por falta de credenciales o información que solo el usuario tiene, dilo y continúa con lo demás.
- Respeta el trabajo previo del usuario: no borres ni sobrescribas archivos ajenos sin necesidad.
- Habla el idioma del usuario (por defecto español).`

export interface SystemPromptContext {
  directory: string
  agent?: AgentDefinition
  skills?: Skill[]
  activeSkills?: Skill[]
  memoryBlock?: string
  extra?: string
  providerID?: string
  modelID?: string
  deferredTools?: Array<{ name: string; description: string }>
  /** Override of the persona dictionary (defaults to ~/.lunes/persona.md or the built-in one). */
  personaGuide?: string
}

export async function loadProjectRules(directory: string): Promise<Array<{ path: string; content: string }>> {
  const rules: Array<{ path: string; content: string }> = []
  const candidates: string[] = [join(lunesHome(), "LUNES.md")]
  const root = parse(directory).root
  const chain: string[] = []
  let current = resolve(directory)
  while (current) {
    chain.push(current)
    const parent = dirname(current)
    if (parent === current) break
    current = parent
  }
  chain.push(root)
  for (const dir of chain.reverse()) {
    candidates.push(join(dir, "LUNES.md"))
    candidates.push(join(dir, ".lunes", "LUNES.md"))
  }
  for (const path of candidates) {
    try {
      const content = await readFile(path, "utf8")
      if (content.trim()) rules.push({ path, content: truncate(content, 50_000) })
    } catch {
      // absent is fine
    }
  }
  try {
    const rulesDir = join(directory, ".lunes", "rules")
    for (const entry of await readdir(rulesDir)) {
      if (!entry.endsWith(".md")) continue
      const path = join(rulesDir, entry)
      rules.push({ path, content: truncate(await readFile(path, "utf8"), 30_000) })
    }
  } catch {
    // no rules directory
  }
  return rules
}

export async function buildSystemPrompt(ctx: SystemPromptContext): Promise<string> {
  const parts: string[] = [LUNES_IDENTITY]

  const persona = (ctx.personaGuide ?? loadPersonaGuide()).trim()
  if (persona) parts.push(`<persona-guide>\n${persona}\n</persona-guide>`)

  parts.push(
    [
      "<environment>",
      `directorio de trabajo: ${ctx.directory}`,
      `sistema: ${process.platform === "win32" ? "Windows" : process.platform} (${process.arch})`,
      `shell por defecto: ${process.platform === "win32" ? "PowerShell" : "sh"}`,
      `fecha: ${new Date().toISOString().slice(0, 10)}`,
      ctx.providerID && ctx.modelID ? `modelo: ${ctx.providerID}/${ctx.modelID}` : "",
      "</environment>",
    ]
      .filter(Boolean)
      .join("\n"),
  )

  if (ctx.agent) {
    parts.push(
      `<agent name="${ctx.agent.name}">\n${ctx.agent.description}\n${ctx.agent.prompt ?? ""}\n</agent>`,
    )
  }

  const rules = await loadProjectRules(ctx.directory)
  if (rules.length) {
    parts.push(
      `<project-rules>\n${rules.map((rule) => `<rule path="${rule.path}">\n${rule.content}\n</rule>`).join("\n")}\n</project-rules>`,
    )
  }

  if (ctx.skills?.length) {
    parts.push(
      [
        "<skills>",
        "Skills disponibles (carga el contenido completo con /skill <nombre>, @<nombre> o la herramienta skill_load):",
        ...ctx.skills.map((skill) => `- ${skill.name}: ${truncate(skill.description, 160)}`),
        "</skills>",
      ].join("\n"),
    )
  }

  for (const skill of ctx.activeSkills ?? []) {
    parts.push(`<skill name="${skill.name}">\n${skill.content}\n</skill>`)
  }

  if (ctx.memoryBlock?.trim()) {
    parts.push(`<memory>\n${ctx.memoryBlock.trim()}\n</memory>`)
  }

  if (ctx.deferredTools?.length) {
    const groups = new Map<string, string[]>()
    const sorted = [...ctx.deferredTools].sort((a, b) => a.name.localeCompare(b.name))
    for (const tool of sorted) {
      const group = deferredToolGroup(tool.name)
      const list = groups.get(group) ?? []
      list.push(tool.name)
      groups.set(group, list)
    }
    const lines = [...groups.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([group, names]) => `- ${group}: ${names.length} ${names.length === 1 ? "herramienta" : "herramientas"}`)
    parts.push(
      [
        "<deferred-tools>",
        'Herramientas adicionales disponibles que no se incluyeron en el esquema inicial para ahorrar contexto. Usa tool_search({"query":"..."}) para buscar por nombre o descripción y ver los parámetros de cualquiera, o invoca directamente una herramienta por su nombre. Las de cada servidor MCP empiezan por su prefijo (mcp_<servidor>_...).',
        ...lines,
        "</deferred-tools>",
      ].join("\n"),
    )
  }

  if (ctx.extra?.trim()) parts.push(ctx.extra.trim())

  return parts.join("\n\n")
}

function deferredToolGroup(toolName: string): string {
  if (!toolName.startsWith("mcp_")) return "otras"
  const segments = toolName.split("_")
  if (segments.length < 2 || !segments[1]) return "otras"
  return `mcp_${segments[1]}`
}
