# Matriz de paridad con el backend de referencia

Base de comparación: inventario interno del backend de referencia v2.6.7 (214 endpoints HTTP, 80 migraciones, modelo event-sourced) y las 40 capacidades de paridad mínima que allí se listan.

Estados: **✅ implementado y probado** · **🟡 parcial** · **⛔ no implementado**.

L.U.N.E.S. es una implementación propia sobre contratos; la paridad se mide por capacidad y con evidencia, no por igualdad estructural (ver ADR-001 en `docs/ARCHITECTURE.md`).

| # | Capacidad | Estado | Implementación L.U.N.E.S. | Evidencia / hueco |
|---|---|---|---|---|
| 1 | Loop de prompt por pasos con admisión durable | 🟡 | Bucle por pasos en `packages/core/src/agent.ts` | Sin inbox durable ni wake; test de agente en `core.test.ts` |
| 2 | Streaming de texto por deltas, partes persistidas | 🟡 | Deltas en vivo por bus; partes persistidas al cerrar paso | No persiste cada delta |
| 3 | Tool calls con input en streaming y estados | 🟡 | Acumulación de deltas por índice; estado por eventos | Sin estados persistidos streaming/running |
| 4 | Herramientas read/write/edit/patch | ✅ | `packages/core/src/tools.ts` | `core.test.ts` |
| 5 | glob/grep | ✅ | Implementación propia con `Bun.Glob` y walker | `core.test.ts` (no ripgrep) |
| 6 | Shell con timeout, background y daemon | 🟡 | PowerShell/sh con timeout y aborto | Sin background/daemon persistente |
| 7 | Permisos allow/ask/deny, "always", por agente | 🟡 | `permissions.ts`: reglas por patrón, "always" en memoria de sesión y **3 modos** (`ask` Preguntar siempre / `intermediate` Intermedio (solo los peligrosos) / `full` Completos) con persistencia de `permissionMode` en `config.json`, chip y vista en la TUI, selector en el escritorio y `GET/POST /api/permissions/mode` | Sin persistencia de decisiones individuales ni reglas por agente; `docs/evidence/tui-qa-console.txt` |
| 8 | Preguntas interactivas y formularios | ✅ | Herramienta `question` (pregunta con opciones y texto libre) + modal en TUI y escritorio; `QuestionBroker` con eventos SSE `question.request`/`question.answered`/`question.timeout` y `GET/POST /api/questions` | `codemode.test.ts` (3 tests de `question`), `server.test.ts`, `script/desktop-question.ts` (6/6) |
| 9 | Agentes built-in y personalizados | 🟡 | 4 agentes (build, plan, general, explore) | Sin agentes definidos por config |
| 10 | Subagentes en sesiones hijas | 🟡 | Tool `task`, sesión hija con `parentID`, profundidad 1 | Sin ejecución en background ni follow-ups |
| 11 | Ciclo de vida de sesión | ✅ | `session.ts`, API REST | `server.test.ts`, `core.test.ts` |
| 12 | Cambio de agente/modelo por sesión | ✅ | Cambio en caliente: `/model [proveedor/modelo[#effort]]`, `/agent`, `/plan`, `/build`, selector de modelos de la TUI y del escritorio (`POST /api/model/set` con `sessionID`), `LunesApp.setSessionAgent()`/`setModel(providerID, modelID, sessionID)` | `packages/core/test/commands.test.ts` (dos turnos simultáneos conservan su modelo/effort), `packages/app/test/commands.test.ts`, `script/desktop-commands.ts` (43/43) |
| 13 | Compactación manual y automática | ✅ | `agent.maybeCompact`, `/compact`, marcador de historial | Sin cola en background |
| 14 | Interrupción y cancelación | ✅ | `AbortSignal` en agente, tools, server y TUI | Tests de kanban/cancel y aborto en TUI |
| 15 | Reintentos con backoff y errores normalizados | ✅ | `provider.ts` (429/5xx/red, jitter) | `core.test.ts` (mock HTTP 5xx en adia; provider por revisión) |
| 16 | Event log durable con proyecciones | 🟡 | Tabla `events` + bus en memoria | Sin proyecciones ni replay |
| 17 | Recuperación tras reinicio con claims y contabilidad de intentos | ✅ | Migración v6 (`session_inbox.attempts`) + `LunesApp.recoverInbox(maxAttempts)`: al arrancar, los prompts en `running` de un proceso caído vuelven a `pending` y se drenan en segundo plano; si agotaron intentos pasan a `error`. Se ejecuta en `lunes serve` y en la TUI | `packages/app/test/recovery.test.ts` (2 tests) |
| 18 | API HTTP tipada, OpenAPI y clientes | ✅ | 45 rutas + `/openapi.json` generado | `server.test.ts` |
| 19 | SSE en vivo y replay del log | 🟡 | `/api/events` en vivo con filtro | Sin replay desde el log |
| 20 | Auth del servidor (Basic, cookie, tickets, pairing) | 🟡 | Token `X-Lunes-Token`/Bearer opcional | Sin tickets ni pairing |
| 21 | Multi-Location y multi-proyecto | 🟡 | Sesiones con directorio; una app por proceso | Sin instancia por directorio |
| 22 | Catálogo de proveedores/modelos, límites y costos | ✅ | Config + `/api/models` + pricing por modelo | 33 modelos NVIDIA reales listados |
| 23 | Credenciales e integraciones OAuth/key/external | 🟡 | Variables de entorno por proveedor | Sin OAuth ni almacén de credenciales |
| 24 | Llamadas multimodales | 🟡 | Imágenes: `FilePart` con mime image/* se convierten en `image_url` data URL (`historyToChat`), el proveedor OpenAI-compatible las envía en el mensaje, la API acepta `files` y la app de escritorio tiene botón «Adjuntar imagen» con chips y envío | `multimodal.test.ts` (4 tests) + `script/desktop-attach.ts` (6/6, imagen recibida como `image_url`); audio/vídeo/embeddings/speech ⛔ |
| 25 | Contabilidad de tokens, uso y costos | ✅ | `usage` del proveedor + coste por sesión/mensaje | `core.test.ts` |
| 26 | MCP tools/resources/prompts/OAuth/timeouts/reconnect | ✅ | Cliente stdio y HTTP; tools, resources, prompts, timeout, reconexión; OAuth 2.1 (PRM + AS metadata + registro dinámico + PKCE + callback local + refresh + logout) en `packages/core/src/mcp-oauth.ts` | `mcp-oauth.test.ts` (3 tests con fixture OAuth completo); `POST /api/mcp/composio/login`, `/netlify/login`, `/tripo/login` devuelven URL real; notificaciones del servidor MCP no se procesan |
| 27 | Skills SKILL.md local/remota/MCP y activación | ✅ | `skills.ts` + auto-skills + `/skill` | `memory`/`autoskills` tests |
| 28 | Comandos slash built-in/Markdown/MCP | ✅ | Registro compartido `packages/core/src/commands.ts` (toda la lista de la referencia v2.5.1 + extras de L.U.N.E.S.), ejecución en `LunesApp.executeCommand()`, `GET /api/commands` + `POST /api/commands/run`, expansión de `.lunes/commands/*.md` con `$ARGUMENTS`/`$1..$9`, paleta `/` en TUI y popover `/` en escritorio con todos los comandos; documentado en `docs/commands.md` | `server.test.ts`, `packages/app/test/commands.test.ts`, `packages/cli/test/commands.test.ts`, `script/tui-qa.ts` (139/139), `script/desktop-commands.ts` (43/43) |
| 29 | Instrucciones y reglas | ✅ | `LUNES.md` global/proyecto + `.lunes/rules/*.md` | `prompt.ts` |
| 30 | Configuración por archivos con merge, JSONC y env | ✅ | `config.ts` en capas | Tests de JSONC/merge |
| 31 | Plugins, hooks y hot reload | ✅ | `packages/core/src/plugins.ts`: plugins TS/JS en `.lunes/plugins/` y `~/.lunes/plugins/`, hooks `tool.before` (modifica argumentos o bloquea), `tool.after` (modifica el resultado), `session.end`, herramientas propias; `GET /api/plugins` y `POST /api/plugins/reload` | `plugins-snapshots.test.ts`, `server.test.ts` (recarga manual vía API, sin watcher de archivos) |
| 32 | Revert/undo con snapshots | ✅ | `packages/core/src/snapshots.ts` + migración v3 `snapshots`: copia antes de `write`/`edit`/`patch`, `GET /api/sessions/:id/snapshots`, `POST /api/sessions/:id/revert {messageID?}` | `plugins-snapshots.test.ts`, `server.test.ts` |
| 33 | Fork y export/import | ✅ | `Store.fork`, `exportSession`, `importSession` | `core.test.ts`, `server.test.ts` |
| 34 | Inbox: cola/steer/cancelar/mover | ✅ | `LunesApp.runPrompt` encola por sesión (`session_inbox`, migración v4): `mode: "steer"` salta la cola, ejecución en serie por sesión, `GET /api/sessions/:id/inbox`, `DELETE /api/sessions/:id/inbox/:itemID`, eventos `session.inbox.enqueued`/`cancelled` | `packages/app/test/inbox.test.ts` (2 tests: orden, prioridad steer, cancelación) |
| 35 | Búsqueda full-text de sesiones | ✅ | `SessionStore.search` + `GET /api/sessions/search?q=` (título y contenido de partes) | `server.test.ts` (no usa FTS5) |
| 36 | Worktrees y VCS | ✅ | `packages/core/src/vcs.ts` + herramientas `vcs_status`, `vcs_diff`, `vcs_log`, `vcs_branch`, `vcs_worktree`; API `GET /api/vcs`, `/api/vcs/diff`, `/api/vcs/log`, `/api/vcs/branches`, `POST /api/vcs/branch`, `GET/POST/DELETE /api/vcs/worktrees` | `packages/core/test/vcs.test.ts` (3 tests con git real: estado, diff, log, ramas, worktrees) |
| 37 | PTY/terminal persistente por WS | ⛔ | — | Hueco |
| 38 | Code Mode (VM confinada) | ✅ | Herramienta `execute`: `packages/core/src/codemode.ts` con `node:vm`, herramientas registradas como funciones async, permisos/hooks/snapshots aplicados a cada llamada anidada, timeout y captura de `console.log` y valor de retorno | `codemode.test.ts` (10 tests: logs, tools, errores, timeout, aislamiento, permisos) |
| 39 | Jobs en background y automatizaciones | ✅ | `AutomationStore` + scheduler (`startAutomations`, `tickAutomations`, `executeAutomation`), migración v5, API `GET/POST/PATCH/DELETE /api/automations` y `POST /api/automations/:id/run`, claim atómico, sesión nueva por ejecución | `packages/app/test/automations.test.ts` (4 tests), `server.test.ts` |
| 40 | webfetch y websearch | ✅ | `webfetch` (texto/HTML) y `websearch` (HTML de búsqueda + parser propio, `LUNES_SEARCH_URL` configurable) | `core.test.ts` con servidor mock |

Resumen: 26 ✅ · 13 🟡 · 1 ⛔ de las 40 capacidades mínimas.

Único ⛔ restante: **#37 PTY/terminal persistente sobre WebSocket**, que requiere ConPTY mediante un módulo nativo (`node-pty`/`pywinpty`) que no está disponible en este entorno sin toolchain de compilación C++.

## Extras propios de L.U.N.E.S. (no estaban en la referencia)

| Subsistema | Estado | Evidencia |
|---|---|---|
| Memoria persistente soul.md/memory.md con recuperación, decaimiento y presupuesto, entre sesiones | ✅ | `memory.test.ts`, `app/test/memory-skills.test.ts` (2 tests), incluido reinicio |
| Auto-creación de skills con propuestas y aprobación automática entre sesiones | ✅ | `autoskills.test.ts`, `app/test/memory-skills.test.ts` |
| Kanban con dispatcher de 70 s, locks, reintentos y evidencia | ✅ | `kanban.test.ts` (7 tests) + `docs/evidence/live-kanban.log` |
| Puente de APIs adia (REST + JSON-RPC + manifiesto) | ✅ | `adia.test.ts` (10 tests), `docs/adia-api-inventory.md` |
| OAuth MCP (descubrimiento, registro dinámico, PKCE, refresh, logout, `lunes mcp login`) | ✅ | `mcp-oauth.test.ts` (3 tests), `/api/mcp/:name/login` real, `packages/cli/test/mcp-login.test.ts` (E2E) |
| Plugins y hooks (`tool.before`/`tool.after`/`session.end`, tools propias) | ✅ | `plugins-snapshots.test.ts` (2 tests), `server.test.ts` |
| Revert con snapshots (`write`/`edit`/`patch`) | ✅ | `plugins-snapshots.test.ts` (2 tests), `server.test.ts` |
| Code Mode (`execute`) y pregunta interactiva (`question`) | ✅ | `codemode.test.ts` (10 tests), `desktop-question.ts` (6/6) |
| Todos por sesión (`todo_write`/`todo_read` + API) | ✅ | `core.test.ts`, `server.test.ts` |
| Búsqueda de sesiones (`/api/sessions/search`) | ✅ | `server.test.ts` |
| Inbox de prompts por sesión (cola + `steer` + cancelar) | ✅ | `packages/app/test/inbox.test.ts` (2 tests) |
| Automatizaciones programadas (`/api/automations` + scheduler) | ✅ | `packages/app/test/automations.test.ts` (4 tests), `server.test.ts` |
| Multimodal de imágenes (`image_url` en proveedor OpenAI-compatible + `files` en la API) | ✅ | `multimodal.test.ts` (4 tests) |
| Notificaciones MCP (`tools/list_changed`, `resources`, `prompts`) y rechazo limpio de peticiones servidor→cliente | ✅ | `core.test.ts` (fixture stdio con `add_tool`) |
| TUI propia de 10 vistas con ratón (SGR 1000/1006), chat con markdown, enlaces OSC 8, tarjetas de tools expandibles, selector `@` de skills, `Ctrl+E`, claves API, permisos y MCP | ✅ | `script/tui-qa.ts` (105/105), `docs/evidence/tui-qa.txt`, `tui-live-chat.txt`, `tui-preview.html` |
| App de escritorio Electron con estética jardín japonés (sakura/bonsái), modo día/noche, claves API, 3 modos de permisos y `@` skills | ✅ | `apps/desktop` (`live-check` 4/4, `a11y-check` 3/3, `features-check` 8/8) |
| TUI rebrandeada con estructura de la TUI de referencia y paleta sakura (ANSI 24-bit, tema día/noche) | ✅ | `packages/tui` · `docs/evidence/tui-frame-*.png` |
| Contexto y caché de prompt: selección de tools por presupuesto, `tool_search`, `skill_load`, recorte de salidas en historial, prefijo estable, diccionario de personalidad de ~5,6k tokens y tokens `cacheRead` persistidos/visibles | ✅ | `core/test/context.test.ts` (17 tests), `script/check-context-cache.ts` (31/294 tools · 13.802 tokens · 99,2 % caché), `script/tui-live-chat.ts` |
| Claves API locales: vista Claves de la TUI, `lunes keys`, `/api/keys`, Ajustes → Claves API del escritorio, `~/.lunes/secrets.json` | ✅ | `core/test/context.test.ts`, `server.test.ts`, `script/tui-qa.ts` |
| Comandos de la referencia (v2.5.1) en TUI y escritorio (registro compartido, `/api/commands`, `/api/commands/run`; tabla de equivalencias en `docs/commands.md`) | ✅ | `packages/core/test/commands.test.ts` (14 tests), `packages/app/test/commands.test.ts` (13 tests), `packages/cli/test/commands.test.ts` (4 tests), `server.test.ts`, `script/tui-qa.ts` (139/139), `script/desktop-commands.ts` (43/43) |
| Esfuerzo de razonamiento (effort) `minimal/low/medium/high/max` + por defecto, mapeo por proveedor, persistido en config, chip/selector en TUI y escritorio | ✅ | `core/test/commands.test.ts`, `app/test/commands.test.ts`, `server.test.ts`, `script/tui-qa.ts`, `script/desktop-commands.ts` |
| Modo Build / Plan por conversación (`/plan`, `/build`, `/agent`, botón en TUI y escritorio, solo lectura en Plan) | ✅ | `app/test/commands.test.ts`, `script/tui-qa.ts`, `script/desktop-commands.ts` |
| `/swarm <tarea>`: planificador → hasta 15 subagentes especializados → máximo 5 a la vez → síntesis; eventos `session.swarm.*` | ✅ | `core/test/commands.test.ts` (límites 15/5, fallback, sin tarea), `app/test/commands.test.ts`, `script/desktop-commands.ts` |
| Conversaciones en paralelo: TUI con `RunState` por sesión, escritorio con estado por sesión, servidor con `activeSessions` por sesión y snapshot de proveedor/modelo/effort por turno | ✅ | `core/test/commands.test.ts`, `app/test/commands.test.ts`, `server.test.ts` (dos sesiones a la vez), `script/tui-qa.ts` Parte 3, `script/desktop-commands.ts` |
| Pestañas de conversación con ✕ (TUI cabecera; escritorio barra superior + ✕ de borrado en la barra lateral con confirmación) | ✅ | `script/tui-qa.ts`, `script/desktop-commands.ts` |
| Selector de modelos del escritorio agrupado por proveedor con buscador y cambio real (`/api/model/set`) | ✅ | `script/desktop-commands.ts`, `script/features-check.cjs` (12/12) |

## Cómo cerrar los huecos

Orden recomendado por impacto: PTY persistente en Windows (37, bloqueado sin módulo nativo), audio/vídeo/embeddings/speech (24), notificaciones en la UI de MCP y OAuth de proveedores (23/26), búsqueda full-text FTS5 (35), persistencia de decisiones de permisos (7), agentes configurables por archivo (9).
Cada hueco cerrado debe venir con su test de contrato y actualizar esta tabla.
Los huecos que dependen de credenciales del usuario (OAuth de servidores MCP remotos) se resuelven pulsando «Iniciar sesión» en la app o con `lunes mcp login <nombre>`; requieren que el usuario autorice en el navegador.
