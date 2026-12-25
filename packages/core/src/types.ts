/**
 * L.U.N.E.S. shared contracts. Every layer (agent, providers, tools, memory,
 * skills, kanban, server, clients) speaks these types and nothing else.
 */

export type ProviderKind = "openai-compatible" | "anthropic" | "mock"

export interface ModelInfo {
  id: string
  providerID: string
  name: string
  contextWindow: number
  outputLimit: number
  supportsTools: boolean
  supportsReasoning: boolean
  /** USD per 1M input tokens; 0 when the provider does not publish it. */
  inputPrice: number
  /** USD per 1M output tokens. */
  outputPrice: number
}

export interface ProviderConfig {
  id: string
  name: string
  kind: ProviderKind
  baseURL?: string
  /** Name of the environment variable holding the API key. */
  apiKeyEnv?: string
  models?: Record<string, Partial<ModelInfo>>
  enabled?: boolean
  headers?: Record<string, string>
  /** Fixed temperature for providers that reject other values (e.g. SubQ requires 1). */
  temperature?: number
  /** Prefix removed from remote model ids (e.g. Google returns "models/gemini-…"). */
  stripModelPrefix?: string
}

// ── Messages and parts ──────────────────────────────────────────────────────

export type PartType =
  | "text"
  | "reasoning"
  | "tool_call"
  | "tool_result"
  | "file"
  | "step_start"
  | "step_finish"
  | "error"

export interface TextPart {
  id: string
  type: "text"
  text: string
}
export interface ReasoningPart {
  id: string
  type: "reasoning"
  text: string
}
export interface ToolCallPart {
  id: string
  type: "tool_call"
  callID: string
  name: string
  arguments: Record<string, unknown>
}
export interface ToolResultPart {
  id: string
  type: "tool_result"
  callID: string
  name: string
  output: string
  isError?: boolean
  metadata?: Record<string, unknown>
}
export interface FilePart {
  id: string
  type: "file"
  path: string
  mime?: string
}
export interface StepPart {
  id: string
  type: "step_start" | "step_finish"
  reason?: string
  tokens?: TokenUsage
  cost?: number
}
export interface ErrorPart {
  id: string
  type: "error"
  error: string
}
export type Part =
  | TextPart
  | ReasoningPart
  | ToolCallPart
  | ToolResultPart
  | FilePart
  | StepPart
  | ErrorPart

export interface TokenUsage {
  input: number
  output: number
  reasoning?: number
  cacheRead?: number
  cacheWrite?: number
}

export type MessageRole = "user" | "assistant" | "system"

export interface Message {
  id: string
  sessionID: string
  role: MessageRole
  parts: Part[]
  createdAt: number
  parentID?: string
  providerID?: string
  modelID?: string
  tokens?: TokenUsage
  cost?: number
  error?: string
  metadata?: Record<string, unknown>
}

// ── Sessions ───────────────────────────────────────────────────────────────

export interface Session {
  id: string
  slug: string
  title: string
  directory: string
  parentID?: string
  agent: string
  providerID: string
  modelID: string
  createdAt: number
  updatedAt: number
  compactedAt?: number
  archived: boolean
  tokens: TokenUsage
  cost: number
  metadata: Record<string, unknown>
}

export interface SessionCreateInput {
  title?: string
  directory?: string
  parentID?: string
  agent?: string
  providerID?: string
  modelID?: string
  metadata?: Record<string, unknown>
}

// ── Tools ──────────────────────────────────────────────────────────────────

/** A minimal JSON Schema subset understood by providers and validated locally. */
export interface JsonSchema {
  type: "object" | "string" | "number" | "boolean" | "array" | "integer"
  description?: string
  properties?: Record<string, JsonSchema>
  required?: string[]
  items?: JsonSchema
  enum?: unknown[]
  default?: unknown
  additionalProperties?: boolean
  minimum?: number
  maximum?: number
}

export interface ToolResult {
  title?: string
  output: string
  metadata?: Record<string, unknown>
  isError?: boolean
}

export interface PermissionRequest {
  id: string
  sessionID: string
  tool: string
  pattern: string
  action: "allow" | "ask" | "deny"
  description: string
  createdAt: number
}

export interface ToolContext {
  sessionID: string
  messageID: string
  directory: string
  abort: AbortSignal
  agent: string
  /** Ask the client/user; resolves true when approved. */
  askPermission(request: Omit<PermissionRequest, "id" | "createdAt">): Promise<boolean>
  /** Emit a structured progress event. */
  progress(message: string): void
}

export interface ToolDefinition {
  id: string
  description: string
  parameters: JsonSchema
  execute(input: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult>
}

// ── Providers / streaming ──────────────────────────────────────────────────

export type ChatContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } }

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool"
  content: string | null | ChatContentPart[]
  toolCallID?: string
  toolCalls?: Array<{ id: string; name: string; arguments: string }>
  toolName?: string
}

export interface ChatRequest {
  model: string
  messages: ChatMessage[]
  tools?: Array<{ name: string; description: string; parameters: JsonSchema }>
  temperature?: number
  maxTokens?: number
  signal?: AbortSignal
  reasoning?: boolean
  /** Reasoning effort requested for this call (sent as `reasoning_effort`). */
  effort?: import("./effort").ReasoningEffort
}

export type ProviderChunk =
  | { type: "text"; text: string }
  | { type: "reasoning"; text: string }
  | { type: "tool_call"; index: number; id?: string; name?: string; arguments?: string }
  | { type: "usage"; usage: TokenUsage }
  | { type: "finish"; reason: string }
  | { type: "error"; error: string; retryable: boolean }

export interface Provider {
  readonly id: string
  readonly name: string
  readonly kind: ProviderKind
  models(): Promise<ModelInfo[]>
  stream(request: ChatRequest): AsyncGenerator<ProviderChunk>
}

// ── Agents ─────────────────────────────────────────────────────────────────

export type AgentMode = "primary" | "subagent" | "all"

export interface AgentDefinition {
  name: string
  description: string
  mode: AgentMode
  model?: string
  prompt?: string
  tools?: string[]
  temperature?: number
  steps?: number
}

// ── Events ─────────────────────────────────────────────────────────────────

export interface LunesEvent {
  type: string
  properties: Record<string, unknown>
  timestamp: number
}

// ── Permissions ────────────────────────────────────────────────────────────

export type PermissionAction = "allow" | "ask" | "deny"

export type PermissionMode = "ask" | "intermediate" | "full"

export interface PermissionModeInfo {
  id: PermissionMode
  label: string
  description: string
}

export interface PermissionRule {
  /** Glob for paths/commands, or "*" for every use of the tool. */
  pattern?: string
  action: PermissionAction
}

export type PermissionEntry = PermissionAction | PermissionRule[]

export interface PermissionsConfig {
  [tool: string]: PermissionEntry
}

// ── MCP ────────────────────────────────────────────────────────────────────

export interface McpLocalConfig {
  type: "local"
  command: string[]
  environment?: Record<string, string>
  enabled?: boolean
  timeout?: number
}
export interface McpRemoteConfig {
  type: "remote"
  url: string
  headers?: Record<string, string>
  enabled?: boolean
  timeout?: number
  /** Optional OAuth overrides when the server does not support dynamic registration. */
  oauth?: {
    clientID?: string
    clientSecret?: string
    scope?: string
    port?: number
  }
}
export type McpServerConfig = McpLocalConfig | McpRemoteConfig

export type McpStatus = "connected" | "connecting" | "disabled" | "error" | "needs-auth"

export interface McpServerState {
  name: string
  status: McpStatus
  error?: string
  tools: string[]
  resources: string[]
  prompts: string[]
  lastConnectedAt?: number
}

// ── Skills ─────────────────────────────────────────────────────────────────

export interface Skill {
  id: string
  name: string
  description: string
  content: string
  scope: "global" | "project" | "auto"
  path?: string
  version: number
  status: "active" | "draft" | "archived"
  createdAt: number
  updatedAt: number
  usageCount: number
  lastUsedAt?: number
}

export interface SkillFrontmatter {
  name: string
  description: string
  license?: string
  compatibility?: string
  metadata?: Record<string, string>
  "allowed-tools"?: string[]
}

// ── Memory ─────────────────────────────────────────────────────────────────

export type MemoryKind = "soul" | "memory"

export interface MemoryEntry {
  id: string
  kind: MemoryKind
  section: string
  content: string
  source: string
  importance: number
  createdAt: number
  updatedAt: number
  lastAccessedAt: number
  accessCount: number
  hash: string
}

// ── Kanban ─────────────────────────────────────────────────────────────────

export const KANBAN_COLUMNS = ["backlog", "ready", "in_progress", "review", "blocked", "done"] as const
export type KanbanStatus = (typeof KANBAN_COLUMNS)[number]

export interface KanbanChecklistItem {
  id: string
  text: string
  done: boolean
}

export interface KanbanCard {
  id: string
  boardID: string
  title: string
  description: string
  prompt: string
  status: KanbanStatus
  priority: number
  labels: string[]
  assignee?: string
  checklist: KanbanChecklistItem[]
  artifacts: Array<{ name: string; path: string; createdAt: number }>
  sessionID?: string
  attempts: number
  maxAttempts: number
  nextRetryAt?: number
  lockedBy?: string
  lockedAt?: number
  position: number
  createdAt: number
  updatedAt: number
}

export interface KanbanEvent {
  id: number
  cardID: string
  type: string
  from?: string
  to?: string
  data: Record<string, unknown>
  createdAt: number
}

export interface KanbanDispatchResult {
  cardID: string
  sessionID?: string
  status: KanbanStatus
  ok: boolean
  error?: string
}
