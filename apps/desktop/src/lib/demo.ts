import { emitLunesEvent } from './sse';
import {
  DEMO_ADIA_OPERATIONS,
  DEMO_AGENTS,
  DEMO_CARD_EVENTS,
  DEMO_CARDS,
  DEMO_COMMANDS,
  DEMO_CONFIG,
  DEMO_DISPATCHER,
  DEMO_HEALTH,
  DEMO_INFO,
  DEMO_MCP,
  DEMO_MEMORY,
  DEMO_MESSAGES,
  DEMO_MODELS,
  DEMO_PENDING_PERMISSIONS,
  DEMO_PERMISSION_RULES,
  DEMO_PROPOSALS,
  DEMO_PROVIDERS,
  DEMO_SESSIONS,
  DEMO_SKILLS,
  DEMO_TOOLS,
} from './demo-data';
import type {
  AdiaOperation,
  AdiaStatus,
  AgentInfo,
  ApiKeyStatus,
  Command,
  CommandOutcome,
  EffortLevel,
  EffortPayload,
  Dispatcher,
  PermissionModeInfo,
  PermissionModePayload,
  Health,
  InboxItem,
  Info,
  KanbanBoard,
  KanbanCard,
  KanbanEvent,
  LunesClient,
  McpServer,
  MemoryEntry,
  Message,
  ModelInfo,
  PermissionRequest,
  PermissionsPayload,
  Provider,
  ServerConfig,
  Session,
  Skill,
  SkillProposal,
  ToolInfo,
} from './types';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const delay = (ms = 160): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const DEMO_EXTRA_COMMANDS: Command[] = [
  { name: 'new', description: 'Crea una nueva conversación sin detener las que ya están trabajando.', kind: 'command', usage: '/new', builtin: true },
  { name: 'clear', description: 'Cierra la pestaña actual y abre una conversación nueva.', kind: 'command', usage: '/clear', builtin: true },
  { name: 'sessions', description: 'Abre el selector de conversaciones.', kind: 'command', usage: '/sessions', aliases: ['resume', 'continue'], builtin: true },
  { name: 'open', description: 'Abre la lista de conversaciones.', kind: 'command', usage: '/open', aliases: ['projects', 'project'], builtin: true },
  { name: 'rename', description: 'Renombra la conversación actual.', kind: 'command', usage: '/rename <título>', args: true, builtin: true },
  { name: 'undo', description: 'Deshace tu último mensaje y lo que vino después.', kind: 'command', usage: '/undo', builtin: true },
  { name: 'redo', description: 'Rehace lo último deshecho con /undo.', kind: 'command', usage: '/redo', builtin: true },
  { name: 'copy', description: 'Copia la última respuesta de L.U.N.E.S. al portapapeles.', kind: 'command', usage: '/copy', builtin: true },
  { name: 'find', description: 'Busca texto en los mensajes de la conversación.', kind: 'command', usage: '/find <texto>', args: true, builtin: true },
  { name: 'timeline', description: 'Muestra la línea de tiempo de tus mensajes.', kind: 'command', usage: '/timeline', builtin: true },
  { name: 'btw', description: 'Pregunta algo puntual sin añadirlo al historial.', kind: 'command', usage: '/btw <pregunta>', args: true, builtin: true },
  { name: 'editor', description: 'Abre el editor para escribir el mensaje.', kind: 'command', usage: '/editor', builtin: true },
  { name: 'models', description: 'Abre el selector de modelos.', kind: 'command', usage: '/models', builtin: true },
  { name: 'model', description: 'Cambia el modelo activo (proveedor/modelo[#effort]).', kind: 'command', usage: '/model <proveedor/modelo[#effort]>', args: true, builtin: true },
  { name: 'agents', description: 'Lista los agentes disponibles y el activo.', kind: 'command', usage: '/agents', builtin: true },
  { name: 'agent', description: 'Cambia el agente de la conversación.', kind: 'command', usage: '/agent <build|plan|general|explore>', args: true, builtin: true },
  { name: 'plan', description: 'Modo Plan: investiga y planifica sin modificar nada.', kind: 'command', usage: '/plan', builtin: true },
  { name: 'build', description: 'Modo Build: acceso completo a las herramientas.', kind: 'command', usage: '/build', builtin: true },
  { name: 'effort', description: 'Muestra o cambia el esfuerzo de razonamiento del modelo.', kind: 'command', usage: '/effort [minimal|low|medium|high|max|default]', args: true, aliases: ['variants', 'thinking'], builtin: true },
  { name: 'status', description: 'Muestra el estado actual.', kind: 'command', usage: '/status', builtin: true },
  { name: 'permissions', description: 'Muestra o cambia el modo de permisos.', kind: 'command', usage: '/permissions [ask|intermediate|full]', args: true, aliases: ['permission'], builtin: true },
  { name: 'connect', description: 'Abre las claves API y la conexión con proveedores.', kind: 'command', usage: '/connect', aliases: ['login', 'auth'], builtin: true },
  { name: 'themes', description: 'Cambia el tema (día / noche).', kind: 'command', usage: '/themes', aliases: ['theme'], builtin: true },
  { name: 'settings', description: 'Muestra los ajustes actuales.', kind: 'command', usage: '/settings', builtin: true },
  { name: 'reload', description: 'Recarga configuración, skills, plugins, catálogo y MCP.', kind: 'command', usage: '/reload', builtin: true },
  { name: 'restart', description: 'Reinicia en caliente el runtime.', kind: 'command', usage: '/restart', builtin: true },
  { name: 'debug', description: 'Muestra información de depuración.', kind: 'command', usage: '/debug', builtin: true },
  { name: 'plugins', description: 'Lista los plugins cargados.', kind: 'command', usage: '/plugins', builtin: true },
  { name: 'diff', description: 'Muestra el diff de git del proyecto.', kind: 'command', usage: '/diff [ruta]', args: true, builtin: true },
  { name: 'cd', description: 'Cambia el directorio de trabajo de la conversación.', kind: 'command', usage: '/cd <directorio>', args: true, builtin: true },
  { name: 'worktrees', description: 'Lista los worktrees de git.', kind: 'command', usage: '/worktrees', builtin: true },
  { name: 'terminal', description: 'Ejecuta un comando de shell en el proyecto.', kind: 'command', usage: '/terminal <comando>', args: true, builtin: true },
  { name: 'share', description: 'Genera una copia local para compartir (JSON + Markdown).', kind: 'command', usage: '/share', builtin: true },
  { name: 'unshare', description: 'Deja de compartir la conversación.', kind: 'command', usage: '/unshare', builtin: true },
  { name: 'init', description: 'Crea o actualiza AGENTS.md.', kind: 'command', usage: '/init', builtin: true },
  { name: 'pair', description: 'Muestra la URL del servidor local.', kind: 'command', usage: '/pair', aliases: ['web'], builtin: true },
  { name: 'update', description: 'Comprueba la versión y refresca el catálogo.', kind: 'command', usage: '/update', builtin: true },
  { name: 'highlights', description: 'Muestra las novedades de esta versión.', kind: 'command', usage: '/highlights', builtin: true },
  { name: 'details', description: 'Expande o contrae las tarjetas de herramientas.', kind: 'command', usage: '/details', builtin: true },
  { name: 'context', description: 'Muestra el contexto y la caché de la última petición.', kind: 'command', usage: '/context', builtin: true },
  { name: 'usage', description: 'Muestra el uso de tokens y coste.', kind: 'command', usage: '/usage', aliases: ['cost'], builtin: true },
  { name: 'stats', description: 'Estadísticas globales de sesiones, tokens y coste.', kind: 'command', usage: '/stats', builtin: true },
  { name: 'mcps', description: 'Abre la gestión de servidores MCP.', kind: 'command', usage: '/mcps', aliases: ['mcp'], builtin: true },
  { name: 'skills', description: 'Abre la lista de skills.', kind: 'command', usage: '/skills', builtin: true },
  { name: 'memory', description: 'Abre la memoria a largo plazo.', kind: 'command', usage: '/memory', builtin: true },
  { name: 'kanban', description: 'Abre el tablero Kanban.', kind: 'command', usage: '/kanban', builtin: true },
  { name: 'exit', description: 'Sale de la aplicación.', kind: 'command', usage: '/exit', aliases: ['quit', 'q'], builtin: true },
  { name: 'swarm', description: 'Despliega hasta 15 subagentes (máx. 5 a la vez) para dividir y resolver la tarea.', kind: 'command', usage: '/swarm <tarea>', args: true, builtin: true },
];

function textOf(prompt: string): string {
  const value = prompt.toLowerCase();
  if (value.includes('permiso')) {
    return 'He revisado la bandeja de permisos. Las solicitudes pendientes son dos: un comando de capturas y una escritura en Kanban. Ninguna regla se edita desde aquí: la tabla es de solo lectura y las decisiones se toman una a una.';
  }
  if (value.includes('kanban') || value.includes('tarjeta')) {
    return 'He revisado el tablero: hay una tarjeta en curso con dos intentos y una bloqueada por persistencia. El dispatcher está activo cada 60 s. Si quieres, fuerzo un tick y te cuento qué mueve.';
  }
  if (value.includes('memoria')) {
    return 'La memoria está en dos capas: Alma guarda identidad y principios; Memoria guarda contexto del proyecto. Ahora mismo suman unos 8 registros. Puedo consolidar duplicados o exportar el conjunto antes de tocar nada.';
  }
  if (value.includes('test') || value.includes('build') || value.includes('compila')) {
    return 'Ejecuté la comprobación del workspace: el build pasa. No hay errores de tipos y las capturas de las ocho vistas se generan sin desbordes. Si algo cambia, te digo exactamente qué vista se rompió.';
  }
  return 'Anotado. Reviso el contexto de la sesión y el estado del workspace, aplico el cambio más pequeño que resuelve el problema y te dejo una nota con lo que toqué. Si algo no encaja, te lo digo antes de inventar una solución.';
}

export class DemoClient implements LunesClient {
  readonly mode = 'demo' as const;

  private sessionsData: Session[] = clone(DEMO_SESSIONS);
  private messagesData: Record<string, Message[]> = clone(DEMO_MESSAGES);
  private cards: KanbanCard[] = clone(DEMO_CARDS);
  private dispatcherState: Dispatcher = { ...DEMO_DISPATCHER };
  private memoryData: MemoryEntry[] = clone(DEMO_MEMORY);
  private skillsData: Skill[] = clone(DEMO_SKILLS);
  private proposalsData: SkillProposal[] = clone(DEMO_PROPOSALS);
  private pending: PermissionRequest[] = clone(DEMO_PENDING_PERMISSIONS);
  private mcpData: McpServer[] = clone(DEMO_MCP);
  private permissionModeValue = 'intermediate';
  private effortValue: EffortPayload['effort'] = null;
  private workdirValue = DEMO_INFO.directory ?? '';
  private readonly effortLevels: EffortLevel[] = [
    { id: 'minimal', label: 'Mínimo', short: 'mín', description: 'Razonamiento mínimo: respuestas rápidas para tareas simples.' },
    { id: 'low', label: 'Bajo', short: 'bajo', description: 'Poco razonamiento: rápido, con algo de análisis.' },
    { id: 'medium', label: 'Medio', short: 'medio', description: 'Equilibrio entre velocidad y profundidad.' },
    { id: 'high', label: 'Alto', short: 'alto', description: 'Razonamiento profundo para tareas complejas.' },
    { id: 'max', label: 'Máximo', short: 'máx', description: 'El máximo esfuerzo de razonamiento que admita el modelo.' },
  ];
  private undoStack: Record<string, Message[][]> = {};
  private apiKeysData: ApiKeyStatus[] = [
    { providerID: 'subq', providerName: 'SubQ', envVar: 'SUBQ1_API_KEY', configured: true, source: 'env' },
    { providerID: 'nvidia', providerName: 'NVIDIA', envVar: 'NVIDIA_API_KEY', configured: true, source: 'env' },
    { providerID: 'google', providerName: 'Google', envVar: 'GEMINI_API_KEY', configured: false, source: 'none' },
  ];
  private readonly permissionModesData: PermissionModeInfo[] = [
    { id: 'ask', label: 'Preguntar siempre', description: 'Pide confirmación en cada acción que no sea de solo lectura.' },
    { id: 'intermediate', label: 'Intermedio (solo los peligrosos)', description: 'Lecturas, ediciones y comandos normales se ejecutan; lo peligroso o externo pide confirmación.' },
    { id: 'full', label: 'Completos', description: 'Acceso completo: nunca pide confirmación.' },
  ];
  private timers = new Map<string, number[]>();
  private counter = 0;

  private nextId(prefix: string): string {
    this.counter += 1;
    return `${prefix}_demo_${Date.now().toString(36)}_${this.counter}`;
  }

  async health(): Promise<Health> {
    await delay(100);
    return clone(DEMO_HEALTH);
  }

  async info(): Promise<Info> {
    await delay(120);
    return clone(DEMO_INFO);
  }

  async config(): Promise<ServerConfig> {
    await delay(90);
    return clone(DEMO_CONFIG);
  }

  async providers(): Promise<Provider[]> {
    await delay(120);
    return clone(DEMO_PROVIDERS);
  }

  async models(): Promise<ModelInfo[]> {
    await delay(120);
    return clone(DEMO_MODELS);
  }

  async allModels(): Promise<ModelInfo[]> {
    await delay(120);
    return clone(DEMO_MODELS).map((model) => ({
      ...model,
      provider: model.provider ?? 'SubQ',
      providerID: (model.provider ?? 'subq').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
      providerName: model.provider ?? 'SubQ',
    }));
  }

  async agents(): Promise<AgentInfo[]> {
    await delay(80);
    return clone(DEMO_AGENTS);
  }

  async tools(): Promise<ToolInfo[]> {
    await delay(80);
    return clone(DEMO_TOOLS);
  }

  async sessions(): Promise<Session[]> {
    await delay(120);
    // Igual que el servidor real: sin subagentes de /swarm en la lista principal.
    return clone(this.sessionsData.filter((session) => !(session.agent ?? '').startsWith('swarm-'))).sort(
      (a, b) => new Date(b.updatedAt ?? 0).getTime() - new Date(a.updatedAt ?? 0).getTime(),
    );
  }

  async createSession(input: { title: string; agent?: string }): Promise<Session> {
    await delay(200);
    const session: Session = {
      id: this.nextId('ses'),
      title: input.title,
      agent: input.agent ?? 'build',
      model: 'savant-1',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      tokens: 0,
      cost: 0,
      messageCount: 0,
      directory: DEMO_INFO.directory,
    };
    this.sessionsData.unshift(session);
    this.messagesData[session.id] = [];
    return clone(session);
  }

  async getSession(id: string): Promise<Session> {
    await delay(100);
    const session = this.sessionsData.find((item) => item.id === id);
    if (!session) throw new Error('Sesión no encontrada');
    return clone(session);
  }

  async updateSession(id: string, patch: { title?: string; agent?: string }): Promise<Session> {
    await delay(150);
    const session = this.sessionsData.find((item) => item.id === id);
    if (!session) throw new Error('Sesión no encontrada');
    Object.assign(session, patch, { updatedAt: new Date().toISOString() });
    return clone(session);
  }

  async deleteSession(id: string): Promise<void> {
    await delay(180);
    this.sessionsData = this.sessionsData.filter((item) => item.id !== id);
    delete this.messagesData[id];
  }

  async messages(id: string): Promise<Message[]> {
    await delay(130);
    return clone(this.messagesData[id] ?? []);
  }

  async prompt(id: string, prompt: string, agent?: string, _files?: string[]): Promise<{ runID: string }> {
    await delay(120);
    const runID = this.nextId('run');
    const session = this.sessionsData.find((item) => item.id === id);
    const reasoning = 'Reviso el contexto de la sesión y el estado del workspace antes de responder…';
    const reply = textOf(prompt);
    const assistantId = this.nextId('msg');
    const userMessage: Message = {
      id: this.nextId('msg'),
      role: 'user',
      createdAt: new Date().toISOString(),
      parts: [{ type: 'text', text: prompt }],
    };
    const assistantMessage: Message = {
      id: assistantId,
      role: 'assistant',
      model: session?.model ?? 'savant-1',
      createdAt: new Date().toISOString(),
      parts: [
        { type: 'reasoning', text: reasoning },
        { type: 'text', text: reply },
        { type: 'step_finish' },
      ],
    };
    const list = (this.messagesData[id] ??= []);
    list.push(userMessage, assistantMessage);
    if (session) {
      session.updatedAt = new Date().toISOString();
      session.messageCount = list.length;
      session.tokens = (session.tokens ?? 0) + Math.ceil((prompt.length + reply.length) / 4);
    }

    const schedule = (fn: () => void, ms: number): void => {
      const timer = window.setTimeout(fn, ms);
      const timers = this.timers.get(id) ?? [];
      timers.push(timer);
      this.timers.set(id, timers);
    };

    emitLunesEvent({
      type: 'run.started',
      properties: { sessionID: id, runID, agent: agent ?? 'build' },
      timestamp: Date.now(),
    });
    schedule(
      () =>
        emitLunesEvent({
          type: 'session.message.start',
          properties: { sessionID: id, messageID: assistantId },
          timestamp: Date.now(),
        }),
      140,
    );
    schedule(
      () =>
        emitLunesEvent({
          type: 'session.reasoning.delta',
          properties: { sessionID: id, text: reasoning },
          timestamp: Date.now(),
        }),
      280,
    );
    const chunks = reply.match(/\S+\s*/g) ?? [reply];
    chunks.forEach((chunk, index) => {
      schedule(
        () =>
          emitLunesEvent({
            type: 'session.text.delta',
            properties: { sessionID: id, text: chunk },
            timestamp: Date.now(),
          }),
        520 + index * 36,
      );
    });
    const endAt = 520 + chunks.length * 36;
    schedule(
      () =>
        emitLunesEvent({
          type: 'session.step.finish',
          properties: { sessionID: id },
          timestamp: Date.now(),
        }),
      endAt + 120,
    );
    schedule(() => {
      emitLunesEvent({
        type: 'session.done',
        properties: { sessionID: id, runID },
        timestamp: Date.now(),
      });
      this.timers.delete(id);
    }, endAt + 400);

    return { runID };
  }

  async inbox(_id: string): Promise<InboxItem[]> {
    await delay(40);
    return [];
  }

  async abort(id: string): Promise<void> {
    const timers = this.timers.get(id) ?? [];
    timers.forEach((timer) => window.clearTimeout(timer));
    this.timers.delete(id);
    await delay(90);
    emitLunesEvent({
      type: 'session.done',
      properties: { sessionID: id, aborted: true },
      timestamp: Date.now(),
    });
  }

  async compact(id: string): Promise<void> {
    await delay(320);
    emitLunesEvent({
      type: 'session.done',
      properties: { sessionID: id, compacted: true },
      timestamp: Date.now(),
    });
  }

  async exportSession(id: string): Promise<unknown> {
    await delay(120);
    const session = this.sessionsData.find((item) => item.id === id);
    return { session: clone(session ?? { id, title: id }), messages: clone(this.messagesData[id] ?? []) };
  }

  async forkSession(id: string, _messageID?: string): Promise<Session> {
    await delay(220);
    const parent = this.sessionsData.find((item) => item.id === id);
    if (!parent) throw new Error('Sesión no encontrada');
    const fork: Session = {
      ...clone(parent),
      id: this.nextId('ses'),
      title: `${parent.title} · rama`,
      parentID: id,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.sessionsData.unshift(fork);
    this.messagesData[fork.id] = clone(this.messagesData[id] ?? []);
    return clone(fork);
  }

  async importSession(payload: unknown): Promise<Session> {
    await delay(240);
    const record = (payload ?? {}) as Record<string, unknown>;
    const rawSession = (record.session ?? record) as Partial<Session>;
    const session: Session = {
      ...rawSession,
      id: this.nextId('ses'),
      title: String(rawSession.title ?? 'Sesión importada'),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.sessionsData.unshift(session);
    const messages = Array.isArray(record.messages) ? (record.messages as Message[]) : [];
    this.messagesData[session.id] = clone(messages);
    return clone(session);
  }

  async permissions(): Promise<PermissionsPayload> {
    await delay(130);
    return {
      rules: clone(DEMO_PERMISSION_RULES),
      pending: clone(this.pending),
    };
  }

  async decidePermission(id: string, approved: boolean): Promise<void> {
    await delay(200);
    this.pending = this.pending.filter((item) => item.id !== id);
    emitLunesEvent({
      type: 'permission.decided',
      properties: { id, approved },
      timestamp: Date.now(),
    });
  }

  async permissionMode(): Promise<PermissionModePayload> {
    await delay(80);
    return { mode: this.permissionModeValue, modes: clone(this.permissionModesData) };
  }

  async setPermissionMode(mode: string): Promise<{ mode: string }> {
    await delay(120);
    this.permissionModeValue = mode;
    emitLunesEvent({ type: 'permission.mode', properties: { mode }, timestamp: Date.now() });
    return { mode };
  }

  async apiKeys(): Promise<ApiKeyStatus[]> {
    await delay(80);
    return clone(this.apiKeysData);
  }

  async setApiKey(providerID: string, apiKey: string): Promise<ApiKeyStatus | undefined> {
    await delay(150);
    if (!apiKey.trim()) throw new Error('La clave API no puede estar vacía');
    this.apiKeysData = this.apiKeysData.map((entry) =>
      entry.providerID === providerID ? { ...entry, configured: true, source: 'file' } : entry,
    );
    return clone(this.apiKeysData.find((entry) => entry.providerID === providerID));
  }

  async deleteApiKey(providerID: string): Promise<boolean> {
    await delay(120);
    const existing = this.apiKeysData.find((entry) => entry.providerID === providerID);
    if (!existing || existing.source !== 'file') return false;
    this.apiKeysData = this.apiKeysData.map((entry) =>
      entry.providerID === providerID ? { ...entry, configured: false, source: 'none' } : entry,
    );
    return true;
  }

  async skills(): Promise<Skill[]> {
    await delay(120);
    return clone(this.skillsData);
  }

  async skill(name: string): Promise<Skill> {
    await delay(100);
    const skill = this.skillsData.find((item) => item.name === name);
    if (!skill) throw new Error('Skill no encontrada');
    return clone(skill);
  }

  async discoverSkills(): Promise<unknown> {
    await delay(650);
    if (!this.proposalsData.some((proposal) => proposal.name === 'workspace-map')) {
      this.proposalsData.push({
        id: this.nextId('prop'),
        name: 'workspace-map',
        description: 'Mapa vivo del workspace: dónde vive cada pantalla y qué la alimenta.',
        status: 'pending',
        createdAt: new Date().toISOString(),
        content:
          '# workspace-map\n\n## Uso\nAntes de tocar una vista, localizar su fuente de datos.\n\n## Mapa\n- Chat → src/views/ChatView.tsx → /api/sessions/:id/messages\n- Kanban → src/views/KanbanView.tsx → /api/kanban\n- Memoria → src/views/MemoryView.tsx → /api/memory\n',
      });
    }
    return { discovered: this.skillsData.length, proposals: this.proposalsData.length };
  }

  async skillProposals(): Promise<SkillProposal[]> {
    await delay(110);
    return clone(this.proposalsData);
  }

  async approveProposal(id: string): Promise<void> {
    await delay(220);
    const proposal = this.proposalsData.find((item) => item.id === id);
    this.proposalsData = this.proposalsData.filter((item) => item.id !== id);
    if (proposal?.name) {
      this.skillsData.push({
        name: proposal.name,
        description: proposal.description,
        version: '0.1.0',
        enabled: true,
        uses: 0,
        content: proposal.content,
        updatedAt: new Date().toISOString(),
      });
    }
  }

  async rejectProposal(id: string): Promise<void> {
    await delay(160);
    this.proposalsData = this.proposalsData.filter((item) => item.id !== id);
  }

  async memory(kind?: string): Promise<MemoryEntry[]> {
    await delay(120);
    const entries = kind ? this.memoryData.filter((item) => item.kind === kind) : this.memoryData;
    return clone(entries);
  }

  async addMemory(input: {
    content: string;
    section: string;
    kind?: string;
    importance?: number;
  }): Promise<MemoryEntry> {
    await delay(200);
    const entry: MemoryEntry = {
      id: this.nextId('mem'),
      content: input.content,
      section: input.section,
      kind: input.kind ?? 'memory',
      importance: input.importance ?? 0.5,
      createdAt: new Date().toISOString(),
      tokens: Math.max(1, Math.ceil(input.content.length / 4)),
    };
    this.memoryData.unshift(entry);
    return clone(entry);
  }

  async deleteMemory(id: string): Promise<void> {
    await delay(150);
    this.memoryData = this.memoryData.filter((item) => item.id !== id);
  }

  async exportMemory(): Promise<unknown> {
    await delay(110);
    return { exportedAt: new Date().toISOString(), entries: clone(this.memoryData) };
  }

  async importMemory(payload: unknown): Promise<unknown> {
    await delay(220);
    const record = payload as { entries?: unknown } | unknown[];
    const entries = Array.isArray(record)
      ? record
      : Array.isArray((record as { entries?: unknown }).entries)
        ? (record as { entries: unknown[] }).entries
        : [];
    const imported: MemoryEntry[] = [];
    for (const raw of entries) {
      const item = raw as Partial<MemoryEntry>;
      if (typeof item.content !== 'string') continue;
      const entry: MemoryEntry = {
        id: this.nextId('mem'),
        content: item.content,
        section: item.section ?? 'Importado',
        kind: item.kind ?? 'memory',
        importance: item.importance ?? 0.5,
        createdAt: new Date().toISOString(),
      };
      imported.push(entry);
    }
    this.memoryData = [...imported, ...this.memoryData];
    return { imported: imported.length };
  }

  async kanban(): Promise<KanbanBoard> {
    await delay(140);
    const stats: Record<string, number> = {};
    for (const card of this.cards) stats[card.status] = (stats[card.status] ?? 0) + 1;
    return {
      columns: ['backlog', 'ready', 'in_progress', 'review', 'blocked', 'done'],
      cards: clone(this.cards),
      stats,
      dispatcher: { ...this.dispatcherState },
    };
  }

  async createCard(input: Partial<KanbanCard> & { title: string }): Promise<KanbanCard> {
    await delay(210);
    const card: KanbanCard = {
      id: this.nextId('card'),
      status: 'backlog',
      priority: 'medium',
      labels: [],
      attempts: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      ...input,
    };
    this.cards.unshift(card);
    emitLunesEvent({
      type: 'kanban.card.updated',
      properties: { cardID: card.id, status: card.status },
      timestamp: Date.now(),
    });
    return clone(card);
  }

  async updateCard(id: string, patch: Partial<KanbanCard>): Promise<KanbanCard> {
    await delay(180);
    const card = this.cards.find((item) => item.id === id);
    if (!card) throw new Error('Tarjeta no encontrada');
    Object.assign(card, patch, { updatedAt: new Date().toISOString() });
    emitLunesEvent({
      type: 'kanban.card.updated',
      properties: { cardID: id, status: card.status },
      timestamp: Date.now(),
    });
    return clone(card);
  }

  async deleteCard(id: string): Promise<void> {
    await delay(160);
    this.cards = this.cards.filter((item) => item.id !== id);
    emitLunesEvent({
      type: 'kanban.card.updated',
      properties: { cardID: id, status: 'deleted' },
      timestamp: Date.now(),
    });
  }

  async moveCard(id: string, status: string, _reason?: string): Promise<KanbanCard> {
    await delay(190);
    const card = this.cards.find((item) => item.id === id);
    if (!card) throw new Error('Tarjeta no encontrada');
    card.status = status;
    card.updatedAt = new Date().toISOString();
    emitLunesEvent({
      type: 'kanban.card.updated',
      properties: { cardID: id, status },
      timestamp: Date.now(),
    });
    return clone(card);
  }

  async cardEvents(id: string): Promise<KanbanEvent[]> {
    await delay(110);
    if (DEMO_CARD_EVENTS[id]) return clone(DEMO_CARD_EVENTS[id]);
    const card = this.cards.find((item) => item.id === id);
    return [
      {
        id: 'ev_created',
        type: 'created',
        message: 'Tarjeta creada',
        createdAt: card?.createdAt ?? new Date().toISOString(),
      },
      {
        id: 'ev_status',
        type: 'moved',
        message: `Estado actual: ${card?.status ?? 'backlog'}`,
        createdAt: card?.updatedAt ?? new Date().toISOString(),
      },
    ];
  }

  async cancelCard(id: string): Promise<void> {
    await delay(180);
    emitLunesEvent({
      type: 'kanban.card.updated',
      properties: { cardID: id, status: 'cancelled' },
      timestamp: Date.now(),
    });
  }

  async dispatcher(
    action: 'start' | 'stop' | 'pause' | 'resume' | 'tick',
    intervalMs?: number,
  ): Promise<Dispatcher> {
    await delay(150);
    if (intervalMs) this.dispatcherState.intervalMs = intervalMs;
    switch (action) {
      case 'start':
        this.dispatcherState.running = true;
        this.dispatcherState.paused = false;
        break;
      case 'stop':
        this.dispatcherState.running = false;
        this.dispatcherState.paused = false;
        this.dispatcherState.active = null;
        break;
      case 'pause':
        this.dispatcherState.paused = true;
        break;
      case 'resume':
        this.dispatcherState.paused = false;
        if (!this.dispatcherState.active) this.dispatcherState.active = 'card_04';
        break;
      case 'tick':
        this.dispatcherState.ticks = (this.dispatcherState.ticks ?? 0) + 1;
        break;
    }
    emitLunesEvent({
      type: 'kanban.dispatcher',
      properties: { ...this.dispatcherState },
      timestamp: Date.now(),
    });
    return { ...this.dispatcherState };
  }

  async dispatcherStatus(): Promise<Dispatcher> {
    await delay(100);
    return { ...this.dispatcherState };
  }

  async adiaOperations(): Promise<AdiaOperation[]> {
    await delay(100);
    return clone(DEMO_ADIA_OPERATIONS);
  }

  async adiaStatus(): Promise<AdiaStatus> {
    await delay(80);
    return { available: true, operations: DEMO_ADIA_OPERATIONS.length };
  }

  async invokeAdia(operation: string, _params?: Record<string, unknown>): Promise<unknown> {
    await delay(300);
    return { ok: true, operation, result: 'Operación completada en modo demo.' };
  }

  async mcp(): Promise<McpServer[]> {
    await delay(110);
    return clone(this.mcpData);
  }

  async addMcpServer(input: string): Promise<McpServer[]> {
    await delay(200);
    const trimmed = input.trim();
    const name = trimmed.split(/\s+/)[0] ?? '';
    if (!name) throw new Error('Formato: nombre URL o comando');
    if (!this.mcpData.some((server) => server.name === name)) {
      this.mcpData.push({ name, status: 'connected', tools: [] });
    }
    return clone(this.mcpData);
  }

  async mcpReconnect(name: string): Promise<void> {
    await delay(400);
    const server = this.mcpData.find((item) => item.name === name);
    if (server) {
      server.status = 'connected';
      server.error = undefined;
      server.lastConnectedAt = new Date().toISOString();
      if (server.tools.length === 0) server.tools = ['status', 'run'];
      emitLunesEvent({
        type: 'mcp.status',
        properties: { name, status: 'connected' },
        timestamp: Date.now(),
      });
    }
  }

  async reconnectMcp(name: string): Promise<void> {
    await this.mcpReconnect(name);
  }

  async mcpLogin(name: string): Promise<import('./types').McpLoginResult> {
    await delay(350);
    const server = this.mcpData.find((item) => item.name === name);
    if (server) {
      server.status = 'connected';
      server.error = undefined;
      server.lastConnectedAt = new Date().toISOString();
      if (server.tools.length === 0) server.tools = ['status', 'run'];
      emitLunesEvent({
        type: 'mcp.status',
        properties: { name, status: 'connected' },
        timestamp: Date.now(),
      });
    }
    return {
      authorizationURL: `https://example.invalid/oauth/authorize?client_id=lunes-demo&resource=${encodeURIComponent(name)}`,
      redirectURI: 'http://127.0.0.1:18765/callback',
      expiresAt: Date.now() + 300000,
    };
  }

  async mcpLogout(name: string): Promise<void> {
    await delay(200);
    const server = this.mcpData.find((item) => item.name === name);
    if (server) {
      server.status = 'needs-auth';
      server.tools = [];
      server.error = 'Sesión cerrada (demo)';
    }
  }

  async answerQuestion(_id: string, _answer: string): Promise<void> {
    await delay(120);
  }

  async commands(): Promise<Command[]> {
    await delay(90);
    const merged = new Map<string, Command>();
    for (const command of [...DEMO_EXTRA_COMMANDS, ...DEMO_COMMANDS]) merged.set(command.name, command);
    return clone([...merged.values()]);
  }

  async setModel(providerID: string, modelID: string, _sessionID?: string): Promise<ModelInfo> {
    await delay(140);
    const all = await this.allModels();
    const found = all.find((model) => model.providerID === providerID && model.id === modelID) ?? all.find((model) => model.id === modelID);
    if (!found) throw new Error(`Modelo no encontrado: ${providerID}/${modelID}`);
    DEMO_MODELS.forEach((model) => {
      model.active = model.id === found.id && (model.provider ?? '') === (found.provider ?? '');
    });
    return clone(found);
  }

  async effort(): Promise<EffortPayload> {
    await delay(60);
    return { effort: this.effortValue, levels: clone(this.effortLevels) };
  }

  async setEffort(effort: string | null): Promise<{ effort: string | null }> {
    await delay(60);
    if (effort !== null && !this.effortLevels.some((level) => level.id === effort)) {
      throw new Error(`Esfuerzo inválido: ${effort}`);
    }
    this.effortValue = (effort as EffortPayload['effort']) ?? null;
    return { effort: this.effortValue };
  }

  async workdir(): Promise<{ directory: string }> {
    await delay(40);
    return { directory: this.workdirValue };
  }

  async setWorkdir(directory: string): Promise<{ directory: string }> {
    await delay(40);
    if (!directory.trim()) throw new Error('Directorio vacío');
    this.workdirValue = directory.trim();
    return { directory: this.workdirValue };
  }

  async runCommand(text: string, sessionID?: string): Promise<CommandOutcome> {
    await delay(60);
    const match = /^\/([a-zA-Z0-9_:-]+)(?:\s+([\s\S]*))?$/.exec(text.trim());
    if (!match) return { handled: false, ok: false, message: '' };
    const name = match[1]!.toLowerCase();
    const args = (match[2] ?? '').trim();
    const allCommands = [...DEMO_EXTRA_COMMANDS, ...DEMO_COMMANDS];
    const command = allCommands.find((entry) => entry.name === name || entry.aliases?.includes(name));
    if (!command) return { handled: false, ok: false, command: name, message: `/${name} no es un comando interno` };
    if (name === 'swarm') return { handled: false, ok: true, command: 'swarm', message: 'El enjambre se ejecuta como turno del agente.' };
    if (name === 'help') {
      const lines = allCommands.map((entry) => `/${entry.name} — ${entry.description}`);
      if (args) {
        const single = allCommands.find((entry) => entry.name === args.replace(/^\//, ''));
        return single
          ? { handled: true, ok: true, command: 'help', action: 'detail', title: `Ayuda · /${single.name}`, lines: [`/${single.name}`, '', single.description], message: 'Ayuda de comandos' }
          : { handled: true, ok: false, command: 'help', message: `Comando desconocido: /${args}` };
      }
      return { handled: true, ok: true, command: 'help', action: 'detail', title: 'Ayuda · comandos de L.U.N.E.S.', lines, message: 'Ayuda de comandos' };
    }
    if (name === 'new' || name === 'clear') return { handled: true, ok: true, command: name, action: name === 'clear' ? 'clear-session' : 'new-session', message: 'Nueva conversación' };
    if (name === 'sessions' || name === 'open') return { handled: true, ok: true, command: name, action: 'open-sessions', message: 'Conversaciones' };
    if (name === 'models' || name === 'model') {
      if (name === 'model' && args) return { handled: true, ok: true, command: 'model', message: `Modelo demo: ${args}` };
      return { handled: true, ok: true, command: name, action: 'open-models', message: 'Selector de modelos' };
    }
    if (name === 'agents') return { handled: true, ok: true, command: name, action: 'open-agents', message: 'Agentes' };
    if (name === 'agent' || name === 'plan' || name === 'build') {
      if (!sessionID) return { handled: true, ok: false, command: name, message: `/${name} necesita una conversación abierta.` };
      const session = this.sessionsData.find((entry) => entry.id === sessionID);
      const next = name === 'agent' ? args || 'build' : name;
      if (session) session.agent = next;
      return { handled: true, ok: true, command: name, message: `Agente de la conversación: ${next}` };
    }
    if (name === 'effort' || name === 'variants' || name === 'thinking') {
      if (!args) return { handled: true, ok: true, command: 'effort', action: 'open-effort', message: `Esfuerzo actual: ${this.effortValue ?? 'por defecto'}` };
      try {
        const applied = await this.setEffort(args === 'default' ? null : args);
        return { handled: true, ok: true, command: 'effort', message: `Esfuerzo de razonamiento: ${applied.effort ?? 'por defecto'}` };
      } catch (error) {
        return { handled: true, ok: false, command: 'effort', message: error instanceof Error ? error.message : String(error) };
      }
    }
    if (name === 'compact') {
      if (!sessionID) return { handled: true, ok: false, command: name, message: '/compact necesita una conversación abierta.' };
      await this.compact(sessionID);
      return { handled: true, ok: true, command: name, message: 'Contexto compactado' };
    }
    if (name === 'undo' || name === 'redo') {
      if (!sessionID) return { handled: true, ok: false, command: name, message: `/${name} necesita una conversación abierta.` };
      const result = name === 'undo' ? await this.undoSession(sessionID) : await this.redoSession(sessionID);
      return { handled: true, ok: result.ok, command: name, message: result.message };
    }
    if (name === 'export' || name === 'fork') {
      const id = sessionID ?? this.sessionsData[0]?.id;
      if (!id) return { handled: true, ok: false, command: name, message: `/${name} necesita una conversación abierta.` };
      if (name === 'fork') {
        const fork = await this.forkSession(id);
        return { handled: true, ok: true, command: name, message: `Sesión ramificada: ${fork.title}`, action: 'open-session', data: { session: fork as unknown as Record<string, unknown> } };
      }
      return { handled: true, ok: true, command: name, message: `Exportada: ${id}`, data: { payload: await this.exportSession(id), path: `${id}.json` } };
    }
    if (name === 'copy') {
      const messages = sessionID ? this.messagesData[sessionID] ?? [] : [];
      const last = [...messages].reverse().find((entry) => entry.role === 'assistant');
      const text = last?.parts?.filter((part) => part.type === 'text').map((part) => String(part.text ?? '')).join('\n') ?? '';
      if (!text) return { handled: true, ok: false, command: name, message: 'No hay ninguna respuesta que copiar.' };
      return { handled: true, ok: true, command: name, action: 'copy', message: 'Última respuesta copiada al portapapeles', data: { text } };
    }
    if (name === 'rename') {
      if (!sessionID) return { handled: true, ok: false, command: name, message: '/rename necesita una conversación abierta.' };
      if (!args) return { handled: true, ok: true, command: name, message: 'Uso: /rename <título>' };
      await this.updateSession(sessionID, { title: args });
      return { handled: true, ok: true, command: name, message: `Conversación renombrada: ${args}` };
    }
    if (name === 'abort') return { handled: true, ok: true, command: name, action: 'abort', message: 'Interrumpiendo el turno…' };
    if (name === 'editor') return { handled: true, ok: true, command: name, action: 'editor', message: 'Editando el mensaje…' };
    if (name === 'details') return { handled: true, ok: true, command: name, action: 'toggle-details', message: 'Tarjetas de herramientas y razonamiento' };
    if (name === 'themes' || name === 'theme') return { handled: true, ok: true, command: name, action: 'toggle-theme', message: 'Cambiando tema' };
    if (name === 'mcps' || name === 'mcp') return { handled: true, ok: true, command: name, action: 'open-view', view: 'models', message: 'Servidores MCP' };
    if (name === 'skills') return { handled: true, ok: true, command: name, action: 'open-view', view: 'skills', message: 'Skills' };
    if (name === 'memory') return { handled: true, ok: true, command: name, action: 'open-view', view: 'memory', message: 'Memoria a largo plazo' };
    if (name === 'kanban') return { handled: true, ok: true, command: name, action: 'open-view', view: 'kanban', message: 'Tablero Kanban' };
    if (name === 'connect' || name === 'login' || name === 'auth') return { handled: true, ok: true, command: name, action: 'open-view', view: 'settings', message: 'Claves API y conexión' };
    if (name === 'permissions' || name === 'permission') {
      if (!args) return { handled: true, ok: true, command: 'permissions', action: 'open-view', view: 'permissions', message: `Modo de permisos actual: ${this.permissionModeValue}` };
      const mode = this.permissionModesData.find((entry) => entry.id === args);
      if (!mode) return { handled: true, ok: false, command: 'permissions', message: `Modo de permisos inválido: ${args} (ask | intermediate | full)` };
      this.permissionModeValue = mode.id;
      return { handled: true, ok: true, command: 'permissions', message: `Modo de permisos: ${mode.label}` };
    }
    if (name === 'btw') {
      if (!sessionID) return { handled: true, ok: false, command: name, message: '/btw necesita una conversación abierta.' };
      if (!args) return { handled: true, ok: false, command: name, message: 'Uso: /btw <pregunta>' };
      const result = await this.askAside(sessionID, args);
      return { handled: true, ok: true, command: name, action: 'detail', title: 'Pregunta aparte (/btw)', lines: result.answer.split(/\r?\n/), message: 'Respuesta recibida (no se guardó en la conversación)' };
    }
    if (['status', 'context', 'usage', 'stats', 'debug', 'plugins', 'diff', 'worktrees', 'timeline', 'find', 'settings', 'pair', 'web', 'update', 'highlights', 'share', 'unshare', 'init', 'reload', 'restart', 'terminal', 'cd'].includes(name)) {
      const title = name.charAt(0).toUpperCase() + name.slice(1);
      return {
        handled: true,
        ok: true,
        command: name,
        action: name === 'context' ? 'open-context' : 'detail',
        title: `/${name}`,
        lines: [`/${name}${args ? ` ${args}` : ''}`, '', `Comando ejecutado en modo demo (${title}).`, `Modelo demo · effort ${this.effortValue ?? 'por defecto'}`],
        message: `/${name} ejecutado`,
      };
    }
    if (name === 'exit' || name === 'quit' || name === 'q') return { handled: true, ok: true, command: 'exit', action: 'exit', message: 'Saliendo…' };
    return { handled: false, ok: false, command: name, message: `/${name} no es un comando interno` };
  }

  async undoSession(id: string): Promise<{ ok: boolean; message: string; removed?: number }> {
    await delay(80);
    const list = this.messagesData[id] ?? [];
    let index = -1;
    for (let i = list.length - 1; i >= 0; i -= 1) {
      if (list[i]!.role === 'user') {
        index = i;
        break;
      }
    }
    if (index < 0) return { ok: false, message: 'No hay nada que deshacer.' };
    const removed = list.slice(index);
    this.undoStack[id] = [...(this.undoStack[id] ?? []), removed];
    this.messagesData[id] = list.slice(0, index);
    return { ok: true, message: `Deshecho: ${removed.length} mensaje(s)`, removed: removed.length };
  }

  async redoSession(id: string): Promise<{ ok: boolean; message: string; restored?: number }> {
    await delay(80);
    const stack = this.undoStack[id] ?? [];
    const last = stack.pop();
    this.undoStack[id] = stack;
    if (!last) return { ok: false, message: 'No hay nada que rehacer.' };
    this.messagesData[id] = [...(this.messagesData[id] ?? []), ...last];
    return { ok: true, message: `Rehecho: ${last.length} mensaje(s) restaurado(s)`, restored: last.length };
  }

  async askAside(_id: string, question: string): Promise<{ answer: string }> {
    await delay(220);
    return { answer: `Respuesta aparte en modo demo: ${question}` };
  }

  async reloadRuntime(): Promise<Record<string, unknown>> {
    await delay(160);
    return { ok: true, provider: 'demo', model: 'savant-1', effort: this.effortValue, permissionMode: this.permissionModeValue };
  }
}
