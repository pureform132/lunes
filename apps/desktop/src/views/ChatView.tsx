import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { appStore, clearThemeOverride, useAppStore, useClient } from '../store/app-store';
import { useLunesEvents } from '../lib/sse';
import { useResource } from '../lib/use-resource';
import type {
  Command,
  CommandOutcome,
  EffortLevel,
  Message,
  MessagePart,
  Session,
  Skill,
  ViewId,
} from '../lib/types';
import {
  downloadJSON,
  estimateTokens,
  formatTokens,
  timeAgo,
} from '../lib/format';
import {
  Badge,
  Button,
  ConfirmDialog,
  ErrorState,
  IconButton,
  Input,
  Kbd,
  Modal,
  Segmented,
  Skeleton,
  Spinner,
} from '../components/ui';
import { ContextMeter, DEFAULT_CONTEXT_WINDOW } from '../components/ContextMeter';
import { Icon, LunaMark } from '../components/Icons';
import { BonsaiMark } from '../components/BonsaiMark';
import { EffortPicker } from '../components/EffortPicker';
import { ModelPicker } from '../components/ModelPicker';
import { RichText } from '../components/RichText';
import '../styles/chat.css';

interface LiveTool {
  id: string;
  name: string;
  input?: unknown;
  output?: unknown;
  status: 'running' | 'done' | 'error';
}

interface SwarmAgentLive {
  index: number;
  total: number;
  title: string;
  role: string;
  /** Base agent of the subtask: general | explore */
  agent: string;
  dynamicAgent?: string;
  childSessionID?: string;
  status: 'pending' | 'running' | 'done' | 'error';
  startedAt?: number;
  steps?: number;
  ms?: number;
  preview?: string;
  error?: string;
}

interface LiveSwarm {
  total: number;
  concurrency: number;
  strategy?: string;
  agents: SwarmAgentLive[];
}

interface LiveStream {
  active: boolean;
  text: string;
  reasoning: string;
  tools: LiveTool[];
  swarm?: LiveSwarm;
}

const EMPTY_STREAM: LiveStream = { active: false, text: '', reasoning: '', tools: [] };

const SUGGESTIONS = [
  'Resume el estado del workspace',
  'Revisa la bandeja de permisos',
  '¿Qué está bloqueado en el Kanban?',
];

const FALLBACK_EFFORTS: EffortLevel[] = [
  { id: 'minimal', label: 'Mínimo', short: 'mín', description: 'Razonamiento mínimo: respuestas rápidas para tareas simples.' },
  { id: 'low', label: 'Bajo', short: 'bajo', description: 'Poco razonamiento: rápido, con algo de análisis.' },
  { id: 'medium', label: 'Medio', short: 'medio', description: 'Equilibrio entre velocidad y profundidad.' },
  { id: 'high', label: 'Alto', short: 'alto', description: 'Razonamiento profundo para tareas complejas.' },
  { id: 'max', label: 'Máximo', short: 'máx', description: 'El máximo esfuerzo de razonamiento que admita el modelo.' },
];

const FALLBACK_COMMANDS: Command[] = [
  { name: 'help', description: 'Muestra la ayuda de comandos.', kind: 'command', usage: '/help [comando]', args: true, builtin: true },
  { name: 'new', description: 'Crea una nueva conversación.', kind: 'command', usage: '/new', builtin: true },
  { name: 'sessions', description: 'Abre el selector de conversaciones.', kind: 'command', usage: '/sessions', builtin: true },
  { name: 'models', description: 'Abre el selector de modelos.', kind: 'command', usage: '/models', builtin: true },
  { name: 'model', description: 'Cambia el modelo activo (proveedor/modelo[#effort]).', kind: 'command', usage: '/model <proveedor/modelo[#effort]>', args: true, builtin: true },
  { name: 'agents', description: 'Lista los agentes disponibles.', kind: 'command', usage: '/agents', builtin: true },
  { name: 'agent', description: 'Cambia el agente de la conversación.', kind: 'command', usage: '/agent <build|plan|general|explore>', args: true, builtin: true },
  { name: 'plan', description: 'Modo Plan: investiga y planifica sin modificar nada.', kind: 'command', usage: '/plan', builtin: true },
  { name: 'build', description: 'Modo Build: acceso completo a las herramientas.', kind: 'command', usage: '/build', builtin: true },
  { name: 'effort', description: 'Muestra o cambia el esfuerzo de razonamiento (effort).', kind: 'command', usage: '/effort [minimal|low|medium|high|max|default]', args: true, aliases: ['variants', 'thinking'], builtin: true },
  { name: 'compact', description: 'Compacta el contexto de la conversación activa.', kind: 'command', usage: '/compact', builtin: true },
  { name: 'undo', description: 'Deshace tu último mensaje y lo que vino después.', kind: 'command', usage: '/undo', builtin: true },
  { name: 'redo', description: 'Rehace lo último deshecho con /undo.', kind: 'command', usage: '/redo', builtin: true },
  { name: 'export', description: 'Exporta la conversación actual en JSON.', kind: 'command', usage: '/export', builtin: true },
  { name: 'fork', description: 'Crea una rama a partir de la conversación actual.', kind: 'command', usage: '/fork', builtin: true },
  { name: 'copy', description: 'Copia la última respuesta de L.U.N.E.S.', kind: 'command', usage: '/copy', builtin: true },
  { name: 'find', description: 'Busca texto en la conversación.', kind: 'command', usage: '/find <texto>', args: true, builtin: true },
  { name: 'timeline', description: 'Línea de tiempo de tus mensajes.', kind: 'command', usage: '/timeline', builtin: true },
  { name: 'btw', description: 'Pregunta algo puntual sin añadirlo al historial.', kind: 'command', usage: '/btw <pregunta>', args: true, builtin: true },
  { name: 'rename', description: 'Renombra la conversación actual.', kind: 'command', usage: '/rename <título>', args: true, builtin: true },
  { name: 'editor', description: 'Abre el editor para escribir el mensaje.', kind: 'command', usage: '/editor', builtin: true },
  { name: 'abort', description: 'Detiene la respuesta en curso de esta conversación.', kind: 'command', usage: '/abort', builtin: true },
  { name: 'swarm', description: 'Despliega hasta 15 subagentes (máx. 5 a la vez) para dividir y resolver la tarea.', kind: 'command', usage: '/swarm <tarea>', args: true, builtin: true },
  { name: 'status', description: 'Muestra el estado actual.', kind: 'command', usage: '/status', builtin: true },
  { name: 'context', description: 'Muestra el contexto y la caché.', kind: 'command', usage: '/context', builtin: true },
  { name: 'usage', description: 'Muestra el uso de tokens y coste.', kind: 'command', usage: '/usage', builtin: true },
  { name: 'stats', description: 'Estadísticas globales.', kind: 'command', usage: '/stats', builtin: true },
  { name: 'mcps', description: 'Abre la gestión de servidores MCP.', kind: 'command', usage: '/mcps', builtin: true },
  { name: 'skills', description: 'Abre la lista de skills.', kind: 'command', usage: '/skills', builtin: true },
  { name: 'memory', description: 'Abre la memoria a largo plazo.', kind: 'command', usage: '/memory', builtin: true },
  { name: 'kanban', description: 'Abre el tablero Kanban.', kind: 'command', usage: '/kanban', builtin: true },
  { name: 'themes', description: 'Cambia el tema.', kind: 'command', usage: '/themes', builtin: true },
  { name: 'settings', description: 'Muestra los ajustes actuales.', kind: 'command', usage: '/settings', builtin: true },
  { name: 'reload', description: 'Recarga configuración, skills, plugins, catálogo y MCP.', kind: 'command', usage: '/reload', builtin: true },
  { name: 'restart', description: 'Reinicia en caliente el runtime.', kind: 'command', usage: '/restart', builtin: true },
  { name: 'debug', description: 'Información de depuración.', kind: 'command', usage: '/debug', builtin: true },
  { name: 'plugins', description: 'Lista los plugins cargados.', kind: 'command', usage: '/plugins', builtin: true },
  { name: 'diff', description: 'Diff de git del proyecto.', kind: 'command', usage: '/diff [ruta]', args: true, builtin: true },
  { name: 'cd', description: 'Cambia el directorio de trabajo de la conversación.', kind: 'command', usage: '/cd <directorio>', args: true, builtin: true },
  { name: 'worktrees', description: 'Lista los worktrees de git.', kind: 'command', usage: '/worktrees', builtin: true },
  { name: 'terminal', description: 'Ejecuta un comando de shell en el proyecto.', kind: 'command', usage: '/terminal <comando>', args: true, builtin: true },
  { name: 'share', description: 'Genera una copia local para compartir.', kind: 'command', usage: '/share', builtin: true },
  { name: 'unshare', description: 'Deja de compartir la conversación.', kind: 'command', usage: '/unshare', builtin: true },
  { name: 'init', description: 'Crea o actualiza AGENTS.md.', kind: 'command', usage: '/init', builtin: true },
  { name: 'pair', description: 'Muestra la URL del servidor local.', kind: 'command', usage: '/pair', builtin: true },
  { name: 'update', description: 'Comprueba la versión y refresca el catálogo.', kind: 'command', usage: '/update', builtin: true },
  { name: 'highlights', description: 'Muestra las novedades.', kind: 'command', usage: '/highlights', builtin: true },
  { name: 'permissions', description: 'Muestra o cambia el modo de permisos.', kind: 'command', usage: '/permissions [ask|intermediate|full]', args: true, builtin: true },
  { name: 'connect', description: 'Abre las claves API y la conexión.', kind: 'command', usage: '/connect', builtin: true },
  { name: 'details', description: 'Expande o contrae las tarjetas de herramientas.', kind: 'command', usage: '/details', builtin: true },
  { name: 'exit', description: 'Sale de la aplicación.', kind: 'command', usage: '/exit', builtin: true },
];

function asText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function payloadText(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

/** Assistant messages that only carry whitespace/step markers are not worth a bubble. */
function hasVisibleContent(message: Message): boolean {
  if (message.role !== 'assistant') return true;
  const parts = message.parts ?? [];
  if (parts.length === 0) return Boolean(message.content && message.content.trim());
  return parts.some((part) => {
    if (part.type === 'text') return Boolean(String(part.text ?? '').trim());
    if (part.type === 'reasoning') return Boolean(String(part.text ?? '').trim());
    if (part.type === 'tool_call' || part.type === 'tool_result') return true;
    return false;
  });
}

function ReasoningBlock({ text, forceOpen = false }: { text: string; forceOpen?: boolean }) {
  const encrypted = text.trimStart().startsWith('rt1.1.');
  const [open, setOpen] = useState(forceOpen);
  useEffect(() => {
    setOpen(forceOpen);
  }, [forceOpen]);
  return (
    <div className={`reasoning ${open ? 'is-open' : ''}`.trim()}>
      <button type="button" className="reasoning-head" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <Icon name="spark" size={13} />
        <span>{encrypted ? 'Razonamiento interno' : 'Razonamiento'}</span>
        <span className="reasoning-hint">{text.length.toLocaleString('es-ES')} caracteres</span>
        <Icon name="chevronDown" size={13} className="reasoning-chevron" />
      </button>
      {open ? (
        <div className="reasoning-body">
          {encrypted ? 'El proveedor devolvió este razonamiento en formato cifrado (no legible).' : text}
        </div>
      ) : null}
    </div>
  );
}

function ToolCallCard({ call, result, forceOpen = false }: { call: MessagePart; result?: MessagePart; forceOpen?: boolean }) {
  const [open, setOpen] = useState(forceOpen);
  const name = call.tool ?? call.name ?? 'herramienta';
  const status = result ? (result.isError ? 'error' : 'done') : call.state === 'running' ? 'running' : 'done';
  const statusLabel = status === 'running' ? 'Ejecutando' : status === 'error' ? 'Error' : 'Completado';
  const hasBody = call.input !== undefined || result?.output !== undefined;
  useEffect(() => {
    setOpen(forceOpen);
  }, [forceOpen]);

  return (
    <div className={`tool-card tool-${status}`}>
      <button
        type="button"
        className="tool-head"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        disabled={!hasBody}
      >
        <span className="tool-icon">
          <Icon name="tool" size={14} />
        </span>
        <span className="tool-name">{name}</span>
        <span className={`tool-status tool-status-${status}`}>
          {status === 'running' ? <Spinner size={10} /> : null}
          {statusLabel}
        </span>
        {hasBody ? (
          <Icon name={open ? 'chevronDown' : 'chevronRight'} size={14} className="tool-chevron" />
        ) : null}
      </button>
      {open && hasBody ? (
        <div className="tool-body">
          {call.input !== undefined ? (
            <div className="tool-block">
              <span className="tool-label">Entrada</span>
              <pre>{payloadText(call.input)}</pre>
            </div>
          ) : null}
          {result?.output !== undefined ? (
            <div className="tool-block">
              <span className="tool-label">Salida</span>
              <pre>{payloadText(result.output)}</pre>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Dedicated /swarm panel: one readable block per specialized subagent. */
function SwarmPanel({ swarm }: { swarm: LiveSwarm }) {
  const done = swarm.agents.filter((agent) => agent.status === 'done').length;
  const failed = swarm.agents.filter((agent) => agent.status === 'error').length;
  const working = swarm.agents.filter((agent) => agent.status === 'running').length;
  const pending = swarm.agents.filter((agent) => agent.status === 'pending').length;
  return (
    <div className="swarm-panel" role="status" aria-label="Enjambre de subagentes">
      <div className="swarm-head">
        <span className="swarm-head-icon" aria-hidden="true"><Icon name="zap" size={14} /></span>
        <strong>Enjambre</strong>
        <span>{done}/{swarm.total} terminados</span>
        {failed > 0 ? <span className="swarm-head-error">{failed} con error</span> : null}
        {working > 0 ? <span>{working} trabajando</span> : null}
        {pending > 0 ? <span>{pending} en cola</span> : null}
        <span className="swarm-head-max">máx. {swarm.concurrency} a la vez</span>
      </div>
      {swarm.strategy ? <p className="swarm-strategy">{swarm.strategy}</p> : null}
      <div className="swarm-agents">
        {swarm.agents.map((agent) => {
          const glyph = agent.status === 'done' ? '✓' : agent.status === 'error' ? '✗' : agent.status === 'running' ? '◐' : '○';
          const meta = [
            agent.role,
            agent.agent,
            agent.status === 'running' ? 'trabajando…' : agent.status === 'pending' ? 'en cola' : '',
            agent.steps !== undefined && agent.status !== 'running' ? `${agent.steps} pasos` : '',
            agent.ms !== undefined ? `${Math.round(agent.ms / 1000)}s` : '',
          ]
            .filter(Boolean)
            .join(' · ');
          const note = agent.status === 'error' ? agent.error || agent.preview : agent.preview;
          return (
            <div key={agent.index} className={`swarm-agent swarm-agent-${agent.status}`}>
              <div className="swarm-agent-title">
                <span className="swarm-agent-glyph" aria-hidden="true">{agent.status === 'running' ? <Spinner size={11} /> : glyph}</span>
                <span className="swarm-agent-name">{agent.index}/{agent.total} · {agent.title}</span>
              </div>
              {meta ? <div className="swarm-agent-meta">{meta}</div> : null}
              {agent.status !== 'running' && note?.trim() ? (
                <div className={`swarm-agent-note ${agent.status === 'error' ? 'is-error' : ''}`}>{note}</div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * El modelo a veces repite el mismo párrafo en cada paso del turno. En el
 * transcript se muestra una sola vez por turno (los mensajes con solo ese texto
 * repetido y sin tools quedan ocultos por hasVisibleContent).
 */
function dedupeRepeatedTexts(messages: Message[]): Message[] {
  const seen = new Set<string>();
  let changed = false;
  const out = messages.map((message) => {
    if (message.role === 'user') {
      seen.clear();
      return message;
    }
    if (message.role !== 'assistant' || !message.parts?.length) return message;
    let messageChanged = false;
    const parts = message.parts.map((part) => {
      if (part.type !== 'text' || !part.text) return part;
      const normalized = part.text.trim().replace(/\s+/g, ' ');
      if (!normalized) return part;
      if (normalized.length > 30 && seen.has(normalized)) {
        messageChanged = true;
        return { ...part, text: '' };
      }
      seen.add(normalized);
      return part;
    });
    if (messageChanged) changed = true;
    return messageChanged ? { ...message, parts } : message;
  });
  return changed ? out : messages;
}

function agentParts(parts: MessagePart[], forceOpen = false): ReactNode[] {
  const nodes: ReactNode[] = [];
  parts.forEach((part, index) => {
    const key = `part-${index}`;
    if (part.type === 'text' && part.text) {
      nodes.push(<RichText key={key} text={part.text} className="rich-chat" />);
      return;
    }
    if (part.type === 'reasoning' && part.text) {
      nodes.push(<ReasoningBlock key={key} text={part.text} forceOpen={forceOpen} />);
      return;
    }
    if (part.type === 'tool_call') {
      const result = parts
        .slice(index + 1)
        .find(
          (candidate) =>
            candidate.type === 'tool_result' &&
            ((candidate.id && candidate.id === part.id) || candidate.tool === part.tool),
        );
      nodes.push(<ToolCallCard key={key} call={part} result={result} forceOpen={forceOpen} />);
      return;
    }
    if (part.type === 'tool_result') {
      const paired = parts
        .slice(0, index)
        .some(
          (candidate) =>
            candidate.type === 'tool_call' &&
            ((candidate.id && candidate.id === part.id) || candidate.tool === part.tool),
        );
      if (!paired) nodes.push(<ToolCallCard key={key} call={{ type: 'tool_call', tool: part.tool, id: part.id }} result={part} forceOpen={forceOpen} />);
      return;
    }
    if (part.type === 'step_finish') {
      nodes.push(
        <div className="step-divider" key={key}>
          <span />
          paso completado
          <span />
        </div>,
      );
    }
  });
  return nodes;
}

function MessageRow({ message, forceOpen = false }: { message: Message; forceOpen?: boolean }) {
  const isUser = message.role === 'user';
  const parts: MessagePart[] =
    message.parts && message.parts.length > 0
      ? message.parts
      : [{ type: 'text', text: message.content ?? '' }];

  if (isUser) {
    return (
      <div className="msg msg-user">
        <div className="msg-stack">
          <div className="bubble bubble-user">
            {parts
              .filter((part) => part.type === 'text')
              .map((part) => part.text)
              .join('\n')}
          </div>
          <span className="msg-meta msg-meta-user">Tú · {timeAgo(message.createdAt)}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="msg msg-agent">
      <span className="msg-avatar" aria-hidden="true">
        <LunaMark size={15} />
      </span>
      <div className="msg-stack">
        <div className="msg-meta msg-meta-agent">
          <span>Luna</span>
          <span className="meta-sep" />
          <span>{timeAgo(message.createdAt)}</span>
          {message.model ? (
            <>
              <span className="meta-sep" />
              <span>{message.model}</span>
            </>
          ) : null}
        </div>
        {agentParts(parts, forceOpen)}
      </div>
    </div>
  );
}

const VIEW_IDS: ViewId[] = ['chat', 'sessions', 'kanban', 'memory', 'skills', 'models', 'permissions', 'settings'];

/** Fallback for clipboard when navigator.clipboard is unavailable (file:// under some Electron configs). */
async function jsCopyFallback(text: string): Promise<boolean> {
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', 'true');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

export function ChatView() {
  const client = useClient();
  const { sessionId: requestedSession, connection } = useAppStore();
  const sessionsResource = useResource((c) => c.sessions(), []);
  // Catálogo completo (todos los proveedores), igual que la TUI.
  const modelsResource = useResource((c) => c.allModels(), []);
  const commandsResource = useResource((c) => c.commands(), []);
  const skillsResource = useResource((c) => c.skills(), []);
  const effortResource = useResource((c) => c.effort(), []);
  const agentsResource = useResource((c) => c.agents(), []);

  const [sessions, setSessions] = useState<Session[]>([]);
  const [activeId, setActiveId] = useState<string | null>(requestedSession);
  const [messages, setMessages] = useState<Message[]>([]);
  // Estado en vivo por sesión: varias conversaciones pueden trabajar a la vez.
  const [streams, setStreams] = useState<Record<string, LiveStream>>({});
  const [runningIds, setRunningIds] = useState<Record<string, boolean>>({});
  const [openTabs, setOpenTabs] = useState<string[]>([]);
  const [draft, setDraft] = useState('');
  const [agent, setAgent] = useState<string>('build');
  const [effort, setEffort] = useState<string | null>(effortResource.data?.effort ?? null);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [effortPickerOpen, setEffortPickerOpen] = useState(false);
  const [agentPickerOpen, setAgentPickerOpen] = useState(false);
  const [commandResult, setCommandResult] = useState<{ title: string; lines: string[] } | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [expandAll, setExpandAll] = useState(false);
  const [agentQuestion, setAgentQuestion] = useState<{ id: string; question: string; options?: string[] } | null>(null);
  const [questionAnswer, setQuestionAnswer] = useState('');
  const [answering, setAnswering] = useState(false);
  const [attachedFiles, setAttachedFiles] = useState<string[]>([]);
  const [filter, setFilter] = useState('');
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [paletteIndex, setPaletteIndex] = useState(0);
  const [paletteDismissed, setPaletteDismissed] = useState(false);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [mentionDismissed, setMentionDismissed] = useState(false);
  const [tick, setTick] = useState(() => Date.now());
  const runStartedRef = useRef<Record<string, number>>({});

  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;
  // Borrador e imágenes ADJUNTAS por conversación: lo que escribes en un chat
  // nunca aparece ni se envía en otro (antes el borrador era global y se ligaban).
  const draftRef = useRef('');
  draftRef.current = draft;
  const filesRef = useRef<string[]>([]);
  filesRef.current = attachedFiles;
  const draftsBySessionRef = useRef<Record<string, string>>({});
  const filesBySessionRef = useRef<Record<string, string[]>>({});
  const prevActiveIdRef = useRef<string | null>(null);
  const tabsInitializedRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const autoScrollRef = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const messagesResource = useResource(
    (c) => (activeId ? c.messages(activeId) : Promise.resolve([])),
    [activeId],
  );

  const stream = activeId ? streams[activeId] ?? EMPTY_STREAM : EMPTY_STREAM;
  const running = activeId ? Boolean(runningIds[activeId]) : false;
  const anyRunning = Object.values(runningIds).some(Boolean);
  const activeSession = sessions.find((session) => session.id === activeId);
  const models = modelsResource.data ?? [];
  const effortLevels = effortResource.data?.levels?.length ? effortResource.data.levels : FALLBACK_EFFORTS;
  const effortLabel = effortLevels.find((level) => level.id === effort)?.label ?? 'Por defecto';
  const activeModel =
    models.find((model) => model.active) ??
    models.find((model) => model.providerID === connection.info?.provider && model.id === connection.info?.model?.id);
  const activeProviderID = activeModel?.providerID ?? connection.info?.provider;
  const activeModelID = activeModel?.id ?? connection.info?.model?.id;
  const activeModelLabel = activeModel
    ? `${activeModel.providerName ?? activeModel.provider ?? activeModel.providerID} · ${activeModel.name ?? activeModel.id}`
    : `${connection.info?.provider ?? 'servidor'} · ${connection.info?.model?.id ?? 'modelo activo'}`;

  useEffect(() => {
    if (!sessionsResource.data) return;
    setSessions(sessionsResource.data);
    if (!tabsInitializedRef.current) {
      tabsInitializedRef.current = true;
      const ids = sessionsResource.data.slice(0, 6).map((session) => session.id);
      if (activeIdRef.current && !ids.includes(activeIdRef.current)) ids.unshift(activeIdRef.current);
      setOpenTabs(ids);
    }
  }, [sessionsResource.data]);

  useEffect(() => {
    if (messagesResource.data) setMessages(messagesResource.data);
  }, [messagesResource.data]);

  useEffect(() => {
    if (requestedSession) {
      setActiveId(requestedSession);
      setOpenTabs((previous) => (previous.includes(requestedSession) ? previous : [requestedSession, ...previous]));
    }
  }, [requestedSession]);

  useEffect(() => {
    if (!activeId && sessions.length > 0) setActiveId(sessions[0].id);
  }, [sessions, activeId]);

  useEffect(() => {
    if (activeSession) setAgent(activeSession.agent ?? 'build');
  }, [activeSession]);

  useEffect(() => {
    if (effortResource.data) setEffort(effortResource.data.effort ?? null);
  }, [effortResource.data]);

  // Al cambiar de conversación: guarda el borrador de la anterior y restaura el de la nueva.
  useEffect(() => {
    const previousId = prevActiveIdRef.current;
    if (previousId && previousId !== activeId) {
      draftsBySessionRef.current[previousId] = draftRef.current;
      filesBySessionRef.current[previousId] = [...filesRef.current];
    }
    if (activeId && previousId !== activeId) {
      setDraft(draftsBySessionRef.current[activeId] ?? '');
      setAttachedFiles(filesBySessionRef.current[activeId] ?? []);
    }
    prevActiveIdRef.current = activeId;
  }, [activeId]);

  useEffect(() => {
    setMessages([]);
    autoScrollRef.current = false;
    stickRef.current = true;
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [activeId]);

  useEffect(() => {
    if (!anyRunning) return;
    const timer = window.setInterval(() => setTick(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [anyRunning]);

  const elapsed =
    activeId && running
      ? Math.max(0, Math.floor((tick - (runStartedRef.current[activeId] ?? tick)) / 1000))
      : 0;

  useEffect(() => {
    const element = textareaRef.current;
    if (!element) return;
    element.style.height = '0px';
    element.style.height = `${Math.min(element.scrollHeight, 180)}px`;
  }, [draft]);

  useEffect(() => {
    if (!autoScrollRef.current || !stickRef.current) return;
    const element = scrollRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [messages, stream]);

  const markRunning = (id: string, value: boolean): void => {
    setRunningIds((previous) => (Boolean(previous[id]) === value ? previous : { ...previous, [id]: value }));
    if (value) {
      if (!runStartedRef.current[id]) runStartedRef.current[id] = Date.now();
    } else {
      delete runStartedRef.current[id];
    }
  };

  const updateStream = (id: string, update: (previous: LiveStream) => LiveStream): void => {
    setStreams((previous) => ({ ...previous, [id]: update(previous[id] ?? EMPTY_STREAM) }));
  };

  const clearStream = (id: string): void => {
    setStreams((previous) => {
      if (!(id in previous)) return previous;
      const next = { ...previous };
      delete next[id];
      return next;
    });
  };

  // Al abrir una sesión, detecta si ya tiene un turno en marcha (aunque no hayan llegado eventos).
  useEffect(() => {
    if (!activeId) return;
    let cancelled = false;
    const targetId = activeId;
    void client
      .inbox(targetId)
      .then((items) => {
        if (cancelled) return;
        const activeItem = items.find((item) => item.status === 'running' || item.status === 'pending');
        if (!activeItem) return;
        const started = activeItem.startedAt ?? activeItem.createdAt;
        if (typeof started === 'number' && !runStartedRef.current[targetId]) runStartedRef.current[targetId] = started;
        setRunningIds((previous) => (previous[targetId] ? previous : { ...previous, [targetId]: true }));
        setStreams((previous) =>
          previous[targetId] ? previous : { ...previous, [targetId]: { ...EMPTY_STREAM, active: true } },
        );
      })
      .catch(() => {
        // Servidor sin /inbox o sin conexión: el SSE sigue siendo la fuente principal.
      });
    return () => {
      cancelled = true;
    };
  }, [activeId, client]);

  // Mientras la conversación activa trabaja: refresca mensajes y cierra el estado si el inbox queda libre.
  useEffect(() => {
    if (!activeId || !running) return;
    let cancelled = false;
    const targetId = activeId;
    const reloadMessages = messagesResource.reload;
    const reloadSessions = sessionsResource.reload;
    const sync = async (): Promise<void> => {
      try {
        const items = await client.inbox(targetId);
        if (cancelled) return;
        const activeItem = items.find((item) => item.status === 'running' || item.status === 'pending');
        if (activeItem) {
          const started = activeItem.startedAt ?? activeItem.createdAt;
          if (typeof started === 'number' && !runStartedRef.current[targetId]) runStartedRef.current[targetId] = started;
          reloadMessages();
        } else {
          const startedAt = runStartedRef.current[targetId] ?? 0;
          if (startedAt > 0 && Date.now() - startedAt > 4000) {
            markRunning(targetId, false);
            clearStream(targetId);
            reloadMessages();
            reloadSessions();
          }
        }
      } catch {
        // sin conexión: el SSE sigue siendo la fuente principal.
      }
    };
    const timer = window.setInterval(() => void sync(), 2000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activeId, running, client, messagesResource.reload, sessionsResource.reload]);

  useLunesEvents((event) => {
    const properties = event.properties;
    const sid = asText(properties.sessionID) || activeIdRef.current;
    if (!sid) return;
    const text = asText(properties.text) || asText(properties.delta);
    switch (event.type) {
      case 'run.started':
        markRunning(sid, true);
        updateStream(sid, (previous) => ({ ...previous, active: true }));
        break;
      case 'session.message.start':
        // Paso nuevo: el anterior ya está persistido. Se recarga el transcript de la
        // conversación activa y el stream en vivo arranca vacío (sin repetir texto).
        markRunning(sid, true);
        updateStream(sid, (previous) => ({ ...previous, active: true, text: '', reasoning: '', tools: [], swarm: previous.swarm }));
        if (sid === activeIdRef.current) messagesResource.reload();
        break;
      case 'session.reasoning.delta':
        if (!text) break;
        markRunning(sid, true);
        updateStream(sid, (previous) => ({ ...previous, active: true, reasoning: previous.reasoning + text }));
        break;
      case 'session.text.delta':
        if (!text) break;
        markRunning(sid, true);
        updateStream(sid, (previous) => ({ ...previous, active: true, text: previous.text + text }));
        break;
      case 'session.tool.start': {
        const name = asText(properties.tool) || 'herramienta';
        const toolId = asText(properties.toolID) || asText(properties.callID) || `${name}-${Date.now()}`;
        markRunning(sid, true);
        updateStream(sid, (previous) => ({
          ...previous,
          active: true,
          tools: [...previous.tools, { id: toolId, name, input: properties.input, status: 'running' }],
        }));
        break;
      }
      case 'session.tool.end': {
        const name = asText(properties.tool);
        const isError = properties.isError === true;
        updateStream(sid, (previous) => {
          const tools = [...previous.tools];
          for (let index = tools.length - 1; index >= 0; index -= 1) {
            if (tools[index].status === 'running' && (!name || tools[index].name === name)) {
              tools[index] = {
                ...tools[index],
                status: isError ? 'error' : 'done',
                output: properties.output,
              };
              break;
            }
          }
          return { ...previous, tools };
        });
        break;
      }
      case 'session.swarm.plan': {
        const total = Number(properties.total ?? 0);
        const rawSubtasks = Array.isArray(properties.subtasks) ? properties.subtasks : [];
        markRunning(sid, true);
        updateStream(sid, (previous) => ({
          ...previous,
          active: true,
          swarm: {
            total,
            concurrency: Number(properties.concurrency ?? 5),
            strategy: asText(properties.strategy) || undefined,
            agents: rawSubtasks.map((raw, position) => {
              const subtask = raw as Record<string, unknown>;
              return {
                index: Number(subtask.index ?? position + 1),
                total,
                title: asText(subtask.title) || `Subtarea ${position + 1}`,
                role: asText(subtask.role),
                agent: asText(subtask.agent) || 'general',
                status: 'pending' as const,
              };
            }),
          },
        }));
        break;
      }
      case 'session.swarm.subtask.start': {
        const index = Number(properties.index ?? 0);
        markRunning(sid, true);
        updateStream(sid, (previous) => {
          if (!previous.swarm) return previous;
          return {
            ...previous,
            active: true,
            swarm: {
              ...previous.swarm,
              agents: previous.swarm.agents.map((agent) =>
                agent.index === index
                  ? {
                      ...agent,
                      status: 'running' as const,
                      startedAt: Date.now(),
                      role: asText(properties.role) || agent.role,
                      dynamicAgent: asText(properties.dynamicAgent) || agent.dynamicAgent,
                      childSessionID: asText(properties.childSessionID) || agent.childSessionID,
                    }
                  : agent,
              ),
            },
          };
        });
        break;
      }
      case 'session.swarm.subtask.end': {
        const index = Number(properties.index ?? 0);
        const ok = properties.ok === true;
        updateStream(sid, (previous) => {
          if (!previous.swarm) return previous;
          return {
            ...previous,
            swarm: {
              ...previous.swarm,
              agents: previous.swarm.agents.map((agent) =>
                agent.index === index
                  ? {
                      ...agent,
                      status: ok ? ('done' as const) : ('error' as const),
                      steps: Number(properties.steps ?? 0),
                      ms: Number(properties.ms ?? 0),
                      preview: asText(properties.preview),
                      error: asText(properties.error) || undefined,
                    }
                  : agent,
              ),
            },
          };
        });
        break;
      }
      case 'session.done':
        markRunning(sid, false);
        clearStream(sid);
        if (sid === activeIdRef.current) messagesResource.reload();
        sessionsResource.reload();
        break;
      case 'session.agent.changed':
      case 'session.renamed':
      case 'session.undone':
      case 'session.redone':
        sessionsResource.reload();
        if (sid === activeIdRef.current) messagesResource.reload();
        break;
      case 'effort.changed':
        setEffort(typeof properties.effort === 'string' ? properties.effort : null);
        effortResource.reload();
        break;
      case 'model.changed':
        modelsResource.reload();
        sessionsResource.reload();
        break;
      case 'config.reloaded':
        effortResource.reload();
        modelsResource.reload();
        sessionsResource.reload();
        commandsResource.reload();
        break;
      default:
        break;
    }
  });

  // Preguntas del agente (herramienta `question`): el servidor emite question.request.
  useLunesEvents((event) => {
    if (event.type === 'question.request') {
      const id = asText(event.properties.id);
      const question = asText(event.properties.question);
      if (!id || !question) return;
      const rawOptions = event.properties.options;
      const options = Array.isArray(rawOptions) ? rawOptions.map((option) => String(option)) : undefined;
      setAgentQuestion({ id, question, options });
      setQuestionAnswer('');
    } else if (event.type === 'question.answered' || event.type === 'question.timeout') {
      const id = asText(event.properties.id);
      setAgentQuestion((previous) => (previous && previous.id === id ? null : previous));
    }
  });

  const answerQuestion = async (answer: string): Promise<void> => {
    if (!agentQuestion) return;
    setAnswering(true);
    try {
      await client.answerQuestion(agentQuestion.id, answer);
      setAgentQuestion(null);
    } catch (error) {
      appStore.toast('No se pudo responder', error instanceof Error ? error.message : '', 'error');
    } finally {
      setAnswering(false);
    }
  };

  const filteredSessions = sessions.filter((session) =>
    session.title.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  const tabSessions = openTabs
    .map((id) => sessions.find((session) => session.id === id))
    .filter((session): session is Session => Boolean(session));
  const contextWindow = activeModel?.contextWindow ?? connection.info?.model?.contextWindow ?? DEFAULT_CONTEXT_WINDOW;
  // Contexto real: tokens de entrada de la última respuesta (no el acumulado de la sesión).
  const lastAssistantUsage = [...messages]
    .reverse()
    .find((message) => message.role === 'assistant' && Number(message.tokens?.input ?? 0) > 0)?.tokens;
  const activeTokens = Number(lastAssistantUsage?.input ?? 0);
  const activeCacheRead = Number(lastAssistantUsage?.cacheRead ?? 0);
  const visibleMessages = dedupeRepeatedTexts(messages).filter(hasVisibleContent);

  // Catálogo de comandos: servidor (incluye los internos + alias + skills) + respaldo local.
  const commandCatalog = useMemo<Command[]>(() => {
    const fromServer = commandsResource.data ?? [];
    const skillCommands: Command[] = (skillsResource.data ?? []).map((skill) => ({
      name: `skill ${skill.name}`,
      description: skill.description ?? 'Skill del servidor',
      kind: 'skill',
    }));
    const merged = new Map<string, Command>();
    for (const command of [...fromServer, ...FALLBACK_COMMANDS, ...skillCommands]) {
      if (!merged.has(command.name)) merged.set(command.name, command);
    }
    return [...merged.values()];
  }, [commandsResource.data, skillsResource.data]);

  const commandQuery = draft.startsWith('/') ? draft.slice(1) : null;
  const commandMatches = useMemo<Command[]>(() => {
    if (commandQuery === null) return [];
    const needle = commandQuery.trim().toLowerCase();
    if (!needle) return commandCatalog;
    const matches = commandCatalog.filter((command) =>
      `${command.name} ${command.description ?? ''} ${(command.aliases ?? []).join(' ')}`.toLowerCase().includes(needle),
    );
    return matches.sort((a, b) => {
      const aStarts = a.name.toLowerCase().startsWith(needle) ? 0 : 1;
      const bStarts = b.name.toLowerCase().startsWith(needle) ? 0 : 1;
      return aStarts - bStarts;
    });
  }, [commandCatalog, commandQuery]);
  const paletteVisible = commandQuery !== null && !paletteDismissed;
  const activeCommandIndex = Math.min(paletteIndex, Math.max(0, commandMatches.length - 1));

  // Menciones @skill: lista completa de skills activas del servidor.
  const mentionMatch = /(?:^|\s)@([\w-]*)$/.exec(draft);
  const mentionQuery = mentionMatch ? mentionMatch[1] ?? '' : null;
  const mentionSkills = useMemo<Skill[]>(() => {
    if (mentionQuery === null) return [];
    const active = (skillsResource.data ?? []).filter(
      (skill) =>
        Boolean(skill.name) &&
        String((skill as Record<string, unknown>).status ?? 'active') === 'active',
    );
    const needle = mentionQuery.toLowerCase();
    if (!needle) return active;
    return active.filter((skill) => `${skill.name} ${skill.description ?? ''}`.toLowerCase().includes(needle));
  }, [mentionQuery, skillsResource.data]);
  const mentionVisible = mentionQuery !== null && !mentionDismissed && !paletteVisible;
  const activeMentionIndex = Math.min(mentionIndex, Math.max(0, mentionSkills.length - 1));

  useEffect(() => {
    setPaletteIndex(0);
  }, [commandQuery]);

  useEffect(() => {
    setMentionIndex(0);
  }, [mentionQuery]);

  const openSession = (id: string): void => {
    setActiveId(id);
    setOpenTabs((previous) => (previous.includes(id) ? previous : [id, ...previous]));
  };

  const closeTab = (id: string): void => {
    const next = openTabs.filter((tab) => tab !== id);
    setOpenTabs(next);
    if (activeId === id) setActiveId(next[0] ?? null);
  };

  const createSession = async (agentForNew: string = agent): Promise<Session | null> => {
    setBusy(true);
    try {
      const session = await client.createSession({ title: 'Nueva conversación', agent: agentForNew });
      setSessions((previous) => [session, ...previous.filter((item) => item.id !== session.id)]);
      setOpenTabs((previous) => [session.id, ...previous.filter((tab) => tab !== session.id)]);
      setActiveId(session.id);
      setMessages([]);
      setAgent(session.agent ?? agentForNew);
      textareaRef.current?.focus();
      return session;
    } catch (error) {
      appStore.toast('No se pudo crear la sesión', error instanceof Error ? error.message : '', 'error');
      return null;
    } finally {
      setBusy(false);
    }
  };

  const changeAgentMode = async (next: string): Promise<void> => {
    const previous = agent;
    setAgent(next);
    if (!activeId) return;
    try {
      const updated = await client.updateSession(activeId, { agent: next });
      setSessions((list) => list.map((session) => (session.id === activeId ? { ...session, ...updated, agent: next } : session)));
    } catch (error) {
      setAgent(previous);
      appStore.toast('No se pudo cambiar el modo', error instanceof Error ? error.message : '', 'error');
    }
  };

  const changeModel = async (providerID: string, modelID: string): Promise<void> => {
    try {
      const model = await client.setModel(providerID, modelID, activeId ?? undefined);
      modelsResource.reload();
      sessionsResource.reload();
      appStore.toast('Modelo activo', `${model.name ?? model.id} (${providerID})`);
    } catch (error) {
      appStore.toast('No se pudo cambiar el modelo', error instanceof Error ? error.message : '', 'error');
    }
  };

  const changeEffort = async (value: string | null): Promise<void> => {
    try {
      const result = await client.setEffort(value);
      setEffort(result.effort);
      effortResource.reload();
      appStore.toast(
        'Esfuerzo actualizado',
        result.effort ? `Effort: ${effortLevels.find((level) => level.id === result.effort)?.label ?? result.effort}` : 'Por defecto del proveedor',
      );
    } catch (error) {
      appStore.toast('No se pudo cambiar el esfuerzo', error instanceof Error ? error.message : '', 'error');
    }
  };

  const toggleTheme = (): void => {
    const current = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
    const next = current === 'dark' ? 'light' : 'dark';
    clearThemeOverride();
    document.documentElement.dataset.theme = next;
    appStore.saveSettings({ theme: next });
  };

  const insertMention = (skill: Skill): void => {
    setDraft((previous) => previous.replace(/@[\w-]*$/, `@${skill.name} `));
    setMentionDismissed(true);
    setMentionIndex(0);
    window.requestAnimationFrame(() => {
      const element = textareaRef.current;
      if (!element) return;
      element.focus();
      const end = element.value.length;
      element.setSelectionRange(end, end);
    });
  };

  const insertCommand = (command: Command): void => {
    setDraft(`/${command.name} `);
    setPaletteDismissed(true);
    setPaletteIndex(0);
    const element = textareaRef.current;
    if (!element) return;
    element.focus();
    window.requestAnimationFrame(() => {
      const end = element.value.length;
      element.setSelectionRange(end, end);
    });
  };

  const refreshAfterCommand = (outcome: CommandOutcome): void => {
    messagesResource.reload();
    sessionsResource.reload();
    modelsResource.reload();
    if (['effort', 'model', 'reload', 'restart'].includes(outcome.command ?? '')) effortResource.reload();
  };

  /** Runs a built-in slash command through the server; returns true when it was handled. */
  const runLocalCommand = async (text: string): Promise<boolean> => {
    let outcome: CommandOutcome;
    try {
      outcome = await client.runCommand(text, activeId ?? undefined);
    } catch (error) {
      appStore.toast('No se pudo ejecutar el comando', error instanceof Error ? error.message : String(error), 'error');
      return true;
    }
    if (!outcome.handled) return false;
    if (outcome.action === 'detail') {
      setCommandResult({
        title: outcome.title ?? `/${outcome.command ?? 'comando'}`,
        lines: outcome.lines ?? [outcome.message],
      });
      if (!outcome.ok) appStore.toast('Comando', outcome.message, 'error');
      refreshAfterCommand(outcome);
      return true;
    }
    if (!outcome.ok) {
      appStore.toast('Comando', outcome.message, 'error');
      if (outcome.lines?.length) {
        setCommandResult({ title: outcome.title ?? `/${outcome.command ?? 'comando'}`, lines: outcome.lines });
      }
      refreshAfterCommand(outcome);
      return true;
    }
    let defaultToast = true;
    switch (outcome.action) {
      case 'new-session':
        await createSession();
        break;
      case 'clear-session':
        if (activeId) closeTab(activeId);
        await createSession();
        break;
      case 'open-sessions':
        appStore.navigate('sessions');
        break;
      case 'open-models':
        setModelPickerOpen(true);
        break;
      case 'open-effort':
        setEffortPickerOpen(true);
        break;
      case 'open-agents':
        setAgentPickerOpen(true);
        break;
      case 'open-view': {
        const view = outcome.view === 'keys' ? 'settings' : outcome.view;
        if (view && (VIEW_IDS as string[]).includes(view)) appStore.navigate(view as ViewId);
        break;
      }
      case 'toggle-theme':
        toggleTheme();
        break;
      case 'toggle-details':
        setExpandAll((value) => !value);
        break;
      case 'abort':
        await abort();
        break;
      case 'copy': {
        const copyText = String(outcome.data?.text ?? '');
        try {
          await navigator.clipboard.writeText(copyText);
          appStore.toast('Copiado', 'Última respuesta copiada al portapapeles');
        } catch {
          const copied = await jsCopyFallback(copyText);
          if (copied) appStore.toast('Copiado', 'Última respuesta copiada al portapapeles');
          else appStore.toast('No se pudo copiar', 'El portapapeles no está disponible.', 'error');
        }
        defaultToast = false;
        break;
      }
      case 'editor':
        setEditorOpen(true);
        break;
      case 'exit':
        if (window.lunes?.window?.close) void window.lunes.window.close();
        else appStore.toast('Salir', 'Cierra la ventana para salir.');
        break;
      case 'open-session': {
        const session = outcome.data?.session as Session | undefined;
        if (session) {
          setSessions((previous) => [session, ...previous.filter((item) => item.id !== session.id)]);
          setOpenTabs((previous) => [session.id, ...previous.filter((tab) => tab !== session.id)]);
          setActiveId(session.id);
        }
        break;
      }
      default:
        break;
    }
    if (outcome.command === 'export' && outcome.data?.payload) {
      downloadJSON(`lunes-${activeId ?? 'sesion'}.json`, outcome.data.payload);
    }
    if (typeof outcome.data?.effort !== 'undefined') {
      setEffort(typeof outcome.data.effort === 'string' ? outcome.data.effort : null);
    }
    if (defaultToast) appStore.toast('Comando', outcome.message);
    refreshAfterCommand(outcome);
    return true;
  };

  const send = async (): Promise<void> => {
    const text = draft.trim();
    const files = attachedFiles;
    if (!text && files.length === 0) return;
    // Los comandos internos (/abort, /effort, /help, /plan, /status…) funcionan aunque
    // esta conversación esté trabajando; solo los prompts esperan a que termine.
    if (text.startsWith('/')) {
      setPaletteDismissed(false);
      setPaletteIndex(0);
      const handled = await runLocalCommand(text);
      if (handled) {
        setDraft('');
        return;
      }
    }
    let target = activeId;
    if (!target) {
      const created = await createSession();
      if (!created) return;
      target = created.id;
    }
    if (runningIds[target]) {
      appStore.toast(
        'Esta conversación ya está respondiendo',
        'Abre o crea otra conversación para trabajar en paralelo, o espera a que termine.',
      );
      return;
    }
    const outgoing = text || '(imagen adjunta)';
    setDraft('');
    setAttachedFiles([]);
    markRunning(target, true);
    updateStream(target, () => ({ active: true, text: '', reasoning: '', tools: [] }));
    setMessages((previous) => [
      ...previous,
      {
        id: `local-${Date.now()}`,
        role: 'user',
        createdAt: Date.now(),
        parts: [
          { type: 'text', text: outgoing },
          ...files.map((file) => ({ type: 'file', path: file })),
        ],
      },
    ]);
    stickRef.current = true;
    autoScrollRef.current = true;
    try {
      await client.prompt(target, outgoing, agent, files);
    } catch (error) {
      markRunning(target, false);
      clearStream(target);
      appStore.toast(
        'No se pudo enviar el mensaje',
        error instanceof Error ? error.message : String(error),
        'error',
      );
    }
  };

  const pickImages = async (): Promise<void> => {
    const bridge = window.lunes;
    if (!bridge?.dialog?.pickImages) {
      appStore.toast('Adjuntar imágenes solo está disponible en la app de escritorio', '', 'error');
      return;
    }
    try {
      const paths = await bridge.dialog.pickImages();
      if (paths.length === 0) return;
      setAttachedFiles((previous) => [...previous, ...paths.filter((item) => !previous.includes(item))]);
    } catch (error) {
      appStore.toast('No se pudo abrir el selector', error instanceof Error ? error.message : '', 'error');
    }
  };

  const abort = async (): Promise<void> => {
    const target = activeId;
    if (!target) return;
    try {
      await client.abort(target);
    } catch (error) {
      appStore.toast('No se pudo detener', error instanceof Error ? error.message : '', 'error');
    } finally {
      markRunning(target, false);
      clearStream(target);
    }
  };

  const saveTitle = async (): Promise<void> => {
    if (!activeSession) return;
    const title = titleDraft.trim();
    setEditingTitle(false);
    if (!title || title === activeSession.title) return;
    try {
      const updated = await client.updateSession(activeSession.id, { title });
      setSessions((previous) =>
        previous.map((session) =>
          session.id === updated.id ? { ...session, ...updated, title } : session,
        ),
      );
    } catch (error) {
      appStore.toast('No se pudo renombrar', error instanceof Error ? error.message : '', 'error');
    }
  };

  const deleteSession = async (id: string): Promise<void> => {
    setBusy(true);
    try {
      if (runningIds[id]) {
        await client.abort(id).catch(() => undefined);
      }
      await client.deleteSession(id);
      const remaining = sessions.filter((session) => session.id !== id);
      setSessions(remaining);
      setOpenTabs((previous) => previous.filter((tab) => tab !== id));
      clearStream(id);
      markRunning(id, false);
      if (activeId === id) setActiveId(remaining[0]?.id ?? null);
      setConfirmDelete(null);
      appStore.toast('Sesión eliminada', sessions.find((session) => session.id === id)?.title);
    } catch (error) {
      appStore.toast('No se pudo eliminar', error instanceof Error ? error.message : '', 'error');
    } finally {
      setBusy(false);
    }
  };

  const forkSession = async (): Promise<void> => {
    if (!activeId) return;
    try {
      const fork = await client.forkSession(activeId);
      setSessions((previous) => [fork, ...previous]);
      setOpenTabs((previous) => [fork.id, ...previous.filter((tab) => tab !== fork.id)]);
      setActiveId(fork.id);
      appStore.toast('Sesión ramificada', fork.title);
    } catch (error) {
      appStore.toast('No se pudo ramificar', error instanceof Error ? error.message : '', 'error');
    }
  };

  const exportSession = async (): Promise<void> => {
    if (!activeId) return;
    try {
      const payload = await client.exportSession(activeId);
      downloadJSON(`lunes-${activeId}.json`, payload);
    } catch (error) {
      appStore.toast('No se pudo exportar', error instanceof Error ? error.message : '', 'error');
    }
  };

  const compactSession = async (): Promise<void> => {
    if (!activeId) return;
    try {
      await client.compact(activeId);
      appStore.toast('Contexto compactado', 'La sesión sigue disponible con menos tokens.');
      messagesResource.reload();
    } catch (error) {
      appStore.toast('No se pudo compactar', error instanceof Error ? error.message : '', 'error');
    }
  };

  const confirmTarget = confirmDelete ? sessions.find((session) => session.id === confirmDelete) : undefined;

  const transcript = (
    <div
      className="chat-scroll"
      ref={scrollRef}
      onScroll={() => {
        const element = scrollRef.current;
        if (!element) return;
        stickRef.current =
          element.scrollHeight - element.scrollTop - element.clientHeight < 90;
      }}
    >
      {!activeId ? (
        <div className="chat-hero">
          <span className="chat-hero-mark" aria-hidden="true">
            <BonsaiMark size={60} />
          </span>
          <h2>¿En qué piensa hoy?</h2>
          <p>
            Luna corre sobre su servidor local: tus sesiones, memoria y skills viven en tu equipo.
          </p>
          <Button variant="primary" icon={<Icon name="plus" size={16} />} onClick={() => void createSession()}>
            Nueva conversación
          </Button>
        </div>
      ) : messagesResource.loading && messages.length === 0 && !stream.active ? (
        <div className="chat-loading">
          <Spinner size={22} />
          <span>Cargando la conversación…</span>
        </div>
      ) : messagesResource.error && messages.length === 0 ? (
        <div className="chat-inline-error">
          <ErrorState message={messagesResource.error} onRetry={messagesResource.reload} />
        </div>
      ) : visibleMessages.length === 0 && !stream.active ? (
        <div className="chat-hero chat-hero-compact">
          <span className="chat-hero-mark" aria-hidden="true">
            <BonsaiMark size={44} />
          </span>
          <h2>Empieza por donde quieras</h2>
          <p>Luna conoce el workspace, la memoria y las skills activas de este servidor.</p>
          <div className="chat-suggestions">
            {SUGGESTIONS.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                className="suggestion"
                onClick={() => {
                  setDraft(suggestion);
                  textareaRef.current?.focus();
                }}
              >
                {suggestion}
                <Icon name="arrowUpRight" size={13} />
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="transcript">
          {visibleMessages.map((message) => (
            <MessageRow key={message.id} message={message} forceOpen={expandAll} />
          ))}
          {stream.active && running ? (
            <div className="msg msg-agent">
              <span className="msg-avatar" aria-hidden="true">
                <LunaMark size={15} />
              </span>
              <div className="msg-stack">
                <div className="msg-meta msg-meta-agent">
                  <span>Luna</span>
                  <span className="meta-sep" />
                  <span>
                    {stream.swarm
                      ? 'coordinando el enjambre…'
                      : stream.text
                        ? 'escribiendo…'
                        : stream.reasoning
                          ? 'razonando…'
                          : stream.tools.length > 0
                            ? 'trabajando…'
                            : 'pensando…'}
                  </span>
                  {elapsed > 0 ? (
                    <>
                      <span className="meta-sep" />
                      <span>{elapsed}s</span>
                    </>
                  ) : null}
                </div>
                {!stream.text && stream.tools.length === 0 && !stream.swarm ? (
                  <div className="live-progress" role="status">
                    <Spinner size={12} />
                    <span>
                      {stream.reasoning
                        ? `Razonando… ${stream.reasoning.length.toLocaleString('es-ES')} caracteres`
                        : 'Pensando la respuesta…'}
                      {elapsed > 0 ? ` · ${elapsed}s` : ''}
                    </span>
                  </div>
                ) : null}
                {stream.reasoning ? <ReasoningBlock text={stream.reasoning} forceOpen={expandAll} /> : null}
                {stream.swarm ? <SwarmPanel swarm={stream.swarm} /> : null}
                {stream.tools.map((tool) => (
                  <ToolCallCard
                    key={tool.id}
                    call={{
                      type: 'tool_call',
                      tool: tool.name,
                      input: tool.input,
                      state: tool.status === 'running' ? 'running' : 'completed',
                    }}
                    result={
                      tool.output !== undefined
                        ? { type: 'tool_result', output: tool.output, isError: tool.status === 'error' }
                        : undefined
                    }
                    forceOpen={expandAll}
                  />
                ))}
                {stream.text ? <RichText text={stream.text} className="rich-chat" /> : null}
                <span className="stream-cursor" aria-hidden="true" />
              </div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );

  if (sessionsResource.error && sessions.length === 0) {
    return (
      <div className="view chat-view">
        <ErrorState message={sessionsResource.error} onRetry={sessionsResource.reload} />
      </div>
    );
  }

  const agentsList = agentsResource.data?.length
    ? agentsResource.data
    : [
        { name: 'build', description: 'Agente principal con acceso completo a herramientas.', mode: 'primary' },
        { name: 'plan', description: 'Agente de planificación: investiga y propone un plan sin modificar archivos.', mode: 'primary' },
        { name: 'general', description: 'Subagente general para tareas delegadas.', mode: 'subagent' },
        { name: 'explore', description: 'Subagente de exploración rápida de código.', mode: 'subagent' },
      ];

  return (
    <div className="view chat-view">
      <div className="chat-layout">
        <aside className="session-rail" aria-label="Conversaciones">
          <div className="session-rail-head">
            <div>
              <p className="rail-eyebrow">Conversaciones</p>
              <p className="rail-count">{sessions.length} sesiones</p>
            </div>
            <IconButton
              icon={<Icon name="plus" size={16} />}
              label="Nueva conversación"
              variant="soft"
              onClick={() => void createSession()}
              disabled={busy}
            />
          </div>
          <div className="rail-search">
            <Icon name="search" size={14} />
            <input
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              placeholder="Filtrar"
              aria-label="Filtrar conversaciones"
            />
          </div>
          <div className="session-list">
            {sessionsResource.loading && sessions.length === 0 ? (
              <>
                <Skeleton className="skeleton-session" />
                <Skeleton className="skeleton-session" />
                <Skeleton className="skeleton-session" />
              </>
            ) : filteredSessions.length === 0 ? (
              <p className="rail-empty">
                {sessions.length === 0 ? 'Todavía no hay conversaciones.' : 'Nada coincide con el filtro.'}
              </p>
            ) : (
              filteredSessions.map((session) => {
                const sessionRunning = Boolean(runningIds[session.id]);
                const isActive = session.id === activeId;
                return (
                  <div key={session.id} className={`session-row ${isActive ? 'is-active' : ''}`.trim()}>
                    <button
                      type="button"
                      className={`session-item ${isActive ? 'is-active' : ''}`.trim()}
                      onClick={() => openSession(session.id)}
                      aria-current={isActive ? 'true' : undefined}
                    >
                      <span className="session-item-title">
                        {sessionRunning ? <span className="session-live-dot" aria-label="trabajando" /> : null}
                        {session.title}
                      </span>
                      <span className="session-item-meta">
                        {sessionRunning ? (
                          <>
                            <span className="session-running-label">trabajando…</span>
                            <span className="meta-sep" />
                          </>
                        ) : null}
                        <span>{timeAgo(session.updatedAt)}</span>
                        {session.tokens ? (
                          <>
                            <span className="meta-sep" />
                            <span>{formatTokens(session.tokens)} acum.</span>
                          </>
                        ) : null}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="session-close"
                      aria-label={`Cerrar conversación ${session.title}`}
                      title="Cerrar conversación"
                      onClick={() => setConfirmDelete(session.id)}
                    >
                      <Icon name="close" size={12} />
                    </button>
                  </div>
                );
              })
            )}
          </div>
          <div className="rail-context">
            <div className="rail-context-head">
              <span className="rail-context-title">
                <span aria-hidden="true">❀</span> Contexto
              </span>
              <span className="rail-context-sub">
                {activeSession ? activeSession.model ?? 'modelo activo' : 'sin sesión'}
              </span>
            </div>
            <ContextMeter
              tokens={activeTokens}
              cachedTokens={activeCacheRead}
              contextWindow={contextWindow}
              className="context-meter-rail"
            />
          </div>
          <div className="session-rail-foot">
            <span className={`server-dot phase-${client.mode === 'demo' ? 'demo' : 'online'}`} />
            <span>{client.mode === 'demo' ? 'Datos de demostración' : 'Servidor local'}</span>
          </div>
        </aside>

        <section className="chat-main" aria-label="Conversación">
          <div className="chat-tabs" role="tablist" aria-label="Conversaciones abiertas">
            {tabSessions.map((session) => {
              const isActive = session.id === activeId;
              const sessionRunning = Boolean(runningIds[session.id]);
              return (
                <div key={session.id} className={`chat-tab ${isActive ? 'is-active' : ''}`.trim()}>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    className="chat-tab-title"
                    onClick={() => setActiveId(session.id)}
                    title={session.title}
                  >
                    {sessionRunning ? <Spinner size={10} /> : null}
                    <span>{session.title}</span>
                  </button>
                  <button
                    type="button"
                    className="chat-tab-close"
                    aria-label={`Cerrar pestaña ${session.title}`}
                    title="Cerrar pestaña"
                    onClick={() => closeTab(session.id)}
                  >
                    <Icon name="close" size={11} />
                  </button>
                </div>
              );
            })}
            {tabSessions.length === 0 ? <span className="chat-tabs-empty">Sin pestañas abiertas</span> : null}
          </div>

          <header className="chat-head">
            <div className="chat-head-main">
              <div className="chat-title-row">
                {editingTitle && activeSession ? (
                  <Input
                    className="chat-title-input"
                    value={titleDraft}
                    autoFocus
                    onChange={(event) => setTitleDraft(event.target.value)}
                    onBlur={() => void saveTitle()}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        void saveTitle();
                      }
                      if (event.key === 'Escape') setEditingTitle(false);
                    }}
                    aria-label="Título de la sesión"
                  />
                ) : activeSession ? (
                  <button
                    type="button"
                    className="chat-title"
                    title="Renombrar sesión"
                    onClick={() => {
                      setTitleDraft(activeSession.title);
                      setEditingTitle(true);
                    }}
                  >
                    <span>{activeSession.title}</span>
                    <Icon name="edit" size={13} />
                  </button>
                ) : (
                  <span className="chat-title chat-title-empty">Nueva conversación</span>
                )}
                {activeSession?.parentID ? (
                  <Badge tone="outline">
                    <Icon name="fork" size={11} /> rama
                  </Badge>
                ) : null}
              </div>
              <p className="chat-sub">
                {activeSession ? (
                  <>
                    <span>{activeSession.agent ?? 'build'}</span>
                    <span className="meta-sep" />
                    <span>{activeModelLabel}</span>
                    <span className="meta-sep" />
                    <span>effort {effortLabel}</span>
                    <span className="meta-sep" />
                    <span>{messages.length} mensajes</span>
                    {activeSession.tokens ? (
                      <>
                        <span className="meta-sep" />
                        <span>{formatTokens(activeSession.tokens)} acum.</span>
                      </>
                    ) : null}
                  </>
                ) : (
                  'Elige una sesión o crea una nueva'
                )}
              </p>
            </div>
            <div className="chat-head-actions">
              <IconButton
                icon={<Icon name="archive" size={16} />}
                label="Compactar contexto"
                onClick={() => void compactSession()}
                disabled={!activeId}
              />
              <IconButton
                icon={<Icon name="fork" size={16} />}
                label="Ramificar sesión"
                onClick={() => void forkSession()}
                disabled={!activeId}
              />
              <IconButton
                icon={<Icon name="download" size={16} />}
                label="Exportar JSON"
                onClick={() => void exportSession()}
                disabled={!activeId}
              />
              <IconButton
                icon={<Icon name="trash" size={16} />}
                label="Eliminar sesión"
                onClick={() => activeId && setConfirmDelete(activeId)}
                disabled={!activeId}
              />
            </div>
          </header>

          <div className="chat-toolbar">
            <div className="chat-toolbar-group">
              <Segmented
                value={agent === 'plan' ? 'plan' : 'build'}
                onChange={(value) => void changeAgentMode(value)}
                ariaLabel="Modo del agente (Build / Plan)"
                size="sm"
                options={[
                  { value: 'build', label: 'Build' },
                  { value: 'plan', label: 'Plan' },
                ]}
              />
              {agent !== 'build' && agent !== 'plan' ? (
                <Badge tone="outline">agente: {agent}</Badge>
              ) : null}
              <ModelPicker
                models={models}
                activeProviderID={activeProviderID}
                activeModelID={activeModelID}
                loading={modelsResource.loading}
                open={modelPickerOpen}
                onOpenChange={setModelPickerOpen}
                onSelect={changeModel}
                onRefresh={() => modelsResource.reload()}
              />
              <EffortPicker
                effort={effort}
                levels={effortLevels}
                open={effortPickerOpen}
                onOpenChange={setEffortPickerOpen}
                onSelect={changeEffort}
              />
            </div>
            <div className="chat-toolbar-right">
              <ContextMeter
                tokens={activeTokens}
                cachedTokens={activeCacheRead}
                contextWindow={contextWindow}
                className="context-meter-head"
              />
              <div className="chat-toolbar-status" aria-live="polite">
                {running ? (
                  <>
                    <Spinner size={12} />
                    <span>
                      Luna está trabajando
                      {stream.tools.length > 0
                        ? ` · ${stream.tools.length} ${stream.tools.length === 1 ? 'herramienta' : 'herramientas'}`
                        : stream.text
                          ? ' · escribiendo'
                          : stream.reasoning
                            ? ' · razonando'
                            : ' · pensando'}
                      {elapsed > 0 ? ` · ${elapsed}s` : ''}
                    </span>
                  </>
                ) : (
                  <span className="toolbar-idle">
                    {Object.values(runningIds).filter(Boolean).length > 1
                      ? `${Object.values(runningIds).filter(Boolean).length} conversaciones trabajando`
                      : 'Listo para responder'}
                  </span>
                )}
              </div>
            </div>
          </div>

          {transcript}

          <div className="composer-wrap">
            <div className="composer-stack">
              {mentionVisible ? (
                <div
                  className="command-palette mention-palette"
                  id="composer-mention-list"
                  role="listbox"
                  aria-label="Mencionar skills"
                >
                  <div className="command-palette-head">
                    <span className="command-palette-title">
                      <span aria-hidden="true">✿</span> Skills (@{mentionQuery}) · {mentionSkills.length}
                    </span>
                    <span className="command-palette-hint">
                      <Kbd>↑</Kbd>
                      <Kbd>↓</Kbd> navegar · <Kbd>Enter</Kbd> insertar · <Kbd>Esc</Kbd> cerrar
                    </span>
                  </div>
                  {mentionSkills.length === 0 ? (
                    <p className="command-empty">Ninguna skill coincide con «@{mentionQuery}».</p>
                  ) : (
                    <div className="command-list">
                      {mentionSkills.map((skill, index) => {
                        const active = index === activeMentionIndex;
                        return (
                          <button
                            key={`mention-${skill.name}`}
                            id={`composer-mention-${index}`}
                            type="button"
                            role="option"
                            aria-selected={active}
                            tabIndex={-1}
                            className={`command-item ${active ? 'is-active' : ''}`.trim()}
                            onMouseDown={(event) => event.preventDefault()}
                            onMouseEnter={() => setMentionIndex(index)}
                            onClick={() => insertMention(skill)}
                          >
                            <span className="command-kind command-kind-skill" aria-hidden="true">
                              ✿
                            </span>
                            <span className="command-name">@{skill.name}</span>
                            <span className="command-desc">{skill.description ?? ''}</span>
                            <span className="command-tag">skill</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : null}
              {paletteVisible ? (
                <div
                  className="command-palette"
                  id="composer-command-list"
                  role="listbox"
                  aria-label="Comandos y skills"
                >
                  <div className="command-palette-head">
                    <span className="command-palette-title">
                      <span aria-hidden="true">❀</span> Comandos y skills · {commandMatches.length}
                    </span>
                    <span className="command-palette-hint">
                      <Kbd>↑</Kbd>
                      <Kbd>↓</Kbd> navegar · <Kbd>Enter</Kbd> insertar · <Kbd>Esc</Kbd> cerrar
                    </span>
                  </div>
                  {commandMatches.length === 0 ? (
                    <p className="command-empty">
                      Ningún comando coincide con «/{commandQuery}».
                    </p>
                  ) : (
                    <div className="command-list">
                      {commandMatches.map((command, index) => {
                        const active = index === activeCommandIndex;
                        return (
                          <button
                            key={`${command.kind}-${command.name}`}
                            id={`composer-command-${index}`}
                            type="button"
                            role="option"
                            aria-selected={active}
                            tabIndex={-1}
                            className={`command-item ${active ? 'is-active' : ''}`.trim()}
                            onMouseDown={(event) => event.preventDefault()}
                            onMouseEnter={() => setPaletteIndex(index)}
                            onClick={() => insertCommand(command)}
                          >
                            <span
                              className={`command-kind command-kind-${command.kind}`}
                              aria-hidden="true"
                            >
                              {command.kind === 'skill' ? '✿' : '/'}
                            </span>
                            <span className="command-name">/{command.name}</span>
                            <span className="command-desc">{command.description}</span>
                            {command.args ? <span className="command-tag">args</span> : null}
                            {command.kind === 'skill' ? (
                              <span className="command-tag">skill</span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : null}
              <div className={`composer ${running ? 'is-running' : ''}`.trim()}>
                {attachedFiles.length > 0 ? (
                  <div className="composer-attachments" role="list" aria-label="Imágenes adjuntas">
                    {attachedFiles.map((file) => {
                      const name = file.split(/[\\/]/).pop() ?? file;
                      return (
                        <span className="attachment-chip" key={file} role="listitem" title={file}>
                          <span className="attachment-name">{name}</span>
                          <button
                            type="button"
                            className="attachment-remove"
                            aria-label={`Quitar ${name}`}
                            onClick={() =>
                              setAttachedFiles((previous) => previous.filter((item) => item !== file))
                            }
                          >
                            ×
                          </button>
                        </span>
                      );
                    })}
                  </div>
                ) : null}
                <textarea
                  ref={textareaRef}
                  className="composer-input"
                  value={draft}
                  rows={1}
                  placeholder={activeId ? 'Escribe a Luna… (/ comandos · @ skills · /swarm <tarea>)' : 'Crea o elige una conversación para empezar'}
                  aria-label="Mensaje para Luna"
                  aria-autocomplete="list"
                  aria-expanded={paletteVisible}
                  aria-controls={paletteVisible ? 'composer-command-list' : undefined}
                  aria-activedescendant={
                    paletteVisible && commandMatches[activeCommandIndex]
                      ? `composer-command-${activeCommandIndex}`
                      : undefined
                  }
                  disabled={!activeId}
                  onChange={(event) => {
                    setDraft(event.target.value);
                    setPaletteDismissed(false);
                    setPaletteIndex(0);
                    setMentionDismissed(false);
                    setMentionIndex(0);
                  }}
                  onKeyDown={(event) => {
                    if (mentionVisible) {
                      if (event.key === 'ArrowDown') {
                        event.preventDefault();
                        if (mentionSkills.length > 0) {
                          setMentionIndex((activeMentionIndex + 1) % mentionSkills.length);
                        }
                        return;
                      }
                      if (event.key === 'ArrowUp') {
                        event.preventDefault();
                        if (mentionSkills.length > 0) {
                          setMentionIndex(
                            (activeMentionIndex - 1 + mentionSkills.length) % mentionSkills.length,
                          );
                        }
                        return;
                      }
                      if (event.key === 'Escape') {
                        event.preventDefault();
                        setMentionDismissed(true);
                        return;
                      }
                      if (
                        (event.key === 'Enter' || event.key === 'Tab') &&
                        mentionSkills.length > 0 &&
                        !event.nativeEvent.isComposing
                      ) {
                        event.preventDefault();
                        insertMention(mentionSkills[activeMentionIndex]);
                        return;
                      }
                    }
                    if (paletteVisible) {
                      if (event.key === 'ArrowDown') {
                        event.preventDefault();
                        if (commandMatches.length > 0) {
                          setPaletteIndex((activeCommandIndex + 1) % commandMatches.length);
                        }
                        return;
                      }
                      if (event.key === 'ArrowUp') {
                        event.preventDefault();
                        if (commandMatches.length > 0) {
                          setPaletteIndex(
                            (activeCommandIndex - 1 + commandMatches.length) %
                              commandMatches.length,
                          );
                        }
                        return;
                      }
                      if (event.key === 'Escape') {
                        event.preventDefault();
                        setPaletteDismissed(true);
                        return;
                      }
                      if (
                        (event.key === 'Enter' || event.key === 'Tab') &&
                        commandMatches.length > 0 &&
                        !event.nativeEvent.isComposing &&
                        !event.shiftKey
                      ) {
                        const selectedCommand = commandMatches[activeCommandIndex];
                        const exactCommand =
                          event.key === 'Enter' &&
                          selectedCommand?.kind === 'command' &&
                          draft.trim().toLowerCase() === `/${selectedCommand.name.toLowerCase()}`;
                        if (!exactCommand) {
                          // Nombre incompleto: Enter/Tab completa el comando en el composer.
                          event.preventDefault();
                          insertCommand(selectedCommand);
                          return;
                        }
                        // Nombre exacto escrito: Enter lo ejecuta (sigue hasta el envío de abajo).
                      }
                    }
                    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      void send();
                    }
                  }}
                />
                <div className="composer-actions">
                  <IconButton
                    icon={<Icon name="upload" size={14} />}
                    label="Adjuntar imagen"
                    size="sm"
                    disabled={!activeId || running}
                    onClick={() => void pickImages()}
                  />
                  {running ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={<Icon name="stop" size={13} />}
                      onClick={() => void abort()}
                    >
                      Detener
                    </Button>
                  ) : (
                    <Button
                      variant="accent"
                      size="sm"
                      icon={<Icon name="send" size={14} />}
                      onClick={() => void send()}
                      disabled={(!draft.trim() && attachedFiles.length === 0) || !activeId}
                    >
                      Enviar
                    </Button>
                  )}
                </div>
              </div>
            </div>
            <div className="composer-hint">
              <span>
                <Kbd>Enter</Kbd> envía · <Kbd>/</Kbd> comandos · <Kbd>@</Kbd> skills
              </span>
              <span>{estimateTokens(draft)} tokens</span>
            </div>
          </div>
        </section>
      </div>

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        title="¿Eliminar esta conversación?"
        description={
          confirmTarget
            ? `Se eliminará «${confirmTarget.title}» y su historial. Esta acción no se puede deshacer.`
            : undefined
        }
        confirmLabel="Eliminar"
        tone="danger"
        loading={busy}
        onConfirm={() => confirmDelete && void deleteSession(confirmDelete)}
        onCancel={() => setConfirmDelete(null)}
      />

      <Modal
        open={agentPickerOpen}
        onClose={() => setAgentPickerOpen(false)}
        title="Agentes"
        description="Elige el agente de esta conversación (Build actúa, Plan solo investiga y planifica)."
        size="sm"
      >
        <div className="agent-options">
          {agentsList.map((entry) => (
            <Button
              key={entry.name}
              variant={entry.name === agent ? 'accent' : 'secondary'}
              size="sm"
              onClick={() => {
                setAgentPickerOpen(false);
                void changeAgentMode(entry.name);
              }}
            >
              {entry.name} · {entry.mode ?? 'primary'}
              {entry.description ? ` — ${entry.description}` : ''}
            </Button>
          ))}
        </div>
      </Modal>

      <Modal
        open={Boolean(commandResult)}
        onClose={() => setCommandResult(null)}
        title={commandResult?.title ?? 'Comando'}
        size="lg"
        footer={
          <Button variant="secondary" onClick={() => setCommandResult(null)}>
            Cerrar
          </Button>
        }
      >
        <pre className="command-result-lines">{commandResult?.lines?.join('\n') ?? ''}</pre>
      </Modal>

      <Modal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        title="Editor del mensaje"
        description="Edita el mensaje con calma; al cerrar sigue en el composer listo para enviar."
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditorOpen(false)}>
              Cancelar
            </Button>
            <Button
              variant="accent"
              onClick={() => {
                setEditorOpen(false);
                textareaRef.current?.focus();
              }}
            >
              Usar texto
            </Button>
          </>
        }
      >
        <textarea
          className="input textarea command-editor"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          rows={10}
          aria-label="Editar mensaje"
        />
      </Modal>

      <Modal
        open={Boolean(agentQuestion)}
        onClose={() => {
          if (agentQuestion) void answerQuestion('');
        }}
        title="L.U.N.E.S. pregunta"
        description={agentQuestion?.question}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => void answerQuestion('')} disabled={answering}>
              Cancelar
            </Button>
            <Button
              variant="accent"
              loading={answering}
              disabled={!questionAnswer.trim()}
              onClick={() => void answerQuestion(questionAnswer.trim())}
            >
              Responder
            </Button>
          </>
        }
      >
        {agentQuestion?.options?.length ? (
          <div className="question-options">
            {agentQuestion.options.map((option) => (
              <Button
                key={option}
                variant={questionAnswer === option ? 'accent' : 'secondary'}
                size="sm"
                onClick={() => setQuestionAnswer(option)}
              >
                {option}
              </Button>
            ))}
          </div>
        ) : null}
        <Input
          value={questionAnswer}
          onChange={(event) => setQuestionAnswer(event.target.value)}
          placeholder="Escribe tu respuesta…"
          aria-label="Respuesta a la pregunta de L.U.N.E.S."
          onKeyDown={(event) => {
            if (event.key === 'Enter' && questionAnswer.trim() && !answering) {
              event.preventDefault();
              void answerQuestion(questionAnswer.trim());
            }
          }}
        />
      </Modal>
    </div>
  );
}
