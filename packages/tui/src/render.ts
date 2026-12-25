/**
 * Full-frame composition shared by the live TUI, the preview renderer and the
 * QA scripts: sky → header → body (home / chat / list view) → petals → bursts
 * → composer → status → tabs → action bar → overlays (dialogs and modals).
 */
import type { LunesApp } from "@lunes/app"
import { effortShortLabel } from "@lunes/core"
import type { Canvas } from "./canvas"
import type { Palette } from "./theme"
import type { PaletteItem, State, Stats } from "./state"
import type { FrameActions } from "./actions"
import type { HitRegion } from "./richtext"
import type { PetalField, Rect } from "./garden"
import type { BurstField } from "./burst"
import { drawSky, isClearGap } from "./garden"
import { palette } from "./theme"
import {
  drawActionBar,
  drawCommandPicker,
  drawComposer,
  drawHeader,
  drawMentionPicker,
  drawModelPicker,
  drawModal,
  drawPalette,
  drawSessionSwitcher,
  drawStatusLine,
  drawViewTabs,
  homeTreeRect,
  permissionModeLabel,
  permissionModeShortLabel,
  sidebarTreeRect,
  type ActionChip,
} from "./components"
import { computeStats, drawChatOrHome, drawListView } from "./views"

export interface RenderOptions {
  time: number
  spinner: string
  animate: boolean
  hits?: HitRegion[]
  actions?: FrameActions
  petals?: PetalField
  bursts?: BurstField
  paletteItems?: PaletteItem[]
}

const SPINNER_FALLBACK = "⠋"

export function actionChips(state: State, app: LunesApp, isChat: boolean, actions: FrameActions): ActionChip[] {
  const chips: ActionChip[] = []
  if (!isChat) chips.push({ label: "← Chat", onClick: () => actions.goView?.("chat") })
  const activeAgent = state.sessionID ? (app.store.get(state.sessionID)?.agent ?? state.agentMode) : state.agentMode
  chips.push({ label: "❀ Comandos", onClick: actions.openPalette })
  chips.push({ label: "✦ Modelo", onClick: actions.openModelPicker })
  chips.push({ label: `✧ Esfuerzo: ${effortShortLabel(app.getEffort())}`, onClick: () => actions.openPicker?.("effort") })
  chips.push({
    label: activeAgent === "plan" ? "✎ Plan" : `✎ ${activeAgent === "build" ? "Build" : activeAgent.slice(0, 8)}`,
    active: activeAgent === "plan",
    onClick: actions.toggleAgentMode,
  })
  chips.push({ label: "≡ Chats", onClick: actions.openSessionsDialog })
  chips.push({ label: "+ Nueva", onClick: actions.newSession })
  chips.push({
    label: `◈ Permisos: ${permissionModeShortLabel(app.permissions.getMode())}`,
    active: app.permissions.getMode() === "full",
    onClick: actions.cyclePermissions,
  })
  chips.push({ label: "◐ Tema", onClick: actions.toggleTheme })
  chips.push({ label: "✕ Salir", onClick: actions.requestExit })
  return chips
}

export function contextDetails(state: State, app: LunesApp, stats: Stats): string[] {
  return [
    `Proveedor: ${app.provider.name} (${app.provider.id})`,
    `Modelo: ${app.model.name} (${app.model.id})`,
    `Esfuerzo de razonamiento (effort): ${effortShortLabel(app.getEffort())}`,
    `Ventana de contexto: ${stats.contextWindow.toLocaleString()} tokens`,
    `Contexto de la última petición: ${stats.contextTokens.toLocaleString()} tokens (${stats.pct.toFixed(1)}%)`,
    `Tokens servidos desde caché: ${stats.cacheRead.toLocaleString()} (${stats.cachePct.toFixed(1)}%)`,
    `Tokens acumulados de la sesión: ${stats.cumulativeTokens.toLocaleString()}`,
    `Coste acumulado: $${stats.cost.toFixed(4)}`,
    "",
    `Herramientas registradas: ${app.tools.list().length}`,
    `Skills activas: ${app.skills.list({ status: "active" }).length}`,
    `Memoria a largo plazo: ${app.memory.list().length} entradas`,
    `Modo de permisos: ${permissionModeLabel(app.permissions.getMode())}`,
    `Conversaciones: ${state.sessions.length}`,
    "",
    "El prompt estable (identidad + reglas + índice de skills + esquemas de las herramientas",
    "nucleares) se mantiene idéntico entre turnos para que el proveedor lo sirva desde caché.",
    "Las herramientas MCP se cargan bajo demanda con tool_search (catálogo compacto) y",
    "la memoria / skills activas se añaden al final del prompt.",
    "",
    "Secrets: las claves API se guardan en ~/.lunes/secrets.json o se leen de las",
    "variables de entorno del proveedor; nunca se muestran ni se registran.",
  ]
}

export function renderFrame(canvas: Canvas, state: State, app: LunesApp, options: RenderOptions): Stats {
  const pal: Palette = palette()
  const W = canvas.width
  const H = canvas.height
  const time = options.time
  const hits = options.hits
  const actions = options.actions ?? {}
  const spinner = options.spinner || SPINNER_FALLBACK

  const isChat = state.view === "chat"
  const isHome = isChat && state.messages.length === 0 && !state.busy && !state.streamText
  const bottom = isChat ? 5 : 3
  const bodyRect: Rect = { x: 0, y: 1, w: W, h: Math.max(4, H - 1 - bottom) }

  // Moon: visible in the garden area (top right) in dark mode; sun in light mode.
  const moon = isHome ? { x: Math.max(4, W - 12), y: 2 } : isChat ? { x: Math.max(4, W - 10), y: 2 } : undefined
  drawSky(canvas, pal, time, { moon })
  drawHeader(canvas, state, app, pal, {
    hits,
    onSession: actions.openSession,
    onNewSession: actions.newSession,
    onModelPicker: actions.openModelPicker,
    onCloseSession: actions.closeSessionTab,
  })

  let stats: Stats
  if (isChat) {
    stats = drawChatOrHome(canvas, state, app, pal, bodyRect, time, { hits, actions })
  } else {
    drawListView(canvas, state, app, pal, bodyRect, { hits, actions })
    stats = computeStats(state, app)
  }

  // Petals only fall in the garden (home sky / tree area), never over text.
  if (options.petals) {
    const regions: Rect[] = []
    if (isHome) regions.push(homeTreeRect(W, bodyRect))
    else if (isChat && state.showSidebar && W >= 104) {
      const sidebarW = Math.min(48, Math.max(34, Math.floor(W * 0.3)))
      regions.push(sidebarTreeRect({ x: W - sidebarW, y: bodyRect.y, w: sidebarW, h: bodyRect.h }))
    }
    const allowed = (col: number, row: number): boolean => {
      if (!isClearGap(canvas, col, row)) return false
      if (isHome && canvas.cellBg(col, row) === pal.sky) return true
      return regions.some((r) => col >= r.x && col < r.x + r.w && row >= r.y && row < r.y + r.h)
    }
    options.petals.render(canvas, pal, time, { density: options.animate ? 34 : 12, animate: options.animate, allowed })
  }

  if (options.bursts) options.bursts.render(canvas, pal, time)

  let y = H - bottom
  if (isChat) {
    drawComposer(canvas, state, app, pal, y, stats, { hits, onModelPicker: actions.openModelPicker })
    y += 2
  }
  drawStatusLine(canvas, state, app, pal, y, stats, spinner, {
    hits,
    onContext: () => {
      if (actions.openContext) actions.openContext()
      else actions.openDetail?.("Contexto y caché", contextDetails(state, app, stats))
    },
  })
  drawViewTabs(canvas, state, pal, y + 1, { hits, onView: actions.goView })
  drawActionBar(canvas, pal, y + 2, actionChips(state, app, isChat, actions), hits)

  // Overlays, from least to most modal. The blocker swallows clicks outside an
  // overlay so background chips/rows cannot fire while a dialog is open.
  const overlayOpen = Boolean(state.mention || state.palette || state.modelPicker || state.sessionSwitcher || state.picker || state.modal)
  if (overlayOpen) {
    hits?.push({
      x: 0,
      y: 0,
      w: W,
      h: H,
      label: "overlay",
      onClick: () => {
        if (state.mention) actions.closeMention?.()
        else if (state.palette) actions.closePalette?.()
        else if (state.modelPicker) actions.closeModelPicker?.()
        else if (state.sessionSwitcher) actions.closeSessionSwitcher?.()
        else if (state.picker) actions.closePicker?.()
      },
    })
  }
  if (state.mention) {
    drawMentionPicker(canvas, state, pal, bodyRect, {
      hits,
      onPick: actions.pickMention,
      onClose: actions.closeMention,
    })
  }
  if (state.palette) {
    drawPalette(canvas, state, pal, options.paletteItems ?? [], bodyRect, {
      hits,
      onPick: actions.pickPalette,
      onClose: actions.closePalette,
    })
  }
  if (state.modelPicker) {
    drawModelPicker(canvas, state, pal, bodyRect, {
      hits,
      onPick: actions.pickModel,
      onClose: actions.closeModelPicker,
    })
  }
  if (state.sessionSwitcher) {
    drawSessionSwitcher(canvas, state, pal, bodyRect, {
      hits,
      onPick: actions.pickSession,
      onClose: actions.closeSessionSwitcher,
    })
  }
  if (state.picker) {
    drawCommandPicker(canvas, state, pal, bodyRect, {
      hits,
      onPick: actions.pickOption,
      onClose: actions.closePicker,
    })
  }
  if (state.modal) {
    drawModal(canvas, state.modal, pal, {
      hits,
      onPermission: actions.modalPermission,
      onConfirm: actions.modalConfirm,
      onSubmit: actions.modalSubmit,
      onClose: actions.modalClose,
      onPickOption: actions.modalPickOption,
      onScroll: actions.modalScroll,
    })
  }
  return stats
}
