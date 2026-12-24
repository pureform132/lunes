import type {
  AdiaOperation,
  AgentInfo,
  Command,
  Dispatcher,
  Health,
  Info,
  KanbanCard,
  KanbanEvent,
  McpServer,
  MemoryEntry,
  Message,
  ModelInfo,
  PermissionRequest,
  PermissionRule,
  Provider,
  ServerConfig,
  Session,
  Skill,
  SkillProposal,
  ToolInfo,
} from './types';

const now = Date.now();
const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;
const iso = (offsetMs: number): string => new Date(now - offsetMs).toISOString();

export const DEMO_HEALTH: Health = {
  ok: true,
  name: 'L.U.N.E.S.',
  version: '1.4.2',
  uptimeMs: 7_423_000,
};

export const DEMO_INFO: Info = {
  name: 'L.U.N.E.S.',
  version: '1.4.2',
  platform: 'win32',
  arch: 'x64',
  directory: '~/lunes',
  provider: 'L.U.N.E.S. Local',
  model: { id: 'savant-1', name: 'Savant', contextWindow: 1_048_576 },
  models: 5,
  sessions: 5,
  skills: 5,
  memoryEntries: 8,
  agents: 2,
  uptimeMs: 7_423_000,
};

export const DEMO_CONFIG: ServerConfig = {
  directory: '~/lunes',
  model: 'savant-1',
  agent: 'build',
  theme: 'paper',
  permissions: {
    bash: 'ask',
    edit_file: 'ask',
    read_file: 'allow',
  },
};

export const DEMO_PROVIDERS: Provider[] = [
  {
    id: 'lunes-local',
    name: 'L.U.N.E.S. Local',
    configured: true,
    status: 'connected',
    env: ['LUNES_LOCAL_KEY'],
    models: 3,
  },
  {
    id: 'lunes-gateway',
    name: 'L.U.N.E.S. Gateway',
    configured: true,
    status: 'connected',
    env: ['LUNES_API_KEY'],
    models: 2,
  },
  {
    id: 'lunes-edge',
    name: 'L.U.N.E.S. Edge',
    configured: false,
    status: 'needs_key',
    env: ['LUNES_EDGE_KEY'],
    models: 1,
  },
];

export const DEMO_MODELS: ModelInfo[] = [
  {
    id: 'savant-1',
    name: 'Savant',
    provider: 'L.U.N.E.S. Local',
    contextWindow: 1_048_576,
    maxOutput: 32_000,
    supportsTools: true,
    supportsReasoning: true,
    supportsVision: true,
    active: true,
  },
  {
    id: 'scout-1',
    name: 'Scout',
    provider: 'L.U.N.E.S. Local',
    contextWindow: 128_000,
    maxOutput: 16_000,
    supportsTools: true,
    supportsReasoning: false,
    supportsVision: false,
  },
  {
    id: 'reasoner-1',
    name: 'Reasoner',
    provider: 'L.U.N.E.S. Local',
    contextWindow: 1_000_000,
    maxOutput: 64_000,
    supportsTools: true,
    supportsReasoning: true,
    supportsVision: false,
  },
  {
    id: 'gateway-fast',
    name: 'Gateway Fast',
    provider: 'L.U.N.E.S. Gateway',
    contextWindow: 64_000,
    maxOutput: 8_000,
    supportsTools: true,
    supportsReasoning: false,
    supportsVision: false,
  },
  {
    id: 'edge-mini',
    name: 'Edge Mini',
    provider: 'L.U.N.E.S. Edge',
    contextWindow: 32_000,
    maxOutput: 4_000,
    supportsTools: false,
    supportsReasoning: false,
    supportsVision: false,
  },
];

export const DEMO_AGENTS: AgentInfo[] = [
  {
    name: 'build',
    description: 'Ejecuta cambios en el workspace, con acceso a herramientas.',
    mode: 'primary',
    model: 'savant-1',
  },
  {
    name: 'plan',
    description: 'Planifica y razona sin modificar archivos.',
    mode: 'primary',
    model: 'savant-1',
  },
];

export const DEMO_TOOLS: ToolInfo[] = [
  { name: 'read_file', description: 'Lee un archivo del workspace.' },
  { name: 'write_file', description: 'Crea o reemplaza un archivo.' },
  { name: 'edit_file', description: 'Aplica un parche a un archivo existente.' },
  { name: 'bash', description: 'Ejecuta un comando en la terminal del proyecto.' },
  { name: 'glob', description: 'Encuentra rutas por patrón.' },
  { name: 'grep', description: 'Busca texto dentro del workspace.' },
  { name: 'web_search', description: 'Consulta información actual en la web.' },
  { name: 'task', description: 'Delega un objetivo a un subagente.' },
];

export const DEMO_SESSIONS: Session[] = [
  {
    id: 'ses_7f3a91c2',
    title: 'Refactor del pipeline de eventos',
    agent: 'build',
    model: 'savant-1',
    createdAt: iso(2 * HOUR),
    updatedAt: iso(12 * MIN),
    tokens: 48_210,
    cost: 0.42,
    messageCount: 18,
    directory: '~/lunes',
  },
  {
    id: 'ses_2c8b04a1',
    title: 'Investigar fuga de memoria en el renderer',
    agent: 'plan',
    model: 'savant-1',
    createdAt: iso(5 * HOUR),
    updatedAt: iso(2 * HOUR),
    tokens: 23_140,
    cost: 0.18,
    messageCount: 9,
    directory: '~/lunes',
  },
  {
    id: 'ses_9d1e77b4',
    title: 'Diseño del panel de permisos',
    agent: 'build',
    model: 'reasoner-1',
    parentID: 'ses_7f3a91c2',
    createdAt: iso(DAY + 3 * HOUR),
    updatedAt: iso(DAY),
    tokens: 15_200,
    cost: 0.11,
    messageCount: 6,
    directory: '~/lunes',
  },
  {
    id: 'ses_4ab2c0e8',
    title: 'Migrar el cliente a Vite 6',
    agent: 'build',
    model: 'savant-1',
    createdAt: iso(2 * DAY + HOUR),
    updatedAt: iso(2 * DAY),
    tokens: 33_210,
    cost: 0.27,
    messageCount: 14,
    directory: '~/lunes',
  },
  {
    id: 'ses_8e51dd09',
    title: 'Resumen semanal del workspace',
    agent: 'plan',
    model: 'scout-1',
    createdAt: iso(4 * DAY),
    updatedAt: iso(4 * DAY),
    tokens: 8_120,
    cost: 0.06,
    messageCount: 4,
    directory: '~/lunes',
  },
];

export const DEMO_MESSAGES: Record<string, Message[]> = {
  ses_7f3a91c2: [
    {
      id: 'msg_1',
      role: 'user',
      createdAt: iso(40 * MIN),
      parts: [
        {
          type: 'text',
          text: 'Refactoriza la suscripción SSE para que la reconexión sea incremental: no quiero que cada caída recargue la vista completa. El código vive en src/lib/sse.ts.',
        },
      ],
    },
    {
      id: 'msg_2',
      role: 'assistant',
      model: 'savant-1',
      createdAt: iso(38 * MIN),
      parts: [
        {
          type: 'reasoning',
          text: 'La recarga completa viene de dos sitios: el handler de estado cierra la conexión y el store reemplaza el cliente. Primero leo sse.ts y después separo la reconexión del ciclo de vida de la vista.',
        },
        {
          type: 'tool_call',
          id: 'call_read_1',
          tool: 'read_file',
          input: { path: 'src/lib/sse.ts' },
          state: 'completed',
        },
        {
          type: 'tool_result',
          id: 'call_read_1',
          tool: 'read_file',
          output: 'export function connectEvents(baseUrl, token) {\n  // … 84 líneas\n}',
        },
        {
          type: 'text',
          text: 'He encontrado el problema: `connectEvents` destruye la conexión anterior y el store notifica a todas las vistas. Voy a introducir un backoff propio y a mantener el stream vivo durante la reconexión.',
        },
        {
          type: 'tool_call',
          id: 'call_edit_1',
          tool: 'edit_file',
          input: { path: 'src/lib/sse.ts', patch: '+ const backoff = Math.min(15_000, 700 * 2 ** attempt);' },
          state: 'completed',
        },
        {
          type: 'tool_result',
          id: 'call_edit_1',
          tool: 'edit_file',
          output: 'Archivo actualizado · +42 −18',
        },
        {
          type: 'text',
          text: 'Listo. La reconexión ahora usa backoff exponencial (0,7 s → 15 s), conserva los listeners y sólo emite `reconnecting` al store. La vista ya no se recarga: los deltas se aplican sobre el mensaje en curso.\n\nTambién probé el caso de servidor caído: la UI mantiene el último transcript y retoma el stream al volver.',
        },
        { type: 'step_finish' },
      ],
    },
    {
      id: 'msg_3',
      role: 'user',
      createdAt: iso(20 * MIN),
      parts: [
        { type: 'text', text: 'Añade un contador de intentos visible en el banner de reconexión.' },
      ],
    },
    {
      id: 'msg_4',
      role: 'assistant',
      model: 'savant-1',
      createdAt: iso(18 * MIN),
      parts: [
        {
          type: 'text',
          text: 'Hecho: el banner muestra «Reconectando · intento 3» y desaparece en cuanto el stream vuelve a abrirse. Los intentos se reinician a 0 tras una conexión estable de 5 s.',
        },
        { type: 'step_finish' },
      ],
    },
  ],
  ses_2c8b04a1: [
    {
      id: 'msg_10',
      role: 'user',
      createdAt: iso(3 * HOUR),
      parts: [
        {
          type: 'text',
          text: 'El renderer crece ~40 MB por hora con el chat abierto. ¿Dónde está la fuga?',
        },
      ],
    },
    {
      id: 'msg_11',
      role: 'assistant',
      model: 'savant-1',
      createdAt: iso(2.8 * HOUR),
      parts: [
        {
          type: 'reasoning',
          text: 'Sospecho de los listeners de SSE: cada cambio de sesión añade un handler nuevo. Voy a buscar `addEventListener` y los efectos sin cleanup.',
        },
        {
          type: 'tool_call',
          id: 'call_grep_1',
          tool: 'grep',
          input: { pattern: 'addEventListener|onLunesEvent|useEffect', path: 'src' },
          state: 'completed',
        },
        {
          type: 'tool_result',
          id: 'call_grep_1',
          tool: 'grep',
          output: 'src/lib/sse.ts:2 matches\nsrc/views/ChatView.tsx:3 matches\nsrc/views/KanbanView.tsx:1 match',
        },
        {
          type: 'text',
          text: 'La fuga está en los listeners de SSE: `ChatView` se suscribe en cada cambio de sesión y nunca ejecuta el cleanup. Cada mensaje entrante retiene el estado anterior del transcript.\n\nPropuesta: devolver la función de baja desde `onLunesEvent` (ya lo hace) y usarla en un `useEffect` con `[activeId]` como dependencia. Con eso el heap debería estabilizarse.',
        },
        { type: 'step_finish' },
      ],
    },
  ],
  ses_9d1e77b4: [
    {
      id: 'msg_20',
      role: 'user',
      createdAt: iso(DAY + 2 * HOUR),
      parts: [
        {
          type: 'text',
          text: '¿Cómo debería mostrar las reglas de permisos sin hacerlas editables?',
        },
      ],
    },
    {
      id: 'msg_21',
      role: 'assistant',
      model: 'reasoner-1',
      createdAt: iso(DAY + HOUR),
      parts: [
        {
          type: 'text',
          text: 'Yo separaría dos cosas: una tabla de solo lectura con la regla, el patrón y una insignia de acción (permitir / preguntar / denegar), y una bandeja aparte con las solicitudes pendientes, que sí son accionables.\n\nLa tabla puede vivir en una card `glass` con filas de 44 px y la acción alineada a la derecha; la bandeja, en una columna de cards con aprobar/denegar. Así el usuario entiende qué es configuración y qué requiere su decisión ahora.',
        },
        { type: 'step_finish' },
      ],
    },
  ],
  ses_4ab2c0e8: [
    {
      id: 'msg_30',
      role: 'user',
      createdAt: iso(2 * DAY + 50 * MIN),
      parts: [{ type: 'text', text: 'Migra el renderer a Vite 6 sin romper el build de Electron.' }],
    },
    {
      id: 'msg_31',
      role: 'assistant',
      model: 'savant-1',
      createdAt: iso(2 * DAY + 40 * MIN),
      parts: [
        {
          type: 'text',
          text: 'Migrado. `base: "./"` para que los assets resuelvan desde `file://`, salida del main a `dist-electron` y el build encadenado `tsc && vite build`. El CSP permite el HMR en desarrollo y queda restrictivo en producción.',
        },
        { type: 'step_finish' },
      ],
    },
  ],
  ses_8e51dd09: [
    {
      id: 'msg_40',
      role: 'user',
      createdAt: iso(4 * DAY),
      parts: [{ type: 'text', text: 'Resume en 5 puntos qué cambió esta semana en el workspace.' }],
    },
    {
      id: 'msg_41',
      role: 'assistant',
      model: 'scout-1',
      createdAt: iso(4 * DAY),
      parts: [
        {
          type: 'text',
          text: '1. El cliente de escritorio estrena la paleta de jardín japonés (sakura, musgo y madera).\n2. La reconexión SSE pasó a backoff exponencial.\n3. El Kanban ganó dispatcher pausable.\n4. Memoria con contador de tokens y exportación.\n5. Se añadieron capturas automáticas de las ocho vistas.',
        },
        { type: 'step_finish' },
      ],
    },
  ],
};

export const DEMO_CARDS: KanbanCard[] = [
  {
    id: 'card_01',
    title: 'Exportación CSV del historial de sesiones',
    description: 'Añadir un botón de exportación CSV junto al de JSON, con columnas legibles.',
    prompt: 'Implementa la exportación CSV en Sesiones reutilizando los datos de /api/sessions.',
    priority: 'low',
    labels: ['mejora', 'sesiones'],
    status: 'backlog',
    attempts: 0,
    createdAt: iso(3 * DAY),
    updatedAt: iso(DAY),
    checklist: [
      { text: 'Definir columnas', done: true },
      { text: 'Escapar comas y saltos', done: false },
      { text: 'Añadir test manual', done: false },
    ],
  },
  {
    id: 'card_02',
    title: 'Investigar timeout del servidor MCP',
    description: 'El servidor de navegador agota el tiempo a los 15 s. Revisar handshake y logs.',
    priority: 'medium',
    labels: ['investigación', 'mcp'],
    status: 'backlog',
    attempts: 0,
    createdAt: iso(2 * DAY),
    updatedAt: iso(2 * DAY),
  },
  {
    id: 'card_03',
    title: 'Rediseñar la bandeja de permisos',
    description:
      'Separar reglas (solo lectura) de solicitudes pendientes (accionables) y mostrar la acción solicitada.',
    prompt: 'Reescribe PermissionsView con dos secciones claras y estados vacíos cuidados.',
    priority: 'high',
    labels: ['ui', 'seguridad'],
    status: 'ready',
    attempts: 0,
    createdAt: iso(2 * DAY),
    updatedAt: iso(4 * HOUR),
    checklist: [
      { text: 'Tabla de reglas', done: true },
      { text: 'Bandeja pendiente', done: false },
      { text: 'Estado vacío', done: false },
    ],
  },
  {
    id: 'card_04',
    title: 'Reconexión SSE incremental',
    description: 'Evitar que una caída del stream recargue la vista completa del chat.',
    prompt:
      'Implementa backoff exponencial en src/lib/sse.ts y elimina el remount de ChatView.',
    priority: 'high',
    labels: ['chat', 'estabilidad'],
    status: 'in_progress',
    attempts: 2,
    sessionID: 'ses_7f3a91c2',
    createdAt: iso(DAY),
    updatedAt: iso(12 * MIN),
    checklist: [
      { text: 'Backoff exponencial', done: true },
      { text: 'Contador de intentos', done: true },
      { text: 'Probar servidor caído', done: false },
    ],
  },
  {
    id: 'card_05',
    title: 'Contador de tokens en Memoria',
    description: 'Estimar tokens por entrada y mostrar el total por panel.',
    priority: 'medium',
    labels: ['memoria'],
    status: 'review',
    attempts: 1,
    sessionID: 'ses_9d1e77b4',
    createdAt: iso(2 * DAY),
    updatedAt: iso(3 * HOUR),
    checklist: [
      { text: 'Estimador', done: true },
      { text: 'Total por panel', done: true },
    ],
  },
  {
    id: 'card_06',
    title: 'Migrar el dispatcher a colas persistentes',
    description: 'Si la app se cierra a mitad de un tick, el estado del dispatcher se pierde.',
    priority: 'high',
    labels: ['kanban', 'bloqueado'],
    status: 'blocked',
    attempts: 3,
    createdAt: iso(4 * DAY),
    updatedAt: iso(5 * HOUR),
    checklist: [
      { text: 'Diseñar formato de cola', done: true },
      { text: 'Recuperación al arrancar', done: false },
    ],
  },
  {
    id: 'card_07',
    title: 'Tema jardín sakura',
    description: 'Sustituir la paleta anterior por cerezo, musgo y madera sobre washi.',
    priority: 'medium',
    labels: ['diseño'],
    status: 'done',
    attempts: 1,
    createdAt: iso(6 * DAY),
    updatedAt: iso(2 * DAY),
    checklist: [
      { text: 'Tokens', done: true },
      { text: 'Contraste AA', done: true },
    ],
  },
  {
    id: 'card_08',
    title: 'Ventana frameless con barra propia',
    description: 'Barra de título arrastrable, controles de ventana y sidebar de navegación.',
    priority: 'low',
    labels: ['desktop'],
    status: 'done',
    attempts: 1,
    createdAt: iso(8 * DAY),
    updatedAt: iso(3 * DAY),
  },
  {
    id: 'card_09',
    title: 'Detalle lateral de tarjeta',
    description: 'Historial de eventos, prompt editable y acciones de cancelar.',
    priority: 'medium',
    labels: ['kanban', 'ui'],
    status: 'ready',
    attempts: 0,
    createdAt: iso(DAY),
    updatedAt: iso(6 * HOUR),
  },
];

export const DEMO_DISPATCHER: Dispatcher = {
  running: true,
  paused: false,
  intervalMs: 60_000,
  active: 'card_04',
  ticks: 128,
};

export const DEMO_CARD_EVENTS: Record<string, KanbanEvent[]> = {
  card_04: [
    { id: 'ev_1', type: 'created', message: 'Tarjeta creada en backlog', createdAt: iso(DAY) },
    { id: 'ev_2', type: 'moved', message: 'backlog → ready', createdAt: iso(20 * HOUR) },
    { id: 'ev_3', type: 'dispatched', message: 'El dispatcher tomó la tarjeta', createdAt: iso(8 * HOUR) },
    { id: 'ev_4', type: 'attempt', message: 'Intento #1 fallido · timeout de build', createdAt: iso(7 * HOUR) },
    { id: 'ev_5', type: 'attempt', message: 'Intento #2 · backoff implementado', createdAt: iso(2 * HOUR) },
    { id: 'ev_6', type: 'moved', message: 'ready → in_progress', createdAt: iso(12 * MIN) },
  ],
  card_06: [
    { id: 'ev_10', type: 'created', message: 'Tarjeta creada', createdAt: iso(4 * DAY) },
    { id: 'ev_11', type: 'attempt', message: 'Intento #3 fallido · la cola no persiste', createdAt: iso(5 * HOUR) },
    { id: 'ev_12', type: 'blocked', message: 'Bloqueada: requiere decisión de arquitectura', createdAt: iso(5 * HOUR) },
  ],
};

export const DEMO_MEMORY: MemoryEntry[] = [
  {
    id: 'mem_soul_1',
    kind: 'soul',
    section: 'Identidad',
    importance: 1,
    content:
      'Soy Luna, la voz de L.U.N.E.S. Hablo con precisión y sin adornos: primero el resultado, luego el detalle útil.',
    createdAt: iso(30 * DAY),
  },
  {
    id: 'mem_soul_2',
    kind: 'soul',
    section: 'Principios',
    importance: 0.95,
    content:
      'Claridad antes que ingenio. Explico las decisiones, reconozco la incertidumbre y nunca invento el estado de un sistema.',
    createdAt: iso(30 * DAY),
  },
  {
    id: 'mem_soul_3',
    kind: 'soul',
    section: 'Voz',
    importance: 0.9,
    content:
      'Español cercano y directo. Frases cortas, sin jerga innecesaria. Cuando algo falla, digo qué falló y qué haré después.',
    createdAt: iso(22 * DAY),
  },
  {
    id: 'mem_mem_1',
    kind: 'memory',
    section: 'Proyecto',
    importance: 0.9,
    content:
      'El cliente de escritorio de L.U.N.E.S. vive en apps/desktop: Electron + Vite + React 18 + TypeScript, sin Tailwind.',
    createdAt: iso(10 * DAY),
  },
  {
    id: 'mem_mem_2',
    kind: 'memory',
    section: 'Decisiones',
    importance: 0.85,
    content:
      'La paleta oficial es de jardín japonés: sakura #FF9EC4 / #FFC4DC / #D4558A, musgo #A3C47C / #5D8A4F / #2F4A2C, madera #8A5A3A / #5A3A24, dorado #E8C27A y papel nocturno #120D14 (washi #F3EBDC en claro). Todo derivado sale de mezclarlos u opacarlos.',
    createdAt: iso(9 * DAY),
  },
  {
    id: 'mem_mem_3',
    kind: 'memory',
    section: 'Arquitectura',
    importance: 0.8,
    content:
      'El renderer nunca llama al servidor directamente en Electron: todo el HTTP y el SSE pasan por IPC desde el proceso principal.',
    createdAt: iso(6 * DAY),
  },
  {
    id: 'mem_mem_4',
    kind: 'memory',
    section: 'Preferencias',
    importance: 0.7,
    content: 'Commits pequeños y PRs revisables. Cada cambio de UI incluye una captura antes/después.',
    createdAt: iso(5 * DAY),
  },
  {
    id: 'mem_mem_5',
    kind: 'memory',
    section: 'Operación',
    importance: 0.65,
    content:
      'Si el servidor local no responde, la app entra en modo demo y muestra el badge DEMO; nunca se queda en una pantalla en blanco.',
    createdAt: iso(2 * DAY),
  },
];

export const DEMO_SKILLS: Skill[] = [
  {
    name: 'frontend-craft',
    description: 'Sistema de diseño y microinteracciones para interfaces L.U.N.E.S.',
    version: '2.1.0',
    enabled: true,
    uses: 14,
    updatedAt: iso(3 * DAY),
    path: 'skills/frontend-craft/SKILL.md',
    content:
      '# frontend-craft\n\n## Cuándo usarla\nCualquier cambio visual en el cliente de escritorio.\n\n## Reglas\n- Paleta de jardín japonés (sakura, musgo, madera, dorado) y sus derivados por mezcla.\n- Tipografía grande, jerarquía antes que decoración.\n- Radios de 16–24 px en cards; 10 px en controles.\n- Toda animación respeta `prefers-reduced-motion`.\n- Foco visible siempre: 2 px de acento con offset.\n\n## Checklist\n1. ¿La pantalla respira?\n2. ¿El estado vacío orienta?\n3. ¿El error dice qué hacer?\n4. ¿Funciona sólo con teclado?\n',
  },
  {
    name: 'sse-debugging',
    description: 'Diagnóstico de streams SSE, reconexión y ciclos de vida de listeners.',
    version: '1.3.2',
    enabled: true,
    uses: 6,
    updatedAt: iso(8 * DAY),
    path: 'skills/sse-debugging/SKILL.md',
    content:
      '# sse-debugging\n\n## Cuándo usarla\nEl chat deja de recibir deltas, se duplican mensajes o el heap crece.\n\n## Pasos\n1. Verifica el estado del stream en Ajustes → Conexión.\n2. Comprueba que cada suscripción devuelve su cleanup.\n3. Reproduce con el servidor caído y vuelve a levantarlo.\n4. Mide reconexiones: deben ser exponenciales, no en bucle.\n',
  },
  {
    name: 'kanban-dispatcher',
    description: 'Operar el dispatcher de tarjetas sin dejar trabajo huérfano.',
    version: '1.0.4',
    enabled: true,
    uses: 3,
    updatedAt: iso(12 * DAY),
    path: 'skills/kanban-dispatcher/SKILL.md',
    content:
      '# kanban-dispatcher\n\n## Cuándo usarla\nAntes de pausar, reanudar o forzar un tick.\n\n## Reglas\n- Nunca pares el dispatcher mientras hay una tarjeta activa sin registrarlo en eventos.\n- Un tick manual no debe solaparse con uno automático.\n- Si una tarjeta lleva 3 intentos, márcala como bloqueada con motivo.\n',
  },
  {
    name: 'memory-curation',
    description: 'Mantener Alma y Memoria cortas, útiles y sin duplicados.',
    version: '0.9.0',
    enabled: true,
    uses: 8,
    updatedAt: iso(20 * DAY),
    path: 'skills/memory-curation/SKILL.md',
    content:
      '# memory-curation\n\n## Cuándo usarla\nAl cerrar una tarea o cuando la memoria crece sin control.\n\n## Reglas\n- Una idea por entrada.\n- Lo que cambia seguido no va a Alma.\n- Importancia < 0.5: probablemente borrable.\n- Exporta antes de un import masivo.\n',
  },
  {
    name: 'release-notes',
    description: 'Escribir notas de versión claras a partir de los cambios reales.',
    version: '1.2.0',
    enabled: false,
    uses: 2,
    updatedAt: iso(28 * DAY),
    path: 'skills/release-notes/SKILL.md',
    content:
      '# release-notes\n\n## Cuándo usarla\nAntes de etiquetar una versión.\n\n## Formato\n- Una línea por cambio visible para el usuario.\n- Lo interno sólo si afecta al rendimiento o la seguridad.\n- Sin promesas: describe lo que ya hace el build.\n',
  },
];

export const DEMO_PROPOSALS: SkillProposal[] = [
  {
    id: 'prop_01',
    name: 'permission-triage',
    description: 'Clasifica solicitudes de permiso por riesgo y propone una decisión.',
    status: 'pending',
    createdAt: iso(6 * HOUR),
    content:
      '# permission-triage\n\n1. Lee la herramienta y el patrón.\n2. Marca riesgo alto si el patrón es destructivo.\n3. Propone aprobar sólo lecturas y comandos de build.\n4. Deja una razón de una línea para el usuario.\n',
  },
  {
    id: 'prop_02',
    name: 'screenshot-qa',
    description: 'Captura cada vista en modo demo y revisa desbordes antes de publicar.',
    status: 'pending',
    createdAt: iso(DAY),
    content:
      '# screenshot-qa\n\n1. `npm run screenshot`.\n2. Revisa las 8 capturas de screenshots/.\n3. Busca texto cortado, cards desalineadas y estados vacíos pobres.\n4. Anota hallazgos como tarjetas del Kanban.\n',
  },
];

export const DEMO_PERMISSION_RULES: PermissionRule[] = [
  { tool: '*', pattern: 'read, list, glob, grep', action: 'allow', source: 'sistema' },
  { tool: 'bash', pattern: 'npm run build', action: 'allow', source: 'proyecto' },
  { tool: 'bash', pattern: '*', action: 'ask', source: 'proyecto' },
  { tool: 'edit_file', pattern: '*', action: 'ask', source: 'sistema' },
  { tool: 'write_file', pattern: 'apps/desktop/**', action: 'allow', source: 'proyecto' },
  { tool: 'bash', pattern: 'rm -rf *', action: 'deny', source: 'sistema' },
];

export const DEMO_PENDING_PERMISSIONS: PermissionRequest[] = [
  {
    id: 'perm_01',
    tool: 'bash',
    pattern: 'npm run screenshot',
    description: 'Ejecutar el script de capturas para QA visual',
    action: 'ask',
    createdAt: iso(4 * MIN),
    sessionID: 'ses_7f3a91c2',
  },
  {
    id: 'perm_02',
    tool: 'write_file',
    pattern: 'apps/desktop/src/views/KanbanView.tsx',
    description: 'Actualizar la vista Kanban con el detalle lateral',
    action: 'ask',
    createdAt: iso(9 * MIN),
    sessionID: 'ses_9d1e77b4',
  },
];

export const DEMO_MCP: McpServer[] = [
  {
    name: 'grafito',
    status: 'connected',
    tools: [
      'create_page',
      'update_page',
      'search_pages',
      'create_database',
      'render_canvas',
      'manage_comments',
    ],
    lastConnectedAt: iso(3 * MIN),
  },
  {
    name: 'rea',
    status: 'connected',
    tools: [
      'open_target',
      'inspect_binary',
      'list_strings',
      'decompile',
      'export_evidence',
      'close_binary',
    ],
    lastConnectedAt: iso(7 * MIN),
  },
  {
    name: 'elevenlabs',
    status: 'needs-auth',
    tools: [],
    error: 'Falta la clave ELEVENLABS_API_KEY en el entorno del servidor.',
  },
  {
    name: 'composio',
    status: 'needs-auth',
    tools: [],
    error: 'Cuenta no conectada: ejecuta «composio link» para autorizar la integración.',
  },
  {
    name: 'netlify',
    status: 'needs-auth',
    tools: [],
    error: 'Token de Netlify ausente o caducado.',
  },
  {
    name: 'tripo',
    status: 'needs-auth',
    tools: [],
    error: 'Requiere la API key de Tripo para generar modelos 3D.',
  },
  {
    name: 'meganote',
    status: 'error',
    tools: [],
    error: 'No se pudo iniciar el proceso «meganote-mcp»: tiempo de espera agotado tras 10 s.',
  },
];

export const DEMO_COMMANDS: Command[] = [
  {
    name: 'help',
    description: 'Muestra la ayuda y los comandos disponibles en esta sesión.',
    kind: 'command',
  },
  {
    name: 'compact',
    description: 'Compacta el contexto de la conversación activa.',
    kind: 'command',
  },
  {
    name: 'export',
    description: 'Exporta la conversación actual en JSON.',
    kind: 'command',
  },
  {
    name: 'fork',
    description: 'Crea una rama a partir de la conversación actual.',
    kind: 'command',
  },
  {
    name: 'abort',
    description: 'Detiene la respuesta en curso.',
    kind: 'command',
  },
  {
    name: 'skill',
    description: 'Invoca una skill del servidor con «/skill <nombre>».',
    template: '/skill ',
    kind: 'command',
  },
  {
    name: 'frontend-craft',
    description: 'Sistema de diseño y microinteracciones para interfaces L.U.N.E.S.',
    kind: 'skill',
  },
  {
    name: 'sse-debugging',
    description: 'Diagnóstico de streams SSE, reconexión y ciclos de vida de listeners.',
    kind: 'skill',
  },
  {
    name: 'kanban-dispatcher',
    description: 'Operar el dispatcher de tarjetas sin dejar trabajo huérfano.',
    kind: 'skill',
  },
  {
    name: 'memory-curation',
    description: 'Mantener Alma y Memoria cortas, útiles y sin duplicados.',
    kind: 'skill',
  },
  {
    name: 'release-notes',
    description: 'Escribir notas de versión claras a partir de los cambios reales.',
    kind: 'skill',
  },
];

export const DEMO_ADIA_OPERATIONS: AdiaOperation[] = [
  { name: 'summarize_memory', description: 'Resume y consolida entradas de memoria.' },
  { name: 'triage_permissions', description: 'Clasifica solicitudes de permiso por riesgo.' },
  { name: 'generate_skill_proposal', description: 'Propone una skill nueva desde una sesión.' },
];
