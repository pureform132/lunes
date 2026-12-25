/**
 * L.U.N.E.S. TUI · "Sakura Garden".
 * Borderless, mouse + keyboard driven: chat with rich text and collapsible
 * tool cards, @ skill mentions, quick conversation switcher (Ctrl+E),
 * permission modes, API key vault, easy MCP connect and 10 views.
 */
import { readFileSync, unlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { CommandOutcome, LunesEvent, Message, PermissionMode, PermissionRequest, ReasoningEffort, Session, Skill, TokenUsage } from "@lunes/core"
import { BUILTIN_COMMANDS, KANBAN_COLUMNS, PERMISSION_MODES, REASONING_EFFORTS, discoverSkills, effortLabel, effortShortLabel } from "@lunes/core"
import { LunesApp, parseMcpServerInput } from "@lunes/app"
import { KeyParser, type Key, type MouseEvent } from "./keys"
import { Screen } from "./screen"
import { Canvas } from "./canvas"
import { palette, toggleThemeMode } from "./theme"
import { PetalField } from "./garden"
import { BurstField, burstColors } from "./burst"
import {
  filterMentionSkills,
  filterModelChoices,
  filterSessions,
  formatTokens,
  permissionModeLabel,
  type HitRegion,
} from "./components"
import { computeStats, toolGlyph } from "./views"
import { clipText, toolCallSummary } from "./richtext"
import { renderFrame, contextDetails } from "./render"
import type { FrameActions, McpAction } from "./actions"
import { VIEWS, type Modal, type ModelChoice, type PaletteItem, type PickerOption, type RunState, type State, type View } from "./state"

export interface TuiOptions {
  directory?: string
  startMcp?: boolean
}

const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"]
const PERMISSION_CYCLE: PermissionMode[] = ["ask", "intermediate", "full"]

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

/** Insert text at the cursor of a value/cursor pair. */
function insertAt(value: string, cursor: number, text: string): { value: string; cursor: number } {
  const pos = clamp(cursor, 0, value.length)
  return { value: value.slice(0, pos) + text + value.slice(pos), cursor: pos + text.length }
}

/** Basic line editing shared by the composer and modal inputs. */
function editValue(value: string, cursor: number, key: Key): { value: string; cursor: number } | undefined {
  const pos = clamp(cursor, 0, value.length)
  switch (key.name) {
    case "char":
    case "space":
      return insertAt(value, pos, key.char ?? " ")
    case "backspace":
      if (pos === 0) return { value, cursor: 0 }
      return { value: value.slice(0, pos - 1) + value.slice(pos), cursor: pos - 1 }
    case "delete":
      if (pos >= value.length) return { value, cursor: pos }
      return { value: value.slice(0, pos) + value.slice(pos + 1), cursor: pos }
    case "left":
      return { value, cursor: Math.max(0, pos - 1) }
    case "right":
      return { value, cursor: Math.min(value.length, pos + 1) }
    case "home":
    case "ctrl-a":
      return { value, cursor: 0 }
    case "end":
      return { value, cursor: value.length }
    case "ctrl-u":
      return { value: value.slice(pos), cursor: 0 }
    case "ctrl-w": {
      if (pos === 0) return { value, cursor: 0 }
      let start = pos
      while (start > 0 && /\s/.test(value[start - 1]!)) start--
      while (start > 0 && !/\s/.test(value[start - 1]!)) start--
      return { value: value.slice(0, start) + value.slice(pos), cursor: start }
    }
    default:
      return undefined
  }
}

export async function runTUI(options: TuiOptions = {}): Promise<void> {
  const debugStart = Date.now()
  const debug = (label: string): void => {
    if (process.env.LUNES_DEBUG_STARTUP) console.error(`[tui-startup] ${label}: ${Date.now() - debugStart}ms`)
  }
  debug("inicio")
  const permissionHandler: { ask: (request: PermissionRequest) => Promise<boolean | "always"> } = { ask: async () => false }
  const app = await LunesApp.create({
    directory: options.directory,
    asker: (request) => permissionHandler.ask(request),
    askQuestion: (info) =>
      new Promise<string | undefined>((resolve) => {
        state.modal = { kind: "question", question: info.question, options: info.options, value: "", cursor: 0, resolve }
        draw()
      }),
    startMcp: false,
  })
  debug("LunesApp.create")
  const screen = new Screen()
  screen.enter()
  const animate = process.env.LUNES_ANIMATION !== "0" && process.env.LUNES_REDUCED_MOTION !== "1"
  const petals = new PetalField(23)
  const bursts = new BurstField()

  const state: State = {
    view: "chat",
    input: "",
    inputCursor: 0,
    busy: false,
    streamText: "",
    streamReasoning: "",
    toolLines: [],
    status: "Listo",
    sessions: [],
    messages: [],
    selected: 0,
    scroll: 0,
    cards: [],
    memory: [],
    skills: [],
    proposals: [],
    models: [],
    pending: [],
    mcp: [],
    keys: [],
    permissionMode: app.permissions.getMode(),
    effort: app.getEffort(),
    agentMode: "build",
    openTabs: [],
    busySessions: [],
    swarm: undefined,
    showSubagents: false,
    expandedCards: new Set<string>(),
    showSidebar: true,
    exitRequested: false,
    startedAt: Date.now(),
    inputHistory: [],
    historyIndex: -1,
    lastEvents: [],
  }

  let spinnerFrame = 0
  let hits: HitRegion[] = []
  let stopMain: (() => void) | undefined
  /** One live turn per conversation: several chats can work at the same time. */
  const runs = new Map<string, RunState>()

  /** Copies the active conversation's live turn into the flat fields the renderer reads. */
  const syncActiveRun = (): void => {
    const run = state.sessionID ? runs.get(state.sessionID) : undefined
    state.busy = Boolean(run)
    state.streamText = run?.streamText ?? ""
    state.streamReasoning = run?.streamReasoning ?? ""
    state.toolLines = run?.toolLines ?? []
    if (run) state.startedAt = run.startedAt
    state.liveUsage = run?.liveUsage
    state.controller = run?.controller
    state.swarm = run?.swarm
    state.busySessions = [...runs.keys()]
  }

  const addTab = (sessionID: string): void => {
    state.openTabs = [sessionID, ...state.openTabs.filter((id) => id !== sessionID)]
  }

  const refresh = (): void => {
    state.sessions = app.store.list({ excludeSubagents: !state.showSubagents, limit: 200 })
    state.cards = app.kanban.listCards()
    state.memory = app.memory.list()
    state.skills = app.skills.list()
    state.proposals = app.curator.listProposals()
    state.models = app.listAllModels()
    state.mcp = app.mcp ? app.mcp.states() : []
    state.keys = app.listApiKeyStatuses()
    state.permissionMode = app.permissions.getMode()
    state.effort = app.getEffort()
    state.busySessions = [...runs.keys()]
    const existing = new Set(state.sessions.map((session) => session.id))
    if (state.sessionID) existing.add(state.sessionID)
    state.openTabs = state.openTabs.filter((id) => existing.has(id))
    if (state.sessionID && existing.has(state.sessionID) && !state.openTabs.includes(state.sessionID)) {
      addTab(state.sessionID)
    }
    if (state.sessionID) {
      const active = app.store.get(state.sessionID)
      if (active) state.agentMode = active.agent
    }
  }
  refresh()

  const openSession = (session: Session): void => {
    state.sessionID = session.id
    state.messages = app.store.messages(session.id)
    state.agentMode = session.agent
    addTab(session.id)
    syncActiveRun()
    state.view = "chat"
    state.scroll = 0
    state.selected = 0
    state.mention = undefined
    state.palette = undefined
    state.sessionSwitcher = undefined
    state.picker = undefined
    state.status = `Sesión: ${session.title}`
  }

  const closeSessionTab = (session: Session): void => {
    state.openTabs = state.openTabs.filter((id) => id !== session.id)
    if (state.sessionID === session.id) {
      const next = state.openTabs.map((id) => app.store.get(id)).find((entry): entry is Session => Boolean(entry))
      if (next) openSession(next)
      else {
        state.sessionID = undefined
        state.messages = []
        syncActiveRun()
      }
    }
    state.status = `Pestaña cerrada: ${session.title} (sigue en Sesiones)`
    puff(5, 0.9)
  }

  const deleteSessionById = (session: Session): void => {
    runs.get(session.id)?.controller?.abort()
    app.store.delete(session.id)
    runs.delete(session.id)
    state.openTabs = state.openTabs.filter((id) => id !== session.id)
    if (state.sessionID === session.id) {
      const next = state.openTabs.map((id) => app.store.get(id)).find((entry): entry is Session => Boolean(entry))
      if (next) openSession(next)
      else {
        state.sessionID = undefined
        state.messages = []
      }
    }
    refresh()
    syncActiveRun()
  }

  permissionHandler.ask = (request: PermissionRequest) =>
    new Promise<boolean | "always">((resolve) => {
      state.modal = { kind: "permission", request, selected: 0, resolve }
      draw()
    })

  // MCP connects after the first frame so the TUI is usable immediately.
  void app.connectMcp().catch((error) => {
    state.status = `MCP: ${error instanceof Error ? error.message : String(error)}`
    draw()
  })
  void app.recoverInbox().catch(() => {})
  // El dispatcher de Kanban y las automatizaciones también viven en la TUI (antes solo
  // los arrancaba el servidor: una tarjeta creada desde la TUI nunca se ejecutaba).
  if (app.config.kanban.enabled) {
    try {
      app.startKanban()
    } catch {
      // sin dispatcher: la vista Kanban sigue funcionando manualmente (t = tick)
    }
  }
  if (app.config.automations?.enabled !== false) {
    try {
      app.startAutomations()
    } catch {
      // sin scheduler: las automatizaciones siguen disponibles por API
    }
  }

  // ── Bursts ───────────────────────────────────────────────────────────────

  const burstAt = (x: number, y: number, count: number, power = 1): void => {
    if (!animate) return
    bursts.emit({ x, y, time: Date.now(), colors: burstColors(palette()), count, power, spread: Math.PI * 0.9 })
  }
  const puff = (count = 4, power = 0.8): void => {
    burstAt(Math.max(6, Math.min(screen.width - 6, 8 + Math.floor(Math.random() * 10))), screen.height - 6, count, power)
  }
  const panelBurst = (count = 18, power = 1.15): void => {
    burstAt(Math.floor(screen.width / 2), Math.floor(screen.height / 2), count, power)
    burstAt(Math.floor(screen.width / 2) - 12, Math.floor(screen.height / 2) + 2, Math.floor(count / 2), power)
    burstAt(Math.floor(screen.width / 2) + 12, Math.floor(screen.height / 2) - 2, Math.floor(count / 2), power)
  }

  const browserCommand = (url: string): string[] =>
    process.platform === "win32"
      ? ["rundll32.exe", "url.dll,FileProtocolHandler", url]
      : process.platform === "darwin"
        ? ["open", url]
        : ["xdg-open", url]

  const openUrl = (url: string): void => {
    if (!/^https?:\/\//i.test(url)) {
      state.status = `Enlace no permitido: ${url}`
      draw()
      return
    }
    state.status = `Abriendo ${url}`
    if (process.env.LUNES_NO_BROWSER !== "1") {
      try {
        Bun.spawn(browserCommand(url), { stdout: "ignore", stderr: "ignore" })
      } catch {
        // El usuario puede copiar la URL del detalle.
      }
    }
    draw()
  }

  // ── Event bus ────────────────────────────────────────────────────────────

  const unsubscribe = app.bus.onAny((event: LunesEvent) => {
    const props = event.properties as Record<string, unknown>
    const eventSessionID = typeof props.sessionID === "string" && props.sessionID ? props.sessionID : undefined
    // Los eventos de cualquier conversación se enrutan a su propio turno (varias a la vez).
    const runFor = (sessionID: string | undefined, createIfKnown = true): RunState | undefined => {
      if (!sessionID) return undefined
      let run = runs.get(sessionID)
      if (!run && createIfKnown && app.store.get(sessionID)) {
        run = { sessionID, startedAt: Date.now(), streamText: "", streamReasoning: "", toolLines: [] }
        runs.set(sessionID, run)
      }
      return run
    }
    const pushToolLine = (sessionID: string | undefined, line: string): void => {
      const run = runFor(sessionID)
      if (!run) return
      // Sin repetir la misma línea dos veces seguidas (el modelo reintenta comandos).
      if (run.toolLines[run.toolLines.length - 1] === line) return
      run.toolLines.push(line)
      if (run.toolLines.length > 60) run.toolLines.splice(0, run.toolLines.length - 60)
    }
    switch (event.type) {
      case "session.message.start": {
        // Empieza un paso nuevo: el paso anterior ya está persistido, así que se
        // recarga el transcript y el stream en vivo arranca vacío (nada de repetir
        // el texto del paso anterior junto al nuevo).
        const run = runFor(eventSessionID ?? state.sessionID)
        if (run) {
          run.streamText = ""
          run.streamReasoning = ""
          run.toolLines = []
        }
        if (eventSessionID && eventSessionID === state.sessionID) {
          state.messages = app.store.messages(state.sessionID)
        }
        break
      }
      case "session.text.delta": {
        const run = runFor(eventSessionID ?? state.sessionID)
        if (run) run.streamText += String(props.text ?? "")
        break
      }
      case "session.reasoning.delta": {
        const run = runFor(eventSessionID ?? state.sessionID)
        if (run) run.streamReasoning += String(props.text ?? "")
        break
      }
      case "session.tool.start": {
        const toolName = String(props.tool ?? "tool")
        const input = (props.input ?? {}) as Record<string, unknown>
        const summary = clipText(toolCallSummary(toolName, input).replace(/\s+/g, " ").trim(), 90)
        pushToolLine(eventSessionID ?? state.sessionID, `${toolGlyph(toolName)} ${toolName}${summary ? ` · ${summary}` : ""}`)
        break
      }
      case "session.tool.end": {
        const toolName = String(props.tool ?? "tool")
        const outputFirstLine = String(props.output ?? "").replace(/\s+/g, " ").trim()
        pushToolLine(
          eventSessionID ?? state.sessionID,
          `${props.isError ? "✗" : "✓"} ${toolName}${outputFirstLine ? ` · ${clipText(outputFirstLine, 90)}` : ""}`,
        )
        break
      }
      case "session.step.finish": {
        const run = runFor(eventSessionID ?? state.sessionID)
        if (run && props.usage) run.liveUsage = props.usage as TokenUsage
        break
      }
      case "session.swarm.plan": {
        const run = runFor(eventSessionID ?? state.sessionID)
        if (run) {
          const total = Number(props.total ?? 0)
          const rawSubtasks = Array.isArray(props.subtasks) ? (props.subtasks as Array<Record<string, unknown>>) : []
          run.swarm = {
            total,
            concurrency: Number(props.concurrency ?? 5),
            strategy: typeof props.strategy === "string" ? props.strategy : undefined,
            agents: rawSubtasks.map((entry, position) => ({
              index: Number(entry.index ?? position + 1),
              total,
              title: String(entry.title ?? `Subtarea ${position + 1}`),
              role: String(entry.role ?? ""),
              agent: String(entry.agent ?? "general"),
              status: "pending",
            })),
          }
        }
        break
      }
      case "session.swarm.subtask.start": {
        const run = runFor(eventSessionID ?? state.sessionID)
        const agent = run?.swarm?.agents.find((entry) => entry.index === Number(props.index))
        if (agent) {
          agent.status = "running"
          agent.startedAt = Date.now()
          if (typeof props.childSessionID === "string") agent.childSessionID = props.childSessionID
          if (typeof props.dynamicAgent === "string") agent.dynamicAgent = props.dynamicAgent
          if (typeof props.role === "string" && props.role) agent.role = props.role
        }
        break
      }
      case "session.swarm.subtask.end": {
        const run = runFor(eventSessionID ?? state.sessionID)
        const agent = run?.swarm?.agents.find((entry) => entry.index === Number(props.index))
        if (agent) {
          agent.status = props.ok === true ? "done" : "error"
          agent.steps = Number(props.steps ?? 0)
          agent.ms = Number(props.ms ?? 0)
          agent.preview = typeof props.preview === "string" ? props.preview : ""
          agent.error = typeof props.error === "string" ? props.error : undefined
        }
        break
      }
      case "session.swarm.done":
        break
      case "session.done": {
        if (eventSessionID) runs.delete(eventSessionID)
        if (eventSessionID === state.sessionID && state.sessionID) state.messages = app.store.messages(state.sessionID)
        refresh()
        break
      }
      case "session.error":
        if (!eventSessionID || eventSessionID === state.sessionID) state.status = `Error: ${String(props.error ?? "desconocido")}`
        break
      case "kanban.card.updated":
      case "kanban.card.claimed":
      case "kanban.dispatcher":
        state.cards = app.kanban.listCards()
        break
      case "autoskill.proposal":
      case "autoskill.approved":
        state.proposals = app.curator.listProposals()
        state.skills = app.skills.list()
        break
      case "permission.request":
        state.pending = [...state.pending, props as unknown as PermissionRequest]
        break
      case "permission.decided":
      case "permission.timeout":
        state.pending = state.pending.filter((entry) => entry.id !== props.id)
        break
      case "permission.mode":
        state.permissionMode = app.permissions.getMode()
        break
      case "apikey.updated":
        state.keys = app.listApiKeyStatuses()
        break
      case "mcp.status":
      case "mcp.ready":
      case "mcp.starting":
      case "mcp.tools.changed":
      case "mcp.login.completed":
      case "mcp.login.failed":
      case "mcp.logout":
        state.mcp = app.mcp ? app.mcp.states() : []
        if (event.type === "mcp.login.failed") state.status = `MCP: ${String(props.error ?? "inicio de sesión falló")}`
        if (event.type === "mcp.login.completed") state.status = `MCP ${String(props.server)} conectado`
        break
      case "model.changed":
      case "models.refreshed":
        state.models = app.listAllModels()
        break
      case "effort.changed":
      case "config.reloaded":
      case "session.agent.changed":
      case "session.renamed":
      case "session.undone":
      case "session.redone":
        refresh()
        if (state.sessionID) {
          state.messages = app.store.messages(state.sessionID)
          const active = app.store.get(state.sessionID)
          if (active) state.agentMode = active.agent
        }
        break
    }
    syncActiveRun()
    requestDraw()
  })

  // ── Helpers for actions ────────────────────────────────────────────────

  const switchView = (view: View): void => {
    refresh()
    state.view = view
    state.selected = 0
    state.scroll = 0
  }

  const newSession = (): void => {
    const session = app.createSession({ agent: state.agentMode || "build" })
    refresh()
    openSession(session)
    state.status = "Nueva conversación"
    puff(6, 0.9)
  }

  const abortCurrent = (): void => {
    const run = state.sessionID ? runs.get(state.sessionID) : undefined
    if (run?.controller) {
      run.controller.abort()
      state.status = "Cancelado"
    } else {
      state.status = "No hay turno en curso en esta conversación"
    }
  }

  const openCommandPicker = (kind: "effort" | "agents"): void => {
    let items: PickerOption[]
    if (kind === "effort") {
      const current = app.getEffort()
      items = [
        { id: "default", label: "Por defecto (sin parámetro)", hint: "el proveedor decide", active: !current },
        ...REASONING_EFFORTS.map((entry) => ({ id: entry.id, label: entry.label, hint: entry.description, active: current === entry.id })),
      ]
    } else {
      const current = state.sessionID ? (app.store.get(state.sessionID)?.agent ?? state.agentMode) : state.agentMode
      items = app.runtime
        .listAgents()
        .filter((entry) => !entry.name.startsWith("swarm-"))
        .map((entry) => ({
          id: entry.name,
          label: entry.name,
          hint: `${entry.mode} · ${entry.description}`,
          active: entry.name === current,
        }))
    }
    const activeIndex = Math.max(0, items.findIndex((item) => item.active))
    state.picker = { kind, selected: activeIndex, items }
    state.mention = undefined
    state.palette = undefined
    state.modelPicker = undefined
    state.sessionSwitcher = undefined
  }

  const pickOption = (item: PickerOption): void => {
    const picker = state.picker
    state.picker = undefined
    if (!picker) return
    try {
      if (picker.kind === "effort") {
        const effort = item.id === "default" ? undefined : (item.id as ReasoningEffort)
        app.setEffort(effort)
        state.effort = app.getEffort()
        state.status = `Esfuerzo: ${effortLabel(effort)}`
      } else {
        if (state.sessionID) {
          app.setSessionAgent(state.sessionID, item.id)
        }
        state.agentMode = item.id
        state.status = `Agente de la conversación: ${item.id}`
      }
      refresh()
      if (state.sessionID) state.messages = app.store.messages(state.sessionID)
      puff(8, 1)
    } catch (error) {
      state.status = `Error: ${error instanceof Error ? error.message : String(error)}`
    }
  }

  const toggleAgentMode = (): void => {
    const current = state.sessionID ? (app.store.get(state.sessionID)?.agent ?? state.agentMode) : state.agentMode
    const next = current === "plan" ? "build" : "plan"
    try {
      if (state.sessionID) app.setSessionAgent(state.sessionID, next)
      state.agentMode = next
      state.sessions = app.store.list()
      state.status = next === "plan" ? "Modo Plan activado (solo lectura)" : "Modo Build activado (acceso completo)"
      puff(8, 1)
    } catch (error) {
      state.status = `Error: ${error instanceof Error ? error.message : String(error)}`
    }
  }

  const copyToClipboard = (text: string): boolean => {
    try {
      if (process.platform === "win32") {
        const proc = Bun.spawnSync({ cmd: ["clip.exe"], stdin: Buffer.from(text, "utf8"), stdout: "ignore", stderr: "ignore" })
        return proc.exitCode === 0
      }
      const command = process.platform === "darwin" ? ["pbcopy"] : ["xclip", "-selection", "clipboard"]
      const proc = Bun.spawnSync({ cmd: command, stdin: Buffer.from(text, "utf8"), stdout: "ignore", stderr: "ignore" })
      return proc.exitCode === 0
    } catch {
      return false
    }
  }

  const openExternalEditor = (): void => {
    const editor = process.env.VISUAL || process.env.EDITOR || (process.platform === "win32" ? "notepad.exe" : "vi")
    const tmpPath = join(process.env.TEMP ?? process.env.TMPDIR ?? "/tmp", `lunes-editor-${Date.now()}.md`)
    try {
      writeFileSync(tmpPath, state.input, "utf8")
      screen.exit()
      const proc = Bun.spawnSync({ cmd: [editor, tmpPath], stdin: "inherit", stdout: "inherit", stderr: "inherit" })
      screen.enter()
      if (proc.exitCode === 0) {
        const content = readFileSync(tmpPath, "utf8")
        state.input = content.replace(/\r?\n$/, "")
        state.inputCursor = state.input.length
        state.status = "Mensaje cargado desde el editor"
      } else {
        state.status = `Editor terminó con código ${proc.exitCode}`
      }
      try {
        unlinkSync(tmpPath)
      } catch {
        // ignore
      }
    } catch (error) {
      try {
        screen.enter()
      } catch {
        // ignore
      }
      state.status = `No se pudo abrir el editor: ${error instanceof Error ? error.message : String(error)}`
    }
    draw()
  }

  /** Executes a built-in slash command; returns true when it was handled locally. */
  const handleSlashCommand = async (text: string): Promise<boolean> => {
    const outcome: CommandOutcome = await app.executeCommand({ sessionID: state.sessionID, text })
    if (!outcome.handled) return false
    if (!outcome.ok) state.status = `Error: ${outcome.message}`
    else state.status = outcome.message || "Hecho"
    switch (outcome.action) {
      case "detail":
        state.modal = { kind: "detail", title: outcome.title ?? `/${outcome.command ?? "comando"}`, lines: outcome.lines ?? [], scroll: 0 }
        break
      case "new-session":
        newSession()
        break
      case "clear-session":
        if (state.sessionID) {
          const current = app.store.get(state.sessionID)
          if (current) closeSessionTab(current)
        }
        newSession()
        break
      case "open-sessions":
        openSessionSwitcher()
        break
      case "open-models":
        openModelPicker()
        break
      case "open-effort":
        openCommandPicker("effort")
        break
      case "open-agents":
        openCommandPicker("agents")
        break
      case "open-view":
        if (outcome.view) switchView(outcome.view as View)
        break
      case "toggle-theme":
        toggleTheme()
        break
      case "toggle-details":
        toggleAllCards()
        break
      case "abort":
        abortCurrent()
        break
      case "copy": {
        const text = String((outcome.data as { text?: string } | undefined)?.text ?? "")
        if (text) {
          const copied = copyToClipboard(text)
          state.status = copied ? "Última respuesta copiada al portapapeles" : "No se pudo copiar al portapapeles"
          if (!copied) state.modal = { kind: "detail", title: "Respuesta", lines: text.split(/\r?\n/), scroll: 0 }
        }
        break
      }
      case "editor":
        openExternalEditor()
        break
      case "exit":
        state.exitRequested = true
        break
      default:
        break
    }
    refresh()
    if (state.sessionID) {
      state.messages = app.store.messages(state.sessionID)
      const active = app.store.get(state.sessionID)
      if (active) state.agentMode = active.agent
    }
    syncActiveRun()
    return true
  }

  const setPermissionMode = (mode: PermissionMode): void => {
    try {
      const applied = app.setPermissionMode(mode)
      refresh()
      state.status = `Permisos: ${permissionModeLabel(applied)}`
      puff(8, 1)
    } catch (error) {
      state.status = `Error: ${error instanceof Error ? error.message : String(error)}`
    }
  }

  const cyclePermissionMode = (): void => {
    const current = app.permissions.getMode()
    const next = PERMISSION_CYCLE[(PERMISSION_CYCLE.indexOf(current) + 1) % PERMISSION_CYCLE.length]!
    setPermissionMode(next)
  }

  const toggleTheme = (): void => {
    const next = toggleThemeMode()
    state.status = `Tema ${next === "dark" ? "noche" : "día"}`
    puff(5, 0.9)
  }

  const toggleCard = (key: string): void => {
    if (state.expandedCards.has(key)) state.expandedCards.delete(key)
    else state.expandedCards.add(key)
    puff(3, 0.7)
  }

  const toggleAllCards = (): void => {
    const keys: string[] = []
    for (const message of state.messages) {
      if (message.role !== "assistant") continue
      let firstToolID: string | undefined
      for (const part of message.parts) {
        if (part.type === "reasoning") keys.push(`reason:${message.id}:${part.id}`)
        if (part.type === "tool_call" && !firstToolID) {
          firstToolID = part.id
          keys.push(`tools:${message.id}:${firstToolID}`)
        }
      }
    }
    const expand = keys.some((key) => !state.expandedCards.has(key))
    for (const key of keys) {
      if (expand) state.expandedCards.add(key)
      else state.expandedCards.delete(key)
    }
    state.status = expand ? "Tarjetas expandidas" : "Tarjetas contraídas"
    puff(4, 0.8)
  }

  // ── Palette / dialogs ─────────────────────────────────────────────────

  const openPalette = (source: "ctrl-p" | "slash" = "ctrl-p"): void => {
    state.palette = { query: source === "slash" ? "/" : "", selected: 0, source }
    state.mention = undefined
  }

  /** Opens the @ skill picker from the clickable chip (inserts the "@" at the cursor). */
  const openMentionPicker = (): void => {
    if (state.mention) return
    if (state.view !== "chat") {
      refresh()
      state.view = "chat"
      state.selected = 0
      state.scroll = 0
    }
    const before = state.input.slice(0, state.inputCursor)
    const after = state.input.slice(state.inputCursor)
    state.input = `${before}@${after}`
    state.inputCursor = before.length + 1
    state.mention = { start: before.length, query: "", selected: 0 }
    state.palette = undefined
    state.sessionSwitcher = undefined
    state.modelPicker = undefined
    puff(4, 0.8)
  }

  const paletteItems = (): PaletteItem[] => {
    const go = (view: View) => () => {
      switchView(view)
      state.view = view
      state.selected = 0
    }
    const items: PaletteItem[] = []
    if (state.palette?.source === "slash") {
      for (const command of BUILTIN_COMMANDS) {
        items.push({
          id: `cmd-${command.name}`,
          label: `/${command.name}`,
          hint: `${command.description} · ${command.usage}`,
          section: "Comandos",
          run: async () => {
            if (command.args) {
              state.view = "chat"
              state.input = `/${command.name} `
              state.inputCursor = state.input.length
              state.status = `/${command.name}: escribe los argumentos y pulsa Enter`
              return
            }
            state.input = ""
            state.inputCursor = 0
            await handleSlashCommand(`/${command.name}`)
          },
        })
      }
    }
    items.push(
      ...VIEWS.map((entry) => ({ id: `view-${entry.id}`, label: `Ir a ${entry.label}`, hint: "vista", section: "Vistas", run: go(entry.id) })),
      {
        id: "new-session",
        label: "Nueva conversación",
        hint: "ctrl+n",
        section: "Acciones",
        run: () => newSession(),
      },
      {
        id: "model",
        label: "Cambiar modelo…",
        hint: "ctrl+k · NVIDIA · SubQ · Google",
        section: "Acciones",
        run: () => openModelPicker(),
      },
      {
        id: "sessions",
        label: "Cambiar de conversación…",
        hint: "ctrl+e",
        section: "Acciones",
        run: () => openSessionSwitcher(),
      },
      {
        id: "permissions",
        label: "Cambiar modo de permisos…",
        hint: `ctrl+r · actual: ${permissionModeLabel(app.permissions.getMode())}`,
        section: "Acciones",
        run: () => cyclePermissionMode(),
      },
      {
        id: "compact",
        label: "Compactar contexto",
        hint: "resumir la conversación",
        section: "Acciones",
        run: async () => {
          if (!state.sessionID) return
          state.status = "Compactando…"
          draw()
          try {
            await app.runtime.compact(state.sessionID)
            state.messages = app.store.messages(state.sessionID)
            state.status = "Contexto compactado"
          } catch (error) {
            state.status = `Error: ${String(error)}`
          }
          draw()
        },
      },
      { id: "abort", label: "Cancelar turno", hint: "abortar ejecución", section: "Acciones", run: () => abortCurrent() },
      { id: "theme", label: "Alternar tema (día / noche)", hint: "ctrl+t", section: "Acciones", run: () => toggleTheme() },
      { id: "sidebar", label: "Mostrar / ocultar panel lateral", hint: "ctrl+b", section: "Acciones", run: () => { state.showSidebar = !state.showSidebar } },
      { id: "cards", label: "Expandir / contraer tarjetas de tools", hint: "ctrl+o", section: "Acciones", run: () => toggleAllCards() },
      { id: "keys", label: "Claves API…", hint: "guardar claves de proveedores", section: "Acciones", run: go("keys") },
      { id: "mcp", label: "Conectar MCP…", hint: "servidores y sesiones", section: "Acciones", run: go("mcp") },
      { id: "help", label: "Ayuda y atajos", hint: "ver teclas y ratón", section: "Acciones", run: go("help") },
      { id: "quit", label: "Salir", hint: "cerrar L.U.N.E.S.", section: "Acciones", run: () => { state.exitRequested = true } },
    )
    for (const skill of app.skills.list({ status: "active" })) {
      items.push({
        id: `skill-${skill.name}`,
        label: `Skill · ${skill.name}`,
        hint: skill.description,
        section: "Skills",
        run: () => {
          state.view = "chat"
          state.input = `@${skill.name} `
          state.inputCursor = state.input.length
          state.mention = undefined
          state.status = `Skill lista: @${skill.name}`
        },
      })
    }
    for (const server of state.mcp.filter((entry) => entry.status === "needs-auth")) {
      items.push({
        id: `mcp-login-${server.name}`,
        label: `Iniciar sesión en ${server.name}`,
        hint: "abre el navegador para autorizar",
        section: "MCP",
        run: () => startMcpLoginFlow(server.name),
      })
    }
    return items
  }

  const filteredPalette = (): PaletteItem[] => {
    const items = paletteItems()
    const query = (state.palette?.query ?? "").replace(/^\//, "").toLowerCase().trim()
    if (!query) return items
    // Los que empiezan por lo escrito van primero: "/effort" gana a "/model [#effort]".
    const matched = items.filter((item) => `${item.label} ${item.hint ?? ""}`.toLowerCase().includes(query))
    return matched
      .map((item, index) => ({
        item,
        index,
        starts: item.label.toLowerCase().replace(/^\//, "").startsWith(query) ? 0 : 1,
      }))
      .sort((a, b) => a.starts - b.starts || a.index - b.index)
      .map((entry) => entry.item)
  }

  const pickPalette = (item: PaletteItem): void => {
    if (state.palette?.source === "slash") {
      state.input = ""
      state.inputCursor = 0
    }
    state.palette = undefined
    state.mention = undefined
    panelBurst(16, 1.1)
    void Promise.resolve()
      .then(() => item.run())
      .catch((error) => {
        state.status = `Error: ${error instanceof Error ? error.message : String(error)}`
      })
      .finally(() => {
        // Acciones como «Salir» marcan exitRequested dentro de la microtarea.
        if (state.exitRequested) {
          stopMain?.()
          return
        }
        refresh()
        draw()
      })
  }

  const movePalette = (delta: number): void => {
    const p = state.palette
    if (!p) return
    const count = filteredPalette().length
    p.selected = clamp(p.selected + delta, 0, Math.max(0, count - 1))
  }

  const submitPalette = (): void => {
    const items = filteredPalette()
    const item = items[state.palette?.selected ?? 0]
    if (!item) {
      state.palette = undefined
      return
    }
    pickPalette(item)
  }

  const openModelPicker = (): void => {
    const items = app.listAllModels()
    const activeIndex = items.findIndex((item) => item.active)
    state.modelPicker = { query: "", selected: activeIndex >= 0 ? activeIndex : 0, items }
    state.mention = undefined
  }

  const pickModel = async (choice: ModelChoice | undefined): Promise<void> => {
    state.modelPicker = undefined
    panelBurst(16, 1.1)
    if (!choice) return
    try {
      const model = await app.setModel(choice.providerID, choice.id, state.sessionID)
      refresh()
      if (state.sessionID) state.messages = app.store.messages(state.sessionID)
      state.status = `Modelo activo: ${model.name} (${choice.providerName})`
      puff(10, 1)
    } catch (error) {
      state.status = `Error al cambiar modelo: ${error instanceof Error ? error.message : String(error)}`
    }
    draw()
  }

  const moveModelPicker = (delta: number): void => {
    const picker = state.modelPicker
    if (!picker) return
    const count = filterModelChoices(picker.items, picker.query).length
    picker.selected = clamp(picker.selected + delta, 0, Math.max(0, count - 1))
  }

  const submitModelPicker = async (): Promise<void> => {
    const picker = state.modelPicker
    if (!picker) return
    const filtered = filterModelChoices(picker.items, picker.query)
    await pickModel(filtered[picker.selected])
  }

  const openSessionSwitcher = (): void => {
    const index = state.sessions.findIndex((session) => session.id === state.sessionID)
    state.sessionSwitcher = { query: "", selected: index >= 0 ? index + 1 : 0 }
    state.mention = undefined
  }

  const pickSession = (session: Session | null): void => {
    state.sessionSwitcher = undefined
    panelBurst(14, 1.05)
    if (!session) {
      newSession()
      return
    }
    openSession(session)
    puff(6, 0.9)
  }

  const moveSessionSwitcher = (delta: number): void => {
    const switcher = state.sessionSwitcher
    if (!switcher) return
    const count = filterSessions(state.sessions, switcher.query).length + 1
    switcher.selected = clamp(switcher.selected + delta, 0, Math.max(0, count - 1))
  }

  const submitSessionSwitcher = (): void => {
    const switcher = state.sessionSwitcher
    if (!switcher) return
    const filtered = filterSessions(state.sessions, switcher.query)
    if (switcher.selected <= 0) pickSession(null)
    else pickSession(filtered[switcher.selected - 1] ?? null)
  }

  const pickMention = (skill: Skill): void => {
    const mention = state.mention
    if (!mention) return
    const before = state.input.slice(0, mention.start)
    const after = state.input.slice(state.inputCursor)
    state.input = `${before}@${skill.name} ${after}`
    state.inputCursor = before.length + skill.name.length + 2
    state.mention = undefined
    state.status = `Skill mencionada: @${skill.name}`
    puff(5, 0.9)
  }

  const moveMention = (delta: number): void => {
    const mention = state.mention
    if (!mention) return
    const count = filterMentionSkills(state.skills, mention.query).length
    mention.selected = clamp(mention.selected + delta, 0, Math.max(0, count - 1))
  }

  const submitMention = (): void => {
    const mention = state.mention
    if (!mention) return
    const filtered = filterMentionSkills(state.skills, mention.query)
    const skill = filtered[mention.selected]
    if (skill) pickMention(skill)
    else state.mention = undefined
  }

  // ── MCP ──────────────────────────────────────────────────────────────────

  const startMcpLoginFlow = async (name: string): Promise<void> => {
    const serverConfig = app.config.mcp.servers[name]
    if (!serverConfig || serverConfig.type !== "remote") {
      state.status = `MCP ${name}: solo los servidores remotos usan inicio de sesión; reconectando…`
      await reconnectMcp(name)
      return
    }
    try {
      const flow = await app.startMcpLogin(name)
      state.status = `${name}: autoriza en el navegador…`
      if (process.env.LUNES_NO_BROWSER !== "1") {
        try {
          Bun.spawn(browserCommand(flow.authorizationURL), { stdout: "ignore", stderr: "ignore" })
        } catch {
          // el usuario puede abrir la URL manualmente
        }
      }
      state.modal = {
        kind: "detail",
        title: `MCP · iniciar sesión en ${name}`,
        lines: [
          "Abre esta URL en tu navegador y autoriza el acceso:",
          "",
          flow.authorizationURL,
          "",
          `Redirección: ${flow.redirectURI}`,
          "Cuando termines, L.U.N.E.S. reconecta el servidor automáticamente.",
        ],
        scroll: 0,
      }
    } catch (error) {
      state.status = `MCP ${name}: ${error instanceof Error ? error.message : String(error)}`
      state.modal = {
        kind: "detail",
        title: `MCP · ${name}`,
        lines: [
          "No se pudo iniciar el flujo OAuth:",
          "",
          error instanceof Error ? error.message : String(error),
          "",
          "Si el servidor no admite registro dinámico, añade oauth.clientID en ~/.lunes/config.json:",
          `"${name}": { "type": "remote", "url": "…", "oauth": { "clientID": "https://…/client.json" } }`,
        ],
        scroll: 0,
      }
    }
  }

  const mcpPrimaryAction = async (name: string): Promise<void> => {
    const server = state.mcp.find((entry) => entry.name === name)
    const serverConfig = app.config.mcp.servers[name]
    if (!server) {
      state.status = `MCP desconocido: ${name}`
      return
    }
    if (server.status === "needs-auth") {
      if (serverConfig?.type === "remote") await startMcpLoginFlow(name)
      else await reconnectMcp(name)
      return
    }
    if (server.status === "connected") {
      const tools = server.tools
      state.modal = {
        kind: "detail",
        title: `MCP · ${name} · conectado`,
        lines: [
          `Tipo: ${serverConfig?.type === "remote" ? "remoto" : "local"}`,
          serverConfig?.type === "remote" ? `URL: ${serverConfig.url}` : `Comando: ${(serverConfig?.command ?? []).join(" ")}`,
          `Herramientas: ${tools.length}`,
          `Recursos: ${server.resources.length} · Prompts: ${server.prompts.length}`,
          "",
          ...tools.map((tool) => `• ${tool}`),
        ],
        scroll: 0,
      }
      return
    }
    if (server.status === "disabled") {
      await toggleMcp(name)
      return
    }
    await reconnectMcp(name)
  }

  const reconnectMcp = async (name: string): Promise<void> => {
    try {
      if (app.mcp) await app.mcp.reconnect(name)
      else await app.connectMcp()
      state.mcp = app.mcp ? app.mcp.states() : []
      const server = state.mcp.find((entry) => entry.name === name)
      state.status = `MCP ${name}: ${server?.status ?? "reconectando"}`
      puff(6, 0.9)
    } catch (error) {
      state.status = `MCP ${name}: ${error instanceof Error ? error.message : String(error)}`
    }
    draw()
  }

  const toggleMcp = async (name: string): Promise<void> => {
    try {
      const config = await app.toggleMcpServer(name)
      refresh()
      state.status = config ? `MCP ${name}: ${config.enabled === false ? "desactivado" : "activado"}` : `MCP ${name} no encontrado`
    } catch (error) {
      state.status = `MCP ${name}: ${error instanceof Error ? error.message : String(error)}`
    }
    draw()
  }

  const logoutMcp = (name: string): void => {
    const removed = app.logoutMcp(name)
    state.mcp = app.mcp ? app.mcp.states() : []
    state.status = removed ? `Sesión MCP cerrada: ${name}` : `${name}: no había sesión guardada`
    puff(5, 0.9)
  }

  const addMcp = (): void => {
    state.modal = {
      kind: "input",
      title: "Añadir MCP · nombre URL o comando",
      value: "",
      cursor: 0,
      submit: (input) => {
        void (async () => {
          try {
            const parsed = parseMcpServerInput(input)
            await app.setMcpServer(parsed.name, parsed.config)
            refresh()
            state.status = `MCP ${parsed.name} añadido`
            puff(8, 1)
          } catch (error) {
            state.status = `MCP: ${error instanceof Error ? error.message : String(error)}`
          }
          draw()
        })()
      },
    }
  }

  const removeMcp = (name: string): void => {
    state.modal = {
      kind: "confirm",
      title: `¿Eliminar el servidor MCP «${name}»?`,
      submit: (ok) => {
        if (!ok) return
        void (async () => {
          try {
            const removed = await app.removeMcpServer(name)
            refresh()
            state.status = removed ? `MCP ${name} eliminado` : `MCP ${name} no encontrado`
          } catch (error) {
            state.status = `MCP ${name}: ${error instanceof Error ? error.message : String(error)}`
          }
          draw()
        })()
      },
    }
  }

  const mcpAction = (name: string, action: McpAction): void => {
    switch (action) {
      case "primary":
        void mcpPrimaryAction(name)
        break
      case "login":
        void startMcpLoginFlow(name)
        break
      case "reconnect":
        void reconnectMcp(name)
        break
      case "logout":
        logoutMcp(name)
        break
      case "toggle":
        void toggleMcp(name)
        break
      case "add":
        addMcp()
        break
      case "remove":
        removeMcp(name)
        break
    }
  }

  // ── API keys ────────────────────────────────────────────────────────────

  const editApiKey = (providerID: string): void => {
    const provider = app.config.providers[providerID]
    if (!provider) return
    state.modal = {
      kind: "secret",
      title: `Clave API de ${provider.name}${provider.apiKeyEnv ? ` (${provider.apiKeyEnv})` : ""}`,
      hint: "Se guarda en ~/.lunes/secrets.json (solo en este equipo); nunca se muestra ni se registra.",
      value: "",
      cursor: 0,
      submit: (value) => {
        if (!value.trim()) {
          state.status = "Clave vacía: nada que guardar"
          return
        }
        try {
          app.setApiKey(providerID, value)
          refresh()
          state.status = `Clave guardada para ${provider.name}`
          puff(8, 1)
        } catch (error) {
          state.status = `Error: ${error instanceof Error ? error.message : String(error)}`
        }
      },
    }
  }

  const deleteApiKeyFor = (providerID: string): void => {
    const provider = app.config.providers[providerID]
    const removed = app.deleteApiKey(providerID)
    refresh()
    state.status = removed ? `Clave guardada eliminada (${provider?.name ?? providerID})` : `No hay clave guardada para ${provider?.name ?? providerID}`
    puff(5, 0.9)
  }

  // ── List views: activate a row (keyboard Enter and mouse click) ─────────

  const activateListRow = async (index: number): Promise<void> => {
    switch (state.view) {
      case "sessions": {
        const session = state.sessions[index]
        if (session) openSession(session)
        break
      }
      case "kanban": {
        const card = state.cards[index]
        if (card) {
          state.modal = {
            kind: "detail",
            title: `Eventos · ${card.title}`,
            lines: app.kanban.events(card.id).map((event) => `${new Date(event.createdAt).toLocaleTimeString()} ${event.type} ${event.from ?? ""}→${event.to ?? ""} ${JSON.stringify(event.data)}`),
            scroll: 0,
          }
        }
        break
      }
      case "memory": {
        const entry = state.memory[index]
        if (entry) {
          state.modal = {
            kind: "detail",
            title: `Memoria · ${entry.kind}/${entry.section}`,
            lines: [entry.content, "", `fuente: ${entry.source} · importancia ${entry.importance.toFixed(2)} · usos ${entry.accessCount}`, `id: ${entry.id}`],
            scroll: 0,
          }
        }
        break
      }
      case "skills": {
        const skill = state.skills[index]
        const proposal = state.proposals[Math.max(0, index - state.skills.length)]
        if (skill) {
          state.modal = {
            kind: "detail",
            title: `Skill · ${skill.name}`,
            lines: [...skill.content.split(/\r?\n/), "", `versión ${skill.version} · scope ${skill.scope} · usos ${skill.usageCount}`, `id: ${skill.id}`],
            scroll: 0,
          }
        } else if (proposal) {
          state.modal = {
            kind: "detail",
            title: `Propuesta · ${proposal.name}`,
            lines: [...proposal.draft.split(/\r?\n/), "", `estado ${proposal.status} · confianza ${proposal.confidence.toFixed(2)} · id ${proposal.id}`],
            scroll: 0,
          }
        }
        break
      }
      case "models": {
        const choice = state.models[index]
        if (choice) await pickModel(choice)
        break
      }
      case "mcp": {
        const server = state.mcp[index]
        if (server) await mcpPrimaryAction(server.name)
        break
      }
      case "permissions": {
        const mode = PERMISSION_MODES[index]
        if (mode) setPermissionMode(mode.id)
        break
      }
      case "keys": {
        const entry = state.keys[index]
        if (entry) editApiKey(entry.providerID)
        break
      }
    }
  }

  // ── Frame actions (clicks) ──────────────────────────────────────────────

  const actions: FrameActions = {
    openLink: openUrl,
    toggleCard,
    openDetail: (title, lines) => {
      state.modal = { kind: "detail", title, lines, scroll: 0 }
    },
    goView: (view) => switchView(view),
    openSession,
    newSession,
    closeSessionTab,
    openPalette: () => openPalette("ctrl-p"),
    openModelPicker,
    openMention: openMentionPicker,
    openSessionsDialog: openSessionSwitcher,
    openPicker: openCommandPicker,
    closePicker: () => {
      state.picker = undefined
    },
    pickOption,
    toggleAgentMode,
    cyclePermissions: cyclePermissionMode,
    setPermissionMode,
    toggleTheme,
    requestExit: () => {
      state.exitRequested = true
    },
    toggleSidebar: () => {
      state.showSidebar = !state.showSidebar
      state.status = state.showSidebar ? "Panel lateral visible" : "Panel lateral oculto"
    },
    toggleAllCards,
    pickPalette,
    pickModel: (item) => void pickModel(item),
    pickMention,
    pickSession,
    closePalette: () => {
      state.palette = undefined
    },
    closeModelPicker: () => {
      state.modelPicker = undefined
    },
    closeSessionSwitcher: () => {
      state.sessionSwitcher = undefined
    },
    closeMention: () => {
      state.mention = undefined
    },
    mcpAction,
    listAction: (action) => {
      void handleListAction(action)
    },
    openContext: () => {
      state.modal = { kind: "detail", title: "Contexto y caché", lines: contextDetails(state, app, computeStats(state, app)), scroll: 0 }
    },
    selectRow: (index) => {
      state.selected = index
      void activateListRow(index)
    },
    selectOnly: (index) => {
      state.selected = index
    },
    modalPermission: (index) => {
      const modal = state.modal
      if (modal?.kind !== "permission") return
      state.modal = undefined
      modal.resolve(index === 2 ? false : index === 1 ? "always" : true)
      panelBurst(8, 0.9)
    },
    modalConfirm: (ok) => {
      const modal = state.modal
      if (modal?.kind !== "confirm") return
      state.modal = undefined
      modal.submit(ok)
      panelBurst(12, 1)
    },
    modalSubmit: () => submitModalValue(),
    modalClose: () => closeModal(),
    modalPickOption: (option) => {
      const modal = state.modal
      if (modal?.kind !== "question") return
      state.modal = undefined
      modal.resolve(option)
      panelBurst(10, 1)
    },
    modalScroll: (delta) => {
      const modal = state.modal
      if (modal?.kind !== "detail") return
      modal.scroll = clamp(modal.scroll + delta, 0, Math.max(0, modal.lines.length - 1))
    },
  }

  // ── Drawing ─────────────────────────────────────────────────────────────

  let lastDraw = 0
  let pendingDraw: ReturnType<typeof setTimeout> | undefined

  function draw(): void {
    lastDraw = Date.now()
    screen.resize()
    const canvas = new Canvas(screen.width, screen.height, palette().sky)
    hits = []
    renderFrame(canvas, state, app, {
      time: Date.now(),
      spinner: SPINNER[spinnerFrame] ?? "⠋",
      animate,
      hits,
      actions,
      petals,
      bursts,
      paletteItems: state.palette ? filteredPalette() : undefined,
    })
    screen.render(canvas.toAnsi())
  }

  function requestDraw(): void {
    const elapsed = Date.now() - lastDraw
    if (elapsed >= 33) {
      draw()
      return
    }
    if (pendingDraw) return
    pendingDraw = setTimeout(() => {
      pendingDraw = undefined
      draw()
    }, 33 - elapsed)
  }

  // ── Sending prompts ─────────────────────────────────────────────────────

  const send = async (): Promise<void> => {
    const prompt = state.input.trim()
    if (!prompt) return
    // Los comandos internos (/abort, /effort, /help, /plan, /status…) funcionan aunque
    // esta conversación esté trabajando; solo los prompts esperan a que termine.
    if (prompt.startsWith("/")) {
      try {
        const handled = await handleSlashCommand(prompt)
        if (handled) {
          state.input = ""
          state.inputCursor = 0
          state.mention = undefined
          state.palette = undefined
          puff(8, 1)
          draw()
          return
        }
      } catch (error) {
        state.input = ""
        state.inputCursor = 0
        state.status = `Error: ${error instanceof Error ? error.message : String(error)}`
        draw()
        return
      }
    }
    if (state.sessionID && runs.has(state.sessionID)) {
      state.status = "Esta conversación ya está respondiendo: cambia de chat (Ctrl+E) o pulsa Esc para cancelar"
      draw()
      return
    }
    const session = state.sessionID ? (app.store.get(state.sessionID) ?? app.createSession({ agent: state.agentMode || "build" })) : app.createSession({ agent: state.agentMode || "build" })
    if (!session) return
    state.sessionID = session.id
    addTab(session.id)
    state.input = ""
    state.inputCursor = 0
    state.mention = undefined
    state.palette = undefined
    const run: RunState = {
      sessionID: session.id,
      controller: new AbortController(),
      startedAt: Date.now(),
      streamText: "",
      streamReasoning: "",
      toolLines: [],
    }
    runs.set(session.id, run)
    syncActiveRun()
    state.scroll = 0
    if (state.inputHistory[state.inputHistory.length - 1] !== prompt) state.inputHistory.push(prompt)
    state.historyIndex = -1
    // Mensaje optimista del usuario: aparece de inmediato mientras el modelo responde.
    const optimistic: Message = {
      id: `local-user-${Date.now()}`,
      sessionID: session.id,
      role: "user",
      parts: [{ id: `local-text-${Date.now()}`, type: "text", text: prompt }],
      createdAt: Date.now(),
    }
    state.messages = [...app.store.messages(session.id), optimistic]
    if (app.store.get(session.id)?.title === "Nueva sesión" || app.store.get(session.id)?.title === "Nueva conversación") {
      const title = prompt.replace(/^\/swarm\s+/i, "").split(/\r?\n/)[0]!.slice(0, 60).trim() || "Sesión"
      app.store.update(session.id, { title })
      state.sessions = app.store.list()
    }
    burstAt(Math.min(screen.width - 10, 10 + prompt.length), screen.height - 5, 12, 1)
    draw()
    try {
      const result = await app.runPrompt({ sessionID: session.id, prompt, agent: session.agent, signal: run.controller!.signal })
      if (state.sessionID === session.id) {
        state.lastRun = { ms: Date.now() - run.startedAt, output: result.usage.output }
        // La línea de estado ya muestra ctx/caché/coste a la derecha: aquí solo «Listo»
        // para no duplicar las mismas cifras dos veces en la misma fila.
        state.status = result.error
          ? `Error: ${result.error}`
          : result.aborted
            ? "Turno cancelado"
            : "Listo"
      }
    } catch (error) {
      if (state.sessionID === session.id) state.status = error instanceof Error ? error.message : String(error)
    } finally {
      // Solo se limpia este turno: otra conversación puede seguir trabajando.
      if (runs.get(session.id) === run) runs.delete(session.id)
      if (state.sessionID === session.id) {
        state.messages = app.store.messages(session.id)
      }
      syncActiveRun()
      state.sessions = app.store.list()
      state.keys = app.listApiKeyStatuses()
      draw()
    }
  }

  // ── Modal helpers ──────────────────────────────────────────────────────

  const submitModalValue = (): void => {
    const modal = state.modal
    if (!modal) return
    if (modal.kind === "question") {
      const answer = modal.value
      state.modal = undefined
      modal.resolve(answer)
      panelBurst(14, 1)
    } else if (modal.kind === "input" || modal.kind === "secret") {
      const value = modal.value
      state.modal = undefined
      modal.submit(value)
      panelBurst(12, 1)
    }
  }

  const closeModal = (): void => {
    const modal = state.modal
    if (!modal) return
    state.modal = undefined
    if (modal.kind === "question") modal.resolve(undefined)
    panelBurst(12, 1)
  }

  const applyModalKey = (key: Key): void => {
    const modal = state.modal
    if (!modal) return
    if (modal.kind === "question" || modal.kind === "input" || modal.kind === "secret") {
      const edited = editValue(modal.value, modal.cursor, key)
      if (edited) {
        modal.value = edited.value
        modal.cursor = edited.cursor
      }
      return
    }
    if (modal.kind === "detail") {
      if (key.name === "up") modal.scroll = Math.max(0, modal.scroll - 1)
      else if (key.name === "down") modal.scroll = Math.min(Math.max(0, modal.lines.length - 1), modal.scroll + 1)
      else if (key.name === "page-up") modal.scroll = Math.max(0, modal.scroll - 10)
      else if (key.name === "page-down") modal.scroll = Math.min(Math.max(0, modal.lines.length - 1), modal.scroll + 10)
      else if (key.name === "home") modal.scroll = 0
      else if (key.name === "end") modal.scroll = Math.max(0, modal.lines.length - 1)
    }
  }

  const handleModalKey = (key: Key): void => {
    const modal = state.modal
    if (!modal) return
    if (modal.kind === "permission") {
      if (key.name === "up") modal.selected = Math.max(0, modal.selected - 1)
      else if (key.name === "down") modal.selected = Math.min(2, modal.selected + 1)
      else if (key.name === "enter") actions.modalPermission?.(modal.selected)
      else if (key.name === "char" && /[yYsS]/.test(key.char ?? "")) {
        state.modal = undefined
        modal.resolve(true)
        panelBurst(10, 0.9)
      } else if ((key.name === "char" && /[nN]/.test(key.char ?? "")) || key.name === "escape") {
        state.modal = undefined
        modal.resolve(false)
        panelBurst(10, 0.9)
      }
      return
    }
    if (modal.kind === "confirm") {
      let ok: boolean
      if (key.name === "enter" || (key.name === "char" && /[yYsS]/.test(key.char ?? ""))) ok = true
      else if (key.name === "escape" || (key.name === "char" && /[nN]/.test(key.char ?? ""))) ok = false
      else return
      state.modal = undefined
      modal.submit(ok)
      panelBurst(12, 1)
      return
    }
    if (modal.kind === "detail") {
      if (key.name === "escape" || key.name === "char") {
        if (key.name === "escape") {
          state.modal = undefined
          panelBurst(14, 1)
          return
        }
      }
      applyModalKey(key)
      return
    }
    // question / input / secret
    if (key.name === "escape") {
      closeModal()
      return
    }
    if (key.name === "enter") {
      submitModalValue()
      return
    }
    applyModalKey(key)
  }

  // ── Dialog key handlers ────────────────────────────────────────────────

  const handlePaletteKey = (key: Key): void => {
    const p = state.palette
    if (!p) return
    if (key.name === "escape") {
      if (p.source === "slash") {
        state.input = ""
        state.inputCursor = 0
      }
      state.palette = undefined
      panelBurst(18, 1.15)
      return
    }
    if (key.name === "up") movePalette(-1)
    else if (key.name === "down") movePalette(1)
    else if (key.name === "enter" || key.name === "tab") {
      submitPalette()
      return
    } else if (key.name === "backspace") {
      p.query = p.query.slice(0, -1)
      p.selected = 0
      if (p.source === "slash") {
        state.input = p.query
        state.inputCursor = state.input.length
      }
    } else if (key.name === "space" || (key.name === "char" && key.char)) {
      p.query += key.name === "space" ? " " : (key.char ?? "")
      p.selected = 0
      if (p.source === "slash") {
        state.input = p.query
        state.inputCursor = state.input.length
        if (p.query.includes(" ")) {
          // Ya son argumentos del comando: se cierra la paleta y se sigue en el composer.
          state.palette = undefined
          return
        }
      }
    }
    movePalette(0)
  }

  const handleModelPickerKey = (key: Key): void => {
    const picker = state.modelPicker
    if (!picker) return
    if (key.name === "escape") {
      state.modelPicker = undefined
      panelBurst(18, 1.15)
      return
    }
    if (key.name === "up") moveModelPicker(-1)
    else if (key.name === "down") moveModelPicker(1)
    else if (key.name === "enter" || key.name === "tab") {
      void submitModelPicker()
      return
    } else if (key.name === "backspace") {
      picker.query = picker.query.slice(0, -1)
      picker.selected = 0
    } else if (key.name === "space" || (key.name === "char" && key.char)) {
      picker.query += key.name === "space" ? " " : (key.char ?? "")
      picker.selected = 0
    }
    moveModelPicker(0)
  }

  const handlePickerKey = (key: Key): void => {
    const picker = state.picker
    if (!picker) return
    if (key.name === "escape") {
      state.picker = undefined
      panelBurst(18, 1.15)
      return
    }
    if (key.name === "up") picker.selected = clamp(picker.selected - 1, 0, Math.max(0, picker.items.length - 1))
    else if (key.name === "down") picker.selected = clamp(picker.selected + 1, 0, Math.max(0, picker.items.length - 1))
    else if (key.name === "enter" || key.name === "tab") {
      const item = picker.items[picker.selected]
      if (item) {
        pickOption(item)
        panelBurst(12, 1)
      }
    }
  }

  const handleSessionSwitcherKey = (key: Key): void => {
    const switcher = state.sessionSwitcher
    if (!switcher) return
    if (key.name === "escape") {
      state.sessionSwitcher = undefined
      panelBurst(18, 1.15)
      return
    }
    if (key.name === "up") moveSessionSwitcher(-1)
    else if (key.name === "down") moveSessionSwitcher(1)
    else if (key.name === "enter" || key.name === "tab") {
      submitSessionSwitcher()
      return
    } else if (key.name === "backspace") {
      switcher.query = switcher.query.slice(0, -1)
      switcher.selected = 0
      refresh()
    } else if (key.name === "space" || (key.name === "char" && key.char)) {
      switcher.query += key.name === "space" ? " " : (key.char ?? "")
      switcher.selected = 0
    }
    moveSessionSwitcher(0)
  }

  const syncMention = (): void => {
    const mention = state.mention
    if (!mention) return
    if (state.inputCursor <= mention.start || state.input[mention.start] !== "@") {
      state.mention = undefined
      return
    }
    const query = state.input.slice(mention.start + 1, state.inputCursor)
    if (/\s/.test(query)) {
      state.mention = undefined
      return
    }
    mention.query = query
    const count = filterMentionSkills(state.skills, query).length
    mention.selected = clamp(mention.selected, 0, Math.max(0, count - 1))
  }

  // ── Chat input ────────────────────────────────────────────────────────

  const handleChatKey = async (key: Key): Promise<void> => {
    if (state.mention) {
      if (key.name === "up") {
        moveMention(-1)
        return
      }
      if (key.name === "down") {
        moveMention(1)
        return
      }
      if (key.name === "enter" || key.name === "tab") {
        submitMention()
        return
      }
      if (key.name === "escape") {
        state.mention = undefined
        puff(5, 0.9)
        return
      }
    }
    if (key.name === "char" && key.char === "/" && state.input.length === 0) {
      state.input = "/"
      state.inputCursor = 1
      openPalette("slash")
      puff(4, 0.8)
      return
    }
    if (key.name === "enter") {
      void send()
      return
    }
    if (key.name === "escape") {
      if (state.sessionID && runs.has(state.sessionID)) abortCurrent()
      return
    }
    if (key.name === "page-up") {
      state.scroll += 10
      return
    }
    if (key.name === "page-down") {
      state.scroll = Math.max(0, state.scroll - 10)
      return
    }
    if (key.name === "up" || key.name === "down") {
      if (state.input === "" && state.inputHistory.length > 0) {
        if (key.name === "up") {
          state.historyIndex = state.historyIndex === -1 ? state.inputHistory.length - 1 : Math.max(0, state.historyIndex - 1)
          state.input = state.inputHistory[state.historyIndex] ?? ""
        } else if (state.historyIndex !== -1) {
          state.historyIndex++
          if (state.historyIndex >= state.inputHistory.length) {
            state.historyIndex = -1
            state.input = ""
          } else {
            state.input = state.inputHistory[state.historyIndex] ?? ""
          }
        }
        state.inputCursor = state.input.length
        return
      }
      if (key.name === "up") state.scroll += 2
      else state.scroll = Math.max(0, state.scroll - 2)
      return
    }
    const edited = editValue(state.input, state.inputCursor, key)
    if (!edited) return
    const before = state.input.slice(0, state.inputCursor)
    state.input = edited.value
    state.inputCursor = edited.cursor
    if (state.mention) {
      syncMention()
    } else if ((key.name === "char" && key.char === "@") || (key.name === "char" && key.char === "＠")) {
      const prev = before.slice(-1)
      if (!prev || /[\s(,:;]/.test(prev)) {
        state.mention = { start: state.inputCursor - 1, query: "", selected: 0 }
        puff(4, 0.8)
      }
    } else if (animate && Math.random() < 0.35) {
      puff(2, 0.55)
    }
  }

  // ── Global key handling ────────────────────────────────────────────────

  const listLength = (): number => {
    switch (state.view) {
      case "sessions":
        return state.sessions.length
      case "kanban":
        return state.cards.length
      case "memory":
        return state.memory.length
      case "skills":
        return state.skills.length + state.proposals.length
      case "models":
        return state.models.length
      case "mcp":
        return state.mcp.length
      case "permissions":
        return PERMISSION_MODES.length
      case "keys":
        return state.keys.length
      default:
        return 0
    }
  }

  /** Actions triggered by clicking the chips in list views (same as the keyboard shortcuts). */
  const handleListAction = async (action: string): Promise<void> => {
    switch (action) {
      case "sessions-new":
        newSession()
        break
      case "sessions-open":
        await activateListRow(state.selected)
        puff(6, 0.9)
        break
      case "sessions-delete": {
        const session = state.sessions[state.selected]
        if (!session) break
        state.modal = {
          kind: "confirm",
          title: `¿Eliminar la sesión «${session.title}»?`,
          submit: (ok) => {
            if (!ok) return
            deleteSessionById(session)
            state.selected = Math.max(0, state.selected - 1)
            state.status = "Sesión eliminada"
          },
        }
        break
      }
      case "sessions-fork": {
        const session = state.sessions[state.selected]
        if (!session) break
        const forked = app.store.fork(session.id)
        refresh()
        openSession(forked)
        state.status = `Sesión ramificada: ${forked.title}`
        puff(6, 0.9)
        break
      }
      case "sessions-toggle-subagents": {
        state.showSubagents = !state.showSubagents
        refresh()
        state.selected = clamp(state.selected, 0, Math.max(0, state.sessions.length - 1))
        state.status = state.showSubagents ? "Mostrando también las sesiones de subagentes" : "Ocultando las sesiones de subagentes"
        break
      }
      case "kanban-new":
        state.modal = {
          kind: "input",
          title: "Nueva tarjeta (título)",
          value: "",
          cursor: 0,
          submit: (value) => {
            if (!value.trim()) return
            app.kanban.createCard({ title: value, status: "backlog" })
            refresh()
            state.status = "Tarjeta creada en Backlog"
          },
        }
        break
      case "kanban-events":
        await activateListRow(state.selected)
        break
      case "kanban-move": {
        const card = state.cards[state.selected]
        if (!card) break
        const index = KANBAN_COLUMNS.indexOf(card.status)
        app.kanban.moveCard(card.id, KANBAN_COLUMNS[Math.min(KANBAN_COLUMNS.length - 1, index + 1)]!)
        refresh()
        puff(5, 0.9)
        break
      }
      case "kanban-ready": {
        const card = state.cards[state.selected]
        if (!card) break
        app.kanban.moveCard(card.id, "ready")
        refresh()
        puff(5, 0.9)
        break
      }
      case "kanban-tick": {
        if (!app.kanbanDispatcher()) app.startKanban()
        await app.kanbanDispatcher()?.tick()
        refresh()
        break
      }
      case "kanban-pause": {
        const dispatcher = app.kanbanDispatcher()
        if (!dispatcher) break
        if (dispatcher.status().paused) dispatcher.resume()
        else dispatcher.pause()
        state.status = dispatcher.status().paused ? "Dispatcher pausado" : "Dispatcher reanudado"
        break
      }
      case "kanban-toggle": {
        if (app.kanbanDispatcher()) {
          app.stopKanban()
          state.status = "Dispatcher detenido"
        } else {
          app.startKanban()
          state.status = "Dispatcher arrancado"
        }
        break
      }
      case "kanban-cancel": {
        const card = state.cards[state.selected]
        if (card) app.kanbanDispatcher()?.cancel(card.id)
        break
      }
      case "memory-new":
        state.modal = {
          kind: "input",
          title: "Nueva memoria (se guarda para siempre)",
          value: "",
          cursor: 0,
          submit: (value) => {
            if (value.trim()) app.memory.save({ kind: "memory", content: value })
            refresh()
            state.status = "Memoria guardada"
          },
        }
        break
      case "memory-detail":
        await activateListRow(state.selected)
        break
      case "memory-forget": {
        const entry = state.memory[state.selected]
        if (!entry) break
        state.modal = {
          kind: "confirm",
          title: `¿Olvidar «${entry.content.slice(0, 40)}»?`,
          submit: (ok) => {
            if (ok) {
              app.memory.forget({ id: entry.id })
              refresh()
              state.status = "Memoria olvidada"
            }
            state.selected = Math.min(state.selected, Math.max(0, state.memory.length - 1))
          },
        }
        break
      }
      case "skills-detail":
        await activateListRow(state.selected)
        break
      case "skills-approve": {
        const proposal = state.proposals[Math.max(0, state.selected - state.skills.length)]
        if (!proposal) {
          state.status = "No hay propuesta seleccionada"
          break
        }
        app.curator.approve(proposal.id)
        refresh()
        state.status = `Skill aprobada: ${proposal.name}`
        puff(6, 0.9)
        break
      }
      case "skills-reject": {
        const proposal = state.proposals[Math.max(0, state.selected - state.skills.length)]
        if (!proposal) {
          state.status = "No hay propuesta seleccionada"
          break
        }
        app.curator.reject(proposal.id)
        refresh()
        state.status = `Propuesta rechazada: ${proposal.name}`
        break
      }
      case "skills-discover":
        await discoverSkills({ directory: app.directory, store: app.skills, extraPaths: app.config.skills.paths })
        refresh()
        state.status = `Skills: ${state.skills.length} activas`
        break
      case "models-picker":
        openModelPicker()
        break
      case "models-activate":
        await activateListRow(state.selected)
        break
      case "mcp-add":
        addMcp()
        break
      case "mcp-primary": {
        const server = state.mcp[state.selected]
        if (server) await mcpPrimaryAction(server.name)
        break
      }
      case "mcp-login": {
        const server = state.mcp[state.selected]
        if (server) await startMcpLoginFlow(server.name)
        break
      }
      case "mcp-reconnect": {
        const server = state.mcp[state.selected]
        if (server) await reconnectMcp(server.name)
        break
      }
      case "mcp-toggle": {
        const server = state.mcp[state.selected]
        if (server) await toggleMcp(server.name)
        break
      }
      case "mcp-logout": {
        const server = state.mcp[state.selected]
        if (server) logoutMcp(server.name)
        break
      }
      case "mcp-remove": {
        const server = state.mcp[state.selected]
        if (server) removeMcp(server.name)
        break
      }
      case "permissions-cycle":
        cyclePermissionMode()
        break
      case "permissions-apply": {
        const mode = PERMISSION_MODES[state.selected]
        if (mode) setPermissionMode(mode.id)
        break
      }
      case "keys-edit": {
        const entry = state.keys[state.selected]
        if (entry) editApiKey(entry.providerID)
        break
      }
      case "keys-delete": {
        const entry = state.keys[state.selected]
        if (entry) deleteApiKeyFor(entry.providerID)
        break
      }
      case "keys-refresh":
        refresh()
        state.status = "Claves actualizadas"
        break
      default:
        break
    }
    requestDraw()
  }

  const handleListViewKey = async (key: Key): Promise<void> => {
    const count = listLength()
    const lastIndex = Math.max(0, count - 1)
    if (key.name === "up") {
      state.selected = Math.max(0, state.selected - 1)
      return
    }
    if (key.name === "down") {
      state.selected = Math.min(lastIndex, state.selected + 1)
      return
    }
    if (key.name === "page-up") {
      state.scroll = Math.max(0, state.scroll - 10)
      return
    }
    if (key.name === "page-down") {
      state.scroll += 10
      return
    }
    if (key.name === "enter") {
      await activateListRow(state.selected)
      puff(6, 0.9)
      return
    }
    if (key.name !== "char" || !key.char) return
    const ch = key.char
    switch (state.view) {
      case "sessions": {
        const session = state.sessions[state.selected]
        if (ch === "n") {
          newSession()
        } else if (ch === "d" && session) {
          state.modal = {
            kind: "confirm",
            title: `¿Eliminar la sesión «${session.title}»?`,
            submit: (ok) => {
              if (!ok) return
              deleteSessionById(session)
              state.selected = Math.max(0, state.selected - 1)
              state.status = "Sesión eliminada"
            },
          }
        } else if (ch === "f" && session) {
          const forked = app.store.fork(session.id)
          refresh()
          openSession(forked)
          state.status = `Sesión ramificada: ${forked.title}`
          puff(6, 0.9)
        } else if (ch === "s") {
          state.showSubagents = !state.showSubagents
          refresh()
          state.selected = clamp(state.selected, 0, Math.max(0, state.sessions.length - 1))
          state.status = state.showSubagents ? "Mostrando también las sesiones de subagentes" : "Ocultando las sesiones de subagentes"
        }
        break
      }
      case "kanban": {
        const dispatcher = app.kanbanDispatcher()
        const card = state.cards[state.selected]
        if (ch === "n") {
          state.modal = {
            kind: "input",
            title: "Nueva tarjeta (título)",
            value: "",
            cursor: 0,
            submit: (value) => {
              if (!value.trim()) return
              app.kanban.createCard({ title: value, status: "backlog" })
              refresh()
              state.status = "Tarjeta creada en Backlog"
            },
          }
        } else if (ch === "m" && card) {
          const index = KANBAN_COLUMNS.indexOf(card.status)
          app.kanban.moveCard(card.id, KANBAN_COLUMNS[Math.min(KANBAN_COLUMNS.length - 1, index + 1)]!)
          refresh()
          puff(5, 0.9)
        } else if (ch === "r" && card) {
          app.kanban.moveCard(card.id, "ready")
          refresh()
          puff(5, 0.9)
        } else if (ch === "t") {
          if (!dispatcher) app.startKanban()
          await app.kanbanDispatcher()?.tick()
          refresh()
        } else if (ch === "p" && dispatcher) {
          if (dispatcher.status().paused) dispatcher.resume()
          else dispatcher.pause()
          state.status = dispatcher.status().paused ? "Dispatcher pausado" : "Dispatcher reanudado"
        } else if (ch === "s") {
          if (dispatcher) {
            app.stopKanban()
            state.status = "Dispatcher detenido"
          } else {
            app.startKanban()
            state.status = "Dispatcher arrancado"
          }
        } else if (ch === "x" && card) {
          app.kanbanDispatcher()?.cancel(card.id)
        } else if (ch === "e" && card) {
          await activateListRow(state.selected)
        }
        break
      }
      case "memory": {
        const entry = state.memory[state.selected]
        if (ch === "n") {
          state.modal = {
            kind: "input",
            title: "Nueva memoria (se guarda para siempre)",
            value: "",
            cursor: 0,
            submit: (value) => {
              if (value.trim()) app.memory.save({ kind: "memory", content: value })
              refresh()
              state.status = "Memoria guardada"
            },
          }
        } else if (ch === "d" && entry) {
          state.modal = {
            kind: "confirm",
            title: `¿Olvidar «${entry.content.slice(0, 40)}»?`,
            submit: (ok) => {
              if (ok) {
                app.memory.forget({ id: entry.id })
                refresh()
                state.status = "Memoria olvidada"
              }
              state.selected = Math.min(state.selected, Math.max(0, state.memory.length - 1))
            },
          }
        }
        break
      }
      case "skills": {
        const proposal = state.proposals[Math.max(0, state.selected - state.skills.length)]
        if (ch === "a" && proposal) {
          app.curator.approve(proposal.id)
          refresh()
          state.status = `Skill aprobada: ${proposal.name}`
          puff(6, 0.9)
        } else if (ch === "x" && proposal) {
          app.curator.reject(proposal.id)
          refresh()
          state.status = `Propuesta rechazada: ${proposal.name}`
        } else if (ch === "d") {
          await discoverSkills({ directory: app.directory, store: app.skills, extraPaths: app.config.skills.paths })
          refresh()
          state.status = `Skills: ${state.skills.length} activas`
        }
        break
      }
      case "models": {
        if (ch === "m") openModelPicker()
        break
      }
      case "mcp": {
        const server = state.mcp[state.selected]
        if (!server) {
          if (ch === "a") addMcp()
          break
        }
        if (ch === "l") mcpAction(server.name, "login")
        else if (ch === "r") mcpAction(server.name, "reconnect")
        else if (ch === "o") mcpAction(server.name, "logout")
        else if (ch === "t") mcpAction(server.name, "toggle")
        else if (ch === "a") mcpAction(server.name, "add")
        else if (ch === "x") mcpAction(server.name, "remove")
        else if (ch === "e") await mcpPrimaryAction(server.name)
        break
      }
      case "permissions": {
        break
      }
      case "keys": {
        const entry = state.keys[state.selected]
        if (ch === "d" && entry) deleteApiKeyFor(entry.providerID)
        else if (ch === "r") refresh()
        break
      }
      default:
        break
    }
  }

  const handleMouse = (mouse: MouseEvent): void => {
    if (mouse.wheel) {
      const dir = mouse.wheel === "up" ? -1 : mouse.wheel === "down" ? 1 : 0
      if (!dir) return
      if (state.modal) {
        if (state.modal.kind === "detail") {
          state.modal.scroll = clamp(state.modal.scroll + dir * 3, 0, Math.max(0, state.modal.lines.length - 1))
        }
        requestDraw()
        return
      }
      if (state.palette) {
        movePalette(dir)
        requestDraw()
        return
      }
      if (state.modelPicker) {
        moveModelPicker(dir)
        requestDraw()
        return
      }
      if (state.sessionSwitcher) {
        moveSessionSwitcher(dir)
        requestDraw()
        return
      }
      if (state.picker) {
        state.picker.selected = clamp(state.picker.selected + dir, 0, Math.max(0, state.picker.items.length - 1))
        requestDraw()
        return
      }
      if (state.mention) {
        moveMention(dir)
        requestDraw()
        return
      }
      if (state.view === "chat") {
        state.scroll = Math.max(0, state.scroll - dir * 3)
      } else {
        state.selected = clamp(state.selected + dir, 0, Math.max(0, listLength() - 1))
      }
      // Coalesced: a wheel flick produces dozens of events; rendering per event
      // saturated the loop (~3 fps) and the queued events kept scrolling long
      // after the user stopped. requestDraw renders once per ~33 ms window.
      requestDraw()
      return
    }
    if (mouse.action !== "press" || mouse.button !== 0) return
    for (let index = hits.length - 1; index >= 0; index--) {
      const hit = hits[index]!
      if (mouse.x >= hit.x && mouse.x < hit.x + hit.w && mouse.y >= hit.y && mouse.y < hit.y + hit.h) {
        hit.onClick?.()
        puff(6, 0.9)
        requestDraw()
        return
      }
    }
  }

  const handleKey = async (key: Key): Promise<void> => {
    if (key.name === "mouse") {
      if (key.mouse) handleMouse(key.mouse)
      return
    }
    if (key.name === "ctrl-c") {
      // Sale (o cancela el turno) desde cualquier estado, incluso con diálogos abiertos.
      if (state.busy) abortCurrent()
      else state.exitRequested = true
      return
    }
    if (state.modal) {
      handleModalKey(key)
      return
    }
    if (state.picker) {
      handlePickerKey(key)
      return
    }
    if (state.modelPicker) {
      handleModelPickerKey(key)
      return
    }
    if (state.sessionSwitcher) {
      handleSessionSwitcherKey(key)
      return
    }
    if (state.palette) {
      handlePaletteKey(key)
      return
    }
    if (state.mention && (key.name === "tab" || key.name === "shift-tab")) {
      submitMention()
      return
    }
    if (key.name === "ctrl-t") {
      toggleTheme()
      return
    }
    if (key.name === "ctrl-p") {
      openPalette("ctrl-p")
      puff(5, 0.9)
      return
    }
    if (key.name === "ctrl-k") {
      openModelPicker()
      puff(5, 0.9)
      return
    }
    if (key.name === "ctrl-e") {
      openSessionSwitcher()
      puff(5, 0.9)
      return
    }
    if (key.name === "ctrl-n") {
      newSession()
      return
    }
    if (key.name === "ctrl-r") {
      cyclePermissionMode()
      return
    }
    if (key.name === "ctrl-b") {
      state.showSidebar = !state.showSidebar
      state.status = state.showSidebar ? "Panel lateral visible" : "Panel lateral oculto"
      puff(4, 0.8)
      return
    }
    if (key.name === "ctrl-o") {
      toggleAllCards()
      return
    }
    if (key.name === "tab" || key.name === "shift-tab") {
      const index = VIEWS.findIndex((entry) => entry.id === state.view)
      const next = (index + (key.name === "tab" ? 1 : -1) + VIEWS.length) % VIEWS.length
      switchView(VIEWS[next]!.id)
      burstAt(4 + next * 9, screen.height - 2, 8, 0.85)
      return
    }
    if (state.view !== "chat") {
      if (key.name === "escape") {
        switchView("chat")
        puff(5, 0.9)
        return
      }
      if (key.name === "char" && /^[0-9]$/.test(key.char ?? "")) {
        const entry = VIEWS.find((item) => item.key === key.char)
        if (entry) {
          switchView(entry.id)
          burstAt(4 + VIEWS.indexOf(entry) * 9, screen.height - 2, 8, 0.85)
          return
        }
      }
      await handleListViewKey(key)
      return
    }
    await handleChatKey(key)
  }

  // ── Timers & main loop ─────────────────────────────────────────────────

  const spinner = setInterval(() => {
    if (state.exitRequested) {
      stopMain?.()
      return
    }
    if (state.busy) spinnerFrame = (spinnerFrame + 1) % SPINNER.length
    if (animate || state.busy) requestDraw()
  }, 90)

  const parser = new KeyParser()
  let escapeTimer: ReturnType<typeof setTimeout> | undefined
  await new Promise<void>((resolve) => {
    let finished = false
    const finish = () => {
      if (finished) return
      finished = true
      stopMain = undefined
      process.stdin.off("data", onData)
      process.stdin.off("end", finish)
      resolve()
    }
    stopMain = finish
    const dispatch = (keys: Key[]) => {
      for (const key of keys) {
        void handleKey(key)
        if (state.exitRequested) {
          finish()
          return true
        }
      }
      return false
    }
    /** A lone ESC arrives as a single byte; wait 25 ms for a CSI continuation, then treat it as Escape. */
    const scheduleEscapeFlush = () => {
      if (escapeTimer) clearTimeout(escapeTimer)
      escapeTimer = setTimeout(() => {
        escapeTimer = undefined
        if (parser.pendingEscape && !finished) {
          dispatch(parser.flush())
          if (!finished) draw()
        }
      }, 25)
    }
    const onData = (data: Buffer) => {
      if (escapeTimer) {
        clearTimeout(escapeTimer)
        escapeTimer = undefined
      }
      const keys = parser.feed(data)
      if (dispatch(keys)) return
      if (parser.pendingEscape) {
        // Espera 25 ms a ver si el ESC forma parte de una secuencia CSI: evita
        // dibujar un frame intermedio con el diálogo aún abierto.
        scheduleEscapeFlush()
        return
      }
      requestDraw()
    }
    process.stdin.on("data", onData)
    process.stdin.on("end", finish)
    process.stdout.on("resize", () => draw())
    debug("primer draw")
    draw()
    debug("primer draw hecho")
  })

  clearInterval(spinner)
  unsubscribe()
  if (pendingDraw) clearTimeout(pendingDraw)
  if (escapeTimer) clearTimeout(escapeTimer)
  screen.exit()
  await app.close()
}

export { computeStats, formatTokens, permissionModeLabel }
