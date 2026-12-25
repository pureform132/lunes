/**
 * Declarative catalog of the aida ("adia") APIs L.U.N.E.S. exposes. Each
 * operation maps to either a REST route of the dashboard/serve FastAPI or a
 * JSON-RPC method of the tui_gateway. `raw.get` / `raw.request` keep every
 * other route reachable without a bespoke wrapper.
 */
export type AidaTransport = "rest" | "rpc"

export interface AidaOperation {
  id: string
  family: string
  description: string
  kind: "read" | "write"
  transport: AidaTransport
  /** REST only: HTTP method and path template with :params. */
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"
  path?: string
  /** RPC only: gateway method name. */
  rpcMethod?: string
  /** Named parameters accepted from tools. */
  params?: string[]
}

export const AIDA_OPERATIONS: AidaOperation[] = [
  // ── Estado y salud ───────────────────────────────────────────────────────
  { id: "status", family: "estado", description: "Estado del sistema aida (versión, gateway, sesiones).", kind: "read", transport: "rest", method: "GET", path: "/api/status" },
  { id: "health", family: "estado", description: "Liveness barato del servicio.", kind: "read", transport: "rest", method: "GET", path: "/api/health" },
  { id: "doctor", family: "estado", description: "Diagnóstico del entorno aida.", kind: "write", transport: "rest", method: "POST", path: "/api/ops/doctor" },

  // ── Sesiones (REST) ─────────────────────────────────────────────────────
  { id: "sessions.list", family: "sesiones", description: "Lista sesiones con filtros.", kind: "read", transport: "rest", method: "GET", path: "/api/sessions", params: ["limit", "archived", "pinned"] },
  { id: "sessions.search", family: "sesiones", description: "Busca sesiones por texto.", kind: "read", transport: "rest", method: "GET", path: "/api/sessions/search", params: ["q", "limit"] },
  { id: "sessions.stats", family: "sesiones", description: "Estadísticas agregadas de sesiones.", kind: "read", transport: "rest", method: "GET", path: "/api/sessions/stats" },
  { id: "sessions.get", family: "sesiones", description: "Detalle de una sesión.", kind: "read", transport: "rest", method: "GET", path: "/api/sessions/:id", params: ["id"] },
  { id: "sessions.messages", family: "sesiones", description: "Mensajes de una sesión.", kind: "read", transport: "rest", method: "GET", path: "/api/sessions/:id/messages", params: ["id", "limit"] },
  { id: "sessions.timeline", family: "sesiones", description: "Línea temporal de una sesión.", kind: "read", transport: "rest", method: "GET", path: "/api/sessions/:id/timeline", params: ["id"] },
  { id: "sessions.export", family: "sesiones", description: "Exporta una sesión.", kind: "read", transport: "rest", method: "GET", path: "/api/sessions/:id/export", params: ["id"] },
  { id: "sessions.delete", family: "sesiones", description: "Borra una sesión.", kind: "write", transport: "rest", method: "DELETE", path: "/api/sessions/:id", params: ["id"] },
  { id: "sessions.import", family: "sesiones", description: "Importa sesiones.", kind: "write", transport: "rest", method: "POST", path: "/api/sessions/import" },

  // ── Memoria ─────────────────────────────────────────────────────────────
  { id: "memory.get", family: "memoria", description: "Estado del proveedor de memoria.", kind: "read", transport: "rest", method: "GET", path: "/api/memory" },
  { id: "memory.setProvider", family: "memoria", description: "Cambia el proveedor de memoria.", kind: "write", transport: "rest", method: "PUT", path: "/api/memory/provider" },
  { id: "memory.reset", family: "memoria", description: "Resetea la memoria.", kind: "write", transport: "rest", method: "POST", path: "/api/memory/reset" },
  { id: "memory.providerConfig", family: "memoria", description: "Configuración fina de un proveedor de memoria.", kind: "read", transport: "rest", method: "GET", path: "/api/memory/providers/:name/config", params: ["name"] },

  // ── Skills ──────────────────────────────────────────────────────────────
  { id: "skills.list", family: "skills", description: "Inventario de skills de aida.", kind: "read", transport: "rest", method: "GET", path: "/api/skills" },
  { id: "skills.toggle", family: "skills", description: "Activa/desactiva una skill.", kind: "write", transport: "rest", method: "PUT", path: "/api/skills/toggle" },
  { id: "skills.install", family: "skills", description: "Instala una skill desde el hub.", kind: "write", transport: "rest", method: "POST", path: "/api/skills/hub/install" },

  // ── Modelos, herramientas y MCP ─────────────────────────────────────────
  { id: "models.info", family: "modelos", description: "Información del modelo actual.", kind: "read", transport: "rest", method: "GET", path: "/api/model/info" },
  { id: "models.options", family: "modelos", description: "Modelos disponibles.", kind: "read", transport: "rest", method: "GET", path: "/api/model/options" },
  { id: "models.set", family: "modelos", description: "Cambia el modelo activo.", kind: "write", transport: "rest", method: "POST", path: "/api/model/set" },
  { id: "tools.toolsets", family: "herramientas", description: "Toolsets disponibles.", kind: "read", transport: "rest", method: "GET", path: "/api/tools/toolsets" },
  { id: "mcp.servers", family: "mcp", description: "Servidores MCP configurados.", kind: "read", transport: "rest", method: "GET", path: "/api/mcp/servers" },
  { id: "mcp.create", family: "mcp", description: "Crea un servidor MCP.", kind: "write", transport: "rest", method: "POST", path: "/api/mcp/servers" },

  // ── Cron, analítica y configuración ─────────────────────────────────────
  { id: "cron.jobs", family: "cron", description: "Lista trabajos programados.", kind: "read", transport: "rest", method: "GET", path: "/api/cron/jobs" },
  { id: "cron.create", family: "cron", description: "Crea un trabajo programado.", kind: "write", transport: "rest", method: "POST", path: "/api/cron/jobs" },
  { id: "cron.trigger", family: "cron", description: "Dispara un trabajo ya existente.", kind: "write", transport: "rest", method: "POST", path: "/api/cron/jobs/:id/trigger", params: ["id"] },
  { id: "analytics.usage", family: "analitica", description: "Consumo de tokens/coste.", kind: "read", transport: "rest", method: "GET", path: "/api/analytics/usage" },
  { id: "config.raw", family: "config", description: "Configuración cruda.", kind: "read", transport: "rest", method: "GET", path: "/api/config/raw" },
  { id: "config.raw.put", family: "config", description: "Reemplaza la configuración cruda.", kind: "write", transport: "rest", method: "PUT", path: "/api/config/raw" },
  { id: "gateway.start", family: "gateway", description: "Arranca el gateway de aida.", kind: "write", transport: "rest", method: "POST", path: "/api/gateway/start" },
  { id: "gateway.stop", family: "gateway", description: "Detiene el gateway de aida.", kind: "write", transport: "rest", method: "POST", path: "/api/gateway/stop" },

  // ── RPC del tui_gateway (WebSocket /api/ws) ─────────────────────────────
  { id: "rpc.session.create", family: "sesiones", description: "Crea una sesión viva y devuelve session_id.", kind: "write", transport: "rpc", rpcMethod: "session.create" },
  { id: "rpc.prompt.submit", family: "chat", description: "Envía un turno al agente; los mensajes llegan como eventos.", kind: "write", transport: "rpc", rpcMethod: "prompt.submit" },
  { id: "rpc.session.list", family: "sesiones", description: "Lista sesiones vivas.", kind: "read", transport: "rpc", rpcMethod: "session.list" },
  { id: "rpc.session.resume", family: "sesiones", description: "Reanuda una sesión con historial y peticiones pendientes.", kind: "read", transport: "rpc", rpcMethod: "session.resume" },
  { id: "rpc.session.history", family: "sesiones", description: "Historial de la sesión.", kind: "read", transport: "rpc", rpcMethod: "session.history" },
  { id: "rpc.session.interrupt", family: "sesiones", description: "Interrumpe el turno en curso.", kind: "write", transport: "rpc", rpcMethod: "session.interrupt" },
  { id: "rpc.session.title", family: "sesiones", description: "Renombra una sesión.", kind: "write", transport: "rpc", rpcMethod: "session.title" },
  { id: "rpc.session.delete", family: "sesiones", description: "Borra una sesión viva.", kind: "write", transport: "rpc", rpcMethod: "session.delete" },
  { id: "rpc.session.compress", family: "sesiones", description: "Comprime el contexto.", kind: "write", transport: "rpc", rpcMethod: "session.compress" },
  { id: "rpc.session.usage", family: "sesiones", description: "Tokens y coste de la sesión.", kind: "read", transport: "rpc", rpcMethod: "session.usage" },
  { id: "rpc.session.events", family: "sesiones", description: "Eventos desde un cursor.", kind: "read", transport: "rpc", rpcMethod: "session.events.since" },
  { id: "rpc.skills.manage", family: "skills", description: "Gestiona skills en caliente.", kind: "write", transport: "rpc", rpcMethod: "skills.manage" },
  { id: "rpc.skills.reload", family: "skills", description: "Recarga skills sin reiniciar.", kind: "write", transport: "rpc", rpcMethod: "skills.reload" },
  { id: "rpc.kanban.run", family: "kanban", description: "Opera el tablero kanban de aida.", kind: "write", transport: "rpc", rpcMethod: "kanban.run" },
  { id: "rpc.model.options", family: "modelos", description: "Opciones de modelo vía RPC.", kind: "read", transport: "rpc", rpcMethod: "model.options" },
  { id: "rpc.tools.list", family: "herramientas", description: "Herramientas disponibles vía RPC.", kind: "read", transport: "rpc", rpcMethod: "tools.list" },
  { id: "rpc.mcp.servers", family: "mcp", description: "Servidores MCP vía RPC.", kind: "read", transport: "rpc", rpcMethod: "mcp.servers.list" },
  { id: "rpc.cron.manage", family: "cron", description: "Gestiona cron vía RPC.", kind: "write", transport: "rpc", rpcMethod: "cron.manage" },

  // ── Escape genérico: cualquier otra ruta de los 347 endpoints ───────────
  { id: "raw.get", family: "raw", description: "GET arbitrario a cualquier ruta /api de aida (solo lectura).", kind: "read", transport: "rest", method: "GET", path: ":path", params: ["path", "query"] },
  { id: "raw.request", family: "raw", description: "Petición arbitraria a cualquier ruta /api de aida.", kind: "write", transport: "rest", method: "POST", path: ":path", params: ["path", "method", "body", "query"] },
]

export function operationByID(operationID: string): AidaOperation | undefined {
  return AIDA_OPERATIONS.find((operation) => operation.id === operationID)
}

export function operationsFor(kind: "read" | "write"): AidaOperation[] {
  return AIDA_OPERATIONS.filter((operation) => operation.kind === kind)
}
