import { normalizeMcpStatus } from './mcp';
import type {
  AdiaOperation,
  AdiaStatus,
  AgentInfo,
  ApiKeyStatus,
  Command,
  CommandOutcome,
  EffortPayload,
  PermissionModeInfo,
  PermissionModePayload,
  Dispatcher,
  Health,
  InboxItem,
  Info,
  KanbanBoard,
  KanbanCard,
  KanbanEvent,
  LunesClient,
  McpLoginResult,
  McpServer,
  MemoryEntry,
  Message,
  ModelInfo,
  PermissionRequest,
  PermissionRule,
  PermissionsPayload,
  Provider,
  ServerConfig,
  Session,
  Skill,
  SkillProposal,
  ToolInfo,
} from './types';

export class ApiError extends Error {
  status: number;
  detail?: string;

  constructor(status: number, message: string, detail?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
  }
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  timeoutMs?: number;
}

interface RawResponse {
  ok: boolean;
  status: number;
  statusText: string;
  body: string;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function listOf<T>(value: unknown, ...keys: string[]): T[] {
  if (Array.isArray(value)) return value as T[];
  if (isRecord(value)) {
    for (const key of keys) {
      if (Array.isArray(value[key])) return value[key] as T[];
    }
    if (Array.isArray(value.items)) return value.items as T[];
    if (Array.isArray(value.data)) return value.data as T[];
  }
  return [];
}

export function pickEntity<T>(value: unknown, key: string): T | undefined {
  if (!isRecord(value)) return undefined;
  const nested = value[key];
  if (isRecord(nested)) return nested as T;
  if (typeof value.id === 'string') return value as T;
  return undefined;
}

/**
 * The L.U.N.E.S. server reports session usage as `{input, output}` (and a
 * numeric `cost`), while the UI consumes one total number. Accept both.
 */
export function normalizeSession(session: Session): Session {
  const raw = (session as { tokens?: unknown }).tokens;
  if (isRecord(raw)) {
    const input = Number(raw.input ?? 0) || 0;
    const output = Number(raw.output ?? 0) || 0;
    return { ...session, tokens: input + output };
  }
  return { ...session, tokens: typeof raw === 'number' && Number.isFinite(raw) ? raw : 0 };
}

export function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function joinUrl(base: string, path: string): string {
  return `${base.replace(/\/+$/, '')}${path}`;
}

function parseErrorMessage(raw: RawResponse): string {
  try {
    const parsed: unknown = JSON.parse(raw.body);
    if (isRecord(parsed)) {
      const message = parsed.message ?? parsed.error ?? parsed.detail;
      if (typeof message === 'string' && message.trim()) return message;
    }
  } catch {
    // not JSON
  }
  return raw.statusText || `HTTP ${raw.status}`;
}

async function fetchDirect(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<RawResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const body = await res.text();
    return { ok: res.ok, status: res.status, statusText: res.statusText, body };
  } catch (error) {
    const aborted = controller.signal.aborted;
    throw new ApiError(
      0,
      aborted ? 'El servidor tardó demasiado en responder' : 'No se pudo conectar con el servidor',
      error instanceof Error ? error.message : String(error),
    );
  } finally {
    clearTimeout(timer);
  }
}

export class HttpClient implements LunesClient {
  readonly mode = 'live' as const;
  private baseUrl: string;
  private token: string;

  constructor(baseUrl: string, token = '') {
    this.baseUrl = baseUrl;
    this.token = token;
  }

  private async request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    const url = joinUrl(this.baseUrl, path);
    const method = options.method ?? 'GET';
    const timeoutMs = options.timeoutMs ?? 15000;
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    if (this.token) headers['X-Lunes-Token'] = this.token;
    const body = options.body !== undefined ? JSON.stringify(options.body) : undefined;

    let raw: RawResponse;
    if (window.lunes) {
      try {
        raw = await window.lunes.http({ url, method, headers, body, timeoutMs });
      } catch (error) {
        throw new ApiError(
          0,
          'No se pudo conectar con el servidor',
          error instanceof Error ? error.message : String(error),
        );
      }
    } else {
      raw = await fetchDirect(url, { method, headers, body }, timeoutMs);
    }

    if (!raw.ok) throw new ApiError(raw.status, parseErrorMessage(raw), raw.body);
    if (!raw.body) return undefined as T;
    try {
      return JSON.parse(raw.body) as T;
    } catch {
      return raw.body as unknown as T;
    }
  }

  health(timeoutMs = 3000): Promise<Health> {
    return this.request<Health>('/api/health', { timeoutMs });
  }

  info(): Promise<Info> {
    return this.request<Info>('/api/info');
  }

  config(): Promise<ServerConfig> {
    return this.request<ServerConfig>('/api/config');
  }

  async providers(): Promise<Provider[]> {
    const data = await this.request<unknown>('/api/providers');
    return listOf<Provider>(data, 'providers');
  }

  async models(): Promise<ModelInfo[]> {
    const data = await this.request<unknown>('/api/models');
    return listOf<ModelInfo>(data, 'models');
  }

  async allModels(): Promise<ModelInfo[]> {
    const data = await this.request<unknown>('/api/models/all', { timeoutMs: 30000 });
    return listOf<Record<string, unknown>>(data, 'models').map((item) => ({
      ...(item as unknown as ModelInfo),
      provider: String(item.providerName ?? item.providerID ?? ''),
      providerID: String(item.providerID ?? ''),
      providerName: String(item.providerName ?? item.providerID ?? ''),
    }));
  }

  async agents(): Promise<AgentInfo[]> {
    const data = await this.request<unknown>('/api/agents');
    return listOf<AgentInfo>(data, 'agents');
  }

  async tools(): Promise<ToolInfo[]> {
    const data = await this.request<unknown>('/api/tools');
    return listOf<ToolInfo>(data, 'tools');
  }

  async sessions(): Promise<Session[]> {
    // Sin subagentes de /swarm: la UI principal muestra conversaciones, no sus sesiones hijas.
    const data = await this.request<unknown>('/api/sessions?excludeSubagents=1&limit=200');
    return listOf<Session>(data, 'sessions').map(normalizeSession);
  }

  async createSession(input: { title: string; agent?: string }): Promise<Session> {
    const data = await this.request<unknown>('/api/sessions', { method: 'POST', body: input });
    const session = pickEntity<Session>(data, 'session');
    if (session) return normalizeSession(session);
    return { id: `session-${Date.now()}`, title: input.title, agent: input.agent };
  }

  getSession(id: string): Promise<Session> {
    return this.request<Session>(`/api/sessions/${encodeURIComponent(id)}`);
  }

  updateSession(id: string, patch: { title?: string; agent?: string }): Promise<Session> {
    return this.request<Session>(`/api/sessions/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: patch,
    });
  }

  async deleteSession(id: string): Promise<void> {
    await this.request<unknown>(`/api/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  async messages(id: string): Promise<Message[]> {
    const data = await this.request<unknown>(`/api/sessions/${encodeURIComponent(id)}/messages`);
    return listOf<Message>(data, 'messages');
  }

  prompt(id: string, prompt: string, agent?: string, files?: string[]): Promise<{ runID: string }> {
    return this.request<{ runID: string }>(`/api/sessions/${encodeURIComponent(id)}/prompt`, {
      method: 'POST',
      body: { prompt, agent, files: files && files.length > 0 ? files : undefined },
    });
  }

  async inbox(id: string): Promise<InboxItem[]> {
    const data = await this.request<unknown>(`/api/sessions/${encodeURIComponent(id)}/inbox`);
    return listOf<InboxItem>(data, 'inbox');
  }

  async abort(id: string): Promise<void> {
    await this.request<unknown>(`/api/sessions/${encodeURIComponent(id)}/abort`, { method: 'POST' });
  }

  async compact(id: string): Promise<void> {
    await this.request<unknown>(`/api/sessions/${encodeURIComponent(id)}/compact`, {
      method: 'POST',
    });
  }

  exportSession(id: string): Promise<unknown> {
    return this.request<unknown>(`/api/sessions/${encodeURIComponent(id)}/export`);
  }

  async forkSession(id: string, messageID?: string): Promise<Session> {
    const data = await this.request<unknown>(`/api/sessions/${encodeURIComponent(id)}/fork`, {
      method: 'POST',
      body: messageID ? { messageID } : {},
    });
    const session = pickEntity<Session>(data, 'session');
    if (session) return session;
    return { id: `fork-${Date.now()}`, title: 'Sesión ramificada', parentID: id };
  }

  async importSession(payload: unknown): Promise<Session> {
    const data = await this.request<unknown>('/api/sessions/import', {
      method: 'POST',
      body: payload,
    });
    const session = pickEntity<Session>(data, 'session');
    if (session) return session;
    return { id: `import-${Date.now()}`, title: 'Sesión importada' };
  }

  async permissions(): Promise<PermissionsPayload> {
    const data = await this.request<unknown>('/api/permissions');
    const record = isRecord(data) ? data : {};
    return {
      rules: normalizeRules(record.rules ?? record.permissions),
      pending: listOf<PermissionRequest>(record.pending ?? [], 'requests'),
    };
  }

  async decidePermission(id: string, approved: boolean): Promise<void> {
    await this.request<unknown>(`/api/permissions/${encodeURIComponent(id)}`, {
      method: 'POST',
      body: { approved },
    });
  }

  async permissionMode(): Promise<PermissionModePayload> {
    const data = await this.request<unknown>('/api/permissions/mode');
    const record = isRecord(data) ? data : {};
    return {
      mode: typeof record.mode === 'string' ? record.mode : 'intermediate',
      modes: Array.isArray(record.modes) ? (record.modes as PermissionModeInfo[]) : [],
    };
  }

  async setPermissionMode(mode: string): Promise<{ mode: string }> {
    const data = await this.request<unknown>('/api/permissions/mode', {
      method: 'POST',
      body: { mode },
    });
    const record = isRecord(data) ? data : {};
    return { mode: typeof record.mode === 'string' ? record.mode : mode };
  }

  async apiKeys(): Promise<ApiKeyStatus[]> {
    const data = await this.request<unknown>('/api/keys');
    return listOf<ApiKeyStatus>(data, 'keys');
  }

  async setApiKey(providerID: string, apiKey: string): Promise<ApiKeyStatus | undefined> {
    const data = await this.request<unknown>(`/api/keys/${encodeURIComponent(providerID)}`, {
      method: 'PUT',
      body: { apiKey },
    });
    if (isRecord(data) && isRecord(data.status)) return data.status as unknown as ApiKeyStatus;
    return undefined;
  }

  async deleteApiKey(providerID: string): Promise<boolean> {
    const data = await this.request<unknown>(`/api/keys/${encodeURIComponent(providerID)}`, {
      method: 'DELETE',
    });
    return Boolean(isRecord(data) && data.removed);
  }

  async skills(): Promise<Skill[]> {
    const data = await this.request<unknown>('/api/skills');
    return listOf<Skill>(data, 'skills');
  }

  async skill(name: string): Promise<Skill> {
    const data = await this.request<unknown>(`/api/skills/${encodeURIComponent(name)}`);
    if (typeof data === 'string') return { name, content: data };
    if (isRecord(data)) {
      const nested = data.skill;
      if (isRecord(nested)) return nested as unknown as Skill;
      return { name, ...(data as Partial<Skill>) } as Skill;
    }
    return { name };
  }

  discoverSkills(): Promise<unknown> {
    return this.request<unknown>('/api/skills/discover', { method: 'POST' });
  }

  async skillProposals(): Promise<SkillProposal[]> {
    const data = await this.request<unknown>('/api/skills/proposals');
    return listOf<SkillProposal>(data, 'proposals');
  }

  async approveProposal(id: string): Promise<void> {
    await this.request<unknown>(`/api/skills/proposals/${encodeURIComponent(id)}/approve`, {
      method: 'POST',
    });
  }

  async rejectProposal(id: string): Promise<void> {
    await this.request<unknown>(`/api/skills/proposals/${encodeURIComponent(id)}/reject`, {
      method: 'POST',
    });
  }

  async memory(kind?: string): Promise<MemoryEntry[]> {
    const query = kind ? `?kind=${encodeURIComponent(kind)}` : '';
    const data = await this.request<unknown>(`/api/memory${query}`);
    return listOf<MemoryEntry>(data, 'entries', 'memory');
  }

  async addMemory(input: {
    content: string;
    section: string;
    kind?: string;
    importance?: number;
  }): Promise<MemoryEntry> {
    const data = await this.request<unknown>('/api/memory', { method: 'POST', body: input });
    const entry = pickEntity<MemoryEntry>(data, 'entry');
    return entry ?? { id: `memory-${Date.now()}`, ...input };
  }

  async deleteMemory(id: string): Promise<void> {
    await this.request<unknown>(`/api/memory/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  exportMemory(): Promise<unknown> {
    return this.request<unknown>('/api/memory/export');
  }

  importMemory(payload: unknown): Promise<unknown> {
    return this.request<unknown>('/api/memory/import', { method: 'POST', body: payload });
  }

  async kanban(): Promise<KanbanBoard> {
    const data = await this.request<unknown>('/api/kanban');
    const record = isRecord(data) ? data : {};
    const dispatcher = isRecord(record.dispatcher)
      ? (record.dispatcher as unknown as Dispatcher)
      : { running: false, intervalMs: 60000 };
    return {
      columns: Array.isArray(record.columns)
        ? (record.columns as unknown[]).map((column) =>
            typeof column === 'string' ? column : asString((column as Record<string, unknown>).id, 'backlog'),
          )
        : ['backlog', 'ready', 'in_progress', 'review', 'blocked', 'done'],
      cards: listOf<KanbanCard>(record.cards, 'cards'),
      stats: isRecord(record.stats) ? (record.stats as Record<string, number>) : undefined,
      dispatcher,
    };
  }

  async createCard(input: Partial<KanbanCard> & { title: string }): Promise<KanbanCard> {
    const data = await this.request<unknown>('/api/kanban/cards', { method: 'POST', body: input });
    return (
      pickEntity<KanbanCard>(data, 'card') ?? {
        id: `card-${Date.now()}`,
        status: 'backlog',
        ...input,
      }
    );
  }

  updateCard(id: string, patch: Partial<KanbanCard>): Promise<KanbanCard> {
    return this.request<KanbanCard>(`/api/kanban/cards/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: patch,
    });
  }

  async deleteCard(id: string): Promise<void> {
    await this.request<unknown>(`/api/kanban/cards/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  moveCard(id: string, status: string, reason?: string): Promise<KanbanCard> {
    return this.request<KanbanCard>(`/api/kanban/cards/${encodeURIComponent(id)}/move`, {
      method: 'POST',
      body: { status, reason },
    });
  }

  async cardEvents(id: string): Promise<KanbanEvent[]> {
    const data = await this.request<unknown>(`/api/kanban/cards/${encodeURIComponent(id)}/events`);
    return listOf<KanbanEvent>(data, 'events');
  }

  async cancelCard(id: string): Promise<void> {
    await this.request<unknown>(`/api/kanban/cards/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
    });
  }

  async dispatcher(
    action: 'start' | 'stop' | 'pause' | 'resume' | 'tick',
    intervalMs?: number,
  ): Promise<Dispatcher> {
    const data = await this.request<unknown>('/api/kanban/dispatcher', {
      method: 'POST',
      body: { action, ...(intervalMs ? { intervalMs } : {}) },
    });
    if (isRecord(data) && isRecord(data.dispatcher)) {
      return data.dispatcher as unknown as Dispatcher;
    }
    if (isRecord(data) && typeof data.running === 'boolean') return data as unknown as Dispatcher;
    return this.dispatcherStatus();
  }

  async dispatcherStatus(): Promise<Dispatcher> {
    const data = await this.request<unknown>('/api/kanban/dispatcher');
    if (isRecord(data) && isRecord(data.dispatcher)) {
      return data.dispatcher as unknown as Dispatcher;
    }
    return isRecord(data) ? (data as unknown as Dispatcher) : { running: false, intervalMs: 60000 };
  }

  async adiaOperations(): Promise<AdiaOperation[]> {
    const data = await this.request<unknown>('/api/adia/operations');
    return listOf<AdiaOperation>(data, 'operations');
  }

  async adiaStatus(): Promise<AdiaStatus> {
    const data = await this.request<unknown>('/api/adia/status');
    return isRecord(data) ? (data as AdiaStatus) : {};
  }

  invokeAdia(operation: string, params?: Record<string, unknown>): Promise<unknown> {
    return this.request<unknown>('/api/adia/invoke', {
      method: 'POST',
      body: { operation, params: params ?? {} },
    });
  }

  async mcp(): Promise<McpServer[]> {
    const data = await this.request<unknown>('/api/mcp');
    const raw = listOf<Record<string, unknown>>(data, 'servers', 'mcp');
    return raw
      .filter((item) => item && typeof item.name === 'string')
      .map((item) => {
        const status = normalizeMcpStatus(item.status, item.connected);
        const rawTools = item.tools;
        const tools = Array.isArray(rawTools)
          ? rawTools.map((tool) => String(tool))
          : typeof rawTools === 'number' && rawTools > 0
            ? Array.from({ length: Math.floor(rawTools) }, (_, index) => `tool-${index + 1}`)
            : [];
        return {
          name: String(item.name),
          status,
          tools,
          error: typeof item.error === 'string' ? item.error : undefined,
          lastConnectedAt:
            typeof item.lastConnectedAt === 'string'
              ? item.lastConnectedAt
              : typeof item.lastConnectedAt === 'number'
                ? new Date(item.lastConnectedAt).toISOString()
                : undefined,
        };
      });
  }

  async addMcpServer(input: string): Promise<McpServer[]> {
    await this.request<unknown>('/api/mcp/servers', { method: 'POST', body: { input } });
    return this.mcp();
  }

  async mcpReconnect(name: string): Promise<void> {
    await this.request<unknown>(`/api/mcp/${encodeURIComponent(name)}/reconnect`, {
      method: 'POST',
    });
  }

  async reconnectMcp(name: string): Promise<void> {
    await this.mcpReconnect(name);
  }

  async mcpLogin(name: string): Promise<McpLoginResult> {
    const data = await this.request<McpLoginResult>(`/api/mcp/${encodeURIComponent(name)}/login`, {
      method: 'POST',
      timeoutMs: 30000,
    });
    if (!data || typeof data.authorizationURL !== 'string') {
      throw new Error('El servidor no devolvió la URL de autorización');
    }
    return data;
  }

  async mcpLogout(name: string): Promise<void> {
    await this.request<unknown>(`/api/mcp/${encodeURIComponent(name)}/logout`, {
      method: 'POST',
    });
  }

  async answerQuestion(id: string, answer: string): Promise<void> {
    if (!answer) return;
    await this.request<unknown>(`/api/questions/${encodeURIComponent(id)}`, {
      method: 'POST',
      body: { answer },
    });
  }

  async commands(): Promise<Command[]> {
    const data = await this.request<unknown>('/api/commands');
    return listOf<Command>(data, 'commands')
      .filter((item) => item && typeof item.name === 'string')
      .map((item) => ({
        name: String(item.name).replace(/^\/+/, ''),
        description: typeof item.description === 'string' ? item.description : '',
        template: typeof item.template === 'string' ? item.template : undefined,
        kind: item.kind === 'skill' ? 'skill' : 'command',
        usage: typeof item.usage === 'string' ? item.usage : undefined,
        category: typeof item.category === 'string' ? item.category : undefined,
        aliases: Array.isArray(item.aliases) ? item.aliases.map(String) : undefined,
        args: item.args === true,
        builtin: item.builtin === true,
      }));
  }

  async setModel(providerID: string, modelID: string, sessionID?: string): Promise<ModelInfo> {
    const data = await this.request<unknown>('/api/model/set', {
      method: 'POST',
      body: { providerID, modelID, ...(sessionID ? { sessionID } : {}) },
      timeoutMs: 30000,
    });
    if (isRecord(data) && isRecord(data.model)) {
      return data.model as unknown as ModelInfo;
    }
    return { id: modelID, name: modelID, providerID };
  }

  async effort(): Promise<EffortPayload> {
    const data = await this.request<unknown>('/api/effort');
    const record = isRecord(data) ? data : {};
    return {
      effort: typeof record.effort === 'string' ? (record.effort as EffortPayload['effort']) : null,
      levels: Array.isArray(record.levels) ? (record.levels as EffortPayload['levels']) : [],
    };
  }

  async setEffort(effort: string | null): Promise<{ effort: string | null }> {
    const data = await this.request<unknown>('/api/effort', {
      method: 'POST',
      body: { effort },
    });
    const record = isRecord(data) ? data : {};
    return { effort: typeof record.effort === 'string' ? record.effort : null };
  }

  async workdir(): Promise<{ directory: string }> {
    const data = await this.request<unknown>('/api/workdir');
    const record = isRecord(data) ? data : {};
    return { directory: typeof record.directory === 'string' ? record.directory : '' };
  }

  async setWorkdir(directory: string): Promise<{ directory: string }> {
    const data = await this.request<unknown>('/api/workdir', {
      method: 'POST',
      body: { directory },
    });
    const record = isRecord(data) ? data : {};
    return { directory: typeof record.directory === 'string' ? record.directory : directory };
  }

  async runCommand(text: string, sessionID?: string): Promise<CommandOutcome> {
    const data = await this.request<unknown>('/api/commands/run', {
      method: 'POST',
      body: { text, ...(sessionID ? { sessionID } : {}) },
      timeoutMs: 120000,
    });
    const record = isRecord(data) ? data : {};
    return {
      handled: record.handled === true,
      ok: record.ok === true,
      command: typeof record.command === 'string' ? record.command : undefined,
      message: typeof record.message === 'string' ? record.message : '',
      action: typeof record.action === 'string' ? record.action : undefined,
      view: typeof record.view === 'string' ? record.view : undefined,
      title: typeof record.title === 'string' ? record.title : undefined,
      lines: Array.isArray(record.lines) ? record.lines.map(String) : undefined,
      data: isRecord(record.data) ? record.data : undefined,
    };
  }

  async undoSession(id: string): Promise<{ ok: boolean; message: string; removed?: number }> {
    const data = await this.request<unknown>(`/api/sessions/${encodeURIComponent(id)}/undo`, {
      method: 'POST',
    });
    const record = isRecord(data) ? data : {};
    return {
      ok: record.ok === true,
      message: typeof record.message === 'string' ? record.message : '',
      removed: typeof record.removed === 'number' ? record.removed : undefined,
    };
  }

  async redoSession(id: string): Promise<{ ok: boolean; message: string; restored?: number }> {
    const data = await this.request<unknown>(`/api/sessions/${encodeURIComponent(id)}/redo`, {
      method: 'POST',
    });
    const record = isRecord(data) ? data : {};
    return {
      ok: record.ok === true,
      message: typeof record.message === 'string' ? record.message : '',
      restored: typeof record.restored === 'number' ? record.restored : undefined,
    };
  }

  async askAside(id: string, question: string): Promise<{ answer: string }> {
    const data = await this.request<unknown>(`/api/sessions/${encodeURIComponent(id)}/btw`, {
      method: 'POST',
      body: { question },
      timeoutMs: 120000,
    });
    const record = isRecord(data) ? data : {};
    return { answer: typeof record.answer === 'string' ? record.answer : '' };
  }

  async reloadRuntime(): Promise<Record<string, unknown>> {
    const data = await this.request<unknown>('/api/reload', {
      method: 'POST',
      timeoutMs: 60000,
    });
    return isRecord(data) ? data : {};
  }
}

function normalizeRules(value: unknown): PermissionRule[] {
  if (Array.isArray(value)) return value as PermissionRule[];
  if (isRecord(value)) {
    return Object.entries(value).map(([key, action]) => {
      if (isRecord(action)) return { tool: key, ...action } as PermissionRule;
      return { tool: key, action: String(action) };
    });
  }
  return [];
}
