# Arquitectura de L.U.N.E.S.

L.U.N.E.S. es un agente de IA de escritorio para Windows organizado en capas estrictas: contratos compartidos en el núcleo, subsistemas independientes que dependen solo del núcleo, una raíz de composición y clientes que hablan con ella (TUI en proceso, escritorio por HTTP).

## 1. Capas y dependencias

```
                         ┌───────────────────────────────┐
                         │  apps/desktop (Electron+React) │  cliente HTTP/SSE
                         └───────────────┬───────────────┘
                                         │
┌────────────┐   ┌────────────┐   ┌───────▼────────┐   ┌────────────┐
│ packages/  │   │ packages/  │   │ packages/      │   │ packages/  │
│ tui        │   │ cli        │──▶│ server         │──▶│ app        │
│ (Render)   │   │ (comandos) │   │ (HTTP/SSE/API) │   │ (composición)
└─────┬──────┘   └─────┬──────┘   └───────┬────────┘   └──────┬─────┘
      │                │                  │                   │
      └────────────────┴──────────────────┴───────────────────┘
                                         │
   ┌──────────────┬──────────────┬────────▼─────┬──────────────┬─────────────┐
   │ memory       │ autoskills   │ kanban       │ adia         │ MCP         │
   └──────┬───────┴──────┬───────┴──────┬───────┴──────┬───────┴──────┬──────┘
          └──────────────┴──────────────┴──────────────┴──────────────┘
                                         │
                                 ┌───────▼────────┐
                                 │ packages/core  │
                                 │ contratos, DB, │
                                 │ agente, tools, │
                                 │ providers      │
                                 └────────────────┘
```

Reglas:

- `core` no conoce a nadie. Exporta contratos (`types.ts`), configuración, base de datos, sesiones, registros de herramientas, permisos, proveedores, MCP, skills y el runtime del agente.
- `memory`, `autoskills`, `kanban` y `adia` dependen solo de `core` y se conectan a través de herramientas (`ToolDefinition`) y hooks (`IntelligenceHooks`), nunca importando entre sí.
- `app` es la única raíz de composición: crea la base de datos, el proveedor, el runtime y registra las herramientas de todos los subsistemas.
- `server` y `cli` dependen de `app`; `tui` renderiza y usa `app` en proceso; el escritorio solo habla HTTP.

## 2. Contratos compartidos (`packages/core/src/types.ts`)

| Contrato | Uso |
|---|---|
| `Message` / `Part` (`text`, `reasoning`, `tool_call`, `tool_result`, `file`, `step_start/finish`, `error`) | Historial persistido y streaming |
| `Session` | Sesión con directorio, agente, proveedor/modelo, tokens y coste |
| `ToolDefinition` (`id`, `description`, `parameters` JSON Schema, `execute`) | Toda herramienta, propia o MCP |
| `ToolContext` (`sessionID`, `directory`, `abort`, `askPermission`, `progress`) | Contexto de ejecución aislado |
| `Provider` / `ProviderChunk` | Flujo de chunks normalizado (`text`, `reasoning`, `tool_call`, `usage`, `finish`, `error`) |
| `ChatRequest.effort` (`ReasoningEffort`) | Esfuerzo de razonamiento (`minimal/low/medium/high/max`) que se envía como `reasoning_effort` |
| `BuiltinCommand` / `CommandOutcome` (`commands.ts`) | Registro compartido de comandos slash y resultado uniforme de ejecutarlos (`handled`, `ok`, `action`, `lines`, `data`) |
| `PermissionRule` / `PermissionsConfig` | allow/ask/deny por herramienta y patrón |
| `McpServerConfig` / `McpServerState` | Servidores locales/remotos y su estado |
| `Skill`, `MemoryEntry`, `KanbanCard`, `KanbanEvent` | Modelo de los subsistemas |

Ningún cliente recibe objetos internos de SQLite: las filas se mapean a estos contratos.

## 3. Persistencia

`bun:sqlite` (incluido en el runtime, sin compilación nativa en Windows), WAL y claves foráneas activas. Migraciones forward-only con `PRAGMA user_version` (`packages/core/src/db.ts`).

| Tabla | Contenido |
|---|---|
| `sessions`, `messages`, `parts` | Conversaciones y su árbol de partes |
| `permissions` | Decisiones guardadas (scope de sesión) |
| `providers`, `models` | Catálogo local |
| `skills`, `skill_versions` | Registro y versionado de skills |
| `skill_signals`, `skill_proposals` | Señales de aprendizaje y borradores pendientes |
| `memory_entries` | Memoria estructurada (soul/memory) |
| `kanban_boards`, `kanban_cards`, `kanban_events` | Tablero, tarjetas e historial |
| `events` | Log durable de eventos del sistema |
| `session_reverts` | Pila de mensajes deshechos por `/undo` para poder `/redo` (migración v8) |
| `session_inbox.owner_pid` / `heartbeat_at` | Proceso dueño del turno en curso para que `recoverInbox()` no robe turnos vivos de otro cliente (migración v9) |
| `todos`, `kv` | Estado auxiliar |

La base vive en `~/.lunes/lunes.db` (`LUNES_DATABASE` para aislarla en tests).

## 4. Runtime del agente (`packages/core/src/agent.ts`)

Un turno:

1. Carga la sesión, resuelve agente y modelo, autotitula la sesión. Toma una **foto por turno** (`provider`, `model`, `effort`, `config`, `depth`) para que varias sesiones puedan ejecutarse a la vez sin pisarse; `depth` viaja por contexto y no por estado compartido.
2. Persiste el mensaje del usuario. Si el prompt empieza por `/swarm` (solo en profundidad 0), se delega a `runSwarm()` (ver abajo) y se devuelve su resultado como turno.
3. Obtiene el bloque de memoria relevante, el índice de skills y las skills activas.
4. Ensambla el system prompt (`prompt.ts`): identidad + entorno + agente + reglas del proyecto (`LUNES.md`, `.lunes/rules/*.md`) + skills + memoria + extra.
5. Bucle por pasos (máx. `agent.maxSteps`):
   - compacta si el contexto estimado supera `compactionThreshold × contextWindow` (resumen persistido como marcador de compactación);
   - convierte el historial a mensajes del proveedor y hace streaming;
   - acumula texto, razonamiento y fragmentos de tool calls;
   - persiste las partes del mensaje del asistente;
   - ejecuta cada tool call: valida argumentos, resuelve permiso, ejecuta, persiste `tool_result`;
   - contabiliza uso/coste y emite `step.finish`;
   - si no hubo tool calls, termina.
6. Actualiza la sesión y dispara `afterTurn` (memoria + señales de auto-skill).

Cancelación por `AbortSignal` en cualquier punto: se conserva lo ya generado y se marca el motivo.

**Permisos**: `PermissionManager` evalúa la primera regla que casa (glob para rutas, patrón de comando para shell). `ask` invoca al asker del cliente (TUI: modal; servidor: `ApprovalBroker` sobre SSE) y un timeout deniega. `deny` nunca ejecuta.

**Subagentes**: la herramienta `task` crea una sesión hija (`parentID`), ejecuta el subagente con su propio filtro de herramientas y devuelve el informe. Profundidad máxima 1.

**Compactación**: resumen generado por el modelo, guardado como mensaje con `metadata.compaction = true`; `SessionStore.history()` devuelve solo desde el último marcador.

**`/swarm`**: `runSwarm()` pide al modelo un plan JSON de 1..15 subtareas (`parseSwarmPlan` en `packages/core/src/swarm.ts`), crea una definición dinámica de agente especializado (`swarm-<n>-<rol>`) y una sesión hija por subtarea (`parentID`), ejecuta con `runWithConcurrency` como máximo 5 a la vez (`MAX_SWARM_CONCURRENCY`, nunca más), emite eventos `session.swarm.plan/subtask.start/subtask.end/done` y sintetiza los informes en un mensaje final de la conversación principal. Los agentes dinámicos se eliminan al terminar.

**Undo / redo**: `SessionStore.undo()` quita el último mensaje de usuario (no marcador de compactación) y todo lo posterior, lo guarda en `session_reverts` y ajusta tokens/coste; `LunesApp.undoSession()` revierte además los snapshots de archivos de esos mensajes. `redo()` restaura los mensajes. Un mensaje nuevo del usuario limpia la pila de redo.

**Comandos**: `LunesApp.executeCommand()` implementa los comandos de `packages/core/src/commands.ts` (ayuda, sesión, modelo/agente, effort, undo/redo, export, btw, share, init, reload, terminal, diff, plugins, stats, permisos, etc.) y devuelve acciones para las UI (`open-models`, `open-view`, `detail`, `copy`, `exit`…).

## 5. Proveedores (`packages/core/src/provider.ts`)

- `OpenAICompatibleProvider`: `POST /chat/completions` con `stream: true`, parseo SSE incremental, tool calling por índice, razonamiento (`reasoning_content`/`reasoning`), uso de tokens, `reasoning_effort` opcional (`effortForProvider`: Google `max`→`xhigh`, NVIDIA `max`→`high`, SubQ tal cual; si un proveedor responde 400 por `reasoning_effort` se reintenta sin el campo), reintentos con backoff exponencial + jitter en 429/5xx y errores de red.
- Catálogo `GET /models` con fallback a los modelos configurados.
- La API key se resuelve de `apiKeyEnv` en el momento de la petición; nunca se persiste.
- `ScriptedProvider` da respuestas deterministas para tests.
- Añadir un proveedor nativo (p. ej. Anthropic) = implementar `Provider` y registrarlo en `createProvider`.

## 6. Memoria (`packages/memory`)

- Dos documentos: `soul.md` (identidad/tono) y `memory.md` (hechos duraderos), espejos editables por el usuario de la tabla `memory_entries`.
- Deduplicación por hash normalizado; repetir un hecho refuerza su importancia.
- Recuperación: `score = 0.55·relevancia + 0.2·importancia + 0.15·recencia + 0.1·uso`; relevancia tipo BM25 con idf y coincidencia por raíz; recencia con vida media configurable; presupuesto de tokens y deduplicación en la selección.
- Edición/import/export/borrado por archivo o API; las ediciones manuales se reimportan al arrancar.
- `afterTurn` extrae candidatos deterministas (correcciones, preferencias, identidad, proyectos).

## 7. Auto-skills (`packages/autoskills`)

1. **Detectar**: cada turno se registra como señal (prompt, herramientas, éxito). Los turnos se agrupan por similitud Jaccard ≥ 0.45; un grupo con ≥ `minOccurrences` ejecuciones exitosas genera candidato.
2. **Proponer**: nombre slug por palabras frecuentes, descripción, herramientas y pasos.
3. **Borrador**: `SKILL.md` con frontmatter (`name`, `description`, `allowed-tools`, metadata de origen/confianza).
4. **Validar**: esquema, límites, sección de pasos y herramientas existentes en el registro.
5. **Versionar/registrar**: `skills` + `skill_versions` + archivo en `~/.lunes/skills/<nombre>/SKILL.md`.
6. **Aprobar**: `manual` (propuesta pendiente) o `auto` (configurable).
7. **Reutilizar**: el índice y la activación por `/skill <nombre>` inyectan la skill en el prompt; se registra su uso. La deduplicación evita propuestas repetidas.

## 8. Kanban y dispatcher (`packages/kanban`)

Columnas: `backlog → ready → in_progress → review → blocked → done`.

Cada `intervalMs` (70 s por defecto) el dispatcher:

1. Recupera tarjetas `in_progress` con lock rancio (> `staleLockMs`) → `ready`.
2. En una transacción SQLite selecciona `ready` con `next_retry_at` vencido ordenadas por prioridad y antigüedad, limitadas por los slots libres, y las marca `in_progress` con `locked_by`/`locked_at` y `attempts+1` usando `WHERE status='ready'` (idempotente: un segundo dispatcher no puede reclamar la misma).
3. Ejecuta cada tarjeta fuera del hilo de UI (`AbortController` por tarjeta).
4. Transiciones por evidencia: éxito sin checklist pendiente → `done`; éxito con checklist pendiente → `review`; tests fallidos → `blocked`; fallo con intentos restantes → `ready` con backoff exponencial; sin intentos → `blocked`. Cancelación → `blocked`.
5. Cada transición escribe `kanban_events` y emite eventos al bus (SSE/UI en vivo).

El ejecutor real (`LunesApp.executeCard`) crea una sesión por tarjeta, corre al agente y recoge evidencia (mensajes, fallos de `bash`/`write`/`edit`, artefactos escritos).

## 9. Servidor (`packages/server`)

- `Bun.serve` con tabla de rutas tipada (`RouteDefinition`) y `OpenAPI 3.1` generado de la misma tabla (`/openapi.json`).
- Autenticación opcional por `X-Lunes-Token`/`Bearer` cuando hay `server.password`; `/api/health` siempre libre. CORS solo para orígenes locales.
- SSE en `/api/events`: todos los eventos del bus, filtrables con `?type=`, con heartbeat y cierre limpio por `request.signal`.
- `RunManager`: ejecuciones asíncronas por sesión, ids de run, aborto por run o por sesión.
- `ApprovalBroker`: peticiones de permiso pendientes → evento SSE → decisión del cliente o timeout.
- Comandos y effort: `GET/POST /api/effort`, `GET /api/commands`, `POST /api/commands/run`, `POST /api/reload`, `POST /api/sessions/:id/{undo,redo,btw,init,share}` (`DELETE …/share`), `POST /api/terminal`. Las ejecuciones concurrentes de sesiones distintas comparten `LunesApp` sin bloquearse (`activeSessions` por sesión + snapshot por turno del runtime).

## 10. adia (`packages/adia`)

- `AidaRestClient`: base URL configurable (por defecto `http://127.0.0.1:9119`), token de `AIDA_DASHBOARD_SESSION_TOKEN` (nombre configurable), timeout, reintentos y errores sin secretos.
- `AidaGatewayClient`: JSON-RPC sobre `/api/ws`, correlación por id, eventos, timeout y cierre.
- `AIDA_OPERATIONS`: manifiesto declarativo de ~50 operaciones (REST y RPC) más `raw.get`/`raw.request`, que dejan alcanzable cualquier ruta del inventario completo (347 rutas HTTP y 292 métodos RPC documentados en `docs/adia-api-inventory.md`).
- Se expone al agente como `adia_read` / `adia_write` y a la API como `/api/adia/*`.

## 11. Decisiones (ADR)

**ADR-001 · Implementación propia sobre los contratos de referencia, no un fork.**
Se evaluaron dos caminos: bifurcar los repositorios de referencia y renombrarlos, o implementar L.U.N.E.S. desde sus contratos públicos. Se eligió lo segundo porque (a) el rebranding verificable exige control total del árbol, (b) los subsistemas de memoria/skills/kanban y el puente adia se integran de forma coherente en un solo lenguaje, y (c) permite mantener una paridad *medible* con tests por capacidad en vez de una promesa de igualdad estructural. El coste: la paridad es gradual y se documenta honestamente en `docs/parity-matrix.md`.

**ADR-002 · Bun + SQLite embebido.**
Bun trae `bun:sqlite`, servidor HTTP, tests y ejecución TypeScript sin build. Cero dependencias nativas en Windows, arranque rápido y un solo runtime para backend, TUI y tests.

**ADR-003 · Electron para el escritorio.**
El entorno no tiene toolchain de Rust; Electron es empaquetable en Windows de inmediato con `electron-builder`, permite glassmorphism y motion con CSS/React, y el peso extra es aceptable para una app de escritorio personal. Tauri se documenta como alternativa futura si se instala Rust.

**ADR-004 · Interfaz "jardín japonés retro-terminal" con temas claro y oscuro.**
Paleta sakura/bonsái: ciruela profundo `#120d14` de noche y washi paper `#f3ebdc` de día, con sakura `#ff9ec4`/`#d6487f`, musgo, madera y oro como únicos colores. La dirección evolucionó por petición del usuario: tres colores → monocromo inspirado en Claude Code → jardín japonés (sakura + bonsái) sobre la estructura de la TUI de referencia. El fondo es un canvas procedural (cerezo que se mece, pétalos que caen, luna/sol, estrellas) y nunca tapa el texto. La TUI comparte la misma paleta (ANSI 24-bit) y ofrece `Ctrl+T` para cambiar día/noche. Detalle en `docs/design-system.md` y `docs/tui.md`.

**ADR-005 · SQLite canónico y archivos espejo en memoria.**
La memoria se guarda estructurada para recuperarla con puntuación y estadísticas; `soul.md`/`memory.md` se regeneran para que el usuario la inspeccione y edite, y sus ediciones se reimportan.

**ADR-006 · TUI en proceso, escritorio por HTTP.**
La TUI necesita latencia cero y control del terminal: usa `LunesApp` directamente. El escritorio es un cliente del servidor, lo que separa UI y ejecución y permite reconectar por SSE.

## 12. Seguridad y privacidad

- Sin telemetría saliente.
- Claves solo por entorno; nunca en SQLite, logs, UI ni respuestas de la API.
- Permisos fail-closed: sin asker, `ask` se deniega.
- `raw.get/raw.request` solo aceptan rutas relativas al servicio adia.
- El servidor escucha en loopback por defecto; si se expone, exige token.
- Los checkouts de referencia (fuera del repositorio) no se envían ni se referencian en el producto.
