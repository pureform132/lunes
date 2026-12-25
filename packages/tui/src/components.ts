/** Reusable flat (borderless) terminal components drawn on a Canvas. */
import type { McpServerState, PermissionMode, Session, Skill } from "@lunes/core"
import { PERMISSION_MODES, effortShortLabel, formatDuration } from "@lunes/core"
import type { LunesApp } from "@lunes/app"
import type { Canvas, CellStyle } from "./canvas"
import type { Palette } from "./theme"
import type { ModelChoice, Modal, PaletteItem, PickerOption, State, Stats } from "./state"
import { VIEWS } from "./state"
import type { Rect } from "./garden"
import { BONSAI_SIZE, drawBonsai, drawMoon, drawSakuraTree } from "./garden"
import { LUNES_LOGO } from "./logo"
import { clipText, type HitRegion, type Line, type Span } from "./richtext"
import { charWidth, stringWidth } from "./width"

export type { HitRegion, Line, Span } from "./richtext"

export function formatTokens(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`
  if (tokens >= 1000) return `${(tokens / 1000).toFixed(1)}K`
  return String(tokens)
}

/** Human label for a permission mode ("Preguntar siempre", "Intermedio (solo los peligrosos)", "Completos"). */
export function permissionModeLabel(mode: PermissionMode): string {
  return PERMISSION_MODES.find((entry) => entry.id === mode)?.label ?? mode
}

/** Short label for chips and status bars. */
export function permissionModeShortLabel(mode: PermissionMode): string {
  switch (mode) {
    case "ask":
      return "Preguntar"
    case "full":
      return "Completos"
    default:
      return "Intermedio"
  }
}

export function timeAgo(timestamp: number): string {
  const diff = Math.max(0, Date.now() - timestamp)
  const minutes = Math.floor(diff / 60_000)
  if (minutes < 1) return "ahora"
  if (minutes < 60) return `hace ${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `hace ${hours} h`
  return `hace ${Math.floor(hours / 24)} d`
}

export function mcpGlyph(status: McpServerState["status"]): { glyph: string; label: string } {
  switch (status) {
    case "connected":
      return { glyph: "❀", label: "Conectado" }
    case "connecting":
      return { glyph: "◌", label: "Conectando" }
    case "needs-auth":
      return { glyph: "✿", label: "Iniciar sesión" }
    case "disabled":
      return { glyph: "○", label: "Desactivado" }
    default:
      return { glyph: "✕", label: "Error" }
  }
}

export function mcpColor(status: McpServerState["status"], pal: Palette): string {
  switch (status) {
    case "connected":
      return pal.sakura
    case "connecting":
    case "needs-auth":
      return pal.gold
    case "disabled":
      return pal.borderBright
    default:
      return pal.danger
  }
}

/** Wrap raw text to `width` display columns, returning styled lines. */
export function wrapped(text: string, width: number, base: Omit<Line, "text">): Line[] {
  const out: Line[] = []
  const limit = Math.max(8, width)
  for (const raw of text.split(/\r?\n/)) {
    if (!raw) {
      out.push({ ...base, text: "" })
      continue
    }
    let rest = raw
    while (stringWidth(rest) > limit) {
      // Punto de corte por columnas reales (los glifos anchos ocupan 2).
      let used = 0
      let cut = 0
      let lastSpace = -1
      for (const ch of rest) {
        const w = charWidth(ch)
        if (used + w > limit) break
        if (ch === " ") lastSpace = cut
        used += w
        cut += ch.length
      }
      if (lastSpace > cut * 0.4) cut = lastSpace
      if (cut <= 0) cut = rest.length
      out.push({ ...base, text: rest.slice(0, cut) })
      rest = rest.slice(cut).trimStart()
    }
    out.push({ ...base, text: rest })
  }
  return out
}

export interface DrawLinesOptions {
  hits?: HitRegion[]
  openLink?: (url: string) => void
}

/** Draw line records (plain or rich spans) and register click / link hit regions. */
export function drawLines(
  canvas: Canvas,
  lines: Line[],
  x: number,
  y: number,
  w: number,
  h: number,
  bg: string,
  options: DrawLinesOptions = {},
): void {
  for (let i = 0; i < h; i++) {
    const line = lines[i]
    if (!line) continue
    const row = y + i
    const rowBg = line.bg ?? bg
    if (line.bg) canvas.fill(x, row, w, 1, { bg: line.bg })
    const base: CellStyle = {
      fg: line.fg,
      bg: rowBg,
      bold: line.bold,
      dim: line.dim,
      italic: line.italic,
      underline: line.underline,
      inverse: line.inverse,
    }
    let cx = x
    const limit = x + w
    if (line.marker && w >= 3) {
      const markerWidth = Math.max(1, charWidth(line.marker))
      canvas.put(cx, row, line.marker, {
        ...base,
        fg: line.markerFg ?? line.fg,
        bg: line.markerBg ?? rowBg,
        bold: true,
      })
      cx += markerWidth + 1
    }
    if (line.spans) {
      for (const span of line.spans) {
        if (cx >= limit) break
        const st: CellStyle = {
          fg: span.fg ?? base.fg,
          bg: span.bg ?? rowBg,
          bold: span.bold ?? base.bold,
          dim: span.dim ?? base.dim,
          italic: span.italic ?? base.italic,
          underline: span.underline ?? base.underline,
          inverse: span.inverse ?? base.inverse,
          link: span.link,
        }
        const linkStart = cx
        for (const ch of span.text) {
          const width = charWidth(ch)
          if (cx + width > limit) break
          canvas.put(cx, row, ch, st)
          cx += width
        }
        if (span.onClick && options.hits && cx > linkStart) {
          const onClick = span.onClick
          options.hits.push({ x: linkStart, y: row, w: cx - linkStart, h: 1, label: span.text.trim(), onClick })
        }
        if (span.link && options.hits && cx > linkStart) {
          const url = span.link
          options.hits.push({
            x: linkStart,
            y: row,
            w: cx - linkStart,
            h: 1,
            label: `Enlace ${url}`,
            onClick: () => options.openLink?.(url),
          })
        }
      }
    } else {
      canvas.textClipped(cx, row, line.text, limit - cx, base)
    }
    if (line.onClick && options.hits) {
      options.hits.push({ x, y: row, w, h: 1, label: clipText(line.text, 48), onClick: line.onClick })
    }
  }
}

// ── Input helper ──────────────────────────────────────────────────────────

/** Draw an input text with a visible caret and horizontal window (display-width aware). */
export function drawInputWithCursor(
  canvas: Canvas,
  x: number,
  y: number,
  value: string,
  cursor: number,
  maxWidth: number,
  style: CellStyle,
  cursorStyle: CellStyle = {},
  mask = false,
): void {
  const chars = [...value]
  const pos = Math.max(0, Math.min(chars.length, cursor))
  const limit = Math.max(2, maxWidth)
  const widths = chars.map((ch) => (mask ? 1 : charWidth(ch)))
  let prefix = 0
  for (let i = 0; i < pos; i++) prefix += widths[i]!
  // Ventana horizontal: desplaza el inicio para que el cursor quede visible.
  let start = 0
  let startWidth = 0
  while (start < pos && prefix - startWidth > limit - 1) {
    startWidth += widths[start]!
    start++
  }
  let cx = x
  for (let i = start; i < chars.length; i++) {
    const w = widths[i]!
    if (cx - x + w > limit) break
    const show = mask ? "•" : chars[i]!
    canvas.put(cx, y, show, style)
    cx += w
  }
  const caretOffset = prefix - startWidth
  if (caretOffset >= 0 && caretOffset < limit) {
    canvas.set(x + caretOffset, y, "▌", { ...style, ...cursorStyle, fg: cursorStyle.fg ?? style.fg })
  }
}

// ── Chrome ─────────────────────────────────────────────────────────────────

export interface HeaderOptions {
  hits?: HitRegion[]
  onSession?: (session: Session) => void
  onNewSession?: () => void
  onModelPicker?: () => void
  onCloseSession?: (session: Session) => void
}

export function drawHeader(canvas: Canvas, state: State, app: LunesApp, pal: Palette, options: HeaderOptions = {}): void {
  const W = canvas.width
  canvas.fill(0, 0, W, 1, { bg: pal.panel })
  canvas.set(1, 0, "❀", { fg: pal.sakura, bg: pal.panel, bold: true })
  canvas.text(3, 0, "L.U.N.E.S.", { fg: pal.sakura, bg: pal.panel, bold: true })
  let x = 14
  if (options.onNewSession) {
    const newLabel = " + "
    canvas.text(x, 0, newLabel, { fg: pal.inverseText, bg: pal.sakura, bold: true })
    options.hits?.push({ x, y: 0, w: newLabel.length, h: 1, label: "Nueva conversación", onClick: options.onNewSession })
    x += newLabel.length + 1
  }
  const right = `✦ ${app.provider.name} · ${app.model.name}`
  const rightWidth = stringWidth(right)
  const rightX = Math.max(x, W - rightWidth - 2)
  canvas.textClipped(rightX, 0, right, rightWidth, { fg: pal.muted, bg: pal.panel })
  if (options.onModelPicker) {
    options.hits?.push({ x: rightX, y: 0, w: rightWidth, h: 1, label: "Seleccionar modelo", onClick: options.onModelPicker })
  }
  // Pestañas de conversación abiertas: clic en el título abre, clic en ✕ cierra la pestaña.
  const tabIDs = state.openTabs.length ? state.openTabs : state.sessions.slice(0, 6).map((session) => session.id)
  for (const tabID of tabIDs) {
    const session = state.sessions.find((entry) => entry.id === tabID)
    if (!session) continue
    const active = session.id === state.sessionID
    const busy = state.busySessions.includes(session.id)
    const title = clipText(session.title, 20)
    const titleLabel = ` ${busy ? "⚡" : ""}${title} `
    const closeLabel = "✕ "
    const titleW = stringWidth(titleLabel)
    const closeW = stringWidth(closeLabel)
    if (x + titleW + closeW > rightX - 2) break
    const titleStart = x
    const afterTitle = canvas.text(x, 0, titleLabel, {
      fg: active ? pal.inverseText : pal.muted,
      bg: active ? pal.sakura : pal.panel,
      bold: active,
    })
    options.hits?.push({ x: titleStart, y: 0, w: afterTitle - titleStart, h: 1, label: session.title, onClick: () => options.onSession?.(session) })
    const closeStart = afterTitle
    const afterClose = canvas.text(afterTitle, 0, closeLabel, {
      fg: active ? pal.inverseText : pal.faint,
      bg: active ? pal.sakura : pal.panel,
      bold: active,
    })
    options.hits?.push({ x: closeStart, y: 0, w: afterClose - closeStart, h: 1, label: `Cerrar pestaña ${session.title}`, onClick: () => options.onCloseSession?.(session) })
    x = afterClose
  }
}

export function drawViewTabs(
  canvas: Canvas,
  state: State,
  pal: Palette,
  y: number,
  options: { hits?: HitRegion[]; onView?: (view: State["view"]) => void } = {},
): void {
  const W = canvas.width
  canvas.fill(0, y, W, 1, { bg: pal.panel })
  let x = 1
  for (const entry of VIEWS) {
    const active = entry.id === state.view
    const label = active ? ` ❀ ${entry.key} ${entry.label} ` : ` ${entry.key} ${entry.label} `
    const width = stringWidth(label)
    if (x + width >= W) break
    const nextX = canvas.text(x, y, label, {
      fg: active ? pal.inverseText : pal.muted,
      bg: active ? pal.sakura : pal.panel,
      bold: active,
    })
    const view = entry.id
    options.hits?.push({ x, y, w: nextX - x, h: 1, label: `Vista ${entry.label}`, onClick: () => options.onView?.(view) })
    x = nextX
  }
}

export interface ActionChip {
  label: string
  onClick?: () => void
  primary?: boolean
  active?: boolean
}

export function drawActionBar(canvas: Canvas, pal: Palette, y: number, chips: ActionChip[], hits?: HitRegion[]): void {
  const W = canvas.width
  canvas.fill(0, y, W, 1, { bg: pal.panelAlt })
  let x = 1
  for (const chip of chips) {
    const label = ` ${chip.label} `
    const labelWidth = stringWidth(label)
    if (x + labelWidth >= W) break
    const bgColor = chip.primary || chip.active ? pal.sakura : pal.panel
    const fgColor = chip.primary || chip.active ? pal.inverseText : pal.muted
    const nextX = canvas.text(x, y, label, { fg: fgColor, bg: bgColor, bold: Boolean(chip.primary || chip.active) })
    if (chip.onClick) hits?.push({ x, y, w: nextX - x, h: 1, label: chip.label, onClick: chip.onClick })
    x = nextX
  }
}

export function drawHints(canvas: Canvas, pal: Palette, y: number, text: string): void {
  const W = canvas.width
  canvas.fill(0, y, W, 1, { bg: pal.panelAlt })
  canvas.textClipped(1, y, text, W - 2, { fg: pal.faint, bg: pal.panelAlt })
}

export interface StatusOptions {
  hits?: HitRegion[]
  onContext?: () => void
}

export function drawStatusLine(
  canvas: Canvas,
  state: State,
  app: LunesApp,
  pal: Palette,
  y: number,
  stats: Stats,
  spinner: string,
  options: StatusOptions = {},
): void {
  const W = canvas.width
  canvas.fill(0, y, W, 1, { bg: pal.panel })
  const elapsed = state.busy ? Date.now() - state.startedAt : (state.lastRun?.ms ?? 0)
  const rate = state.lastRun && state.lastRun.ms > 500 ? Math.round(state.lastRun.output / (state.lastRun.ms / 1000)) : 0
  const left = `${stats.mode} · ${app.model.name} · effort ${effortShortLabel(app.getEffort())} · ${formatDuration(elapsed)}${rate ? ` · ${rate} tok/s` : ""}`
  const right = `ctx ${formatTokens(stats.contextTokens)}/${formatTokens(stats.contextWindow)} (${stats.pct.toFixed(0)}%) · caché ${stats.cachePct.toFixed(0)}% · $${stats.cost.toFixed(4)}`
  const swarm = state.swarm
  const swarmDone = swarm ? swarm.agents.filter((a) => a.status === "done").length : 0
  const swarmFailed = swarm ? swarm.agents.filter((a) => a.status === "error").length : 0
  const swarmWorking = swarm ? swarm.agents.filter((a) => a.status === "running").length : 0
  const swarmPending = swarm ? swarm.agents.filter((a) => a.status === "pending").length : 0
  const chatBusy = state.view === "chat" && state.busy
  const activity = chatBusy
    ? swarm
      ? `${spinner} Enjambre ${swarmDone + swarmFailed}/${swarm.total} · ${swarmWorking} trabajando${swarmPending ? ` · ${swarmPending} en cola` : ""} · esc cancela`
      : `${spinner} pensando… esc para interrumpir`
    : state.view !== "chat" && state.busySessions.length > 0
      ? `⚡ ${state.busySessions.length} conversación(es) trabajando`
      : state.status
  const leftWidth = stringWidth(left)
  const rightWidth = stringWidth(right)
  canvas.textClipped(1, y, left, Math.max(10, W - rightWidth - 2), { fg: pal.muted, bg: pal.panel })
  const rightX = Math.max(1, W - rightWidth - 1)
  canvas.textClipped(rightX, y, right, rightWidth, { fg: stats.cachePct >= 50 ? pal.moss : pal.muted, bg: pal.panel })
  if (options.onContext) {
    options.hits?.push({ x: rightX, y, w: rightWidth, h: 1, label: "Detalle de contexto", onClick: options.onContext })
  }
  // La actividad se alinea justo después de la izquierda para darle todo el ancho
  // disponible antes del bloque de contexto/caché (antes se recortaba).
  const middleX = Math.min(rightX - 2, leftWidth + 3)
  const available = Math.max(0, rightX - middleX - 1)
  if (available > 8) {
    canvas.textClipped(middleX, y, activity, available, {
      fg: chatBusy ? pal.sakura : state.busySessions.length > 0 ? pal.gold : pal.moss,
      bg: pal.panel,
      bold: chatBusy || state.busySessions.length > 0,
    })
  }
}

// ── Context bar ───────────────────────────────────────────────────────────

export function drawContextBar(canvas: Canvas, x: number, y: number, w: number, pct: number, pal: Palette, bg: string): void {
  const width = Math.max(4, w)
  const filled = Math.max(0, Math.min(width, Math.round((Math.max(0, Math.min(100, pct)) / 100) * width)))
  for (let i = 0; i < width; i++) {
    const on = i < filled
    canvas.set(x + i, y, on ? "█" : "░", { fg: on ? (pct > 85 ? pal.danger : pal.sakura) : pal.border, bg })
  }
}

// ── Composer (borderless) ─────────────────────────────────────────────────

export function drawComposer(
  canvas: Canvas,
  state: State,
  app: LunesApp,
  pal: Palette,
  y: number,
  stats: Stats,
  options: { hits?: HitRegion[]; onModelPicker?: () => void } = {},
): void {
  const W = canvas.width
  canvas.fill(0, y, W, 2, { bg: pal.panelAlt })
  const cx = 2
  canvas.set(cx, y, "❯", { fg: pal.sakura, bg: pal.panelAlt, bold: true })
  const textX = cx + 2
  const maxW = Math.max(8, W - textX - 2)
  if (state.input.length === 0) {
    if (!state.busy) canvas.set(textX, y, "▌", { fg: pal.sakura, bg: pal.panelAlt })
    canvas.textClipped(textX + 1, y, "Escribe un mensaje…", maxW - 1, { fg: pal.faint, bg: pal.panelAlt })
  } else {
    drawInputWithCursor(
      canvas,
      textX,
      y,
      state.input,
      state.inputCursor,
      maxW,
      { fg: pal.text, bg: pal.panelAlt },
      { fg: pal.sakura, bg: pal.panelAlt },
    )
  }
  const meta = `${stats.mode} · ${app.provider.name} · ${app.model.name} · effort ${effortShortLabel(app.getEffort())}`
  const hint = state.busy
    ? state.swarm
      ? "esc cancela el enjambre"
      : "esc para interrumpir"
    : "enter enviar · / comandos · @ skills"
  const hintWidth = stringWidth(hint)
  const metaWidth = stringWidth(meta)
  const metaW = Math.max(10, W - hintWidth - 6)
  canvas.textClipped(textX, y + 1, meta, metaW, { fg: pal.muted, bg: pal.panelAlt })
  if (options.onModelPicker) {
    options.hits?.push({ x: textX, y: y + 1, w: Math.min(metaWidth, metaW), h: 1, label: "Seleccionar modelo", onClick: options.onModelPicker })
  }
  canvas.textClipped(Math.max(textX, W - hintWidth - 2), y + 1, hint, hintWidth, {
    fg: state.busy ? pal.sakura : pal.faint,
    bg: pal.panelAlt,
  })
}

// ── Sidebar (tree + context + MCP + bonsai) ──────────────────────────────

export function sidebarTreeRect(rect: Rect): Rect {
  return { x: rect.x + 1, y: rect.y, w: rect.w - 1, h: Math.min(11, Math.max(6, Math.floor(rect.h * 0.36))) }
}

export interface SidebarOptions {
  hits?: HitRegion[]
  onMcp?: (name: string) => void
  onOpenMcp?: () => void
  onContext?: () => void
}

export function drawSidebar(
  canvas: Canvas,
  state: State,
  app: LunesApp,
  pal: Palette,
  rect: Rect,
  stats: Stats,
  time: number,
  options: SidebarOptions = {},
): void {
  const { x, y, w, h } = rect
  canvas.fill(x, y, w, h, { bg: pal.panelAlt })
  const pad = x + 2
  const innerW = Math.max(8, w - 4)
  const treeRect = sidebarTreeRect(rect)
  drawSakuraTree(canvas, pal, treeRect, time, 11)
  let row = y + treeRect.h + 1
  const bottom = y + h

  const put = (text: string, style: CellStyle = {}): boolean => {
    if (row >= bottom) return false
    canvas.textClipped(pad, row, text, innerW, { fg: pal.text, bg: pal.panelAlt, ...style })
    row++
    return true
  }

  const contextTop = row
  put("Contexto", { fg: pal.sakura, bold: true })
  put(`ctx ${formatTokens(stats.contextTokens)} / ${formatTokens(stats.contextWindow)} · ${stats.pct.toFixed(0)}%`, { fg: pal.text })
  if (row < bottom) {
    drawContextBar(canvas, pad, row, innerW, stats.pct, pal, pal.panelAlt)
    row++
  }
  put(`caché ${stats.cachePct.toFixed(0)}% · ${formatTokens(stats.cacheRead)} reutilizados`, { fg: stats.cachePct >= 50 ? pal.moss : pal.muted })
  put(`acumulado ${formatTokens(stats.cumulativeTokens)} · $${stats.cost.toFixed(4)}`, { fg: pal.faint })
  put(`${app.provider.name} · ${app.model.name}`, { fg: pal.muted })
  if (options.onContext) {
    options.hits?.push({ x, y: contextTop, w, h: Math.max(1, row - contextTop), label: "Contexto y caché", onClick: options.onContext })
  }
  row++

  put("MCP", { fg: pal.sakura, bold: true })
  const reserve = 5
  const maxServers = Math.max(0, Math.min(state.mcp.length, bottom - row - reserve))
  for (const server of state.mcp.slice(0, maxServers)) {
    if (row >= bottom) break
    const { glyph, label } = mcpGlyph(server.status)
    const color = mcpColor(server.status, pal)
    canvas.set(pad, row, glyph, { fg: color, bg: pal.panelAlt, bold: server.status === "needs-auth" })
    const nameW = Math.max(6, innerW - label.length - 2)
    canvas.textClipped(pad + 2, row, server.name, nameW, { fg: pal.text, bg: pal.panelAlt })
    canvas.textClipped(x + w - label.length - 1, row, label, label.length, {
      fg: server.status === "connected" ? pal.muted : color,
      bg: pal.panelAlt,
    })
    if (options.onMcp) {
      const name = server.name
      options.hits?.push({ x, y: row, w, h: 1, label: `MCP ${name}`, onClick: () => options.onMcp?.(name) })
    }
    row++
  }
  if (state.mcp.length === 0 && row < bottom) put("sin servidores", { fg: pal.faint })
  if (row < bottom) {
    const linkLabel = "› abrir panel MCP"
    canvas.textClipped(pad, row, linkLabel, innerW, { fg: pal.link, bg: pal.panelAlt, underline: true })
    if (options.onOpenMcp) options.hits?.push({ x: pad, y: row, w: stringWidth(linkLabel), h: 1, label: "Abrir panel MCP", onClick: options.onOpenMcp })
    row++
  }

  row++
  put("Sesión", { fg: pal.sakura, bold: true })
  put(state.sessionID ?? "nueva", { fg: pal.muted })
  put(`${stats.mode} · ${state.messages.length} mensajes`, { fg: pal.faint })

  // Mini bonsái en la parte inferior si hay espacio.
  const bonsaiY = bottom - BONSAI_SIZE.h
  if (bonsaiY > row + 1) {
    drawBonsai(canvas, pal, pad, bonsaiY)
    if (bonsaiY - 1 > row) {
      canvas.textClipped(pad + BONSAI_SIZE.w + 2, bonsaiY + 1, "bonsái", 8, { fg: pal.faint, bg: pal.panelAlt })
    }
  }
}

// ── Home (logo + bonsai + prompt + recent sessions + big tree) ───────────

export function homeTreeRect(pal_width: number, rect: Rect): Rect {
  const treeW = Math.min(48, Math.max(30, Math.floor(pal_width * 0.36)))
  return { x: rect.w - treeW - 1, y: rect.y, w: treeW, h: Math.min(rect.h, Math.max(8, Math.floor(treeW * 0.62))) }
}

export interface HomeOptions {
  hits?: HitRegion[]
  onSession?: (session: Session) => void
  onOpenSessions?: () => void
  onMention?: () => void
}

export function drawHome(canvas: Canvas, state: State, app: LunesApp, pal: Palette, rect: Rect, options: HomeOptions = {}): void {
  const { x, y, w, h } = rect
  const treeRect = homeTreeRect(w, rect)
  const treeW = treeRect.w
  const leftW = w - treeW - 2
  const contentW = Math.min(leftW - 4, 74)
  const lx = x + Math.max(2, Math.floor((leftW - contentW) / 2))
  let row = y + 1

  for (const logoLine of LUNES_LOGO) {
    if (row >= y + h) break
    let col = lx
    for (const ch of logoLine) {
      if (ch === "█") {
        const color =
          col < lx + 5 ? pal.sakuraLight : col < lx + 11 ? pal.sakura : col < lx + 17 ? pal.sakuraMid : col < lx + 23 ? pal.sakuraDeep : pal.sakura
        canvas.set(col, row, ch, { fg: color, bg: pal.sky, bold: true })
      }
      col++
    }
    row++
  }
  if (row < y + h) canvas.hline(lx, row, 29, "━", { fg: pal.moss, bg: pal.sky })
  // Mini bonsái a la derecha del logo (sin pisar la línea de tagline de 37 columnas).
  const bonsaiX = lx + 38
  if (bonsaiX + BONSAI_SIZE.w <= x + leftW && y + 1 + BONSAI_SIZE.h < y + h) {
    drawBonsai(canvas, pal, bonsaiX, y + 1)
  }
  row++
  row++
  if (row < y + h) canvas.textClipped(lx, row++, "Local Unified Neural Execution System", contentW, { fg: pal.text, bg: pal.sky, bold: true })
  if (row < y + h) {
    const modeLabel = app.permissions.getMode()
    const modeText = modeLabel === "ask" ? "Preguntar siempre" : modeLabel === "full" ? "Completos" : "Intermedio"
    canvas.textClipped(lx, row++, `v0.1.0 · ${app.provider.name} · ${app.model.name} · effort: ${effortShortLabel(app.getEffort())} · permisos: ${modeText}`, contentW, { fg: pal.muted, bg: pal.sky })
  }
  row++

  if (row + 2 < y + h) {
    canvas.fill(lx, row, contentW, 2, { bg: pal.panel })
    canvas.set(lx + 2, row, "❯", { fg: pal.sakura, bg: pal.panel, bold: true })
    const textX = lx + 4
    const maxInput = contentW - 6
    if (state.input.length === 0) {
      if (!state.busy) canvas.set(textX, row, "▌", { fg: pal.sakura, bg: pal.panel })
      canvas.textClipped(textX + 1, row, "Describe una tarea para L.U.N.E.S. …", maxInput - 1, { fg: pal.faint, bg: pal.panel })
    } else {
      drawInputWithCursor(canvas, textX, row, state.input, state.inputCursor, maxInput, { fg: pal.text, bg: pal.panel }, { fg: pal.sakura, bg: pal.panel })
    }
    const rightHint = "@ skills · / comandos"
    const activeAgent = state.sessionID ? (state.sessions.find((entry: Session) => entry.id === state.sessionID)?.agent ?? state.agentMode) : state.agentMode
    canvas.textClipped(textX, row + 1, `${activeAgent} · ${app.provider.name} · ${app.model.name} · effort ${effortShortLabel(app.getEffort())}`, Math.max(8, contentW - rightHint.length - 6), { fg: pal.muted, bg: pal.panel })
    canvas.textClipped(lx + contentW - rightHint.length - 2, row + 1, rightHint, rightHint.length, { fg: pal.faint, bg: pal.panel })
    row += 3
  }

  if (state.sessions.length > 0 && row + 2 < y + h) {
    canvas.textClipped(lx, row++, "Sesiones recientes", contentW, { fg: pal.sakura, bg: pal.sky, bold: true })
    const maxRows = Math.min(5, y + h - row - 1)
    for (const session of state.sessions.slice(0, maxRows)) {
      if (row >= y + h) break
      const meta = `${timeAgo(session.updatedAt)} · ${formatTokens(session.tokens.input + session.tokens.output)}`
      const metaWidth = stringWidth(meta)
      const titleW = Math.max(8, contentW - metaWidth - 4)
      canvas.set(lx, row, "❀", { fg: pal.sakura, bg: pal.sky })
      canvas.textClipped(lx + 2, row, session.title, titleW, { fg: pal.text, bg: pal.sky })
      canvas.textClipped(lx + contentW - metaWidth, row, meta, metaWidth, { fg: pal.faint, bg: pal.sky })
      if (options.onSession) {
        const target = session
        options.hits?.push({ x: lx, y: row, w: contentW, h: 1, label: `Abrir ${session.title}`, onClick: () => options.onSession?.(target) })
      }
      row++
    }
  }

  drawSakuraTree(canvas, pal, treeRect, Date.now(), 11)
  drawMoon(canvas, pal, rect.x + rect.w - 11, rect.y + 1)
}

// ── Dialogs (borderless, reference-style) ────────────────────────────────

export interface DialogRow {
  label: string
  hint?: string
  section?: string
  active?: boolean
  selected?: boolean
  onClick?: () => void
}

export interface ListDialogOptions {
  title: string
  search: string
  rows: DialogRow[]
  footer: string
  body: Rect
  hits?: HitRegion[]
  onClose?: () => void
}

/** Flat list dialog with title, search, sections, scroll window and footer. */
export function drawListDialog(canvas: Canvas, pal: Palette, options: ListDialogOptions): void {
  const width = Math.min(88, canvas.width - 6)
  const maxVisible = Math.min(12, Math.max(3, options.body.h - 7))
  const height = Math.min(options.body.h, maxVisible + 5)
  const x = Math.floor((canvas.width - width) / 2)
  const y = options.body.y + Math.max(0, Math.min(options.body.y + options.body.h - height, Math.floor(options.body.h * 0.1)))
  canvas.fill(x, y, width, height, { bg: pal.panelHigh })

  canvas.textClipped(x + 2, y, options.title, width - 12, { fg: pal.text, bold: true, bg: pal.panelHigh })
  canvas.textClipped(x + width - 8, y, "esc ✕", 6, { fg: pal.muted, bg: pal.panelHigh })
  if (options.onClose) {
    options.hits?.push({ x: x + width - 8, y, w: 6, h: 1, label: "Cerrar", onClick: options.onClose })
  }
  canvas.textClipped(x + 2, y + 1, options.search || "Buscar…", width - 4, { fg: options.search ? pal.text : pal.faint, bg: pal.panelHigh })

  const rows = options.rows
  if (rows.length === 0) {
    canvas.textClipped(x + 2, y + 3, "Sin coincidencias", width - 4, { fg: pal.faint, bg: pal.panelHigh })
  }
  const selectedRow = Math.max(0, rows.findIndex((row) => row.selected))
  const visibleRows = height - 5
  const start = rows.length > visibleRows ? Math.max(0, Math.min(rows.length - visibleRows, selectedRow - Math.floor(visibleRows / 2))) : 0
  for (let i = 0; i < Math.min(visibleRows, rows.length - start); i++) {
    const rowData = rows[start + i]!
    const row = y + 3 + i
    if (rowData.selected) {
      canvas.fill(x + 1, row, width - 2, 1, { bg: pal.sakura })
      canvas.textClipped(x + 2, row, rowData.label, width - 4, { fg: pal.inverseText, bg: pal.sakura, bold: true })
      if (rowData.hint) {
        const hintW = Math.min(stringWidth(rowData.hint), Math.max(0, width - 6 - stringWidth(rowData.label)))
        if (hintW > 3) canvas.textClipped(x + width - 2 - hintW, row, rowData.hint, hintW, { fg: pal.inverseText, bg: pal.sakura })
      }
    } else if (rowData.section) {
      canvas.textClipped(x + 2, row, rowData.section, width - 4, { fg: pal.sakura, bg: pal.panelHigh, bold: true })
    } else {
      canvas.textClipped(x + 2, row, rowData.label, width - 4, {
        fg: rowData.active ? pal.sakura : pal.text,
        bg: pal.panelHigh,
        bold: Boolean(rowData.active),
      })
      if (rowData.hint) {
        const hintW = Math.min(stringWidth(rowData.hint), Math.max(0, width - 6 - stringWidth(rowData.label)))
        if (hintW > 3) canvas.textClipped(x + width - 2 - hintW, row, rowData.hint, hintW, { fg: pal.faint, bg: pal.panelHigh })
      }
    }
    if (rowData.onClick && !rowData.section) {
      const onClick = rowData.onClick
      options.hits?.push({ x: x + 1, y: row, w: width - 2, h: 1, label: rowData.label, onClick })
    }
  }
  canvas.textClipped(x + 2, y + height - 1, options.footer, width - 4, { fg: pal.faint, bg: pal.panelHigh })
}

/** Build dialog rows from palette items (sections become header rows). */
export function paletteRows(items: PaletteItem[], selected: number, onPick?: (item: PaletteItem) => void): DialogRow[] {
  const rows: DialogRow[] = []
  let lastSection = ""
  items.forEach((item, index) => {
    const section = item.section ?? ""
    if (section && section !== lastSection) {
      rows.push({ label: section, section })
      lastSection = section
    }
    rows.push({
      label: item.label,
      hint: item.hint,
      selected: index === selected,
      active: false,
      onClick: onPick ? () => onPick(item) : undefined,
    })
  })
  return rows
}

export function drawPalette(
  canvas: Canvas,
  state: State,
  pal: Palette,
  items: PaletteItem[],
  body: Rect,
  options: { hits?: HitRegion[]; onPick?: (item: PaletteItem) => void; onClose?: () => void } = {},
): void {
  drawListDialog(canvas, pal, {
    title: "Comandos",
    search: state.palette?.query ? `Buscar: ${state.palette.query}` : "Buscar…",
    rows: paletteRows(items, state.palette?.selected ?? 0, options.onPick),
    footer: `↑↓ navegar · enter ejecutar · esc cerrar · ${items.length} opciones`,
    body,
    hits: options.hits,
    onClose: options.onClose,
  })
}

export function filterModelChoices(items: ModelChoice[], query: string): ModelChoice[] {
  const q = query.trim().toLowerCase()
  return items.filter((item) => !q || `${item.name} ${item.id} ${item.providerName}`.toLowerCase().includes(q))
}

export function drawModelPicker(
  canvas: Canvas,
  state: State,
  pal: Palette,
  body: Rect,
  options: { hits?: HitRegion[]; onPick?: (item: ModelChoice) => void; onClose?: () => void } = {},
): void {
  const picker = state.modelPicker
  if (!picker) return
  const filtered = filterModelChoices(picker.items, picker.query)
  const rows: DialogRow[] = []
  let lastProvider = ""
  filtered.forEach((item, index) => {
    if (item.providerName !== lastProvider) {
      rows.push({ label: item.providerName, section: item.providerName })
      lastProvider = item.providerName
    }
    rows.push({
      label: `${item.active ? "❀" : "○"} ${item.name}`,
      hint: `${formatTokens(item.contextWindow)} ctx · ${item.id}`,
      selected: index === picker.selected,
      active: item.active,
      onClick: options.onPick ? () => options.onPick?.(item) : undefined,
    })
  })
  drawListDialog(canvas, pal, {
    title: "Seleccionar modelo",
    search: picker.query ? `Buscar: ${picker.query}` : "Buscar…",
    rows,
    footer: `↑↓ navegar · enter seleccionar · esc cerrar · ${filtered.length} modelos`,
    body,
    hits: options.hits,
    onClose: options.onClose,
  })
}

export function filterSessions(sessions: Session[], query: string): Session[] {
  const q = query.trim().toLowerCase()
  if (!q) return sessions
  return sessions.filter((session) => `${session.title} ${session.id} ${session.agent}`.toLowerCase().includes(q))
}

/** Quick conversation switcher (Ctrl+E). Row 0 is always "Nueva conversación". */
export function drawSessionSwitcher(
  canvas: Canvas,
  state: State,
  pal: Palette,
  body: Rect,
  options: { hits?: HitRegion[]; onPick?: (session: Session | null) => void; onClose?: () => void } = {},
): void {
  const switcher = state.sessionSwitcher
  if (!switcher) return
  const filtered = filterSessions(state.sessions, switcher.query)
  const rows: DialogRow[] = [
    {
      label: "+ Nueva conversación",
      hint: "ctrl+n",
      selected: switcher.selected === 0,
      onClick: options.onPick ? () => options.onPick?.(null) : undefined,
    },
  ]
  filtered.forEach((session, index) => {
    const active = session.id === state.sessionID
    const tokens = session.tokens.input + session.tokens.output
    rows.push({
      label: `${active ? "❀" : "○"} ${session.title}`,
      hint: `${timeAgo(session.updatedAt)} · ${formatTokens(tokens)} tok`,
      selected: switcher.selected === index + 1,
      active,
      onClick: options.onPick ? () => options.onPick?.(session) : undefined,
    })
  })
  drawListDialog(canvas, pal, {
    title: "Conversaciones",
    search: switcher.query ? `Buscar: ${switcher.query}` : "Buscar conversación…",
    rows,
    footer: `↑↓ navegar · enter abrir · esc cerrar · ${filtered.length} conversación(es)`,
    body,
    hits: options.hits,
    onClose: options.onClose,
  })
}

export function filterMentionSkills(skills: Skill[], query: string): Skill[] {
  const q = query.trim().toLowerCase()
  const active = skills.filter((skill) => skill.status === "active")
  if (!q) return active
  return active.filter((skill) => `${skill.name} ${skill.description}`.toLowerCase().includes(q))
}

export interface CommandPickerOptions {
  hits?: HitRegion[]
  onPick?: (item: PickerOption) => void
  onClose?: () => void
}

/** Compact picker for effort levels and agents (opened from the action bar or /effort, /agents). */
export function drawCommandPicker(canvas: Canvas, state: State, pal: Palette, body: Rect, options: CommandPickerOptions = {}): void {
  const picker = state.picker
  if (!picker) return
  const selected = Math.max(0, Math.min(picker.selected, Math.max(0, picker.items.length - 1)))
  const rows: DialogRow[] = picker.items.map((item, index) => ({
    label: `${item.active ? "❀" : "○"} ${item.label}`,
    hint: item.hint,
    selected: index === selected,
    active: Boolean(item.active),
    onClick: options.onPick ? () => options.onPick?.(item) : undefined,
  }))
  drawListDialog(canvas, pal, {
    title: picker.kind === "effort" ? "Esfuerzo de razonamiento (effort)" : "Agente de la conversación",
    search: picker.kind === "effort" ? "El esfuerzo se envía al modelo como reasoning_effort" : "Cambia entre Build, Plan, general y explore",
    rows,
    footer: `↑↓ navegar · enter seleccionar · esc cerrar · ${picker.items.length} opciones`,
    body,
    hits: options.hits,
    onClose: options.onClose,
  })
}

/** "@" skill picker: lists every active skill (all of them, not a subset). */
export function drawMentionPicker(
  canvas: Canvas,
  state: State,
  pal: Palette,
  body: Rect,
  options: { hits?: HitRegion[]; onPick?: (skill: Skill) => void; onClose?: () => void } = {},
): void {
  const mention = state.mention
  if (!mention) return
  const filtered = filterMentionSkills(state.skills, mention.query)
  const selected = Math.max(0, Math.min(mention.selected, Math.max(0, filtered.length - 1)))
  const rows: DialogRow[] = filtered.map((skill, index) => ({
    label: `❀ ${skill.name}`,
    hint: clipText(skill.description, 48),
    selected: index === selected,
    onClick: options.onPick ? () => options.onPick?.(skill) : undefined,
  }))
  drawListDialog(canvas, pal, {
    title: `Mencionar skill (@${mention.query})`,
    search: mention.query ? `Filtrar: @${mention.query}` : "Escribe para filtrar skills…",
    rows,
    footer: `↑↓ navegar · enter insertar · esc cerrar · ${filtered.length} de ${state.skills.length} skills`,
    body,
    hits: options.hits,
    onClose: options.onClose,
  })
}

// ── Modals ─────────────────────────────────────────────────────────────────

/** Text with a caret glyph inserted at `cursor`; optionally masked with bullets. */
function caretText(value: string, cursor: number, mask = false): string {
  const chars = [...value].map((ch) => (mask ? "•" : ch))
  const pos = Math.max(0, Math.min(chars.length, cursor))
  chars.splice(pos, 0, "▌")
  return chars.join("")
}

export interface ModalOptions {
  hits?: HitRegion[]
  onPermission?: (index: number) => void
  onConfirm?: (ok: boolean) => void
  onSubmit?: () => void
  onClose?: () => void
  onPickOption?: (option: string) => void
  onScroll?: (delta: number) => void
}

export function drawModal(canvas: Canvas, modal: Modal, pal: Palette, options: ModalOptions = {}): void {
  const width = Math.min(84, canvas.width - 6)
  const innerW = width - 4
  let title = ""
  let body: Line[] = []
  let hint = ""
  const footerHits: Array<{ label: string; x: number; w: number; onClick: () => void }> = []

  if (modal.kind === "permission") {
    title = "❀ permiso requerido"
    const optionList = ["Permitir una vez", "Permitir siempre (esta sesión)", "Rechazar"]
    const optionsLines: Line[] = optionList.map((label, index) => ({
      text: `${index === modal.selected ? "❀ " : "  "}${label}`,
      fg: index === modal.selected ? pal.inverseText : pal.text,
      bg: index === modal.selected ? pal.sakura : pal.panelHigh,
      bold: index === modal.selected,
      onClick: options.onPermission ? () => options.onPermission?.(index) : undefined,
    }))
    body = [
      { text: modal.request.description, fg: pal.text, bold: true },
      { text: `${modal.request.tool}: ${modal.request.pattern}`, fg: pal.muted },
      { text: "" },
      ...optionsLines,
    ]
    hint = "↑↓ elegir · enter confirmar · y permitir · n rechazar · clic en una opción"
  } else if (modal.kind === "question") {
    title = "❀ L.U.N.E.S. pregunta"
    body = [
      ...wrapped(modal.question, innerW - 2, { fg: pal.text, bold: true }),
      ...(modal.options?.length
        ? [
            { text: "", fg: pal.text },
            ...modal.options.map((option) => ({
              text: `• ${option}`,
              fg: pal.sakura,
              onClick: options.onPickOption ? () => options.onPickOption?.(option) : undefined,
            })),
          ]
        : []),
      { text: "", fg: pal.text },
      { text: `❯ ${caretText(modal.value, modal.cursor)}`, fg: pal.text },
    ]
    hint = "enter responder · esc cancelar · clic en una opción sugerida"
  } else if (modal.kind === "input") {
    title = `❀ ${modal.title}`
    body = [{ text: `❯ ${caretText(modal.value, modal.cursor)}`, fg: pal.text, bold: true }]
    hint = "enter guardar · esc cancelar"
    footerHits.push({ label: "Guardar", x: 2, w: 9, onClick: () => options.onSubmit?.() })
    footerHits.push({ label: "Cancelar", x: 13, w: 10, onClick: () => options.onClose?.() })
  } else if (modal.kind === "secret") {
    title = `❀ ${modal.title}`
    body = [
      { text: `❯ ${caretText(modal.value, modal.cursor, true)}`, fg: pal.text, bold: true },
      { text: modal.hint ?? "La clave se guarda solo en ~/.lunes/secrets.json; nunca se muestra ni se registra.", fg: pal.faint },
    ]
    hint = "enter guardar · esc cancelar"
    footerHits.push({ label: "Guardar", x: 2, w: 9, onClick: () => options.onSubmit?.() })
    footerHits.push({ label: "Cancelar", x: 13, w: 10, onClick: () => options.onClose?.() })
  } else if (modal.kind === "confirm") {
    title = `❀ ${modal.title}`
    body = [
      { text: "❀ Sí (y)", fg: pal.inverseText, bg: pal.sakura, bold: true, onClick: options.onConfirm ? () => options.onConfirm?.(true) : undefined },
      { text: "  No (n / esc)", fg: pal.text, onClick: options.onConfirm ? () => options.onConfirm?.(false) : undefined },
    ]
    hint = "y confirmar · n / esc cancelar · clic en una opción"
  } else {
    title = `❀ ${modal.title}`
    body = modal.lines.slice(modal.scroll).map((text) => ({ text, fg: pal.text }))
    const total = modal.lines.length
    hint = `↑↓ / pgup pgdn / rueda desplazar · esc cerrar · ${Math.min(total, modal.scroll + 1)}-${Math.min(total, modal.scroll + Math.max(0, Math.min(body.length, canvas.height - 12)))} de ${total}`
    footerHits.push({ label: "↑", x: 2, w: 3, onClick: () => options.onScroll?.(-5) })
    footerHits.push({ label: "↓", x: 5, w: 3, onClick: () => options.onScroll?.(5) })
    footerHits.push({ label: "Cerrar", x: 9, w: 8, onClick: () => options.onClose?.() })
  }
  const maxBody = Math.max(3, canvas.height - 12)
  const visibleBody = body.slice(0, Math.min(body.length, maxBody))
  const height = Math.min(canvas.height - 2, visibleBody.length + 4)
  const x = Math.floor((canvas.width - width) / 2)
  const y = Math.max(1, Math.floor((canvas.height - height) / 2))
  canvas.fill(x, y, width, height, { bg: pal.panelHigh })
  canvas.textClipped(x + 2, y, title, width - 4, { fg: pal.sakura, bg: pal.panelHigh, bold: true })
  drawLines(canvas, visibleBody, x + 2, y + 1, innerW, height - 3, pal.panelHigh, { hits: options.hits })
  const footerY = y + height - 1
  const buttonsWidth = footerHits.reduce((sum, hit) => sum + hit.w + 2, 0)
  canvas.textClipped(x + 2, footerY, hint, Math.max(4, width - buttonsWidth - 6), { fg: pal.faint, bg: pal.panelHigh })
  let buttonX = x + width - buttonsWidth - 1
  for (const hit of footerHits) {
    canvas.textClipped(buttonX, footerY, hit.label, hit.w, { fg: pal.link, bg: pal.panelHigh, underline: true, bold: true })
    options.hits?.push({ x: buttonX, y: footerY, w: hit.w, h: 1, label: hit.label, onClick: hit.onClick })
    buttonX += hit.w + 2
  }
}
