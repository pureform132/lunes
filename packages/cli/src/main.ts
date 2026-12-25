#!/usr/bin/env bun
/** `lunes` command: TUI by default, plus headless and subsystem commands. */
import { createInterface } from "node:readline/promises"
import { join } from "node:path"
import type { KanbanStatus, PermissionMode, PermissionRequest } from "@lunes/core"
import {
  BUILTIN_COMMANDS,
  KANBAN_COLUMNS,
  PERMISSION_MODES,
  REASONING_EFFORTS,
  apiKeyStatus,
  databasePath,
  deleteApiKey,
  discoverSkills,
  effortLabel,
  formatDuration,
  globalConfigPath,
  isReasoningEffort,
  loadConfig,
  lunesHome,
  patchGlobalConfig,
  resolveApiKey,
  saveApiKey,
  schemaVersion,
  truncate,
  type ReasoningEffort,
} from "@lunes/core"
import { LunesApp, parseMcpServerInput } from "@lunes/app"
import { retrieve } from "@lunes/memory"

const VERSION = "0.1.0"

interface ParsedArgs {
  positionals: string[]
  flags: Record<string, string | boolean>
}

function parseArgs(argv: string[]): ParsedArgs {
  const positionals: string[] = []
  const flags: Record<string, string | boolean> = {}
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (arg.startsWith("--")) {
      const [key, inline] = arg.slice(2).split("=", 2)
      if (inline !== undefined) {
        flags[key!] = inline
      } else if (argv[i + 1] && !argv[i + 1]!.startsWith("--")) {
        flags[key!] = argv[++i]!
      } else {
        flags[key!] = true
      }
      continue
    }
    positionals.push(arg)
  }
  return { positionals, flags }
}

async function consoleAsker(request: PermissionRequest): Promise<boolean> {
  if (!process.stdin.isTTY) {
    console.error(`\n[permiso requerido] ${request.tool}: ${request.pattern} (sin TTY → denegado; usa --yes)`)
    return false
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  try {
    const answer = await rl.question(`\nPermitir ${request.tool}: ${truncate(request.pattern, 120)}? [y/N] `)
    return /^y/i.test(answer.trim())
  } finally {
    rl.close()
  }
}

function printHelp(): void {
  console.log(`L.U.N.E.S. ${VERSION} - agente de IA de escritorio

Uso: lunes [comando] [opciones]

Comandos:
  (sin comando)           Abre la TUI
  tui                     Abre la TUI explícitamente
  run <prompt>            Ejecuta un turno headless
        --session <id>    Reanuda una sesión
        --agent <nombre>  build | plan | general | explore
        --effort <nivel>  minimal | low | medium | high | max | default
        --model <prov/modelo>  Cambia el modelo para este turno
        --yes             Aprueba todos los permisos
        --json            Salida JSON final
  serve                   Arranca la API HTTP (desktop)
        --port <n> --hostname <h> --directory <ruta>
  sessions [list|show <id>|delete <id>|export <id>|import <archivo>|fork <id>]
  models                  Lista modelos configurados
  agents                  Lista agentes y subagentes (build, plan, general, explore)
  effort [nivel]         Muestra o cambia el effort (minimal|low|medium|high|max|default)
  commands                Lista todos los comandos slash disponibles
  stats                   Estadísticas globales de sesiones, tokens y coste
  debug                   Rutas, versiones y contadores internos
  memory [list|save <texto>|search <q>|forget <q>|export|import <archivo>]
  skills [list|discover|proposals|approve <id>|reject <id>]
  kanban [board|create <título>|move <id> <columna>|events <id>|dispatch [--once|--watch --seconds <n>]]
  adia [status|operations|invoke <operación> [json]]
  mcp [login <nombre> | logout <nombre> | add <nombre> <url|comando> | remove <nombre> | enable <nombre> | disable <nombre>]
  keys [list|set <proveedor> <clave>|delete <proveedor>]
  permissions [status|set ask|intermediate|full]
  config [show|path]

Comandos del chat (/): ${BUILTIN_COMMANDS.map((command) => `/${command.name}`).join(" ")}
Atajos del prompt: usa /skill <nombre> o @<nombre> para activar una skill.
Datos: ${lunesHome()}`)
}

async function createApp(overrides: { startMcp?: boolean; startKanban?: boolean; asker?: (request: PermissionRequest) => Promise<boolean>; yes?: boolean } = {}): Promise<LunesApp> {
  const config = await loadConfig(process.cwd())
  const asker = overrides.yes ? async () => true : (overrides.asker ?? consoleAsker)
  return LunesApp.create({
    config,
    directory: process.cwd(),
    asker,
    startMcp: overrides.startMcp ?? false,
    startKanban: overrides.startKanban ?? false,
  })
}

async function runCommand(args: ParsedArgs): Promise<number> {
  const prompt = args.positionals.join(" ").trim()
  if (!prompt) {
    console.error("falta el prompt: lunes run \"...\"")
    return 1
  }
  const app = await createApp({ startMcp: true, yes: Boolean(args.flags.yes) })
  try {
    const session = args.flags.session ? app.store.get(String(args.flags.session)) : app.createSession({ agent: args.flags.agent ? String(args.flags.agent) : "build" })
    if (!session) {
      console.error("sesión no encontrada")
      return 1
    }
    if (args.flags.effort !== undefined) {
      const raw = String(args.flags.effort).toLowerCase()
      if (raw === "default") {
        app.setEffort(undefined)
      } else if (isReasoningEffort(raw)) {
        app.setEffort(raw)
      } else {
        console.error(`effort inválido: ${raw} (usa minimal, low, medium, high, max o default)`)
        return 1
      }
    }
    if (args.flags.model) {
      const spec = String(args.flags.model)
      const all = app.listAllModels()
      const slash = spec.indexOf("/")
      const candidates =
        slash > 0
          ? all.filter((entry) => entry.providerID.toLowerCase() === spec.slice(0, slash).toLowerCase() && entry.id.toLowerCase() === spec.slice(slash + 1).toLowerCase())
          : all.filter((entry) => entry.id.toLowerCase() === spec.toLowerCase() || entry.name.toLowerCase() === spec.toLowerCase())
      if (!candidates.length) {
        console.error(`modelo no encontrado: ${spec}`)
        return 1
      }
      await app.setModel(candidates[0]!.providerID, candidates[0]!.id, session.id)
    }
    const asJson = Boolean(args.flags.json)
    let final = ""
    const unsubscribe = app.bus.onAny((event) => {
      if (event.properties.sessionID !== session.id) return
      if (asJson) return
      if (event.type === "session.text.delta") process.stdout.write(String((event.properties as { text?: string }).text ?? ""))
      if (event.type === "session.tool.start") console.error(`\n  ⚙ ${(event.properties as { tool?: string }).tool}`)
    })
    try {
      const result = await app.runPrompt({ sessionID: session.id, prompt, agent: args.flags.agent ? String(args.flags.agent) : undefined })
      final = result.text
      if (asJson) {
        console.log(JSON.stringify({ sessionID: session.id, ...result }, null, 2))
      } else {
        process.stdout.write("\n")
        console.log(`\x1b[2msesión ${session.id} · ${result.steps} paso(s) · ${result.usage.input}+${result.usage.output} tokens · ${formatDuration(Date.now() - session.createdAt)}\x1b[0m`)
      }
      return result.error ? 1 : 0
    } finally {
      unsubscribe()
    }
  } finally {
    await app.close()
  }
}

async function sessionsCommand(args: ParsedArgs): Promise<number> {
  const app = await createApp()
  try {
    const [action, id, extra] = args.positionals
    switch (action ?? "list") {
      case "list":
        for (const session of app.store.list()) {
          console.log(`${session.id}  ${new Date(session.updatedAt).toISOString().slice(0, 16).replace("T", " ")}  ${session.title}  (${session.tokens.input + session.tokens.output} tok)`)
        }
        return 0
      case "show": {
        const session = app.store.get(id!)
        if (!session) throw new Error("sesión no encontrada")
        console.log(JSON.stringify(session, null, 2))
        for (const message of app.store.messages(session.id)) {
          const text = message.parts.map((part) => (part.type === "text" ? part.text : part.type === "tool_call" ? `[${part.name}]` : "")).join(" ")
          console.log(`\n[${message.role}] ${truncate(text, 500)}`)
        }
        return 0
      }
      case "delete":
        app.store.delete(id!)
        return 0
      case "fork":
        console.log(app.store.fork(id!).id)
        return 0
      case "export":
        console.log(JSON.stringify(app.store.exportSession(id!), null, 2))
        return 0
      case "import": {
        const payload = await Bun.file(id!).json()
        console.log(app.store.importSession(payload).id)
        return 0
      }
      default:
        console.error(`acción desconocida: ${action}`)
        return 1
    }
  } finally {
    await app.close()
  }
}

async function memoryCommand(args: ParsedArgs): Promise<number> {
  const app = await createApp()
  try {
    const [action, ...rest] = args.positionals
    const text = rest.join(" ")
    switch (action ?? "list") {
      case "list":
        for (const entry of app.memory.list()) console.log(`${entry.kind.padEnd(6)} [${entry.section}] ${entry.content}`)
        return 0
      case "save":
        console.log(app.memory.save({ kind: "memory", content: text }).id)
        return 0
      case "search": {
        const result = retrieve(app.memory.list(), { query: text, tokenBudget: 2000, halfLifeDays: 45, includeSoul: false })
        for (const entry of result.entries) console.log(`- [${entry.section}] ${entry.content}`)
        return 0
      }
      case "forget":
        console.log(`olvidadas: ${app.memory.forget({ query: text })}`)
        return 0
      case "export":
        console.log(JSON.stringify(app.memory.export(), null, 2))
        return 0
      case "import": {
        const payload = await Bun.file(text).json()
        console.log(`importadas: ${app.memory.import(payload)}`)
        return 0
      }
      default:
        console.error(`acción desconocida: ${action}`)
        return 1
    }
  } finally {
    await app.close()
  }
}

async function skillsCommand(args: ParsedArgs): Promise<number> {
  const app = await createApp()
  try {
    const [action, id] = args.positionals
    switch (action ?? "list") {
      case "list":
        for (const skill of app.skills.list()) console.log(`${skill.status.padEnd(8)} v${skill.version} ${skill.scope.padEnd(7)} ${skill.name} - ${skill.description}`)
        return 0
      case "discover": {
        const found = await discoverSkills({ directory: app.directory, store: app.skills, extraPaths: app.config.skills.paths })
        console.log(`skills descubiertas: ${found.length}`)
        return 0
      }
      case "proposals":
        for (const proposal of app.curator.listProposals()) console.log(`${proposal.id}  [${proposal.status}]  ${proposal.name}  (${proposal.confidence.toFixed(2)})`)
        return 0
      case "approve":
        console.log(`aprobada: ${app.curator.approve(id!).name}`)
        return 0
      case "reject":
        app.curator.reject(id!)
        return 0
      default:
        console.error(`acción desconocida: ${action}`)
        return 1
    }
  } finally {
    await app.close()
  }
}

async function kanbanCommand(args: ParsedArgs): Promise<number> {
  const app = await createApp({ startKanban: false })
  try {
    const [action, ...rest] = args.positionals
    switch (action ?? "board") {
      case "board": {
        const cards = app.kanban.listCards()
        for (const column of KANBAN_COLUMNS) {
          const columnCards = cards.filter((card) => card.status === column)
          console.log(`\n${column.toUpperCase()} (${columnCards.length})`)
          for (const card of columnCards) console.log(`  ${card.id}  p${card.priority}  ${card.title}${card.attempts ? `  [intentos ${card.attempts}]` : ""}`)
        }
        return 0
      }
      case "create": {
        const card = app.kanban.createCard({ title: rest.join(" ") || "Tarea sin título", status: "ready" })
        console.log(card.id)
        return 0
      }
      case "move":
        console.log(app.kanban.moveCard(rest[0]!, rest[1] as KanbanStatus).status)
        return 0
      case "events":
        for (const event of app.kanban.events(rest[0]!)) console.log(`${new Date(event.createdAt).toISOString()}  ${event.type}  ${event.from ?? ""}→${event.to ?? ""}  ${JSON.stringify(event.data)}`)
        return 0
      case "dispatch": {
        const interval = args.flags.interval ? Number(args.flags.interval) : app.config.kanban.intervalMs
        const dispatcher = app.startKanban(interval)
        if (args.flags.once) {
          await dispatcher.tick()
        } else {
          const seconds = Number(args.flags.seconds ?? 80)
          console.log(`dispatcher activo cada ${interval}ms durante ${seconds}s (Ctrl+C para parar)`)
          await new Promise((resolve) => setTimeout(resolve, seconds * 1000))
        }
        // espera a que no haya ejecuciones activas
        const deadline = Date.now() + 120_000
        while (dispatcher.status().active.length > 0 && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 250))
        for (const column of KANBAN_COLUMNS) {
          const cards = app.kanban.listCards({ status: column as KanbanStatus })
          if (cards.length) console.log(`${column}: ${cards.map((card) => card.title).join(", ")}`)
        }
        app.stopKanban()
        return 0
      }
      default:
        console.error(`acción desconocida: ${action}`)
        return 1
    }
  } finally {
    await app.close()
  }
}

async function adiaCommand(args: ParsedArgs): Promise<number> {
  const app = await createApp()
  try {
    const [action, operation, json] = args.positionals
    switch (action ?? "status") {
      case "status":
        console.log(JSON.stringify(await app.adia.status(), null, 2))
        return 0
      case "operations": {
        const { AIDA_OPERATIONS } = await import("@lunes/adia")
        for (const op of AIDA_OPERATIONS) console.log(`${op.kind.padEnd(5)} ${op.transport.padEnd(4)} ${op.id.padEnd(26)} ${op.description}`)
        return 0
      }
      case "invoke": {
        const params = json ? JSON.parse(json) : {}
        console.log(JSON.stringify(await app.adia.invoke(operation!, params), null, 2))
        return 0
      }
      default:
        console.error(`acción desconocida: ${action}`)
        return 1
    }
  } finally {
    await app.close()
  }
}

async function main(): Promise<number> {
  const argv = process.argv.slice(2)
  if (argv.includes("--version") || argv.includes("-v")) {
    console.log(`L.U.N.E.S. ${VERSION}`)
    return 0
  }
  if (argv.includes("--help") || argv.includes("-h")) {
    printHelp()
    return 0
  }
  const command = argv[0]
  const args = parseArgs(argv.slice(1))
  switch (command) {
    case undefined:
    case "tui": {
      const { runTUI } = await import("@lunes/tui")
      await runTUI()
      return 0
    }
    case "help":
      printHelp()
      return 0
    case "run":
      return runCommand(args)
    case "agents": {
      const app = await createApp()
      try {
        for (const agent of app.runtime.listAgents()) {
          console.log(`${agent.name.padEnd(10)} ${agent.mode.padEnd(9)} ${agent.description}`)
        }
        return 0
      } finally {
        await app.close()
      }
    }
    case "effort": {
      const config = await loadConfig(process.cwd())
      const value = args.positionals[0]
      if (value !== undefined) {
        const raw = value.toLowerCase()
        if (raw !== "default" && !isReasoningEffort(raw)) {
          console.error(`effort inválido: ${value} (usa minimal, low, medium, high, max o default)`)
          return 1
        }
        const effort = raw === "default" ? undefined : (raw as ReasoningEffort)
        patchGlobalConfig({ effort })
        console.log(`Esfuerzo de razonamiento: ${effortLabel(effort)}${effort ? ` (${effort})` : ""}`)
        return 0
      }
      console.log(`Esfuerzo actual: ${effortLabel(config.effort)}${config.effort ? ` (${config.effort})` : ""}`)
      for (const level of REASONING_EFFORTS) {
        console.log(`${level.id === config.effort ? "●" : "○"} ${level.id.padEnd(8)} ${level.label.padEnd(7)} ${level.description}`)
      }
      return 0
    }
    case "commands": {
      for (const command of BUILTIN_COMMANDS) {
        console.log(`${command.usage.padEnd(46)} ${command.description}`)
      }
      return 0
    }
    case "stats": {
      const app = await createApp()
      try {
        const totals =
          (await (async () => {
            const { queryOne } = await import("@lunes/core")
            return queryOne<{ n: number; input: number; output: number; cacheRead: number; cost: number; messages: number }>(
              app.db,
              "SELECT COUNT(*) AS n, COALESCE(SUM(tokens_input),0) AS input, COALESCE(SUM(tokens_output),0) AS output, COALESCE(SUM(tokens_cache_read),0) AS cacheRead, COALESCE(SUM(cost),0) AS cost, (SELECT COUNT(*) FROM messages) AS messages FROM sessions WHERE parent_id IS NULL",
            )
          })()) ?? { n: 0, input: 0, output: 0, cacheRead: 0, cost: 0, messages: 0 }
        console.log(`Conversaciones: ${totals.n} · mensajes: ${totals.messages}`)
        console.log(`Tokens: ${totals.input} entrada · ${totals.output} salida · ${totals.cacheRead} caché`)
        console.log(`Coste: $${Number(totals.cost).toFixed(4)}`)
        console.log(`Skills activas: ${app.skills.list({ status: "active" }).length} · memoria: ${app.memory.list().length} · proveedores: ${Object.keys(app.config.providers).length}`)
        console.log(`Proveedor activo: ${app.provider.id}/${app.model.id} · effort: ${effortLabel(app.getEffort())}`)
        return 0
      } finally {
        await app.close()
      }
    }
    case "debug": {
      const app = await createApp()
      try {
        console.log(`L.U.N.E.S. ${VERSION} · Bun ${Bun.version} · ${process.platform} ${process.arch}`)
        console.log(`Directorio: ${process.cwd()}`)
        console.log(`Home: ${lunesHome()}`)
        console.log(`Config: ${globalConfigPath()}`)
        console.log(`Base de datos: ${databasePath()} · esquema v${schemaVersion(app.db)}`)
        console.log(`Proveedor: ${app.provider.id} (${app.provider.kind}) · modelo: ${app.model.id} · effort: ${effortLabel(app.getEffort())}`)
        console.log(`Modelos: ${app.listAllModels().length} · tools: ${app.tools.list().length} · agentes: ${app.runtime.listAgents().map((agent) => agent.name).join(", ")}`)
        console.log(`Skills: ${app.skills.list().length} · memoria: ${app.memory.list().length} · sesiones: ${app.store.list().length}`)
        return 0
      } finally {
        await app.close()
      }
    }
    case "plugins": {
      const app = await createApp()
      try {
        const list = app.plugins.list()
        if (!list.length) console.log("Sin plugins cargados (.lunes/plugins o ~/.lunes/plugins).")
        for (const plugin of list) {
          console.log(`${plugin.error ? "✕" : "❀"} ${plugin.name} · ${plugin.scope} · ${plugin.tools.length} tools · hooks: ${plugin.hooks.join(", ") || "ninguno"}${plugin.error ? ` · error: ${plugin.error}` : ""}`)
        }
        return 0
      } finally {
        await app.close()
      }
    }
    case "serve":
      await import("@lunes/server/main")
      // El servidor HTTP mantiene el proceso; main nunca debe devolver
      // (el CLI hace process.exit al recibir un código).
      await new Promise<never>(() => {})
      return 0
    case "sessions":
      return sessionsCommand(args)
    case "models": {
      const app = await createApp()
      try {
        for (const model of app.models) console.log(`${model.id === app.model.id ? "●" : "○"} ${model.providerID}/${model.id}  ${model.name}  ctx ${model.contextWindow}`)
        return 0
      } finally {
        await app.close()
      }
    }
    case "memory":
      return memoryCommand(args)
    case "skills":
      return skillsCommand(args)
    case "kanban":
      return kanbanCommand(args)
    case "adia":
      return adiaCommand(args)
    case "mcp": {
      const [action, name] = args.positionals
      const app = await createApp({ startMcp: true })
      try {
        if (action === "login" && name) {
          const flow = await app.startMcpLogin(name)
          console.log(`Abre esta URL en tu navegador y autoriza el acceso:\n\n  ${flow.authorizationURL}\n`)
          if (process.env.LUNES_NO_BROWSER === "1") {
            console.log("(LUNES_NO_BROWSER=1: no se abre el navegador automáticamente)")
          } else {
            try {
              Bun.spawn(["cmd", "/c", "start", "", flow.authorizationURL], { stdout: "ignore", stderr: "ignore" })
            } catch {
              // el usuario puede abrir la URL a mano
            }
          }
          const deadline = Date.now() + 300_000
          while (Date.now() < deadline && !app.mcpOAuth.store.get(name)) {
            await new Promise((resolve) => setTimeout(resolve, 300))
          }
          if (!app.mcpOAuth.store.get(name)) {
            console.error("Timeout esperando la autorización en el navegador.")
            return 1
          }
          console.log(`Sesión iniciada para ${name}. Reconectando…`)
          let state = app.mcp?.states().find((entry) => entry.name === name)
          for (let attempt = 0; attempt < 60 && state?.status !== "connected"; attempt++) {
            await new Promise((resolve) => setTimeout(resolve, 500))
            state = app.mcp?.states().find((entry) => entry.name === name)
          }
          console.log(JSON.stringify(state ?? {}, null, 2))
          return state?.status === "connected" ? 0 : 1
        }
        if (action === "logout" && name) {
          console.log(`tokens eliminados: ${app.logoutMcp(name)}`)
          return 0
        }
        if (action === "add") {
          const parsed = parseMcpServerInput(args.positionals.slice(1).join(" "))
          const states = await app.setMcpServer(parsed.name, parsed.config)
          console.log(`MCP ${parsed.name} añadido · ${states.find((entry) => entry.name === parsed.name)?.status ?? "conectando"}`)
          return 0
        }
        if (action === "remove" && name) {
          console.log(`MCP eliminado: ${await app.removeMcpServer(name)}`)
          return 0
        }
        if ((action === "enable" || action === "disable") && name) {
          const server = app.config.mcp.servers[name]
          if (!server) {
            console.error(`servidor MCP desconocido: ${name}`)
            return 1
          }
          const states = await app.setMcpServer(name, { ...server, enabled: action === "enable" })
          console.log(`MCP ${name}: ${states.find((entry) => entry.name === name)?.status ?? "actualizado"}`)
          return 0
        }
        console.log(JSON.stringify(app.mcp?.states() ?? [], null, 2))
        return 0
      } finally {
        await app.close()
      }
    }
    case "keys": {
      const [action, providerID, ...rest] = args.positionals
      const config = await loadConfig(process.cwd())
      if (action === "set" && providerID) {
        const provider = config.providers[providerID]
        if (!provider) {
          console.error(`proveedor desconocido: ${providerID}`)
          return 1
        }
        const value = rest.join(" ")
        saveApiKey(providerID, value)
        console.log(`Clave guardada para ${provider.name} (${provider.apiKeyEnv ?? providerID}).`)
        return 0
      }
      if (action === "delete" && providerID) {
        console.log(deleteApiKey(providerID) ? `Clave eliminada: ${providerID}` : `No había clave guardada: ${providerID}`)
        return 0
      }
      for (const provider of Object.values(config.providers)) {
        const status = apiKeyStatus(provider)
        const source = status.source === "file" ? "guardada en secrets.json" : status.source === "env" ? `variable ${status.envVar}` : "sin clave"
        console.log(`${status.configured ? "●" : "○"} ${status.providerID.padEnd(8)} ${status.providerName.padEnd(8)} ${status.configured ? "configurada" : "sin clave"} (${source}) clave=${resolveApiKey(provider) ? "sí" : "no"}`)
      }
      return 0
    }
    case "permissions": {
      const [action, value] = args.positionals
      const config = await loadConfig(process.cwd())
      if (action === "set" && value) {
        if (!PERMISSION_MODES.some((entry) => entry.id === value)) {
          console.error(`modo inválido: ${value} (ask | intermediate | full)`)
          return 1
        }
        patchGlobalConfig({ permissionMode: value as PermissionMode })
        console.log(`Modo de permisos: ${value}`)
        return 0
      }
      const current = config.permissionMode
      for (const mode of PERMISSION_MODES) {
        console.log(`${mode.id === current ? "●" : "○"} ${mode.id.padEnd(12)} ${mode.label} — ${mode.description}`)
      }
      return 0
    }
    case "config": {
      const config = await loadConfig(process.cwd())
      const [action] = args.positionals
      if (action === "path") console.log(join(lunesHome(), "config.json"))
      else console.log(JSON.stringify(config, null, 2))
      return 0
    }
    default:
      console.error(`comando desconocido: ${command}`)
      printHelp()
      return 1
  }
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  })
