export type ViewId =
  | 'chat'
  | 'sessions'
  | 'kanban'
  | 'memory'
  | 'skills'
  | 'models'
  | 'permissions'
  | 'settings';

export interface Health {
  ok: boolean;
  name: string;
  version: string;
  uptimeMs: number;
}

export interface ModelRef {
  id: string;
  name?: string;
  contextWindow?: number;
}

export interface Info {
  name: string;
  version: string;
  platform?: string;
  arch?: string;
  directory?: string;
  provider?: string;
  model?: ModelRef;
  models?: number | unknown[];
  sessions?: number;
  skills?: number;
  memoryEntries?: number;
  agents?: number | string[];
  permissionMode?: string;
  effort?: string | null;
  maxSubagents?: number;
  maxSwarmConcurrency?: number;
  uptimeMs?: number;
  [key: string]: unknown;
}

export interface ModelInfo {
  id: string;
  name?: string;
  provider?: string;
  providerID?: string;
  providerName?: string;
  contextWindow?: number;
  maxOutput?: number;
  supportsTools?: boolean;
  supportsReasoning?: boolean;
  supportsVision?: boolean;
  active?: boolean;
  [key: string]: unknown;
}

export type ReasoningEffort = 'minimal' | 'low' | 'medium' | 'high' | 'max';

export interface EffortLevel {
  id: ReasoningEffort;
  label: string;
  short: string;
  description: string;
}

export interface EffortPayload {
  effort: ReasoningEffort | null;
  levels: EffortLevel[];
}

export interface CommandOutcome {
  handled: boolean;
  ok: boolean;
  command?: string;
  message: string;
  action?: string;
  view?: string;
  title?: string;
  lines?: string[];
  data?: Record<string, unknown>;
}

export interface AgentInfo {
  name: string;
  description?: string;
  mode?: string;
  model?: string;
  [key: string]: unknown;
}

export interface ToolInfo {
  name: string;
  description?: string;
  [key: string]: unknown;
}

export interface Session {
  id: string;
  title: string;
  parentID?: string;
  agent?: string;
  model?: string;
  createdAt?: string | number;
  updatedAt?: string | number;
  tokens?: number;
  cost?: number;
  messageCount?: number;
  directory?: string;
  [key: string]: unknown;
}

export type PartType =
  | 'text'
  | 'reasoning'
  | 'tool_call'
  | 'tool_result'
  | 'step_finish'
  | string;

export interface MessagePart {
  type: PartType;
  text?: string;
  tool?: string;
  name?: string;
  input?: unknown;
  output?: unknown;
  isError?: boolean;
  id?: string;
  callID?: string;
  state?: string;
  [key: string]: unknown;
}

export interface Message {
  id: string;
  role: 'user' | 'assistant' | 'system' | string;
  parts?: MessagePart[];
  content?: string;
  createdAt?: string | number;
  agent?: string;
  model?: string;
  tokens?: { input?: number; output?: number; cacheRead?: number; cacheWrite?: number };
  [key: string]: unknown;
}

export interface PermissionRule {
  tool?: string;
  pattern?: string;
  action: 'allow' | 'ask' | 'deny' | string;
  source?: string;
  [key: string]: unknown;
}

export interface PermissionRequest {
  id: string;
  tool: string;
  pattern?: string;
  description?: string;
  action?: string;
  sessionID?: string;
  createdAt?: string | number;
  [key: string]: unknown;
}

export interface InboxItem {
  id: string;
  sessionID: string;
  prompt: string;
  status: 'pending' | 'running' | 'done' | 'error' | 'cancelled' | string;
  mode?: string;
  createdAt?: number;
  startedAt?: number;
  finishedAt?: number;
  result?: string;
}

export interface PermissionsPayload {
  rules: PermissionRule[];
  pending: PermissionRequest[];
}

export interface PermissionModeInfo {
  id: 'ask' | 'intermediate' | 'full' | string;
  label: string;
  description: string;
}

export interface PermissionModePayload {
  mode: string;
  modes: PermissionModeInfo[];
}

export interface ApiKeyStatus {
  providerID: string;
  providerName: string;
  envVar?: string;
  configured: boolean;
  source: 'file' | 'env' | 'none' | string;
}

export interface Skill {
  name: string;
  description?: string;
  version?: string;
  enabled?: boolean;
  uses?: number;
  path?: string;
  content?: string;
  updatedAt?: string;
  [key: string]: unknown;
}

export interface SkillProposal {
  id: string;
  name?: string;
  description?: string;
  status?: string;
  createdAt?: string;
  content?: string;
  [key: string]: unknown;
}

export interface MemoryEntry {
  id: string;
  content: string;
  section?: string;
  kind?: string;
  importance?: number;
  createdAt?: string | number;
  updatedAt?: string | number;
  tokens?: number;
  [key: string]: unknown;
}

export type KanbanStatus =
  | 'backlog'
  | 'ready'
  | 'in_progress'
  | 'review'
  | 'blocked'
  | 'done';

export interface KanbanChecklistItem {
  text: string;
  done: boolean;
}

export interface KanbanCard {
  id: string;
  title: string;
  description?: string;
  prompt?: string;
  priority?: 'low' | 'medium' | 'high' | 'urgent' | string;
  labels?: string[];
  checklist?: Array<KanbanChecklistItem | string>;
  attempts?: number;
  sessionID?: string;
  status: KanbanStatus | string;
  createdAt?: string | number;
  updatedAt?: string | number;
  [key: string]: unknown;
}

export interface Dispatcher {
  running: boolean;
  paused?: boolean;
  intervalMs: number;
  active?: string | null;
  ticks?: number;
}

export interface KanbanBoard {
  columns: string[];
  cards: KanbanCard[];
  stats?: Record<string, number>;
  dispatcher: Dispatcher;
}

export interface KanbanEvent {
  id?: string;
  type?: string;
  message?: string;
  createdAt?: string | number;
  [key: string]: unknown;
}

export interface Provider {
  id?: string;
  name: string;
  models?: number | string[];
  env?: string[];
  apiKeyEnv?: string;
  configured?: boolean;
  status?: string;
  [key: string]: unknown;
}

export type McpStatus = 'connected' | 'connecting' | 'disabled' | 'error' | 'needs-auth';

export interface McpServer {
  name: string;
  status: McpStatus;
  error?: string;
  tools: string[];
  lastConnectedAt?: string;
}

export interface McpLoginResult {
  authorizationURL: string;
  redirectURI: string;
  expiresAt: number;
}

export interface Command {
  name: string;
  description: string;
  template?: string;
  kind: 'command' | 'skill';
  usage?: string;
  category?: string;
  aliases?: string[];
  args?: boolean;
  builtin?: boolean;
}

export interface AdiaOperation {
  name: string;
  description?: string;
  [key: string]: unknown;
}

export interface AdiaStatus {
  available?: boolean;
  operations?: number;
  [key: string]: unknown;
}

export type ServerConfig = Record<string, unknown>;

export interface LunesEvent {
  type: string;
  properties: Record<string, unknown>;
  timestamp?: number;
}

export interface Toast {
  id: number;
  title: string;
  description?: string;
  tone?: 'default' | 'accent' | 'error';
}

export interface Settings {
  serverUrl: string;
  token: string;
  reducedMotion: boolean;
  workdir: string;
  theme: 'light' | 'dark' | 'system';
}

export interface Connection {
  phase: 'connecting' | 'online' | 'demo' | 'error';
  health?: Health;
  info?: Info;
  error?: string;
  latencyMs?: number;
}

export type EventStatus = 'idle' | 'connecting' | 'open' | 'reconnecting';

export interface LunesClient {
  readonly mode: 'live' | 'demo';
  health(timeoutMs?: number): Promise<Health>;
  info(): Promise<Info>;
  config(): Promise<ServerConfig>;
  providers(): Promise<Provider[]>;
  models(): Promise<ModelInfo[]>;
  allModels(): Promise<ModelInfo[]>;
  agents(): Promise<AgentInfo[]>;
  tools(): Promise<ToolInfo[]>;
  sessions(): Promise<Session[]>;
  createSession(input: { title: string; agent?: string }): Promise<Session>;
  getSession(id: string): Promise<Session>;
  updateSession(id: string, patch: { title?: string; agent?: string }): Promise<Session>;
  deleteSession(id: string): Promise<void>;
  messages(id: string): Promise<Message[]>;
  prompt(id: string, prompt: string, agent?: string, files?: string[]): Promise<{ runID: string }>;
  inbox(id: string): Promise<InboxItem[]>;
  abort(id: string): Promise<void>;
  compact(id: string): Promise<void>;
  exportSession(id: string): Promise<unknown>;
  forkSession(id: string, messageID?: string): Promise<Session>;
  importSession(payload: unknown): Promise<Session>;
  permissions(): Promise<PermissionsPayload>;
  decidePermission(id: string, approved: boolean): Promise<void>;
  permissionMode(): Promise<PermissionModePayload>;
  setPermissionMode(mode: string): Promise<{ mode: string }>;
  apiKeys(): Promise<ApiKeyStatus[]>;
  setApiKey(providerID: string, apiKey: string): Promise<ApiKeyStatus | undefined>;
  deleteApiKey(providerID: string): Promise<boolean>;
  skills(): Promise<Skill[]>;
  skill(name: string): Promise<Skill>;
  discoverSkills(): Promise<unknown>;
  skillProposals(): Promise<SkillProposal[]>;
  approveProposal(id: string): Promise<void>;
  rejectProposal(id: string): Promise<void>;
  memory(kind?: string): Promise<MemoryEntry[]>;
  addMemory(input: {
    content: string;
    section: string;
    kind?: string;
    importance?: number;
  }): Promise<MemoryEntry>;
  deleteMemory(id: string): Promise<void>;
  exportMemory(): Promise<unknown>;
  importMemory(payload: unknown): Promise<unknown>;
  kanban(): Promise<KanbanBoard>;
  createCard(input: Partial<KanbanCard> & { title: string }): Promise<KanbanCard>;
  updateCard(id: string, patch: Partial<KanbanCard>): Promise<KanbanCard>;
  deleteCard(id: string): Promise<void>;
  moveCard(id: string, status: string, reason?: string): Promise<KanbanCard>;
  cardEvents(id: string): Promise<KanbanEvent[]>;
  cancelCard(id: string): Promise<void>;
  dispatcher(
    action: 'start' | 'stop' | 'pause' | 'resume' | 'tick',
    intervalMs?: number,
  ): Promise<Dispatcher>;
  dispatcherStatus(): Promise<Dispatcher>;
  adiaOperations(): Promise<AdiaOperation[]>;
  adiaStatus(): Promise<AdiaStatus>;
  invokeAdia(operation: string, params?: Record<string, unknown>): Promise<unknown>;
  mcp(): Promise<McpServer[]>;
  addMcpServer(input: string): Promise<McpServer[]>;
  mcpReconnect(name: string): Promise<void>;
  reconnectMcp(name: string): Promise<void>;
  mcpLogin(name: string): Promise<McpLoginResult>;
  mcpLogout(name: string): Promise<void>;
  answerQuestion(id: string, answer: string): Promise<void>;
  commands(): Promise<Command[]>;
  setModel(providerID: string, modelID: string, sessionID?: string): Promise<ModelInfo>;
  effort(): Promise<EffortPayload>;
  setEffort(effort: string | null): Promise<{ effort: string | null }>;
  workdir(): Promise<{ directory: string }>;
  setWorkdir(directory: string): Promise<{ directory: string }>;
  runCommand(text: string, sessionID?: string): Promise<CommandOutcome>;
  undoSession(id: string): Promise<{ ok: boolean; message: string; removed?: number }>;
  redoSession(id: string): Promise<{ ok: boolean; message: string; restored?: number }>;
  askAside(id: string, question: string): Promise<{ answer: string }>;
  reloadRuntime(): Promise<Record<string, unknown>>;
}
