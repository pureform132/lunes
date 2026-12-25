/** Shared TUI state types (imported by components, views, render and the app loop). */
import type {
  ApiKeyStatus,
  KanbanCard,
  LunesEvent,
  McpServerState,
  MemoryEntry,
  Message,
  PermissionMode,
  PermissionRequest,
  ReasoningEffort,
  Session,
  Skill,
  TokenUsage,
} from "@lunes/core"
import type { Proposal } from "@lunes/autoskills"

export type View = "chat" | "sessions" | "kanban" | "memory" | "skills" | "models" | "mcp" | "permissions" | "keys" | "help"

export const VIEWS: Array<{ id: View; label: string; key: string }> = [
  { id: "chat", label: "Chat", key: "1" },
  { id: "sessions", label: "Sesiones", key: "2" },
  { id: "kanban", label: "Kanban", key: "3" },
  { id: "memory", label: "Memoria", key: "4" },
  { id: "skills", label: "Skills", key: "5" },
  { id: "models", label: "Modelos", key: "6" },
  { id: "mcp", label: "MCP", key: "7" },
  { id: "permissions", label: "Permisos", key: "8" },
  { id: "keys", label: "Claves", key: "9" },
  { id: "help", label: "Ayuda", key: "0" },
]

export interface PaletteItem {
  id: string
  label: string
  hint?: string
  section?: string
  run: () => void | Promise<void>
}

export interface PaletteState {
  query: string
  selected: number
  source: "ctrl-p" | "slash"
}

export interface ModelChoice {
  providerID: string
  providerName: string
  id: string
  name: string
  contextWindow: number
  supportsTools: boolean
  supportsReasoning: boolean
  active: boolean
}

export interface ModelPickerState {
  query: string
  selected: number
  items: ModelChoice[]
}

export interface SessionSwitcherState {
  query: string
  selected: number
}

export interface MentionState {
  /** Index of the "@" in state.input. */
  start: number
  query: string
  selected: number
}

export interface PickerOption {
  id: string
  label: string
  hint?: string
  active?: boolean
}

export interface CommandPickerState {
  kind: "effort" | "agents"
  selected: number
  items: PickerOption[]
}

/** One specialized subagent of a live /swarm turn. */
export interface SwarmAgentView {
  index: number
  total: number
  title: string
  role: string
  /** Base agent of the subtask: general | explore */
  agent: string
  /** Dynamic agent name created for this subtask (swarm-1-…). */
  dynamicAgent?: string
  childSessionID?: string
  status: "pending" | "running" | "done" | "error"
  startedAt?: number
  steps?: number
  ms?: number
  preview?: string
  error?: string
}

export interface SwarmView {
  total: number
  concurrency: number
  strategy?: string
  agents: SwarmAgentView[]
}

/** Live state of one in-flight turn (one per conversation, so several can run at once). */
export interface RunState {
  sessionID: string
  controller?: AbortController
  startedAt: number
  streamText: string
  streamReasoning: string
  toolLines: string[]
  liveUsage?: TokenUsage
  swarm?: SwarmView
}

export type Modal =
  | { kind: "permission"; request: PermissionRequest; selected: number; resolve: (approved: boolean | "always") => void }
  | { kind: "question"; question: string; options?: string[]; value: string; cursor: number; resolve: (answer: string | undefined) => void }
  | { kind: "input"; title: string; value: string; cursor: number; submit: (value: string) => void }
  | { kind: "secret"; title: string; hint?: string; value: string; cursor: number; submit: (value: string) => void }
  | { kind: "confirm"; title: string; submit: (ok: boolean) => void }
  | { kind: "detail"; title: string; lines: string[]; scroll: number }

export interface Stats {
  session?: Session
  /** Tokens of the current context (input of the last request), not cumulative. */
  contextTokens: number
  cacheRead: number
  cachePct: number
  /** Cumulative tokens billed in the session. */
  cumulativeTokens: number
  cost: number
  pct: number
  contextWindow: number
  mode: string
}

export interface State {
  view: View
  input: string
  inputCursor: number
  busy: boolean
  streamText: string
  streamReasoning: string
  toolLines: string[]
  status: string
  sessions: Session[]
  sessionID?: string
  messages: Message[]
  selected: number
  scroll: number
  cards: KanbanCard[]
  memory: MemoryEntry[]
  skills: Skill[]
  proposals: Proposal[]
  models: ModelChoice[]
  pending: PermissionRequest[]
  mcp: McpServerState[]
  keys: ApiKeyStatus[]
  permissionMode: PermissionMode
  /** Reasoning effort currently selected (undefined = provider default). */
  effort?: ReasoningEffort
  /** Agent used by the active conversation and by new ones ("build" | "plan" | …). */
  agentMode: string
  /** Conversation tabs shown in the header (close with the ✕ of each tab). */
  openTabs: string[]
  /** Session ids with an in-flight turn (several conversations can run at once). */
  busySessions: string[]
  /** Live /swarm panel of the active conversation (one entry per specialized subagent). */
  swarm?: SwarmView
  /** Whether the Sesiones view also lists swarm subagent sessions (off by default). */
  showSubagents?: boolean
  palette?: PaletteState
  modelPicker?: ModelPickerState
  sessionSwitcher?: SessionSwitcherState
  picker?: CommandPickerState
  mention?: MentionState
  modal?: Modal
  expandedCards: Set<string>
  showSidebar: boolean
  exitRequested: boolean
  controller?: AbortController
  startedAt: number
  lastRun?: { ms: number; output: number }
  liveUsage?: TokenUsage
  inputHistory: string[]
  historyIndex: number
  lastEvents: LunesEvent[]
}
