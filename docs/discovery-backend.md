# Discovery funcional de OpenCode 2.6.7 (backend)

> Checkout de referencia: `vendor/opencode`, versión 2.6.7. Rutas relativas a la raíz del repo.

## 1. Resumen de arquitectura

- Monorepo Bun (`bun@1.4.4`), TypeScript, versión 2.6.7. El motor está construido sobre **Effect 4.1** (`effect`, `@effect/platform-node`, `effect/http`, `effect/http-api`).
- Dirección de dependencias declarada en `AGENTS.md` raíz: `@opencode/schema` → `@opencode/core` y `@opencode/protocol` → `@opencode/server`. El runtime del cliente puede depender de Schema y Protocol, nunca de Core/Server; `@opencode/sdk` compone Client+Core+Server.
- **`@opencode/schema`** (`packages/schema`): contratos de wire y storage con Effect Schema (sesiones, mensajes, eventos, config, MCP, permisos, modelos, tools). Contratos legacy en `src/v1/`.
- **`@opencode/protocol`** (`packages/protocol`): contrato HTTP con Effect HttpApi (grupos de endpoints, errores, middleware) y OpenAPI generado (`openapi.json`).
- **`@opencode/core`** (`packages/core`): motor. Sesiones y ejecución, agentes, tools, MCP, permisos, proveedores/modelos, configuración, SQLite/Drizzle, filesystem, PTY, plugins, snapshots, VCS, workspaces y máquinas remotas.
- **`@opencode/server`** (`packages/server`): ensambla la API HTTP (`createRoutes`), handlers, middleware (auth, CORS, ETag, Location), feed SSE y procesos Bun/Node o handler `fetch`/workerd.
- **`@opencode/client`** (`packages/client`): cliente generado del API con variantes `promise`, `effect` y `solid`, más utilidades de servicio (`discover`, `ensure`, `stop`, `headers`).
- **`@opencode/sdk`** (`packages/sdk`): SDK embebido que arranca servidor+cliente en proceso; perfiles para `workerd`.
- **`@opencode/ai`** (`packages/ai`): capa de proveedores LLM y protocolos de wire (chat, messages, responses, Gemini, Bedrock, Cohere, Mistral, Meta, MiniMax, Z.ai, Venice, Alibaba…), media (imagen/vídeo/audio/speech/transcripción/embeddings) y decisiones.
- **`@opencode/plugin`** (`packages/plugin`): API de plugins en sabores Effect, Promise y TUI, con hooks de sesión, tools y shell.
- **`@opencode/tui`** (`packages/tui`): cliente TUI en SolidJS sobre OpenTUI. **`@opencode/cli`** (`packages/cli`) es el binario `opencode`/`opencode2`: TUI por defecto, `run` headless, `serve`, `acp`, gestión del servicio de fondo.
- **`packages/desktop`**: app nativa **Rust/Rune** (desktop, web wasm, installer). **`@opencode/simulation`** (`packages/simulation`) es el backend simulado para pruebas/frontends (`OPENCODE_SIMULATE`).
- Flujo cliente/servidor: el servidor escucha HTTP (servicio de fondo o `opencode serve`); los clientes hablan HTTP, SSE (`/api/event`) y WebSocket (PTY, machine link, MCP client, browser tunnel). Cada request resuelve una **Location** (`location[directory]`) y se atiende en la **Instance** correspondiente (`core/src/location.ts`, `instance.ts`, `location-service-map.ts`).
- Stack adicional: Drizzle ORM 1.0-rc sobre SQLite (bun/node/workerd), MCP SDK 2.4, **Psychoscript** para Code Mode (`packages/codemode`), SolidJS+OpenTUI para la TUI, Cloudflare Workers/workerd para servicios y runtime alternativo. Rust aparece en desktop, PTY daemon y ports `ai-rs`/`cli-rs`.

## 2. Inventario por área

### Sesiones
- Crear con ID idempotente, `parentID`, título, agente, modelo, `location`, metadata y reglas de permisos heredables (`POST /api/session`; `Session.create` en `packages/core/src/session.ts`).
- Listar con filtros (proyecto/directorio/subpath/búsqueda/archivadas) y paginación por cursor (`GET /api/session`, `Session.ListCursor`).
- Obtener, actualizar/renombrar, archivar/desarchivar, borrar (en cascada a hijos) y marcar vista (`session.get/update/remove/view`; eventos `session.renamed`, `session.archived`, `session.viewed`).
- Enviar prompt y reanudar; `resume=false` solo lo encola en el inbox sin arrancar el agente; esperar con `POST /api/experimental/session/:id/wait` o eventos `session.execution.*` (`session.prompt`).
- Ramificar/fork antes de un mensaje o historial completo (`POST /api/session/:id/fork`; `schema/session-fork.ts`; `projectFork` en `session/projector.ts`).
- Compactar manual, automático y en background (`POST /api/session/:id/compact`; `session/compaction.ts`; config `compaction`).
- Exportar/importar transcripción completa (`GET /api/experimental/session/:id/export?sanitize=`, `POST /api/experimental/session/import`; `session/transfer.ts`, `schema/session-transfer.ts`). Acepta exportaciones de versiones anteriores (`session-legacy.ts`, `session-v1.ts`).
- Revertir con snapshots Git: `revert.stage`, `revert.clear`, `revert.commit` (`session/revert.ts`, `snapshot.ts`; eventos `session.revert.*`).
- Inbox: encolar o steering, cancelar, cambiar delivery, mover (`session.inbox.*`; `session/inbox.ts`; eventos `session.inbox.enqueued/delivered/cancelled/delivery.changed`).
- Mover sesión a otro proyecto/directorio en un límite de entrega (`session.move`; evento `session.moved`).
- Cambiar agente/modelo de la sesión (`session.switchAgent/switchModel`; `session.agent.selected`, `session.model.selected`).
- Ejecutar comando, activar skill, mensaje sintético, shell y generación transitoria de texto (`session.command/skill/synthetic/shell/generate`).
- Interrumpir y, opcionalmente, continuar con steers/compactación/movimientos pendientes (`session.interrupt?resume=`; `session/stop-tree.ts`).
- Pasar tools bloqueantes a background (`session.background`; `session/background.ts`).
- Entorno de shell por sesión (`PUT /api/session/:id/environment`).
- Estadísticas de actividad, uso y fiabilidad de tools (`GET /api/experimental/session/stats`; `session/stats.ts`).
- Sesiones activas del proceso (`GET /api/session/active`) y contexto crudo/uso de contexto (`session.context`, `contextUsage`, `contextRaw`).

### Mensajes y streaming
- Mensajes tipados: `user`, `synthetic`, `system`, `skill`, `shell`, `assistant`, `compaction`, `agent-switched`, `model-switched`, `location-switched` (`schema/session-message.ts`).
- Partes del assistant: `text`, `reasoning`, `tool`; el tool pasa por `streaming` → `running` → `completed`/`error`, con input en streaming y datos `native` del proveedor.
- Metadatos del assistant: agente, modelo, credencial, snapshot, `finish`/`rawFinish`, `cost`, `tokens`, `error`, `retry`, tiempos `created/firstToken/streamed/completed`.
- Eventos por paso: `session.step.started`, `.first-token`, `.streamed`, `.ended`, `.failed`. Deltas efímeros: `session.text.delta`, `session.reasoning.delta`, `session.tool.input.delta`, `session.tool.progress`. Cierres durables: `session.text.ended`, `session.reasoning.ended`, `session.tool.input.ended`, `session.tool.success/failed`.
- Cada paso es una llamada `llm.stream` que continúa desde el historial recargado; no hay loop de tools en memoria (`packages/core/AGENTS.md`, `session/runner/*`).
- Cancelación: `session.interrupt`, tool `cancel`, tool `opencode_session_interrupt`, cierre del árbol de jobs y cancelación de permisos/preguntas (`stop-tree.ts`, `tool/plugin/{cancel,session-interrupt}.ts`).
- Reintentos: backoff exponencial con jitter, respeta `retry-after`, ventana propia para red inalcanzable (1 h), sin reintento en fallo de certificado; evento `session.retry.scheduled` (`core/src/model-retry.ts`).
- Errores normalizados a `SessionError` desde fallos de proveedor/HTTP/auth/límites (`session/to-session-error.ts`); estado de sesión `busy|retry|idle` (`schema/session-status-event.ts`).
- Replay: log durable por sesión (`GET /api/experimental/session/:id/log?after=&follow=`) y export/import.
- Límites de media: imágenes >25 MiB se reducen (~15 MiB objetivo); audio/vídeo >60 MiB o 4 archivos se recortan (`session/model-request.ts`).
- Transporte al proveedor por HTTP o WebSocket, con interceptor y timeout de inactividad de 30 min (`session/model-transport.ts`).

### Agentes
- Modelo `Agent.Info`: id, name, modelo, `request` (settings/headers/body), `system`, `instructions` (selected/unselected), description, `mode` (`subagent|primary|all`), hidden, color, `steps`, permissions (`schema/agent.ts`).
- Built-ins: `build` (default), `plan`, `general` (subagente), `explore` (subagente read-only), `compaction`, `title`, `summary` (`core/src/plugin/agent.ts`, `plan.ts`).
- Personalizados: `agents.<id>` en config; Markdown `{agent,agents}/**/*.md` (subagente) y `{mode,modes}/*.md` (primary) (`core/src/config/plugin/agent.ts`).
- Plan/build: el agente plan niega edits salvo en `~/.opencode/plan` e inyecta instrucciones al entrar/salir del modo (`plugin/plan.ts`).
- Subagentes: tool `subagent` sobre sesión hija, siempre en background, con `sessionID` para follow-ups, modelo opcional y límite de profundidad (`experimental.subagent_depth`) (`tool/plugin/subagent.ts`, `session/subagent-depth.ts`, `session/subagent-job.ts`).
- Contexto por agente: system prompt + instrucciones propias; cada mensaje assistant registra agente y modelo; el cambio por sesión se publica como evento.
- Agentes auxiliares: título automático (`session/title.ts`), resumen (`summary`) y compacción (`compaction`).
- Goal: `/goal <objetivo>` con rondas (máx. 50), juez, pausa/reanudar/limpiar (`plugin/goal.ts`; RPC `Goal.Definition`).

### Herramientas (tool ids encontrados)
- Base: `read`, `write`, `edit`, `patch`, `glob`, `grep`, `shell`, `skill`, `subagent`, `todowrite` (flag `todo`, opt-in), `webfetch`, `websearch`, `question`, `cancel`, `cd`, `classify`, `generate_image`, `generate_video`.
- Namespaced de Core (nombre efectivo `<namespace>_<tool>`):
  - `opencode_session_rename`, `opencode_session_move`, `opencode_session_interrupt`, `opencode_session_create`, `opencode_session_prompt`, `opencode_session_search`, `opencode_session_read`.
  - `opencode_worktree_create`, `opencode_worktree_list`, `opencode_worktree_remove`, `opencode_models`.
  - `opencode_artifact_create`, `opencode_artifact_read`, `opencode_artifact_update`, `opencode_artifact_delete`.
  - `opencode_list_mcp_resources`, `opencode_read_mcp_resource`, `opencode_list_mcp_events`.
  - `automation_create`, `automation_update`, `automation_list`, `automation_pause`, `automation_resume`, `automation_delete`.
  - `machine_list`, `machine_copy`, `machine_move`, `machine_forward`, `machine_unforward`.
- Code Mode: `execute` (nombre reservado; solo cuando Code Mode está activo) y `structured_output` (solo agentes lanzados por un script Code Mode con schema) (`core/src/codemode/tool.ts`, `codemode/agents.ts`).
- MCP: `<server>_<tool>` por cada tool descubierta; namespace = nombre normalizado del servidor (`core/src/tool/mcp.ts`).
- Dinámicos: tools registradas por plugins (p. ej. namespace `browser` del plugin de escritorio, `packages/plugin-browser/src/tools.ts`) y por plugins externos/SDK.
- Registro y política: `Tool.Service` replayed transforms, overrides por nombre efectivo, `modelTools` decide tools ocultas/directas frente a Code Mode (`core/src/tool.ts`, `tool/model-policy.ts`, `tool/runtime.ts`).

### Permisos / aprobaciones / sandbox
- Reglas ordenadas `{action, resource, effect: allow|deny|ask}` por agente y por sesión; comodines `*` (`schema/permission.ts`).
- Evaluación: `Permission.evaluate`, `isActionDenied`, `assert`, `ask`, `assertNotDenied`, `allows` (`core/src/permission.ts`).
- Respuestas: `once`, `always`, `reject`; el rechazo puede llevar feedback que el modelo recibe como corrección (`Permission.CorrectedError`).
- Solicitudes pendientes por sesión: listar, obtener y responder (`/api/permission/request`, `/api/session/:id/permission`, `permission.asked/replied`).
- Permisos guardados: tabla `permission`, endpoints `/api/permission/saved` (`core/src/permission/saved.ts`).
- Acciones vistas: `read`, `edit` (write/patch comparten), `shell`, `glob`, `grep`, `webfetch`, `websearch`, `skill`, `subagent`, `question`, `execute` (Code Mode), `external_directory`, `artifact_publish`, `machine_forward`, `cancel`, meta-tools MCP.
- Unattended: reglas para trabajo sin usuario presente (automatizaciones) (`Permission.Unattended`).
- Managed policy: statements de organización/Console que pueden denegar providers, tools, integraciones, skills o acceso remoto (`core/src/managed-policy.ts`, `config/policy.ts`; p. ej. `experimental.server.pair` deny en `remote-access.ts`).
- Sandbox: no hay sandbox de SO para tools locales; el aislamiento es por reglas de permiso y por entornos remotos (workspace/sandbox con driver). `external_directory` controla el acceso fuera del proyecto (`core/src/file-access.ts`).
- El proveedor `claude-agent` envuelve el SDK de Claude Agent de Anthropic con conversión de mensajes, tools y hooks (`plugin/provider/claude-agent/`).

### Proveedores y modelos
- Catálogo models.dev v2 desde `https://models.opencode.ai` (override `OPENCODE_MODELS_URL`, `OPENCODE_MODELS_PATH` o snapshot) (`core/src/models-dev.ts`).
- `Model.Info`: id, provider, family, `type` (chat/decision/image/video/realtime/embedding/transcription/speech), `capabilities` (tools, freeform, input/output, temperature), variantes, settings/headers/body, costos por millón de tokens (input/output/cache read/write), límites context/input/output, status, promotion y speed (`schema/model.ts`).
- Proveedores: ~40 paquetes en `@opencode/ai` (openai, anthropic, google, google-vertex, amazon-bedrock, azure, openrouter, xai, groq, mistral, cohere, deepseek, fireworks, togetherai, vercel-ai-gateway, cloudflare, minimax, moonshot, zai, venice, opencode, openai-compatible…) y plugins en `core/src/plugin/provider/` (github-copilot, gitlab, ChatGPT subscription, ollama, lmstudio, vllm, local, portkey, litellm, kong, cloudflare, bedrock, azure, xai, opencode, claude-agent…).
- Protocolos de wire en `packages/ai/src/protocols`: OpenAI chat/responses, Anthropic messages, Gemini, Bedrock Converse, Cohere, Mistral, Meta, MiniMax, Z.ai, Venice, Alibaba y variantes de imágenes/vídeo/speech/transcripción/embeddings/decisions.
- Auth: credenciales por integración (`oauth`, `key`, `external`, `env`) y activación de una credencial (`core/src/integration.ts`, `credential.ts`, `schema/credential.ts`).
- OAuth: PKCE, loopback, página de autorización, DPoP y LiteLLM (`core/src/oauth/*`); intentos con estado y polling (`/api/integration/.../connect/oauth|command`).
- Modelo por defecto y variantes de razonamiento/esfuerzo (`/api/model/default`; `variant.ts`, `packages/ai/src/effort-updates.ts`).
- Streaming, tool calling y reasoning: `packages/ai/src/{loop,tool-runtime,tool-updates,cache-policy}.ts` + `core/src/session/model-request.ts`.
- Límites y presupuestos: `usage-limits.ts` (Console/Go), `money.ts`, `token-usage.ts`; eventos `session.usage.updated/recorded`.
- Providers dinámicos: paquetes npm cargados en runtime (`plugin/provider/dynamic.ts`, `sdk-factory.ts`) y bridges `@ai-sdk/*` (`core/src/aisdk*.ts`).
- Prompt cache: TTL/warmup configurables por provider/modelo (`schema/provider.ts`; `plugin/warming.ts`).

### MCP
- Config `mcp.<server>`: `local` (command[], cwd, environment) o `remote` (url, headers, `oauth` o `false`, `identity`) (`schema/mcp.ts`, `schema/config/mcp.ts`).
- Opciones por servidor: `disabled`, `codemode` (default true), `pool` (compartir conexión entre directorios), `protocol` (`legacy|auto|2026-07-28`) y `timeout` (`startup`, `catalog`, `execution`).
- Transportes: stdio local y HTTP/SSE remoto con MCP SDK 2.4 (`core/src/mcp/{stdio,connection,socket-client,event-stream,pool}.ts`).
- Capacidades: tools (namespace `<server>_<tool>`), resources y templates, prompts (se exponen como comandos), skills (`skills/list`, `skills/get`), eventos MCP y MCP Apps (`io.modelcontextprotocol/ui`).
- OAuth MCP: discovery de metadata, callback y registro de cliente (`mcp/oauth.ts`); estado `needs_auth`.
- Timeouts y resiliencia: timeouts por fase, backoff/reconexión y estados `pending|connected|failed|needs_auth|disabled` con `mcp.status.changed` (`mcp/resilience.ts`, `lifecycle.ts`).
- Administración HTTP: `GET /api/mcp`, `PUT/DELETE /api/experimental/mcp/:server`, connect/disconnect, catálogo de recursos, app resource/call y cliente MCP (`/api/experimental/client-mcp`).
- Meta-tools: `opencode_list_mcp_resources`, `opencode_read_mcp_resource`, `opencode_list_mcp_events`.
- Eventos: `mcp.tools.changed`, `mcp.resources.changed`, `mcp.prompts.changed`, `mcp.skills.changed`, `mcp.status.changed`, `experimental.mcp.event`, `experimental.mcp.subscription.changed`.

### Skills, comandos y reglas/instrucciones
- Skills: `SKILL.md` en `<config>/skill` y `<config>/skills`, en `.claude/skills` y `.agents/skills`, URLs declaradas en `skills` y skills de MCP; direcciones `skill://`; listado disponible filtrado por permisos e inyección en el prompt (`core/src/skill.ts`, `skill/discovery.ts`, `config/plugin/skill.ts`, `skill/instructions.ts`).
- Activación: tool `skill` y `POST /api/session/:id/skill` (añade mensaje skill y reanuda).
- Skills embebidas: opencode, report, opencode-api y las generadas por MCP/Code Mode (`plugin/skill/*`).
- Comandos: built-in `init` y `review`; Markdown en `{command,commands}/**/*.md`; comandos de config; prompts MCP como `/<server>:<prompt>` (`core/src/command.ts`, `config/plugin/command.ts`, `plugin/command.ts`).
- Plantillas: `$ARGUMENTS`, `$1..$9` e inyección de shell `` !`cmd` ``; opciones por comando `agent`, `model`, `subagent` (`schema/config/command.ts`).
- Instrucciones: `AGENTS.md` por directorio (y `CLAUDE.md` solo si no hay AGENTS.md), globales, `instructions` de config (rutas/URLs), instrucciones de referencias y entries gestionadas por API (`/api/experimental/session/:id/instructions/entries`) (`instruction-discovery.ts`, `session/instructions.ts`).
- Memoria personal: workspace con `memory/`, `docs/`, `scripts/` y skills propias, con mantenimiento diario opcional (`plugin/home-memory.ts`, flag `home_memory`).
- Plan mode: instrucciones selected/unselected y carpeta `~/.opencode/plan` (`plugin/plan.ts`).
- Reglas de proyecto: AGENTS.md del repo; las reglas de organización vienen de managed policy/Console.
- Lectura acotada de instrucciones: 512 KiB por archivo (`session/instructions.ts`).

### Configuración
- Archivos: `opencode.json` / `opencode.jsonc` (JSONC), directorios `.opencode`, `.claude` y `.agents`; directorio de sistema (`/etc/opencode`, `C:\ProgramData\opencode`, `/Library/Application Support/opencode`), preferencias MDM en macOS y registry `HKLM\SOFTWARE\Policies\opencode` en Windows (`core/src/config/discovery.ts`).
- Prioridad real del merge (`Config.load` en `config.ts`, de menor a mayor): managed policies → documentos de integraciones → wellknown → config global → archivo explícito → `opencode.json` del proyecto → `.opencode` del proyecto → overlay personal por proyecto (flag `project_overlay`) → `OPENCODE_CONFIG_CONTENT` → managed settings (directorio de sistema, preferencias MDM y Group Policy), que se cargan al final y ganan. Los documentos posteriores sobreescriben a los anteriores. `.claude` y `.agents` actúan como raíces de skills/comandos/agentes/instrucciones (`discovery.ts`).
- Esquema `Config.Info` (`schema/config.ts`): shell, model, default_agent, update, share, enterprise, username, timezone, automations, permissions, policies, agents, snapshots, watcher, formatter, lsp, media, tool_output, mcp, compaction, skills, commands, instructions, references, websearch, plugins, worktree, warming, providers, identities y experimental.
- Sub-esquemas en `schema/src/config/`: agent, command, compaction, experimental, flag, formatter, identity, lsp, mcp, media, model, plugin, policy, provider, reference, shell, tool-output, warming, watcher, websearch, worktree.
- Variables de entorno frecuentes: `OPENCODE_CONFIG`, `OPENCODE_CONFIG_DIR`, `OPENCODE_CONFIG_CONTENT`, `OPENCODE_CONFIG_PROJECT_DISABLE`, `OPENCODE_DISABLE_PROJECT_CONFIG`, `OPENCODE_DB`, `OPENCODE_FLAGS`, `OPENCODE_SERVER_PASSWORD`, `OPENCODE_PASSWORD`, `OPENCODE_API_KEY`, `OPENCODE_MODELS_URL/PATH/SNAPSHOT`, `OPENCODE_DISABLE_*`, `OPENCODE_SIMULATE`, `OPENCODE_TEST_HOME`.
- Feature flags: `experimental.<flag>` o `OPENCODE_FLAGS`; por defecto on en dev/local y off en release, salvo opt-in (`schema/config/flag.ts`, `core/src/flag.ts`).
- API: `GET /api/config`, `GET /api/config/shell`, `PATCH /api/experimental/config` (shell, modelo por agente, `mcp_apps`) (`protocol/groups/config.ts`).
- Recarga: `POST /api/location/reload` reconstruye todas las locations; evento `config.updated`; watcher de archivos (`config/watch.ts`).

### Servidor / API
- Implementación: Effect HttpApi + HttpRouter. `packages/server/src/routes.ts` ensambla handlers y servicios; `process.ts` sirve en Bun/Node; `fetch.ts`/`workerd.ts` sirven como handler `fetch` (Cloudflare/Durable Objects).
- Superficie: **214 endpoints HTTP** en 42 módulos de grupo de `packages/protocol/src/groups` (agregados en grupos HttpApi estables + `ExperimentalGroup`). Mayores: session 46, integration 12, persistent-pty 11, mcp 10, push 9, generate 8, machine 8, permission 8, automation 8, artifact 7, pty 7, blob 6, fs 6, vcs 6, credential 5, shell 5, space 5, plugin 4, worktree 4.
- Rutas principales: `/api/info`, `/api/pair`, `/auth/connect/:code`, `/api/event`, `/api/session*`, `/api/session/:id/message`, `/api/agent`, `/api/model`, `/api/provider`, `/api/command`, `/api/skill`, `/api/plugin`, `/api/mcp`, `/api/integration`, `/api/credential`, `/api/project`, `/api/worktree`, `/api/vcs`, `/api/shell`, `/api/pty`, `/api/fs`, `/api/config`, `/api/location`, `/api/websearch`, `/api/reference`, `/api/form`, `/api/permission*`, `/api/rpc/:rpcID/:method`.
- Experimentales bajo `/api/experimental/*`: media, blob, job, automation, artifact, machine, push, space, scratch, migration/v1, usage/limits, flag, voice, `generate/*`, fs write/watch, administración MCP, session import/export/log/stats/context/wait/instructions, persistent-pty, browser tunnel, MCP client y machine link.
- SSE: `GET /api/event?types=` (volátil: sin replay y un consumidor lento desborda y falla el stream; `SubscriberCapacity=4096`) y `GET /api/experimental/session/:id/log?after=&follow=` (log durable de la sesión + marcador `log.synced`).
- WebSockets: `/api/pty/:ptyID/connect`, `/api/experimental/persistent-pty/:ptyID/connect`, `/api/experimental/machine/link`, `/api/experimental/client-mcp` y `/api/experimental/browser/tunnel` (varios con tickets de un solo uso).
- Middleware: autenticación, CORS/origen, ETag, gzip, tracing de requests, resolución de Location (`location[directory]`) y tratamiento de errores de esquema/defectos.
- Contrato: `packages/protocol/openapi.json` generado; clientes generados en `packages/client` (promise/effect) y en `packages/cli-rs/crates/api*` (Rust). Los endpoints experimentales usan identificador `experimental.<group>.<method>`.
- Descubrimiento de servicio: `@opencode/client` (`Service.discover|ensure|stop|headers`) lee el registro `service.json` del canal y arranca/para el servidor si hace falta.
- Pairing/remoto: `POST /api/pair` crea código; `/auth/connect/:code` lo canjea por cookie o token; `opencode pair --remote` expone vía OpenTunnel.
- Web UI: el CLI sirve el bundle web embebido de Rune (`cli/src/services/web-ui.ts`).
- Arranque: `opencode serve [--hostname] [--port] [--cors] [--service] [--stdio]`; `opencode api <operationId | método ruta> [-d body] [-H header] [--param k=v]` llama cualquier operación del OpenAPI (`packages/cli/src/commands/commands.ts`).

Eventos SSE (familias encontradas en `schema/` y `protocol/groups/event.ts`):
- `server.connected`, `global.disposed`.
- `session.*`: `status`, `idle`, `created`, `renamed`, `archived`, `forked`, `inbox.*`, `execution.*`, `step.*`, `text.*`, `reasoning.*`, `tool.*`, `shell.*`, `compaction.*`, `retry.scheduled`, `usage.*`, `revert.*`, `skill.activated`, `synthetic`, `instructions.updated`, `agent.selected`, `model.selected`, `deleted`, `message.content.updated`.
- `message.updated|part.updated|part.delta|removed` (compatibilidad V1).
- `permission.asked|replied`; `form.created|replied|cancelled`.
- `plugin.updated`, `agent.updated`, `model.updated`, `provider.updated`, `config.updated`, `command.updated`, `skill.updated`, `project.updated`, `integration.updated`, `credential.updated|switched`, `models-dev.refreshed`, `reference.updated`, `websearch.updated`.
- `file.edited`, `filesystem.changed`, `lsp.updated`, `vcs.branch.updated`.
- `pty.*`, `shell.*`, `persistent-pty.*`.
- `mcp.status.changed|tools.changed|resources.changed|prompts.changed|skills.changed`, `experimental.mcp.event|subscription.changed`.
- `worktree.ready|failed|resolved|updated`, `workspace.ready|failed|status`.
- `installation.updated|update-available`, `tui.*`, `experimental.job.updated`, `experimental.push.updated`, `experimental.space.*`, `session.asset.*`.
- `rpc.*` (métodos RPC registrados por plugins).

### Persistencia
- Motor: SQLite con Drizzle ORM; adaptadores para Bun (`@effect/sql-sqlite-bun`), Node (`@effect/sql-sqlite-node`) y workerd (SQLite de Durable Object) (`core/src/database/sqlite.*`, `database/drizzle/*`).
- Archivo: `OPENCODE_DB` o `<data>/opencode.db` (sufijo de canal si no es latest/dev/beta/next/prod) (`cli/src/database-path.ts`). Pragmas: WAL, `synchronous=NORMAL`, `busy_timeout=5000`, `cache_size=-64000`, `foreign_keys=ON` (`database.ts`).
- Migraciones: **80** en `core/src/database/migration/`, aplicadas en transacción con lock por archivo y tabla `migration`; política aditiva para permitir downgrade (`packages/core/AGENTS.md`).
- Modelo event-sourced: bus durable con envelope `{id, type, created, data, location, metadata, durable:{aggregateID, seq, version}}`; tablas `event` y `event_sequence`; proyecciones a `session_v2`, `session_message`, `session_part`, `session_inbox`, etc. (`core/src/bus.ts`, `session/projector.ts`).
- Tablas principales (`sqliteTable`): account, account_state, artifact, automation, blob, blob_ref, blob_ref_v2, blob_v2, codemode_repl_blob, codemode_repl_blob_ref, codemode_repl_session, control_account, credential, env_secret, event, event_sequence, instruction_blob, instruction_entry, instruction_state, job, kv, machine, permission, project, project_directory, session_asset, session_inbox, session_message, session_part, session_v2, space, workspace, worktree.
- Búsqueda: índice FTS5 `session_search` (contentless o external content) sobre mensajes; consultas MATCH (`session/search-index.ts`, `search.ts`).
- KV: tabla `kv` para estado de plugins, catálogo models.dev, etc. (`core/src/kv.ts`).
- Blobs: almacén deduplicado por hash para media/artefactos (`blob-store.ts`; endpoints blob/media).
- Jobs: tabla `job`; subagentes, shells y scripts Code Mode con recuperación (`job.ts`, `session/subagent-job.ts`).
- Caché: catálogo models.dev en KV; skills descargadas en `<cache>/skills`; objetos Git de snapshots; `SharedCache`; repos clonados en `<data>/repos`.
- Logs: logger de archivo en `<data>/log` con niveles (`OPENCODE_LOG_LEVEL`, `--print-logs`); export OTLP opcional (`util/src/observability.ts`).
- Telemetría: trazas/logs OTLP si `OTEL_EXPORTER_OTLP_ENDPOINT`; no se encontró cliente de analítica de producto en este checkout.
- Migración V1: `v1-migration.bun.ts` importa DB/credenciales legacy; estado en `GET /api/experimental/migration/v1`.

### Hooks, plugins, formatters, linters y otros subsistemas
- API `@opencode/plugin`: sabores Effect, Promise y TUI; dominios agent, aisdk, command, credential, event, experimental (terminal/generate/artifact/automation/push), integration, mcp, model, permission, plugin, provider, reference, rpc, session, shell, skill, storage, tool, vcs, websearch y worktree (`packages/plugin/src/{effect,promise,tui}`).
- Fuentes de plugin: builtin de Core, paquetes npm/git en `plugins` de config, directorios locales `plugin/` o `plugins/` (hot reload por huella de contenido), plugins del SDK y de la instancia (`schema/plugin.ts`; `plugin/source-directory.ts`; `packages/plugin/src/source.ts`).
- Hooks de sesión: fork, prompt, context, compaction, generate, title, retry, model.request, http.request, http.response, experimental.model.resolve, experimental.ws.handshake/send/receive, experimental.step, experimental.idle. Hooks de tool: `execute.before|after`. Hook de shell: `create.before` (`packages/plugin/src/effect/{session,tool,shell}.ts`).
- Hooks de evento: suscripción al bus. RPC: `POST /api/rpc/:rpcID/:method` y eventos `rpc.*`.
- Formatters: prettier, oxfmt, biome, clang-format, ruff, air, uv, ocamlformat, pint (`core/src/formatter/builtins.ts`), ejecutados sobre archivos escritos.
- Linters/LSP: no hay runtime LSP implementado; existe esquema `lsp` (`schema/src/config/lsp.ts`) y TODOs en `file-mutation.ts`, `tool/plugin/{edit,write}.ts`.
- Browser (desktop): `@opencode/plugin-browser` con tools namespace `browser`, proxy, stream y tunnel (`packages/plugin-browser`).
- Artifacts: providers pluggable (Cloudflare/S3/Vercel/Figma oficiales) y API `/api/experimental/artifacts`.
- References: directorios locales o repos Git como contexto externo, con instrucciones propias (`core/src/reference.ts`, `GET /api/reference`).
- Voice: sesiones experimentales WebRTC/WebSocket con credenciales del servidor (`/api/experimental/voice/*`).
- Automations: schedules (cron/timer/evento MCP) que ejecutan prompt, shell o Code Mode; API y tool; eventos `experimental.job.updated`.
- Jobs/background: registro de trabajo en background, resultados `<background-result>`, cancelación y recuperación.
- Push notifications: dispositivos, sesiones y settings (`/api/experimental/push`).
- Spaces: KV sincronizada por cliente con revisión/epoch/cursor y páginas snapshot/delta (`schema/space.ts`, `/api/experimental/space/*`).
- Máquinas remotas: pairing con Noise + x25519, transporte WebSocket o Iroh, paths `machine:/...`, files y PTY remotos (`core/src/machine/*`, `/api/experimental/machine/*`).
- Workspaces/sandboxes: entornos remotos con provider/binding opaco, drivers de entorno y eventos `workspace.*` (`core/src/workspace.ts`, `environment/*`, `environments.ts`).
- PTY/terminal: node-pty/bun-pty o daemon Rust `opencode-pty` (portable-pty + libghostty-vt), WebSocket con ticket, snapshot y handoff entre servidores (`core/src/pty.ts`, `persistent-pty.ts`, `packages/process-daemon`).
- Shell persistente: comandos en daemon, archivos de salida retenidos 7 días y endpoints `/api/shell`.
- VCS: git y hg (detectar/init/status/diff/branch/base); worktrees git; snapshots git para revert (`core/src/vcs.ts`, `git.ts`, `worktree.ts`, `snapshot.ts`).
- ACP: servidor Agent Client Protocol para editores (`opencode acp`; `packages/cli/src/acp/*`).
- Run headless: `opencode run` con adjuntos, agente/modelo, salida JSON, fork/continue, worktree, thinking y auto-aprobación (`packages/cli/src/run/*`).
- Mini TUI: `opencode mini` (`packages/tui/src/mini`).
- Servicio de fondo: `opencode service start|restart|status|stop|get|set|unset`; registro `service.json`, lock y tunnel remoto (`packages/cli/src/services/*`).
- Actualización: `opencode upgrade` con métodos curl/npm/pnpm/bun/yarn/vp/brew/winget (`cli/src/services/updater.ts`); feed en `services/update`.
- Despliegues: `services/{data,files,legacy,site,update}` son Workers/Cloudflare (R2, workflows, sitio).
- Simulación: backend simulado cuando `OPENCODE_SIMULATE` está activo (`packages/simulation`).

## 3. Package names y binarios reales

Paquetes (nombre → directorio):

| Nombre | Directorio | Rol |
|---|---|---|
| `@opencode/schema` | `packages/schema` | contratos wire/storage |
| `@opencode/protocol` | `packages/protocol` | contrato HTTP + OpenAPI |
| `@opencode/core` | `packages/core` | motor/servicios |
| `@opencode/server` | `packages/server` | API HTTP/SSE/WS |
| `@opencode/client` | `packages/client` | cliente TS generado |
| `@opencode/sdk` | `packages/sdk` | SDK embebido |
| `@opencode/ai` | `packages/ai` | proveedores/modelos LLM |
| `@opencode/plugin` | `packages/plugin` | API de plugins |
| `@opencode/plugin-browser` | `packages/plugin-browser` | plugin de navegador |
| `@opencode/codemode` | `packages/codemode` | ejecución de código confinada |
| `@opencode/tui` | `packages/tui` | cliente TUI |
| `@opencode/cli` | `packages/cli` | CLI `opencode`/`opencode2` |
| `@opencode/cli-rs` | `packages/cli-rs` | CLI Rust |
| `@opencode/util` | `packages/util` | utilidades compartidas |
| `@opencode/theme` | `packages/theme` | tokens de tema |
| `@opencode/ui` | `packages/ui` | componentes web |
| `@opencode/locale` | `packages/locale` | i18n |
| `@opencode/latex` | `packages/latex` | render LaTeX (privado) |
| `@opencode/merman` | `packages/merman` | render Mermaid (privado) |
| `@opencode/nav-menus` | `packages/nav-menus` | menús de navegación |
| `@opencode/simulation` | `packages/simulation` | backend simulado |
| `@opencode/http-recorder` | `packages/http-recorder` | cassettes HTTP/WS |
| `@opencode/httpapi-codegen` | `packages/httpapi-codegen` | generación de clientes |
| `@opencode/script` | `packages/script` | scripts de build/release |
| `@opencode/pty` | `packages/process-daemon/npm` | PTY daemon npm |
| `opencode-ai` (Rust) | `packages/ai-rs` | port Rust de `@opencode/ai` |
| `@opencode/data` | `services/data` | sitio de datos |
| `@opencode/files` | `services/files` | archivos públicos (R2) |
| `@opencode/legacy` | `services/legacy` | servicios V1 retirados |
| `@opencode/site` | `services/site` | sitio opencode.ai |
| `@opencode/update` | `services/update` | feeds de actualización |

Sin `package.json` propio (workspace Rust o assets): `packages/desktop` (Rust/Rune), `packages/process-daemon` (Rust), `packages/identity` (assets de marca), `packages/plugins` (plugins oficiales: cloudflare-artifacts, figma, s3-artifacts, vercel-artifacts), `packages/effect-drizzle-sqlite` (ejemplos), `packages/data` (sitio de docs; sus paquetes son `@opencode/data-app`, `@opencode/data-core`, `@opencode/data-server` en subdirectorios).

Binarios reales:
- `opencode` y `opencode2` → `packages/cli/bin/{opencode,opencode2}.cjs` (`@opencode/cli`).
- `opencode-pty` → `packages/process-daemon/npm/bin/opencode-pty.js` (`@opencode/pty`; daemon Rust `opencode-pty daemon --name NAME`).
- Desktop: `opencode-desktop`, `opencode-desktop-thin`, `opencode-desktop-library` (DLL), `opencode-rune-setup` (installer Windows), `opencode-browser-engine` (+ helper), `opencode-office-engine`, `opencode-web` (wasm).

## 4. Paridad mínima viable (40 capacidades)

| # | Capacidad | Área | Evidencia en el repo |
|---|---|---|---|
| 1 | Loop de ejecución de prompt por pasos, con admisión durable en inbox y wake | Sesiones | `packages/core/src/session/runner/*`, `session/inbox.ts`, eventos `session.inbox.enqueued/delivered` |
| 2 | Streaming de texto por deltas, con partes persistidas | Mensajes | `session.text.started/delta/ended`, `session/runner/publish-stream-event.ts` |
| 3 | Tool calls con input en streaming y estados streaming/running/completed/error | Mensajes | `schema/src/session-message.ts` (`AssistantTool`), eventos `session.tool.*` |
| 4 | Herramientas de archivo: read, write, edit, patch | Herramientas | `core/src/tool/plugin/{read,write,edit,patch}.ts` |
| 5 | Búsqueda de archivos: glob y grep con ripgrep | Herramientas | `core/src/tool/plugin/{glob,grep}.ts`, `core/src/ripgrep.ts` |
| 6 | Shell con timeout, background y daemon persistente | Herramientas | `tool/plugin/shell.ts`, `core/src/shell.ts`, `packages/process-daemon` |
| 7 | Permisos allow/deny/ask, guardado "always" y reglas por agente/sesión | Permisos | `core/src/permission.ts`, `schema/src/permission.ts`, `permission/saved.ts` |
| 8 | Preguntas interactivas y formularios estructurados | Permisos/UI | `tool/plugin/question.ts`, `schema/src/{question,form}.ts`, `session.form.*` |
| 9 | Agentes built-in y personalizados, con modos primary/subagent/all | Agentes | `core/src/agent.ts`, `plugin/agent.ts`, `config/plugin/agent.ts` |
| 10 | Subagentes en sesiones hijas en background, con profundidad y follow-ups | Agentes | `tool/plugin/subagent.ts`, `session/subagent-{job,depth}.ts` |
| 11 | Ciclo de vida de sesión (crear/listar/obtener/actualizar/archivar/borrar) | Sesiones | `core/src/session.ts`, `protocol/groups/session.ts` |
| 12 | Cambio de agente y modelo por sesión | Sesiones | `session.switchAgent/switchModel`, eventos `session.agent.selected` / `model.selected` |
| 13 | Compacción manual, automática y en background con tail preservado | Sesiones | `session/compaction.ts`, `schema/src/config/compaction.ts` |
| 14 | Interrupción y cancelación de ejecución y trabajo en background | Sesiones | `session.interrupt`, `tool/plugin/cancel.ts`, `session/stop-tree.ts` |
| 15 | Reintentos con backoff y errores normalizados | Mensajes | `core/src/model-retry.ts`, `session/to-session-error.ts`, `session.retry.scheduled` |
| 16 | Event log durable con proyecciones SQLite | Persistencia | `core/src/bus.ts`, `core/src/database/*`, `session/projector.ts` |
| 17 | Recuperación tras reinicio con claims y contabilidad de intentos | Persistencia | `session/execution.ts`, `session/execution/restart.ts` |
| 18 | API HTTP tipada, OpenAPI y clientes generados | Servidor | `packages/protocol`, `packages/server/src/routes.ts`, `packages/client/src/promise/generated` |
| 19 | SSE en vivo y log durable de sesión con replay/follow | Servidor | `protocol/groups/event.ts`, `server/src/event-feed.ts`, `session.log` |
| 20 | Autenticación del servidor (Basic, cookie/token, tickets, pairing) | Servidor | `server/src/auth.ts`, `middleware/authorization.ts`, `pairing.ts` |
| 21 | Multi-Location y multi-proyecto, con instancia por directorio | Servidor | `core/src/{location,location-services,instance}.ts`, `protocol/groups/location.ts` |
| 22 | Catálogo de proveedores/modelos, variantes, límites y costos | Proveedores | `core/src/{models-dev,model,provider}.ts`, `schema/src/model.ts` |
| 23 | Credenciales e integraciones OAuth/key/external/env | Proveedores | `core/src/{credential,integration}.ts`, `core/src/oauth/*` |
| 24 | Llamadas LLM multimodales (texto, imagen, audio/vídeo, embeddings, speech, transcripción) | Proveedores | `packages/ai/src/protocols`, `packages/ai/src/providers` |
| 25 | Contabilidad de tokens, uso y costos por paso/sesión | Proveedores | `schema/src/{token-usage,money}.ts`, `session/usage.ts`, `session.usage.*` |
| 26 | MCP: tools, resources, prompts, skills, eventos, OAuth, timeouts y reconexión | MCP | `core/src/mcp/*`, `schema/src/mcp.ts`, `tool/mcp.ts` |
| 27 | Skills: SKILL.md local/remota/MCP y activación | Skills | `core/src/skill.ts`, `skill/discovery.ts`, `config/plugin/skill.ts` |
| 28 | Comandos slash: built-in, Markdown, plantillas y prompts MCP | Comandos | `core/src/command.ts`, `config/plugin/command.ts`, `plugin/command.ts` |
| 29 | Instrucciones y reglas: AGENTS.md/CLAUDE.md, globales, config y entries API | Instrucciones | `instruction-discovery.ts`, `session/instructions.ts`, `schema/src/instruction.ts` |
| 30 | Configuración por archivos con prioridad/merge, JSONC, env y patch API | Configuración | `core/src/config.ts`, `config/discovery.ts`, `schema/src/config.ts` |
| 31 | Plugins builtin/package/local/sdk con hot reload y hooks | Plugins | `core/src/plugin.ts`, `packages/plugin/src/effect/plugin.ts`, `plugin/source-directory.ts` |
| 32 | Revert/undo con snapshots Git (stage/clear/commit) | Sesiones | `session/revert.ts`, `core/src/snapshot.ts`, `session.revert.*` |
| 33 | Fork de sesión y export/import de transcripciones | Sesiones | `session.fork`, `session/transfer.ts`, `schema/src/session-transfer.ts` |
| 34 | Inbox: cola/steer, cancelar, cambiar delivery y mover sesión | Sesiones | `session/inbox.ts`, `schema/src/session-inbox.ts`, `session.move` |
| 35 | Búsqueda full-text de sesiones y lectura de mensajes | Sesiones | FTS5 en `session/search-index.ts`, `tool/plugin/session-search.ts` |
| 36 | Worktrees y VCS git/hg (init, status, diff, branch, worktree) | VCS | `core/src/{worktree,vcs}.ts`, `protocol/groups/{vcs,worktree}.ts` |
| 37 | PTY/terminal persistente sobre WebSocket con tickets y handoff | Terminal | `core/src/{pty,persistent-pty}.ts`, `packages/process-daemon` |
| 38 | Code Mode (`execute`) con VM confinada, tools y llamadas durables | Herramientas | `packages/codemode/src`, `core/src/codemode/tool.ts` |
| 39 | Jobs en background y automatizaciones programadas | Otros | `core/src/job.ts`, `core/src/automation.ts`, `protocol/groups/{job,automation}.ts` |
| 40 | webfetch y websearch con proveedores configurables | Herramientas | `tool/plugin/{webfetch,websearch}.ts`, `core/src/plugin/websearch/*` |
