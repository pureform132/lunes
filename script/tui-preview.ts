#!/usr/bin/env bun
/**
 * Renders deterministic TUI frames (real Canvas + renderFrame) to HTML and
 * ANSI so the look can be reviewed visually: home, chat, expanded tool cards,
 * palette, models, sessions, @ mentions, permissions, keys, MCP, kanban, help.
 */
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  DEFAULT_CONFIG,
  PERMISSION_MODES,
  ScriptedProvider,
  deepMerge,
  id,
  openDatabase,
  type LunesConfig,
  type Part,
} from "../packages/core/src"
import { LunesApp } from "../packages/app/src"
import { Canvas } from "../packages/tui/src/canvas"
import { palette, setThemeMode } from "../packages/tui/src/theme"
import { PetalField } from "../packages/tui/src/garden"
import { renderFrame } from "../packages/tui/src/render"
import type { State } from "../packages/tui/src/state"

const root = join(import.meta.dir, "..")
const dir = mkdtempSync(join(tmpdir(), "lunes-preview-"))
process.env.LUNES_HOME = join(dir, "home")
process.env.LUNES_DATABASE = join(dir, "preview.db")

const config: LunesConfig = deepMerge(DEFAULT_CONFIG, {
  provider: "mock",
  model: "mock-1",
  providers: { mock: { id: "mock", name: "Mock", kind: "mock", enabled: true } },
  permissions: { read: "allow", write: "allow" },
  skills: { autoCreate: false, approval: "manual", paths: [], minOccurrences: 2, curatorIntervalHours: 6 },
  kanban: { enabled: false, intervalMs: 70_000, concurrency: 1, maxAttempts: 3, dispatcherAgent: "build" },
  agent: { maxSteps: 4, temperature: 0, compactionThreshold: 0.99, retries: 0 },
})
const scripted = new ScriptedProvider("mock", [[{ type: "text", text: "ok" }, { type: "finish", reason: "stop" }]])
const provider = {
  id: "subq",
  name: "SubQ",
  kind: "mock" as const,
  models: () => scripted.models(),
  stream: (request: Parameters<typeof scripted.stream>[0]) => scripted.stream(request),
}
const subqModel = {
  id: "subq-savant-1.5",
  providerID: "subq",
  name: "SubQ Savant 1.5",
  contextWindow: 4194304,
  outputLimit: 65536,
  supportsTools: true,
  supportsReasoning: true,
  inputPrice: 0,
  outputPrice: 0,
}
const db = openDatabase({ path: ":memory:" })
const app = await LunesApp.create({ directory: dir, config, database: db, provider, model: subqModel, startMcp: false, startKanban: false })

const W = 120
const H = 34
const petals = new PetalField(23)

function baseState(): State {
  return {
    view: "chat",
    input: "",
    inputCursor: 0,
    busy: false,
    streamText: "",
    streamReasoning: "",
    toolLines: [],
    status: "Listo",
    sessions: app.store.list(),
    messages: [],
    selected: 0,
    scroll: 0,
    cards: app.kanban.listCards(),
    memory: app.memory.list(),
    skills: app.skills.list(),
    proposals: app.curator.listProposals(),
    models: app.listAllModels(),
    pending: [],
    mcp: [
      { name: "grafito", status: "connected", tools: ["a", "b"], resources: [], prompts: [] },
      { name: "rea", status: "connected", tools: ["a"], resources: [], prompts: [] },
      { name: "elevenlabs", status: "needs-auth", tools: [], resources: [], prompts: [] },
      { name: "composio", status: "needs-auth", tools: [], resources: [], prompts: [] },
      { name: "meganote", status: "disabled", tools: [], resources: [], prompts: [] },
      { name: "netlify", status: "needs-auth", tools: [], resources: [], prompts: [] },
      { name: "tripo", status: "needs-auth", tools: [], resources: [], prompts: [] },
    ],
    keys: [
      { providerID: "subq", providerName: "SubQ", envVar: "SUBQ1_API_KEY", configured: true, source: "env" },
      { providerID: "nvidia", providerName: "NVIDIA", envVar: "NVIDIA_API_KEY", configured: true, source: "env" },
      { providerID: "google", providerName: "Google", envVar: "GEMINI_API_KEY", configured: false, source: "none" },
    ],
    permissionMode: "intermediate",
    effort: app.getEffort(),
    agentMode: "build",
    openTabs: app.store.list().slice(0, 6).map((entry) => entry.id),
    busySessions: [],
    expandedCards: new Set<string>(),
    showSidebar: true,
    exitRequested: false,
    startedAt: Date.now(),
    lastRun: { ms: 12_000, output: 420 },
    inputHistory: [],
    historyIndex: -1,
    lastEvents: [],
  }
}

function renderFrameString(state: State, time: number): string {
  const pal = palette()
  const canvas = new Canvas(W, H, pal.sky)
  renderFrame(canvas, state, app, {
    time,
    spinner: "⠋",
    animate: false,
    petals,
    paletteItems: [
      { id: "a", label: "Ir a Chat", hint: "vista", section: "Vistas", run: () => {} },
      { id: "a2", label: "Ir a Sesiones", hint: "vista", section: "Vistas", run: () => {} },
      { id: "b", label: "Nueva conversación", hint: "ctrl+n", section: "Acciones", run: () => {} },
      { id: "c", label: "Cambiar modelo…", hint: "ctrl+k · NVIDIA · SubQ · Google", section: "Acciones", run: () => {} },
      { id: "d", label: "Skill · demo-skill", hint: "Skill de demostración para revisar código", section: "Skills", run: () => {} },
    ],
  })
  return canvas.toAnsi()
}

function ansiToHtml(text: string): string {
  const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  let html = ""
  let open = false
  const re = /\x1b\[([0-9;]*)m|\x1b\[H|\x1b\[[0-9;?]*[A-Za-z]|\x1b\]8;;[^\x07]*\x07|\r/g
  let fg = ""
  let bg = ""
  let bold = false
  let dim = false
  let index = 0
  const flushText = (raw: string) => {
    if (!raw) return
    if (open) {
      html += "</span>"
      open = false
    }
    const style = [`color:${fg || "#e5e5e5"}`, bg ? `background:${bg}` : "", bold ? "font-weight:700" : "", dim ? "opacity:.62" : ""].filter(Boolean).join(";")
    html += `<span style="${style}">${escape(raw)}</span>`
    open = true
  }
  for (const match of text.matchAll(re)) {
    const at = match.index ?? 0
    if (at > index) flushText(text.slice(index, at))
    index = at + match[0].length
    if (match[0].startsWith("\x1b[") && match[0].endsWith("m")) {
      const params = match[1] ? match[1].split(";").map(Number) : [0]
      if (params[0] === 0 || match[1] === "") {
        fg = ""
        bg = ""
        bold = false
        dim = false
      }
      for (let i = 0; i < params.length; i++) {
        const p = params[i]!
        if (p === 0) {
          fg = ""
          bg = ""
          bold = false
          dim = false
        } else if (p === 1) bold = true
        else if (p === 2) dim = true
        else if (p === 38 && params[i + 1] === 2) {
          fg = `rgb(${params[i + 2]},${params[i + 3]},${params[i + 4]})`
          i += 4
        } else if (p === 48 && params[i + 1] === 2) {
          bg = `rgb(${params[i + 2]},${params[i + 3]},${params[i + 4]})`
          i += 4
        }
      }
    }
  }
  if (index < text.length) flushText(text.slice(index))
  if (open) html += "</span>"
  return html
}

// ── Seed content ─────────────────────────────────────────────────────────
const session = app.createSession({ title: "Refactor del pipeline de eventos" })
const second = app.createSession({ title: "Revisión de permisos y MCP" })
const part = (p: Omit<Part, "id">): Part => ({ ...p, id: id("prt") }) as Part
app.store.addMessage(session.id, "user", [
  part({ type: "text", text: "Refactoriza la suscripción SSE para que la reconexión sea incremental. No quiero que cada caída recargue la vista completa." }),
])
const assistant = app.store.addMessage(session.id, "assistant", [])
app.store.appendPart(
  assistant.id,
  part({
    type: "reasoning",
    text: "La causa está en connectEvents: cierra la conexión anterior y avisa a todos los suscriptores. Conviene un backoff exponencial, conservar el último event id y no recargar la vista completa.",
  }),
)
app.store.appendPart(assistant.id, part({ type: "tool_call", callID: "call_1", name: "read", arguments: { path: "apps/desktop/src/lib/sse.ts" } }))
app.store.appendPart(assistant.id, part({ type: "tool_result", callID: "call_1", name: "read", output: "142 líneas leídas · connectEvents usa un AbortController global" }))
app.store.appendPart(assistant.id, part({ type: "tool_call", callID: "call_2", name: "edit", arguments: { path: "apps/desktop/src/lib/sse.ts" } }))
app.store.appendPart(assistant.id, part({ type: "tool_result", callID: "call_2", name: "edit", output: "Editado sse.ts (backoff exponencial 0.7s → 15s con jitter)" }))
app.store.appendPart(assistant.id, part({ type: "tool_call", callID: "call_3", name: "bash", arguments: { command: "bun run typecheck" } }))
app.store.appendPart(assistant.id, part({ type: "tool_result", callID: "call_3", name: "bash", output: "typecheck: todos los paquetes OK" }))
app.store.appendPart(
  assistant.id,
  part({
    type: "text",
    text: "Listo. La reconexión ahora usa backoff exponencial y conserva los listeners, así la vista no se recarga. Revisa `apps/desktop/src/lib/sse.ts` y la guía en https://developer.mozilla.org/es/docs/Web/API/Server-sent_events\n\n```ts\nconst delay = Math.min(15_000, base * 2 ** attempt)\n// conserva el último event id\n```",
  }),
)
app.store.addUsage(session.id, { input: 111_076, output: 2_400, cacheRead: 104_000 }, 0.0102)
app.store.updateMessage(assistant.id, { tokens: { input: 11_400, output: 420, cacheRead: 9_800 }, cost: 0.0012 })
app.store.addMessage(second.id, "user", [part({ type: "text", text: "¿Qué servidores MCP tengo conectados?" })])

const sessionMessages = app.store.messages(session.id)
const expandedState = baseState()
expandedState.sessions = app.store.list()
expandedState.sessionID = session.id
expandedState.messages = sessionMessages
const firstAssistant = sessionMessages.find((message) => message.role === "assistant")!
const firstTool = firstAssistant.parts.find((p) => p.type === "tool_call")!
expandedState.expandedCards = new Set([`tools:${firstAssistant.id}:${firstTool.id}`, `reason:${firstAssistant.id}:${firstAssistant.parts[0]!.id}`])

app.skills.upsert({ name: "demo-skill", description: "Skill de demostración para revisar código", content: "# Demo", scope: "auto" })
app.skills.upsert({ name: "revisar-errores-tipos", description: "Revisa y corrige errores de tipado con tests", content: "# Revisar", scope: "auto" })
app.skills.upsert({ name: "write-swift", description: "Escribe Swift moderno con Swift Testing", content: "# Swift", scope: "global" })
app.memory.save({ kind: "soul", content: "Soy L.U.N.E.S., directa, precisa y serena.", section: "identidad" })
app.memory.save({ kind: "memory", content: "El usuario prefiere respuestas en español y Bun en vez de Node.", section: "preferencias", importance: 0.9 })
app.memory.save({ kind: "memory", content: "El proyecto se llama L.U.N.E.S. y vive en ~/lunes.", section: "proyectos", importance: 0.8 })
app.kanban.createCard({ title: "Integrar memoria persistente", status: "done", priority: 3, labels: ["memoria"] })
app.kanban.createCard({ title: "Panel de skills y comandos", status: "review", priority: 5, labels: ["ui", "skills"] })
app.kanban.createCard({ title: "Dispatcher de 70 s", status: "in_progress", priority: 8, labels: ["kanban"], checklist: ["diseñar", "probar"] })
app.kanban.createCard({ title: "Conectar MCP de adia", status: "ready", priority: 6, labels: ["mcp"] })
app.kanban.createCard({ title: "Pedir credenciales OAuth a servicios remotos", status: "blocked", priority: 2, labels: ["auth"] })
app.kanban.createCard({ title: "Tema sakura para la TUI", status: "backlog", priority: 1, labels: ["tui"] })

// ── Frames ────────────────────────────────────────────────────────────────
setThemeMode("dark")
const homeState = baseState()
homeState.sessions = [session, second]
const chatState = baseState()
chatState.sessions = [session, second]
chatState.sessionID = session.id
chatState.messages = sessionMessages
chatState.liveUsage = { input: 11_400, output: 420, cacheRead: 9_800 }
const paletteState = baseState()
paletteState.sessions = [session, second]
paletteState.palette = { query: "sk", selected: 0, source: "ctrl-p" }
const pickerItems = app.listAllModels()
const pickerState = baseState()
pickerState.sessions = [session, second]
pickerState.modelPicker = { query: "", selected: Math.max(0, pickerItems.findIndex((item) => item.active)), items: pickerItems }
const switcherState = baseState()
switcherState.sessions = [session, second]
switcherState.sessionID = session.id
switcherState.sessionSwitcher = { query: "", selected: 1 }
const mentionState = baseState()
mentionState.sessions = [session, second]
mentionState.input = "Usa @w"
mentionState.inputCursor = mentionState.input.length
mentionState.mention = { start: 5, query: "w", selected: 0 }
const modelsState = baseState()
modelsState.sessions = [session, second]
modelsState.view = "models"
const kanbanState = baseState()
kanbanState.sessions = [session, second]
kanbanState.view = "kanban"
kanbanState.cards = app.kanban.listCards()
const skillsState = baseState()
skillsState.sessions = [session, second]
skillsState.view = "skills"
const memoryState = baseState()
memoryState.sessions = [session, second]
memoryState.view = "memory"
const permissionsState = baseState()
permissionsState.sessions = [session, second]
permissionsState.view = "permissions"
const keysState = baseState()
keysState.sessions = [session, second]
keysState.view = "keys"
const mcpState = baseState()
mcpState.sessions = [session, second]
mcpState.view = "mcp"
const helpState = baseState()
helpState.sessions = [session, second]
helpState.view = "help"
const effortState = baseState()
effortState.sessions = [session, second]
effortState.openTabs = [session.id, second.id]
effortState.picker = {
  kind: "effort",
  selected: 3,
  items: [
    { id: "default", label: "Por defecto (sin parámetro)", hint: "el proveedor decide", active: true },
    { id: "minimal", label: "Mínimo", hint: "Razonamiento mínimo: respuestas rápidas para tareas simples." },
    { id: "low", label: "Bajo", hint: "Poco razonamiento: rápido, con algo de análisis." },
    { id: "medium", label: "Medio", hint: "Equilibrio entre velocidad y profundidad." },
    { id: "high", label: "Alto", hint: "Razonamiento profundo para tareas complejas." },
    { id: "max", label: "Máximo", hint: "El máximo esfuerzo de razonamiento que admita el modelo." },
  ],
}

const frames = [
  { name: "home-dark", frame: renderFrameString(homeState, 1000) },
  { name: "chat-dark", frame: renderFrameString(chatState, 1000) },
  { name: "chat-expanded-dark", frame: renderFrameString(expandedState, 1000) },
  { name: "palette-dark", frame: renderFrameString(paletteState, 1000) },
  { name: "picker-dark", frame: renderFrameString(pickerState, 1000) },
  { name: "switcher-dark", frame: renderFrameString(switcherState, 1000) },
  { name: "effort-dark", frame: renderFrameString(effortState, 1000) },
  { name: "mention-dark", frame: renderFrameString(mentionState, 1000) },
  { name: "models-dark", frame: renderFrameString(modelsState, 1000) },
  { name: "kanban-dark", frame: renderFrameString(kanbanState, 1000) },
  { name: "skills-dark", frame: renderFrameString(skillsState, 1000) },
  { name: "memory-dark", frame: renderFrameString(memoryState, 1000) },
  { name: "permissions-dark", frame: renderFrameString(permissionsState, 1000) },
  { name: "keys-dark", frame: renderFrameString(keysState, 1000) },
  { name: "mcp-dark", frame: renderFrameString(mcpState, 1000) },
  { name: "help-dark", frame: renderFrameString(helpState, 1000) },
]
setThemeMode("light")
frames.push({ name: "home-light", frame: renderFrameString(homeState, 1000) })
frames.push({ name: "chat-light", frame: renderFrameString(chatState, 1000) })
setThemeMode("dark")

const preFor = (entry: { frame: string; name: string }): string => {
  const htmlFrame = ansiToHtml(entry.frame)
  const firstBg = /background:(rgb\([^)]+\))/.exec(htmlFrame)?.[1] ?? "#120d14"
  return `<div class="frame"><div class="label">${entry.name}</div><pre style="background:${firstBg}">${htmlFrame}</pre></div>`
}
const html = `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;background:#050505;font-family:Consolas,"Cascadia Mono",monospace;padding:16px}
.frame{margin:0 0 18px 0;border-radius:10px;overflow:hidden;border:1px solid #222;width:max-content}
.label{color:#888;font-size:12px;padding:4px 8px;background:#111;font-family:Segoe UI,sans-serif}
pre{margin:0;padding:10px 12px;font-size:13px;line-height:1.18;white-space:pre;font-family:Consolas,"Cascadia Mono",monospace}
</style></head><body>
${frames.map(preFor).join("\n")}
</body></html>`
await Bun.write(join(root, "docs", "evidence", "tui-preview.html"), html)
const hero = frames.filter((entry) => ["home-dark", "chat-dark", "chat-expanded-dark"].includes(entry.name))
const heroHtml = html.replace(/<body>[\s\S]*<\/body>/, `<body>${hero.map(preFor).join("\n")}</body>`)
await Bun.write(join(root, "docs", "evidence", "tui-preview-hero.html"), heroHtml)
const heroLight = frames.filter((entry) => entry.name.endsWith("-light"))
const heroLightHtml = html.replace(/<body>[\s\S]*<\/body>/, `<body>${heroLight.map(preFor).join("\n")}</body>`)
await Bun.write(join(root, "docs", "evidence", "tui-preview-light.html"), heroLightHtml)
for (const entry of frames) {
  await Bun.write(join(root, "docs", "evidence", `tui-${entry.name}.ansi.txt`), entry.frame)
  const single = html.replace(/<body>[\s\S]*<\/body>/, `<body>${preFor(entry)}</body>`)
  await Bun.write(join(root, "docs", "evidence", `frame-${entry.name}.html`), single)
}
console.log(`frames: ${frames.map((entry) => entry.name).join(", ")}`)
db.close?.()
await app.close()
rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
