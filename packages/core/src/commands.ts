/**
 * Slash command registry shared by the TUI, the desktop app, the HTTP API and
 * the CLI. The command list follows the v2.5.1 reference (new, sessions, models, agents,
 * undo, redo, compact, export, copy, find, timeline, btw, editor, mcps,
 * variants/effort, connect, themes, settings, status, reload, restart, debug,
 * plugins, diff, cd, worktrees, terminal, share, pair, update, highlights,
 * help, exit…) and adds L.U.N.E.S.'s own: build/plan/effort/swarm/permissions/
 * keys/skills/memory/kanban/context/abort/details.
 */

export type CommandCategory =
  | "Conversación"
  | "Modelo y agente"
  | "Contexto y uso"
  | "Vistas"
  | "Sistema"
  | "Enjambre"

export interface BuiltinCommand {
  name: string
  aliases?: string[]
  description: string
  /** How to call it, e.g. "/effort [minimal|low|medium|high|max|default]". */
  usage: string
  /** True when the command expects arguments (used by pickers to pre-fill the composer). */
  args: boolean
  category: CommandCategory
}

export const BUILTIN_COMMANDS: BuiltinCommand[] = [
  // ── Conversación ──────────────────────────────────────────────────────────
  { name: "new", description: "Crea una nueva conversación sin detener las que ya están trabajando.", usage: "/new", args: false, category: "Conversación" },
  { name: "clear", description: "Cierra la pestaña actual y abre una conversación nueva.", usage: "/clear", args: false, category: "Conversación" },
  { name: "sessions", aliases: ["resume", "continue"], description: "Abre el selector de conversaciones.", usage: "/sessions", args: false, category: "Conversación" },
  { name: "open", aliases: ["projects", "project"], description: "Abre la lista de conversaciones.", usage: "/open", args: false, category: "Conversación" },
  { name: "rename", description: "Renombra la conversación actual.", usage: "/rename <título>", args: true, category: "Conversación" },
  { name: "fork", description: "Ramifica la conversación actual en una sesión nueva.", usage: "/fork", args: false, category: "Conversación" },
  { name: "undo", description: "Deshace tu último mensaje y todo lo que vino después (incluidos los archivos tocados).", usage: "/undo", args: false, category: "Conversación" },
  { name: "redo", description: "Rehace lo último deshecho con /undo.", usage: "/redo", args: false, category: "Conversación" },
  { name: "export", description: "Exporta la conversación en JSON.", usage: "/export", args: false, category: "Conversación" },
  { name: "copy", description: "Copia la última respuesta de L.U.N.E.S. al portapapeles.", usage: "/copy", args: false, category: "Conversación" },
  { name: "find", description: "Busca texto en los mensajes de la conversación.", usage: "/find <texto>", args: true, category: "Conversación" },
  { name: "timeline", description: "Muestra la línea de tiempo de tus mensajes en la conversación.", usage: "/timeline", args: false, category: "Conversación" },
  { name: "btw", description: "Pregunta algo puntual usando el contexto de la conversación sin añadirlo al historial.", usage: "/btw <pregunta>", args: true, category: "Conversación" },
  { name: "editor", description: "Abre el editor para escribir el mensaje.", usage: "/editor", args: false, category: "Conversación" },
  { name: "abort", aliases: ["stop", "cancel"], description: "Interrumpe el turno en curso de esta conversación.", usage: "/abort", args: false, category: "Conversación" },
  { name: "swarm", description: "Despliega hasta 15 subagentes (máx. 5 a la vez) para dividir y resolver la tarea.", usage: "/swarm <tarea>", args: true, category: "Enjambre" },

  // ── Modelo y agente ──────────────────────────────────────────────────────
  { name: "models", description: "Abre el selector de modelos de todos los proveedores.", usage: "/models", args: false, category: "Modelo y agente" },
  { name: "model", description: "Cambia el modelo activo (proveedor/modelo, opcionalmente #effort).", usage: "/model <proveedor/modelo[#effort]>", args: true, category: "Modelo y agente" },
  { name: "agents", description: "Lista los agentes disponibles y el activo.", usage: "/agents", args: false, category: "Modelo y agente" },
  { name: "agent", description: "Cambia el agente de la conversación.", usage: "/agent <build|plan|general|explore>", args: true, category: "Modelo y agente" },
  { name: "plan", description: "Pone la conversación en modo Plan: investiga y planifica sin modificar nada.", usage: "/plan", args: false, category: "Modelo y agente" },
  { name: "build", description: "Pone la conversación en modo Build: acceso completo a las herramientas.", usage: "/build", args: false, category: "Modelo y agente" },
  { name: "effort", aliases: ["variants", "thinking"], description: "Muestra o cambia el esfuerzo de razonamiento del modelo.", usage: "/effort [minimal|low|medium|high|max|default]", args: true, category: "Modelo y agente" },

  // ── Contexto y uso ───────────────────────────────────────────────────────
  { name: "compact", description: "Compacta el contexto de la conversación con un resumen.", usage: "/compact", args: false, category: "Contexto y uso" },
  { name: "usage", aliases: ["cost"], description: "Muestra el uso de tokens y coste de esta conversación.", usage: "/usage", args: false, category: "Contexto y uso" },
  { name: "stats", description: "Estadísticas globales de sesiones, tokens y coste.", usage: "/stats", args: false, category: "Contexto y uso" },
  { name: "context", description: "Muestra el contexto y la caché de la última petición.", usage: "/context", args: false, category: "Contexto y uso" },

  // ── Vistas ────────────────────────────────────────────────────────────────
  { name: "mcps", aliases: ["mcp"], description: "Abre la gestión de servidores MCP.", usage: "/mcps", args: false, category: "Vistas" },
  { name: "skills", description: "Abre la lista de skills.", usage: "/skills", args: false, category: "Vistas" },
  { name: "memory", description: "Abre la memoria a largo plazo.", usage: "/memory", args: false, category: "Vistas" },
  { name: "kanban", description: "Abre el tablero Kanban.", usage: "/kanban", args: false, category: "Vistas" },
  { name: "details", description: "Expande o contrae todas las tarjetas de herramientas y razonamiento.", usage: "/details", args: false, category: "Vistas" },

  // ── Sistema ───────────────────────────────────────────────────────────────
  { name: "help", aliases: ["?"], description: "Muestra la ayuda de comandos (o de uno concreto: /help effort).", usage: "/help [comando]", args: true, category: "Sistema" },
  { name: "status", description: "Muestra el estado actual: modelo, esfuerzo, modo, permisos y contexto.", usage: "/status", args: false, category: "Sistema" },
  { name: "permissions", aliases: ["permission"], description: "Muestra o cambia el modo de permisos.", usage: "/permissions [ask|intermediate|full]", args: true, category: "Sistema" },
  { name: "connect", aliases: ["login", "auth"], description: "Abre las claves API y la conexión con los proveedores.", usage: "/connect", args: false, category: "Sistema" },
  { name: "themes", aliases: ["theme"], description: "Cambia el tema (día / noche).", usage: "/themes", args: false, category: "Sistema" },
  { name: "settings", description: "Muestra los ajustes actuales y dónde se guardan.", usage: "/settings", args: false, category: "Sistema" },
  { name: "reload", description: "Recarga configuración, skills, plugins, catálogo y MCP desde disco.", usage: "/reload", args: false, category: "Sistema" },
  { name: "restart", description: "Reinicia en caliente el runtime (config, MCP, plugins, catálogo).", usage: "/restart", args: false, category: "Sistema" },
  { name: "debug", description: "Muestra información de depuración: rutas, versiones y contadores.", usage: "/debug", args: false, category: "Sistema" },
  { name: "plugins", description: "Lista los plugins cargados.", usage: "/plugins", args: false, category: "Sistema" },
  { name: "diff", description: "Muestra el diff de git del proyecto.", usage: "/diff [ruta]", args: true, category: "Sistema" },
  { name: "cd", description: "Cambia el directorio de trabajo de la conversación.", usage: "/cd <directorio>", args: true, category: "Sistema" },
  { name: "worktrees", description: "Lista los worktrees de git del proyecto.", usage: "/worktrees", args: false, category: "Sistema" },
  { name: "terminal", description: "Ejecuta un comando de shell en el directorio del proyecto y muestra la salida.", usage: "/terminal <comando>", args: true, category: "Sistema" },
  { name: "share", description: "Comparte la conversación generando una copia JSON + Markdown en ~/.lunes/shares.", usage: "/share", args: false, category: "Sistema" },
  { name: "unshare", description: "Deja de compartir la conversación y borra la copia local.", usage: "/unshare", args: false, category: "Sistema" },
  { name: "init", description: "Crea o actualiza AGENTS.md con las instrucciones del proyecto.", usage: "/init", args: false, category: "Sistema" },
  { name: "pair", aliases: ["web"], description: "Muestra la URL y el comando para conectar clientes al servidor local.", usage: "/pair", args: false, category: "Sistema" },
  { name: "update", description: "Comprueba la versión y refresca el catálogo de modelos.", usage: "/update", args: false, category: "Sistema" },
  { name: "highlights", description: "Muestra las novedades de esta versión de L.U.N.E.S.", usage: "/highlights", args: false, category: "Sistema" },
  { name: "exit", aliases: ["quit", "q"], description: "Sale de la aplicación.", usage: "/exit", args: false, category: "Sistema" },
]

export interface ParsedSlashCommand {
  name: string
  args: string
  raw: string
}

/**
 * Result of executing a slash command (in-process or via `POST /api/commands/run`).
 * `handled: false` means the text is not an internal command and should be sent
 * to the agent as a normal prompt (custom commands, skills, /swarm…).
 */
export interface CommandOutcome {
  handled: boolean
  ok: boolean
  command?: string
  message: string
  /** UI action the client should perform: new-session, open-models, open-view, detail, copy, … */
  action?: string
  view?: string
  title?: string
  lines?: string[]
  data?: Record<string, unknown>
}

export function parseSlashCommand(text: string): ParsedSlashCommand | undefined {
  const raw = text.trim()
  const match = /^\/([a-zA-Z0-9_:-]+)(?:\s+([\s\S]*))?$/.exec(raw)
  if (!match) return undefined
  return { name: match[1]!.toLowerCase(), args: (match[2] ?? "").trim(), raw }
}

export function findBuiltinCommand(name: string): BuiltinCommand | undefined {
  const needle = name.trim().replace(/^\//, "").toLowerCase()
  if (!needle) return undefined
  return BUILTIN_COMMANDS.find((command) => command.name === needle || (command.aliases ?? []).includes(needle))
}

/** All names a command answers to (canonical first). */
export function commandNames(command: BuiltinCommand): string[] {
  return [command.name, ...(command.aliases ?? [])]
}

/** Help lines for `/help` (grouped by category) or for a single command. */
export function commandHelpLines(filter?: string): { title: string; lines: string[] } {
  if (filter?.trim()) {
    const found = findBuiltinCommand(filter.trim())
    if (!found) {
      return { title: `Ayuda · /${filter.trim()}`, lines: [`Comando desconocido: /${filter.trim()}`, "Escribe /help para ver todos los comandos."] }
    }
    const aliases = found.aliases?.length ? found.aliases.map((alias) => `/${alias}`).join(", ") : "—"
    return {
      title: `Ayuda · /${found.name}`,
      lines: [
        `${found.usage}`,
        "",
        found.description,
        "",
        `Categoría: ${found.category}`,
        `Alias: ${aliases}`,
        `Acepta argumentos: ${found.args ? "sí" : "no"}`,
      ],
    }
  }
  const lines: string[] = []
  const categories: CommandCategory[] = ["Conversación", "Enjambre", "Modelo y agente", "Contexto y uso", "Vistas", "Sistema"]
  for (const category of categories) {
    const items = BUILTIN_COMMANDS.filter((command) => command.category === category)
    if (!items.length) continue
    lines.push(`── ${category} ──`)
    for (const command of items) {
      const aliases = command.aliases?.length ? ` (alias: ${command.aliases.map((alias) => `/${alias}`).join(", ")})` : ""
      lines.push(`${command.usage.padEnd(44)} ${command.description}${aliases}`)
    }
    lines.push("")
  }
  lines.push("Consejo: escribe / en el chat para filtrar comandos, o /help <comando> para ver el detalle.")
  return { title: "Ayuda · comandos de L.U.N.E.S.", lines }
}
