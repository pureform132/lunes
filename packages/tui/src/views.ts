/** View rendering: chat transcript, home, and the list views (all borderless). */
import type { Part, Session, ToolCallPart, ToolResultPart } from "@lunes/core"
import { KANBAN_COLUMNS, PERMISSION_MODES } from "@lunes/core"
import type { LunesApp } from "@lunes/app"
import type { Canvas } from "./canvas"
import type { Palette } from "./theme"
import type { State, Stats, SwarmAgentView, SwarmView } from "./state"
import type { FrameActions } from "./actions"
import { drawMoon } from "./garden"
import {
  drawHome,
  drawLines,
  drawSidebar as drawSidebarAt,
  formatTokens,
  mcpColor,
  mcpGlyph,
  permissionModeLabel,
  timeAgo,
  type HitRegion,
  type Line,
} from "./components"
import { clipText, markdownLines, previewOutput, summarizeTools, toolCallSummary, type Span, type SpanStyle } from "./richtext"

const TOOL_GLYPHS: Record<string, string> = {
  read: "→",
  write: "#",
  edit: "✎",
  patch: "✎",
  bash: "$",
  shell: "$",
  grep: "⌕",
  glob: "✱",
  list: "≡",
  webfetch: "%",
  websearch: "⌕",
  task: "⌘",
  execute: "❯",
  question: "?",
  skill_load: "❀",
  tool_search: "⌕",
}

/** Tool glyphs mirroring the reference TUI (`→ Read`, `# Wrote`, `$ shell`). */
export function toolGlyph(name: string): string {
  if (TOOL_GLYPHS[name]) return TOOL_GLYPHS[name]!
  if (name.startsWith("mcp_")) return "❀"
  if (name.startsWith("memory")) return "❀"
  if (name.startsWith("kanban")) return "▦"
  if (name.startsWith("adia")) return "◈"
  if (name.startsWith("vcs_")) return "⑂"
  if (name.startsWith("todo_")) return "☑"
  return "⚙"
}

export function computeStats(state: State, app: LunesApp): Stats {
  const session = state.sessionID ? app.store.get(state.sessionID) : undefined
  let contextTokens = 0
  let cacheRead = 0
  if (state.liveUsage) {
    contextTokens = state.liveUsage.input
    cacheRead = state.liveUsage.cacheRead ?? 0
  } else {
    for (let index = state.messages.length - 1; index >= 0; index--) {
      const message = state.messages[index]!
      if (message.role === "assistant" && message.tokens && message.tokens.input > 0) {
        contextTokens = message.tokens.input
        cacheRead = message.tokens.cacheRead ?? 0
        break
      }
    }
  }
  const contextWindow = Math.max(1, app.model.contextWindow)
  const cumulativeTokens = session ? session.tokens.input + session.tokens.output : 0
  return {
    session,
    contextTokens,
    cacheRead,
    cachePct: contextTokens > 0 ? Math.min(100, (cacheRead / contextTokens) * 100) : 0,
    cumulativeTokens,
    cost: session?.cost ?? 0,
    pct: Math.min(100, (contextTokens / contextWindow) * 100),
    contextWindow,
    mode: session?.agent ?? state.agentMode ?? "build",
  }
}

// ── Chat transcript ───────────────────────────────────────────────────────

/** Glyph + colour for one subagent status. */
function swarmStatusGlyph(status: SwarmAgentView["status"]): string {
  switch (status) {
    case "done":
      return "✓"
    case "error":
      return "✗"
    case "running":
      return "◐"
    default:
      return "○"
  }
}

/**
 * Dedicated, one-block-per-agent rendering of a live /swarm turn:
 *   ⚡ Enjambre · 2/6 terminados · 2 trabajando · 2 en cola · máx. 5 a la vez
 *   ✓ 1/6 · Diseño visual y overlays
 *       Diseñador visual/UI · general · 3 pasos · 157s
 *       └ informe breve…
 *   ◐ 2/6 · Motor 3D con Three.js
 *       Ingeniero de gráficos 3D · general · trabajando 42s
 *   ○ 3/6 · Lógica del juego Snake · Programador de lógica · general · en cola
 */
export function renderSwarmLines(swarm: SwarmView, pal: Palette, width: number): Line[] {
  const lines: Line[] = []
  const done = swarm.agents.filter((agent) => agent.status === "done").length
  const failed = swarm.agents.filter((agent) => agent.status === "error").length
  const working = swarm.agents.filter((agent) => agent.status === "running").length
  const pending = swarm.agents.filter((agent) => agent.status === "pending").length
  const header = [
    `⚡ Enjambre · ${done}/${swarm.total} terminados`,
    failed ? `${failed} con error` : "",
    working ? `${working} trabajando` : "",
    pending ? `${pending} en cola` : "",
    `máx. ${swarm.concurrency} a la vez`,
  ]
    .filter(Boolean)
    .join(" · ")
  lines.push({ text: clipText(header, width), fg: pal.sakura, bg: pal.card, bold: true, marker: " ", markerBg: pal.card })
  if (swarm.strategy) {
    lines.push({ text: `  Estrategia: ${clipText(swarm.strategy, Math.max(10, width - 14))}`, fg: pal.cardDim, bg: pal.card, marker: " ", markerBg: pal.card })
  }
  for (const agent of swarm.agents) {
    const glyph = swarmStatusGlyph(agent.status)
    const color =
      agent.status === "done" ? pal.moss : agent.status === "error" ? pal.danger : agent.status === "running" ? pal.gold : pal.cardDim
    const title = `${glyph} ${agent.index}/${agent.total} · ${agent.title}`
    lines.push({
      text: clipText(title, width),
      fg: color,
      bg: pal.card,
      bold: agent.status === "running",
      marker: " ",
      markerBg: pal.card,
    })
    if (agent.status === "pending") {
      const meta = [agent.role, agent.agent, "en cola"].filter(Boolean).join(" · ")
      lines.push({ text: `    ${clipText(meta, Math.max(8, width - 4))}`, fg: pal.cardDim, bg: pal.card, marker: " ", markerBg: pal.card })
      continue
    }
    const elapsed = agent.ms !== undefined ? `${Math.max(0, Math.round(agent.ms / 1000))}s` : agent.startedAt ? `trabajando ${Math.max(0, Math.round((Date.now() - agent.startedAt) / 1000))}s` : ""
    const meta = [agent.role, agent.agent, agent.steps !== undefined && agent.status !== "running" ? `${agent.steps} pasos` : "", elapsed].filter(Boolean).join(" · ")
    lines.push({ text: `    ${clipText(meta, Math.max(8, width - 4))}`, fg: pal.cardDim, bg: pal.card, marker: " ", markerBg: pal.card })
    const note = agent.status === "error" ? agent.error ?? agent.preview : agent.preview
    if (agent.status !== "running" && note && note.trim()) {
      lines.push({
        text: `    └ ${clipText(note.replace(/\s+/g, " ").trim(), Math.max(8, width - 6))}`,
        fg: agent.status === "error" ? pal.danger : pal.cardText,
        bg: pal.card,
        marker: " ",
        markerBg: pal.card,
      })
    }
  }
  return lines
}

export function buildChatLines(state: State, pal: Palette, width: number, actions: FrameActions = {}): Line[] {
  const lines: Line[] = []
  const contentW = Math.max(12, width - 2)
  const toggleCard = (key: string): void => {
    if (actions.toggleCard) actions.toggleCard(key)
    else if (state.expandedCards.has(key)) state.expandedCards.delete(key)
    else state.expandedCards.add(key)
  }
  const pushMarkdown = (text: string, marker: string, options: { bg?: string; base?: SpanStyle; markerFg?: string } = {}): void => {
    const md = markdownLines(text, contentW, pal, { base: options.base })
    md.forEach((line, index) => {
      lines.push({
        ...line,
        marker: index === 0 ? marker : " ",
        markerFg: options.markerFg ?? pal.sakura,
        bg: options.bg ?? line.bg,
      })
    })
  }

  // Textos ya mostrados en este turno: el modelo a veces repite el mismo párrafo
  // en cada paso; mostrarlo una sola vez mantiene el transcript limpio.
  const seenTurnTexts = new Set<string>()
  for (const message of state.messages) {
    if (message.role === "user") {
      seenTurnTexts.clear()
      if (lines.length > 0) lines.push({ text: "" })
      const text = message.parts
        .filter((part) => part.type === "text")
        .map((part) => (part as { text: string }).text)
        .join("\n")
      const files = message.parts.filter((part) => part.type === "file") as Array<{ path: string; mime?: string }>
      pushMarkdown(text || "(vacío)", "❯", { bg: pal.panelAlt, base: { fg: pal.text, bg: pal.panelAlt } })
      files.forEach((file, index) => {
        const name = file.path.split(/[\\/]/).pop() ?? "archivo"
        const isImage = /\.(png|jpe?g|gif|webp|bmp)$/i.test(file.path) || Boolean(file.mime?.startsWith("image/"))
        const tag = isImage ? `[Image ${index + 1}]` : "[Archivo]"
        lines.push({ text: `  ${tag} ${name}`, fg: pal.sakura, bg: pal.panelAlt, marker: " ", markerBg: pal.panelAlt })
      })
      continue
    }
    if (message.role !== "assistant") continue
    let hasContent = false
    let index = 0
    const parts = message.parts
    while (index < parts.length) {
      const part = parts[index]!
      if (part.type === "reasoning") {
        const key = `reason:${message.id}:${part.id}`
        const expanded = state.expandedCards.has(key)
        const chars = [...part.text].length
        lines.push({
          text: `${expanded ? "▾" : "▸"} Razonamiento · ${chars} caracteres`,
          fg: pal.faint,
          italic: true,
          marker: "∴",
          markerFg: pal.faint,
          onClick: () => toggleCard(key),
        })
        if (expanded) {
          for (const line of markdownLines(part.text, contentW, pal, { base: { fg: pal.faint, italic: true } })) {
            lines.push({ ...line, marker: " ", fg: pal.faint })
          }
        }
        hasContent = true
        index++
        continue
      }
      if (part.type === "text") {
        const normalized = part.text.trim().replace(/\s+/g, " ")
        if (!normalized) {
          index++
          continue
        }
        if (normalized.length > 30 && seenTurnTexts.has(normalized)) {
          index++
          continue
        }
        seenTurnTexts.add(normalized)
        pushMarkdown(part.text, "❀")
        hasContent = true
        index++
        continue
      }
      if (part.type === "tool_call" || part.type === "tool_result") {
        const run: Part[] = []
        while (index < parts.length && (parts[index]!.type === "tool_call" || parts[index]!.type === "tool_result")) {
          run.push(parts[index]!)
          index++
        }
        const calls = run.filter((entry): entry is ToolCallPart => entry.type === "tool_call")
        const results = new Map<string, ToolResultPart>()
        for (const entry of run) if (entry.type === "tool_result") results.set(entry.callID, entry as ToolResultPart)
        if (calls.length === 0) continue
        const key = `tools:${message.id}:${calls[0]!.id}`
        const expanded = state.expandedCards.has(key)
        const errors = calls.filter((call) => results.get(call.callID)?.isError).length
        const summary = summarizeTools(calls.map((call) => call.name))
        const label = `${expanded ? "▾" : "▸"} ${summary}${errors ? ` · ${errors} con error` : ""}`
        lines.push({
          text: label,
          fg: errors ? pal.danger : pal.cardText,
          bg: pal.card,
          marker: " ",
          onClick: () => toggleCard(key),
        })
        if (expanded) {
          for (const call of calls) {
            const result = results.get(call.callID)
            const argSummary = toolCallSummary(call.name, call.arguments)
            const callLine = `${toolGlyph(call.name)} ${call.name}${argSummary ? `  ${clipText(argSummary, Math.max(10, contentW - call.name.length - 6))}` : ""}`
            lines.push({
              text: callLine,
              fg: pal.gold,
              bg: pal.card,
              bold: true,
              marker: " ",
            })
            if (result) {
              const preview = previewOutput(result.output, 6, contentW - 4)
              for (const outLine of preview.lines) {
                lines.push({
                  text: `  ${outLine}`,
                  fg: result.isError ? pal.danger : pal.cardText,
                  bg: pal.card,
                  marker: " ",
                })
              }
              if (preview.hidden > 0) {
                const fullLines = String(result.output ?? "").replace(/\r\n/g, "\n").split("\n")
                lines.push({
                  text: `  … +${preview.hidden} líneas · clic para ver todo`,
                  fg: pal.cardDim,
                  bg: pal.card,
                  marker: " ",
                  onClick: () => actions.openDetail?.(`${call.name} · resultado completo`, fullLines),
                })
              }
              if (preview.lines.length === 0) {
                lines.push({ text: "  (sin salida)", fg: pal.cardDim, bg: pal.card, marker: " " })
              }
            } else {
              lines.push({ text: "  (sin resultado)", fg: pal.cardDim, bg: pal.card, marker: " " })
            }
          }
        }
        hasContent = true
        continue
      }
      if (part.type === "error") {
        lines.push({
          text: `✗ error: ${part.error}`,
          fg: pal.danger,
          bold: true,
          marker: " ",
          onClick: () => actions.openDetail?.("Error", [part.error]),
        })
        hasContent = true
        index++
        continue
      }
      index++
    }
    // Los mensajes del asistente con solo marcadores internos (sin texto, razonamiento
    // ni tools) no aportan nada al transcript y se omiten. Sin línea en blanco entre
    // pasos del mismo turno: el hueco solo separa turnos (antes del mensaje del usuario).
    if (!hasContent) continue
  }

  if (state.busy) {
    if (state.streamReasoning) {
      const key = "reason:live"
      const expanded = state.expandedCards.has(key)
      const chars = [...state.streamReasoning].length
      lines.push({
        text: `${expanded ? "▾" : "▸"} Razonamiento en curso · ${chars} caracteres`,
        fg: pal.faint,
        italic: true,
        marker: "∴",
        markerFg: pal.faint,
        onClick: () => toggleCard(key),
      })
      if (expanded) {
        for (const line of markdownLines(state.streamReasoning, contentW, pal, { base: { fg: pal.faint, italic: true } })) {
          lines.push({ ...line, marker: " ", fg: pal.faint })
        }
      }
    }
    if (state.streamText) pushMarkdown(state.streamText, "❀")
    for (const toolLine of state.toolLines.slice(-3)) {
      lines.push({ text: clipText(toolLine, contentW), fg: pal.cardText, bg: pal.card, marker: " " })
    }
    if (state.swarm) {
      lines.push(...renderSwarmLines(state.swarm, pal, contentW))
    }
    if (!state.streamText && !state.streamReasoning && !state.swarm) {
      lines.push({ text: "pensando…", fg: pal.sakura, marker: "❀", markerFg: pal.sakura })
    } else if (!state.streamText && !state.swarm) {
      lines.push({ text: "▌", fg: pal.sakura, marker: "❀", markerFg: pal.sakura })
    }
  }
  return lines
}

/**
 * Top-aligned when the conversation fits; otherwise the newest `height` lines.
 * `scroll` moves the window towards older messages.
 */
export function chatWindow(lines: Line[], height: number, scroll: number): Line[] {
  if (scroll <= 0 && lines.length <= height) return lines
  const end = Math.max(height, lines.length - scroll)
  return lines.slice(Math.max(0, end - height), end)
}

/**
 * Memoized chat lines. Scrolling used to reparse the whole transcript
 * (markdown included) on every frame — with wheel-event floods that meant
 * ~3 fps and scroll backlog that kept moving after the user stopped.
 * The fingerprint is O(parts), not O(chars): ids + text lengths + expanded
 * cards + width + theme; while busy it also includes live lengths, the swarm
 * snapshot and a 1 s time bucket so elapsed labels stay fresh.
 */
const chatLineCache = new WeakMap<State, { key: string; lines: Line[] }>()

function chatCacheKey(state: State, pal: Palette, width: number, time: number): string {
  const parts = state.messages
    .map((m) => `${m.id}:${m.parts.map((p) => `${p.id}:${"text" in p ? (p as { text: string }).text.length : p.type}`).join(",")}`)
    .join(";")
  const expanded = [...state.expandedCards].sort().join(",")
  const live = state.busy
    ? `|live:${state.streamText.length}:${state.streamReasoning.length}:${state.toolLines.length}:${Math.floor(time / 1000)}:${state.swarm ? JSON.stringify(state.swarm) : ""}`
    : ""
  return `${parts}|${expanded}|${width}|${pal.sky}/${pal.text}/${pal.panel}${live}`
}

function cachedChatLines(state: State, pal: Palette, width: number, time: number, actions: FrameActions): Line[] {
  const key = chatCacheKey(state, pal, width, time)
  const hit = chatLineCache.get(state)
  if (hit && hit.key === key) return hit.lines
  const lines = buildChatLines(state, pal, width, actions)
  chatLineCache.set(state, { key, lines })
  return lines
}

export interface ViewOptions {
  hits?: HitRegion[]
  actions?: FrameActions
}

export function drawChatView(
  canvas: Canvas,
  state: State,
  app: LunesApp,
  pal: Palette,
  rect: { x: number; y: number; w: number; h: number },
  time: number,
  options: ViewOptions = {},
): Stats {
  const stats = computeStats(state, app)
  const actions = options.actions ?? {}
  const sidebarW = rect.w >= 104 && state.showSidebar ? Math.min(48, Math.max(34, Math.floor(rect.w * 0.3))) : 0
  const chatW = rect.w - sidebarW
  canvas.fill(0, rect.y, chatW, rect.h, { bg: pal.panel })
  const lines = cachedChatLines(state, pal, chatW - 2, time, actions)
  const visible = chatWindow(lines, rect.h, state.scroll)
  drawLines(canvas, visible, 1, rect.y, chatW - 2, rect.h, pal.panel, {
    hits: options.hits,
    openLink: actions.openLink,
  })
  if (sidebarW > 0) {
    drawSidebarAt(
      canvas,
      state,
      app,
      pal,
      { x: rect.w - sidebarW, y: rect.y, w: sidebarW, h: rect.h },
      stats,
      time,
      {
        hits: options.hits,
        onMcp: (name) => actions.mcpAction?.(name, "primary"),
        onOpenMcp: () => actions.goView?.("mcp"),
        onContext: () => actions.openContext?.(),
      },
    )
    drawMoon(canvas, pal, rect.w - 10, rect.y)
  }
  return stats
}

// ── List views ────────────────────────────────────────────────────────────

function selectedStyle(selected: boolean, pal: Palette): { fg: string; bg: string; bold?: boolean } {
  return selected ? { fg: pal.inverseText, bg: pal.sakura, bold: true } : { fg: pal.text, bg: pal.panel }
}

/** One line of clickable action chips (each span has its own hit region). */
function chipLine(pal: Palette, chips: Array<{ label: string; onClick?: () => void; active?: boolean }>): Line {
  const spans: Span[] = []
  for (const chip of chips) {
    spans.push({ text: " ", fg: pal.panel, bg: pal.panel })
    spans.push({
      text: ` ${chip.label} `,
      fg: chip.active ? pal.inverseText : pal.text,
      bg: chip.active ? pal.sakura : pal.panelHigh,
      bold: true,
      onClick: chip.onClick,
    })
  }
  return { text: spans.map((span) => span.text).join(""), spans }
}

interface ListRender {
  lines: Line[]
  selectedLine?: number
}

function renderSessions(state: State, pal: Palette, actions: FrameActions): ListRender {
  const lines: Line[] = []
  let selectedLine: number | undefined
  lines.push(
    chipLine(pal, [
      { label: "n Nueva", onClick: () => actions.listAction?.("sessions-new") },
      { label: "enter Abrir", onClick: () => actions.listAction?.("sessions-open") },
      { label: "d Eliminar", onClick: () => actions.listAction?.("sessions-delete") },
      { label: "f Ramificar", onClick: () => actions.listAction?.("sessions-fork") },
      {
        label: state.showSubagents ? "s Subagentes: sí" : "s Subagentes: no",
        active: Boolean(state.showSubagents),
        onClick: () => actions.listAction?.("sessions-toggle-subagents"),
      },
    ]),
  )
  lines.push({
    text: state.showSubagents
      ? "Mostrando también las sesiones hijas de /swarm (agente swarm-N-rol)."
      : "Solo conversaciones principales. Pulsa s (o el chip) para ver también los subagentes de /swarm.",
    fg: pal.faint,
  })
  lines.push({ text: "" })
  state.sessions.forEach((session: Session, index) => {
    const selected = index === state.selected
    if (selected) selectedLine = lines.length
    const tokens = session.tokens.input + session.tokens.output
    const active = session.id === state.sessionID ? "❀" : " "
    const meta = `${active} ${timeAgo(session.updatedAt)} · ${formatTokens(tokens)} tok · ${session.agent}`
    const titleW = Math.max(10, 64 - meta.length)
    lines.push({
      text: `${session.title.slice(0, titleW).padEnd(titleW)} ${meta}`,
      ...selectedStyle(selected, pal),
      marker: selected ? "❯" : " ",
      markerFg: selected ? pal.inverseText : pal.sakura,
      onClick: () => (state.selected === index ? actions.selectRow?.(index) : actions.selectOnly?.(index)),
    })
  })
  if (state.sessions.length === 0) {
    lines.push({ text: "Sin sesiones todavía. Escribe un mensaje en Chat o pulsa n para crear una.", fg: pal.faint })
  }
  return { lines, selectedLine }
}

function renderKanban(state: State, app: LunesApp, pal: Palette, actions: FrameActions): ListRender {
  const dispatcher = app.kanbanDispatcher()?.status()
  const status = dispatcher
    ? `${dispatcher.paused ? "pausado" : dispatcher.running ? "activo" : "detenido"} · cada ${dispatcher.intervalMs / 1000}s · activos ${dispatcher.active.length} · ticks ${dispatcher.ticks}`
    : "detenido (s arranca, t ejecuta un tick)"
  const lines: Line[] = [
    { text: `dispatcher: ${status}`, fg: pal.moss },
    chipLine(pal, [
      { label: "n Nueva", onClick: () => actions.listAction?.("kanban-new") },
      { label: "enter Eventos", onClick: () => actions.listAction?.("kanban-events") },
      { label: "m Mover", onClick: () => actions.listAction?.("kanban-move") },
      { label: "r Ready", onClick: () => actions.listAction?.("kanban-ready") },
      { label: "t Tick", onClick: () => actions.listAction?.("kanban-tick") },
      { label: "s Start/Stop", onClick: () => actions.listAction?.("kanban-toggle") },
      { label: "p Pausa", onClick: () => actions.listAction?.("kanban-pause") },
      { label: "x Cancelar", onClick: () => actions.listAction?.("kanban-cancel") },
    ]),
  ]
  let selectedLine: number | undefined
  for (const column of KANBAN_COLUMNS) {
    const cards = state.cards.filter((entry) => entry.status === column)
    lines.push({ text: "" })
    lines.push({ text: `❀ ${column.toUpperCase()} (${cards.length})`, fg: pal.sakura, bold: true })
    for (const entry of cards) {
      const index = state.cards.indexOf(entry)
      const selected = index === state.selected
      if (selected) selectedLine = lines.length
      const labels = entry.labels.length ? ` [${entry.labels.join(", ")}]` : ""
      lines.push({
        text: `${entry.title}  p${entry.priority}${labels}${entry.attempts ? `  intentos ${entry.attempts}` : ""}  ${entry.id}`,
        ...selectedStyle(selected, pal),
        marker: selected ? "❯" : " ",
        onClick: () => (state.selected === index ? actions.selectRow?.(index) : actions.selectOnly?.(index)),
      })
    }
  }
  return { lines, selectedLine }
}

function renderMemory(state: State, pal: Palette, actions: FrameActions): ListRender {
  const lines: Line[] = []
  let selectedLine: number | undefined
  const soul = state.memory.filter((entry) => entry.kind === "soul").length
  lines.push({ text: `Memoria a largo plazo · ${state.memory.length} entradas (${soul} alma · ${state.memory.length - soul} hechos) · persiste en ~/.lunes/memory/memory.md y soul.md`, fg: pal.faint })
  lines.push(
    chipLine(pal, [
      { label: "n Nueva", onClick: () => actions.listAction?.("memory-new") },
      { label: "enter Detalle", onClick: () => actions.listAction?.("memory-detail") },
      { label: "d Olvidar", onClick: () => actions.listAction?.("memory-forget") },
    ]),
  )
  lines.push({ text: "" })
  state.memory.forEach((entry, index) => {
    const selected = index === state.selected
    if (selected) selectedLine = lines.length
    lines.push({
      text: `[${entry.kind}/${entry.section}] ${entry.content}`,
      ...selectedStyle(selected, pal),
      marker: selected ? "❯" : entry.kind === "soul" ? "❀" : "•",
      markerFg: selected ? pal.inverseText : entry.kind === "soul" ? pal.sakura : pal.moss,
      onClick: () => (state.selected === index ? actions.selectRow?.(index) : actions.selectOnly?.(index)),
    })
  })
  if (state.memory.length === 0) lines.push({ text: "Memoria vacía. Pulsa n para añadir un hecho.", fg: pal.faint })
  return { lines, selectedLine }
}

function renderSkills(state: State, app: LunesApp, pal: Palette, actions: FrameActions): ListRender {
  const lines: Line[] = []
  let selectedLine: number | undefined
  const auto = app.config.skills.autoCreate
  const approval = app.config.skills.approval
  lines.push({
    text: `Auto-creación: ${auto ? "activada" : "desactivada"} · aprobación: ${approval === "auto" ? "automática" : "manual"} · ${state.skills.length} skills · ${state.proposals.length} propuestas`,
    fg: pal.moss,
  })
  lines.push(
    chipLine(pal, [
      { label: "enter Detalle", onClick: () => actions.listAction?.("skills-detail") },
      { label: "a Aprobar propuesta", onClick: () => actions.listAction?.("skills-approve") },
      { label: "x Rechazar propuesta", onClick: () => actions.listAction?.("skills-reject") },
      { label: "d Re-escanear", onClick: () => actions.listAction?.("skills-discover") },
    ]),
  )
  lines.push({ text: "" })
  state.skills.forEach((skill, index) => {
    const selected = index === state.selected
    if (selected) selectedLine = lines.length
    lines.push({
      text: `${skill.name}  v${skill.version} · ${skill.scope} · usos ${skill.usageCount} · ${skill.description}`,
      ...selectedStyle(selected, pal),
      marker: selected ? "❯" : "❀",
      markerFg: selected ? pal.inverseText : pal.sakura,
      onClick: () => (state.selected === index ? actions.selectRow?.(index) : actions.selectOnly?.(index)),
    })
  })
  if (state.proposals.length) {
    lines.push({ text: "" })
    lines.push({ text: "Propuestas pendientes (a aprueba · x rechaza · clic en una propuesta)", fg: pal.gold, bold: true })
    state.proposals.forEach((proposal, offset) => {
      const index = state.skills.length + offset
      const selected = index === state.selected
      if (selected) selectedLine = lines.length
      lines.push({
        text: `${proposal.name}  confianza ${proposal.confidence.toFixed(2)} · ${proposal.status} · ${proposal.id}`,
        ...selectedStyle(selected, pal),
        marker: selected ? "❯" : proposal.status === "pending" ? "◌" : "●",
        markerFg: selected ? pal.inverseText : pal.gold,
        onClick: () => (state.selected === index ? actions.selectRow?.(index) : actions.selectOnly?.(index)),
      })
    })
  }
  if (state.skills.length === 0 && state.proposals.length === 0) {
    lines.push({ text: "Sin skills todavía. Pulsa d para re-escanear ~/.lunes/skills.", fg: pal.faint })
  }
  return { lines, selectedLine }
}

function renderModels(state: State, app: LunesApp, pal: Palette, actions: FrameActions): ListRender {
  const lines: Line[] = []
  let selectedLine: number | undefined
  let lastProvider = ""
  lines.push({ text: `Modelos disponibles: ${state.models.length} · clic o enter para activar en caliente`, fg: pal.faint })
  lines.push(
    chipLine(pal, [
      { label: "m Abrir selector", onClick: () => actions.listAction?.("models-picker") },
      { label: "enter Activar", onClick: () => actions.listAction?.("models-activate") },
    ]),
  )
  lines.push({ text: "" })
  state.models.forEach((model, index) => {
    if (model.providerName !== lastProvider) {
      if (lastProvider) lines.push({ text: "" })
      lines.push({ text: `❀ ${model.providerName}`, fg: pal.sakura, bold: true })
      lastProvider = model.providerName
    }
    const selected = index === state.selected
    if (selected) selectedLine = lines.length
    const active = model.active
    lines.push({
      text: `${active ? "❀" : "○"} ${model.name}  ${formatTokens(model.contextWindow)} ctx · tools ${model.supportsTools ? "sí" : "no"} · reasoning ${model.supportsReasoning ? "sí" : "no"} · ${model.id}`,
      ...(selected ? selectedStyle(true, pal) : { fg: active ? pal.sakura : pal.text, bg: pal.panel, bold: active }),
      marker: selected ? "❯" : " ",
      markerFg: selected ? pal.inverseText : pal.sakura,
      onClick: () => actions.selectRow?.(index),
    })
  })
  if (!lines.some((line) => line.onClick)) lines.push({ text: "Sin modelos configurados.", fg: pal.faint })
  return { lines, selectedLine }
}

function renderMcp(state: State, app: LunesApp, pal: Palette, actions: FrameActions): ListRender {
  const lines: Line[] = []
  let selectedLine: number | undefined
  const connected = state.mcp.filter((entry) => entry.status === "connected").length
  const needsAuth = state.mcp.filter((entry) => entry.status === "needs-auth").length
  lines.push({
    text: `${state.mcp.length} servidores · ${connected} conectados · ${needsAuth} esperan inicio de sesión`,
    fg: connected > 0 ? pal.moss : pal.muted,
  })
  lines.push(
    chipLine(pal, [
      { label: "a Añadir", onClick: () => actions.listAction?.("mcp-add") },
      { label: "enter Conectar / login", onClick: () => actions.listAction?.("mcp-primary") },
      { label: "l Login", onClick: () => actions.listAction?.("mcp-login") },
      { label: "r Reconectar", onClick: () => actions.listAction?.("mcp-reconnect") },
      { label: "t Activar / desactivar", onClick: () => actions.listAction?.("mcp-toggle") },
      { label: "o Logout", onClick: () => actions.listAction?.("mcp-logout") },
      { label: "x Eliminar", onClick: () => actions.listAction?.("mcp-remove") },
    ]),
  )
  lines.push({ text: "" })
  state.mcp.forEach((server, index) => {
    const selected = index === state.selected
    if (selected) selectedLine = lines.length
    const { glyph, label } = mcpGlyph(server.status)
    const color = mcpColor(server.status, pal)
    const serverConfig = app.config.mcp.servers[server.name]
    const kind = serverConfig?.type === "remote" ? "remoto" : "local"
    const tools = server.tools.length
    const target = serverConfig?.type === "remote" ? serverConfig.url : (serverConfig?.command ?? []).join(" ")
    lines.push({
      text: `${glyph} ${server.name}  ${kind} · ${tools} ${tools === 1 ? "herramienta" : "herramientas"} · ${label}${server.error ? ` · ${clipText(server.error, 60)}` : ""}`,
      ...selectedStyle(selected, pal),
      marker: selected ? "❯" : " ",
      markerFg: selected ? pal.inverseText : color,
      onClick: () => (state.selected === index ? actions.selectRow?.(index) : actions.selectOnly?.(index)),
    })
    if (target) {
      lines.push({
        text: `    ${clipText(target, 96)}`,
        fg: selected ? pal.inverseText : pal.cardDim,
        bg: selected ? pal.sakura : pal.panel,
        marker: " ",
        onClick: () => (state.selected === index ? actions.selectRow?.(index) : actions.selectOnly?.(index)),
      })
    }
  })
  if (state.mcp.length === 0) {
    lines.push({ text: "Sin servidores MCP. Pulsa a para añadir uno (ej: docs https://mcp.ejemplo.com/mcp o local node mi-servidor.js).", fg: pal.faint })
  }
  lines.push({ text: "" })
  lines.push({ text: "Los servidores remotos que piden autorización abren el navegador al pulsar enter (OAuth).", fg: pal.faint })
  return { lines, selectedLine }
}

function renderPermissions(state: State, app: LunesApp, pal: Palette, actions: FrameActions): ListRender {
  const lines: Line[] = []
  let selectedLine: number | undefined
  const current = app.permissions.getMode()
  lines.push({ text: "Modo de permisos actual", fg: pal.sakura, bold: true })
  lines.push({ text: "" })
  PERMISSION_MODES.forEach((mode, index) => {
    const selected = index === state.selected
    if (selected) selectedLine = lines.length
    const active = mode.id === current
    lines.push({
      text: `${active ? "❀" : "○"} ${mode.label}${active ? "  (activo)" : ""}`,
      ...(selected ? selectedStyle(true, pal) : { fg: active ? pal.sakura : pal.text, bg: pal.panel, bold: active }),
      marker: selected ? "❯" : " ",
      onClick: () => actions.selectRow?.(index),
    })
    lines.push({ text: `    ${mode.description}`, fg: pal.muted })
  })
  lines.push(
    chipLine(pal, [
      { label: "Ctrl+R Ciclar modo", onClick: () => actions.listAction?.("permissions-cycle") },
      { label: "Enter Aplicar seleccionado", onClick: () => actions.listAction?.("permissions-apply") },
    ]),
  )
  lines.push({ text: "" })
  lines.push({ text: `Pendientes (${state.pending.length})`, fg: pal.sakura, bold: true })
  if (!state.pending.length) lines.push({ text: "Sin peticiones pendientes.", fg: pal.faint })
  state.pending.forEach((request) => {
    lines.push({ text: `${request.tool}: ${request.pattern}  ${request.id}`, fg: pal.gold })
  })
  lines.push({ text: "" })
  lines.push({ text: "Reglas por herramienta (configuración actual)", fg: pal.sakura, bold: true })
  for (const [tool, entry] of Object.entries(app.config.permissions)) {
    const description = typeof entry === "string" ? entry : entry.map((rule) => `${rule.pattern ?? "*"}:${rule.action}`).join("  ")
    const hasDeny = entry === "deny" || (Array.isArray(entry) && entry.some((rule) => rule.action === "deny"))
    lines.push({ text: `${tool.padEnd(16)} ${description}`, fg: hasDeny ? pal.danger : pal.text })
  }
  return { lines, selectedLine }
}

function renderKeys(state: State, pal: Palette, actions: FrameActions): ListRender {
  const lines: Line[] = []
  let selectedLine: number | undefined
  lines.push(
    chipLine(pal, [
      { label: "enter / clic Guardar o cambiar clave", onClick: () => actions.listAction?.("keys-edit") },
      { label: "d Borrar guardada", onClick: () => actions.listAction?.("keys-delete") },
      { label: "r Refrescar", onClick: () => actions.listAction?.("keys-refresh") },
    ]),
  )
  lines.push({ text: "" })
  state.keys.forEach((entry, index) => {
    const selected = index === state.selected
    if (selected) selectedLine = lines.length
    const source = entry.source === "file" ? "guardada en secrets.json" : entry.source === "env" ? `variable de entorno ${entry.envVar ?? ""}` : "sin clave"
    lines.push({
      text: `${entry.configured ? "❀" : "○"} ${entry.providerName}  ·  ${entry.configured ? "configurada" : "sin clave"}  (${source})`,
      ...selectedStyle(selected, pal),
      marker: selected ? "❯" : " ",
      markerFg: selected ? pal.inverseText : entry.configured ? pal.moss : pal.gold,
      onClick: () => (state.selected === index ? actions.selectRow?.(index) : actions.selectOnly?.(index)),
    })
    lines.push({ text: `    proveedor ${entry.providerID} · variable ${entry.envVar ?? "—"}`, fg: pal.cardDim })
  })
  lines.push({ text: "" })
  lines.push({ text: "Las claves se guardan en ~/.lunes/secrets.json (solo en tu equipo, permisos de usuario).", fg: pal.faint })
  lines.push({ text: "También se leen de las variables de entorno (SUBQ1_API_KEY, NVIDIA_API_KEY, GEMINI_API_KEY).", fg: pal.faint })
  lines.push({ text: "Nunca se muestran en pantalla, en la API ni en los registros.", fg: pal.faint })
  return { lines, selectedLine }
}

function renderHelp(pal: Palette): ListRender {
  const rows: Array<[string, string]> = [
    ["", "CLIC Y RATÓN"],
    ["clic", "todo es clicable: pestañas, vistas, tarjetas de tools, enlaces, botones, filas y modos"],
    ["rueda", "desplaza el chat, las listas y los modales"],
    ["", "ATAJOS RÁPIDOS"],
    ["ctrl+e", "cambiar de conversación (selector rápido)"],
    ["ctrl+n", "nueva conversación (sin detener las que ya trabajan)"],
    ["ctrl+k", "seleccionar modelo (NVIDIA · SubQ · SubQ 2 · Google)"],
    ["ctrl+p", "paleta de comandos y skills"],
    ["ctrl+r", "cambiar modo de permisos (siempre → intermedio → completos)"],
    ["ctrl+t", "cambiar tema (jardín de día / noche)"],
    ["ctrl+b", "mostrar / ocultar la barra lateral"],
    ["ctrl+o", "expandir / contraer todas las tarjetas de tools"],
    ["ctrl+c", "salir (o cancelar el turno de esta conversación)"],
    ["", "CHAT"],
    ["enter", "enviar mensaje (cada conversación tiene su propio turno en paralelo)"],
    ["@", "mencionar skills (aparece la lista completa de skills activas)"],
    ["/", "todos los comandos (/help, /models, /effort, /plan, /build, /undo, /redo, /compact, /swarm…) y skills"],
    ["/effort", "cambiar el effort: /effort minimal|low|medium|high|max|default (o chip «Esfuerzo»)"],
    ["/plan /build", "cambiar entre modo Plan (solo lectura) y Build (o chip «Build/Plan»)"],
    ["/swarm", "reparte la tarea entre hasta 15 subagentes especializados (máx. 5 a la vez)"],
    ["esc", "cancelar el turno de esta conversación · cerrar diálogo · volver al chat"],
    ["pgup/pgdn", "desplazar el transcript (también rueda del ratón)"],
    ["↑/↓", "historial de mensajes enviados en el campo de texto"],
    ["pestañas", "cabecera: clic en el título abre la conversación, clic en ✕ cierra la pestaña"],
    ["", "VISTAS (teclas 1..9 y 0, o clic en las pestañas)"],
    ["1", "Chat · / comandos · @ skills · /swarm <tarea> · los agentes del enjambre se ven en su panel"],
    ["2", "Sesiones · enter abre · n nueva · d borra · f ramifica · s muestra/oculta subagentes de /swarm"],
    ["3", "Kanban · n crea · m mueve · r ready · t tick · s start/stop · p pausa · x cancela · e eventos"],
    ["4", "Memoria a largo plazo · n añade · enter detalle · d olvida"],
    ["5", "Skills · enter detalle · a aprueba propuesta · x rechaza · d re-escanea"],
    ["6", "Modelos · enter activa el modelo seleccionado"],
    ["7", "MCP · enter conecta / inicia sesión · l login · r reconectar · o logout · t activar · a añadir · x eliminar"],
    ["8", "Permisos · elige Preguntar siempre, Intermedio (solo los peligrosos) o Completos"],
    ["9", "Claves API · guarda tus claves en ~/.lunes/secrets.json"],
    ["0", "Ayuda"],
    ["", "CONVERSACIÓN"],
    ["tarjetas", "los comandos y tools se agrupan en tarjetas grises: clic para expandir o contraer"],
    ["razonamiento", "clic en «∴ Razonamiento» para ver el razonamiento completo"],
    ["enlaces", "las URLs son clicables (se abren en el navegador) y los archivos van resaltados"],
  ]
  return {
    lines: rows.map(([key, description]) => ({
      text: key ? `${key.padEnd(14)} ${description}` : description,
      fg: key ? pal.text : pal.sakura,
      bold: !key,
    })),
  }
}

export function listTitle(state: State, app: LunesApp): string {
  switch (state.view) {
    case "sessions":
      return `Sesiones · ${state.sessions.length}`
    case "kanban":
      return `Kanban · ${state.cards.length} tarjetas`
    case "memory":
      return `Memoria · ${state.memory.length} entradas`
    case "skills":
      return `Skills · ${state.skills.filter((skill) => skill.status === "active").length} activas · ${state.proposals.length} propuestas`
    case "models":
      return `Modelos · ${state.models.length} modelos · activo: ${app.model.name} (${app.provider.name})`
    case "mcp":
      return `MCP · ${state.mcp.length} servidores`
    case "permissions":
      return `Permisos · ${permissionModeLabel(app.permissions.getMode())}`
    case "keys":
      return `Claves API · ${state.keys.filter((entry) => entry.configured).length}/${state.keys.length} configuradas`
    default:
      return "Ayuda · atajos y ratón"
  }
}

export function drawListView(
  canvas: Canvas,
  state: State,
  app: LunesApp,
  pal: Palette,
  rect: { x: number; y: number; w: number; h: number },
  options: ViewOptions = {},
): void {
  const actions = options.actions ?? {}
  canvas.fill(0, rect.y, rect.w, rect.h, { bg: pal.panel })
  let rendered: ListRender
  switch (state.view) {
    case "sessions":
      rendered = renderSessions(state, pal, actions)
      break
    case "kanban":
      rendered = renderKanban(state, app, pal, actions)
      break
    case "memory":
      rendered = renderMemory(state, pal, actions)
      break
    case "skills":
      rendered = renderSkills(state, app, pal, actions)
      break
    case "models":
      rendered = renderModels(state, app, pal, actions)
      break
    case "mcp":
      rendered = renderMcp(state, app, pal, actions)
      break
    case "permissions":
      rendered = renderPermissions(state, app, pal, actions)
      break
    case "keys":
      rendered = renderKeys(state, pal, actions)
      break
    default:
      rendered = renderHelp(pal)
      break
  }
  canvas.textClipped(2, rect.y, `❀ ${listTitle(state, app)}`, rect.w - 4, { fg: pal.sakura, bg: pal.panel, bold: true })
  const visibleRows = Math.max(1, rect.h - 1)
  if (rendered.selectedLine !== undefined) {
    if (rendered.selectedLine < state.scroll) state.scroll = rendered.selectedLine
    if (rendered.selectedLine >= state.scroll + visibleRows) state.scroll = rendered.selectedLine - visibleRows + 1
  }
  const maxScroll = Math.max(0, rendered.lines.length - visibleRows)
  state.scroll = Math.max(0, Math.min(state.scroll, maxScroll))
  const visible = rendered.lines.slice(state.scroll, state.scroll + visibleRows)
  drawLines(canvas, visible, 2, rect.y + 1, rect.w - 4, visibleRows, pal.panel, {
    hits: options.hits,
    openLink: actions.openLink,
  })
}

export function drawChatOrHome(
  canvas: Canvas,
  state: State,
  app: LunesApp,
  pal: Palette,
  rect: { x: number; y: number; w: number; h: number },
  time: number,
  options: ViewOptions = {},
): Stats {
  if (state.messages.length === 0 && !state.busy && !state.streamText) {
    drawHome(canvas, state, app, pal, rect, {
      hits: options.hits,
      onSession: options.actions?.openSession,
    })
    return computeStats(state, app)
  }
  return drawChatView(canvas, state, app, pal, rect, time, options)
}

