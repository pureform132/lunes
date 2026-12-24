# Inventario de APIs de AIDA («adia») para L.U.N.E.S.

> Fuente: `~\aida-build` (solo lectura) y `~\.aida`.
> Fecha: 2026-12-22. Nada de `aida-build` ni de `.aida` fue modificado.
> Cifras: 347 declaraciones de ruta HTTP en `web_routers/` (37 módulos) + 11 rutas de auth del dashboard + SPA/estáticos;
> 292 nombres de método JSON-RPC únicos declarados en `tui_gateway/contracts/` (+ el namespace `plugin.*`); 12 métodos ACP; 90 `CommandDef` de slash commands.

---

## 1. Arquitectura de AIDA (15 líneas)

1. AIDA es un agente personal de IA con un núcleo único (turn loop, herramientas, modelos) y muchas superficies.
2. `aida-build` es el árbol fuente: Python (FastAPI, JSON-RPC, gateway) y TypeScript (TUI Ink, Desktop Electron, dashboard).
3. `~\.aida` es el home de usuario: `config.yaml` (ajustes), `.env` (secretos), `logs/`, sesiones y perfiles.
4. Superficies: CLI `aida`, TUI (`aida --tui`), app Desktop, dashboard web, `aida acp` para editores y gateway de mensajería.
5. `aida dashboard` y `aida serve` arrancan `aida_cli.web_server`: una FastAPI en `127.0.0.1:9119` por defecto (`--port`, `--host`).
6. Ese mismo stack sirve REST (`/api/*`), WebSockets (`/api/ws`, `/api/events`, `/api/pty`…), la SPA del dashboard y `/assets`.
7. `tui_gateway` es el backend JSON-RPC de chat/sesiones que consumen la TUI, el Desktop y el dashboard por `/api/ws`.
8. El gateway de mensajería (`aida gateway run`) es un proceso aparte que atiende 25+ plataformas y monta su propio listener HTTP.
9. Un cliente local obtiene URL y ticket con `aida gateway attach --json`; el ticket WS es de un solo uso.
10. La coordinación local usa un control socket por home: `aida-gw-<hash>/control.sock` (Unix socket o named pipe en Windows).
11. `aida acp` expone AIDA como servidor ACP por stdio para VS Code, Zed y JetBrains.
12. La auth del dashboard es token de sesión por proceso (loopback) o proveedor OAuth/password con cookie (bind expuesto).
13. Hay tickets de un solo uso para WebSocket, descargas y terminal, ligados a un socket y a un propósito.
14. La configuración vive en `~/.aida/config.yaml` y los secretos en `~/.aida/.env`; `webapp.port` (9120) y `dashboard` son secciones clave.
15. Todo es local-first: bind loopback por defecto, CORS solo de orígenes locales de confianza y sin telemetría obligatoria.

---

## 2. Inventario HTTP completo

Routers montados en `web_server.py` (líneas 829-881). Convenciones de la columna **Auth**:

- `Token`: requiere el token de sesión del proceso (cabecera `X-AIDA-Session-Token` o `Authorization: Bearer <token>`).
- `Público`: está en `dashboard_auth/public_paths.py` (`/api/health`, `/api/status`, `/api/config/defaults`, `/api/config/schema`, `/api/model/info`, `/api/dashboard/themes`, `/api/dashboard/plugins`, y `/api/cron/fire` con JWT propio).
- `WS`: WebSocket; se autentica con `?token=`, ticket de un solo uso (`?ticket=` o subprotocolo `aida-gateway-ticket.<ticket>`) o credencial interna.
- `Cookie/OAuth`: páginas y flujo de login del dashboard.
- `Gate`: en modo expuesto (bind no loopback o `dashboard.public_url`) manda la cookie/OAuth en vez del token.

### 2.1 Chat, WebSockets y tiempo real (18 rutas)

| Método | Ruta | Propósito | Auth | Notas |
|---|---|---|---|---|
| WS | `/api/ws` | Canal JSON-RPC principal de `tui_gateway` (chat, sesiones, herramientas, eventos) | WS | El mismo protocolo por stdio; ver §3 |
| WS | `/api/console` | Consola interactiva (`AIDAConsoleEngine`) | WS | Acepta `?profile=` |
| WS | `/api/pty` | Terminal PTY del host | WS | Terminal real, no shell del agente |
| WS | `/api/pub` | Publica texto en un canal de eventos | WS+interno | Requiere credencial interna |
| WS | `/api/events` | Suscripción a eventos de un canal | WS | Usado por el dashboard |
| WS | `/api/display/ws` | Puente de display (RFB) del Desktop | WS | Ticket watch-only |
| WS | `/api/host-terminal` | Shell del host para el Desktop web | WS | Solo superficie Webapp |
| POST | `/api/chat/file-upload` | Sube un archivo al chat | Token | Límite de tamaño propio |
| POST | `/api/chat/image-upload` | Sube una imagen al chat | Token | |
| GET | `/api/chat/workspaces` | Lista workspaces de chat | Token | |
| POST | `/api/audio/transcribe` | STT (voz a texto) | Token | |
| GET | `/api/audio/voice-config` | Config de voz del cliente | Token | Solo da claves en superficie Webapp |
| GET | `/api/audio/voice-live/status` | Estado de voz en vivo | Token | |
| POST | `/api/audio/voice-live/session` | Crea sesión de voz en vivo | Token | |
| GET | `/api/audio/elevenlabs/voices` | Voces de ElevenLabs | Token | |
| POST | `/api/audio/speak` | TTS (texto a voz) | Token | |
| POST | `/api/audio/tts-lease` / `/api/audio/stt-lease` | Arrienda motor TTS/STT | Token | TTL y dueño |
| WS | `/api/audio/transcribe-stream` / `/api/audio/speak-stream` | STT/TTS en streaming | WS | Ticket propio (sockets de audio) |

### 2.2 Sesiones, perfiles y proyectos (39 rutas)

| Método | Ruta | Propósito | Auth | Notas |
|---|---|---|---|---|
| GET | `/api/sessions` | Lista sesiones (filtros, límite, pinned/archived) | Token | |
| GET | `/api/sessions/search` | Búsqueda de sesiones | Token | |
| GET | `/api/sessions/stats` | Estadísticas agregadas | Token | |
| GET | `/api/sessions/{id}` | Detalle de una sesión | Token | |
| PATCH | `/api/sessions/{id}` | Renombrar/etiquetar | Token | |
| DELETE | `/api/sessions/{id}` | Borra la sesión | Token | |
| GET | `/api/sessions/{id}/messages` | Mensajes | Token | |
| GET | `/api/sessions/{id}/messages/around` | Mensajes alrededor de un ancla | Token | |
| GET | `/api/sessions/{id}/timeline` | Línea temporal | Token | |
| GET | `/api/sessions/{id}/mutation-snapshot` / `/latest-descendant` | Snapshot de mutación / descendiente | Token | |
| GET | `/api/sessions/{id}/export` | Exporta la sesión | Token | |
| GET/DELETE | `/api/sessions/empty` (+`/count`) | Purga de sesiones vacías | Token | |
| POST | `/api/sessions/bulk-delete` / `/import` / `/owner-backfill` / `/prune` | Mantenimiento masivo | Token | |
| GET/POST | `/api/profiles` | Lista / crea perfil | Token | Multi-instancia |
| GET/POST | `/api/profiles/active` | Lee / cambia el perfil activo | Token | |
| PATCH/DELETE | `/api/profiles/{name}` | Edita / borra perfil | Token | |
| GET/PUT | `/api/profiles/{name}/soul` | SOUL.md del perfil | Token | |
| PUT | `/api/profiles/{name}/description` / `/model` | Descripción / modelo | Token | |
| POST | `/api/profiles/{name}/describe-auto` / `/export` / `/open-terminal` | Auto-descripción, export, terminal | Token | |
| GET | `/api/profiles/{name}/setup-command` / `/desktop-overlay` | Setup / overlay Desktop | Token | |
| POST | `/api/profiles/import` | Importa perfil | Token | |
| GET | `/api/profiles/sessions` / `/sessions/sidebar` / `/projects/tree` | Vistas agregadas | Token | |
| POST | `/api/profiles/sessions/pull-requests` | PRs por sesión | Token | |

### 2.3 Modelos, proveedores y configuración (51 rutas)

| Método | Ruta | Propósito | Auth | Notas |
|---|---|---|---|---|
| GET | `/api/model/info` | Modelo y proveedor actuales | Público | Solo metadatos |
| GET | `/api/model/options` | Catálogo de modelos/proveedores disponibles | Token | |
| GET | `/api/model/recommended-default` / `/auxiliary` | Default recomendado / modelos aux | Token | |
| GET/PUT | `/api/model/moa` | Presets Mixture-of-Agents | Token | |
| POST | `/api/model/set` | Fija modelo (sesión/global) | Token | |
| GET | `/api/config` / `/defaults` / `/schema` | Config efectiva / defaults / esquema | Token (defaults y schema públicos) | |
| PUT | `/api/config` | Actualiza configuración | Token | |
| GET/PUT | `/api/config/raw` | YAML crudo | Token | |
| GET | `/api/egress/status` | Estado de egress de red | Token | |
| GET/PUT/DELETE | `/api/env` | Lista / fija / borra variables de `.env` | Token | Enmascara valores |
| POST | `/api/env/reveal` | Revela una variable concreta | Token | Sensible |
| GET/POST | `/api/providers/custom-endpoints` | Lista / crea endpoint propio | Token | |
| POST | `/api/providers/custom-endpoints/{id}/activate` | Activa endpoint | Token | |
| DELETE | `/api/providers/custom-endpoints/{id}` | Borra endpoint | Token | |
| POST | `/api/providers/custom-endpoints/validate` / `/api/providers/validate` | Valida credenciales/URL | Token | |
| GET | `/api/providers/oauth` | Catálogo OAuth de proveedores | Token | |
| POST | `/api/providers/oauth/{id}/start` / `/submit` | Inicia / completa login | Token | |
| GET | `/api/providers/oauth/{id}/poll/{session_id}` | Sondea el flujo | Token | |
| GET | `/api/providers/oauth/portal/handoff` | Handoff al Portal | Token | |
| DELETE | `/api/providers/oauth/{id}` / `/api/providers/oauth/sessions/{sid}` | Borra credencial / sesión | Token | |
| GET | `/api/local-models/status` / `/hardware` / `/catalog` | Estado, hardware y catálogo local | Token | llama.cpp y similares |
| POST | `/api/local-models/runtime/install` / `/download` / `/download/pause` / `/download/resume` / `/download-browsed` / `/sideload` | Gestión de runtime y modelos | Token | Descargas largas |
| POST | `/api/local-models/quickstart` / `/server` / `/eject` / `/activate` | Arranque/parada/activación | Token | |
| GET | `/api/local-models/jobs` / `/jobs/{id}` / `/search` / `/search/files` | Jobs y búsqueda | Token | |
| DELETE | `/api/local-models/models/{model_id}` | Borra un modelo local | Token | |
| GET | `/api/delegation/routing` | Routing de delegación | Token | |
| PUT | `/api/delegation/backend` / `/backends/model_map` / `/backends/profile_routes` | Configura delegación | Token | |

### 2.4 Herramientas, skills, MCP y memoria (45 rutas)

| Método | Ruta | Propósito | Auth | Notas |
|---|---|---|---|---|
| GET | `/api/tools/toolsets` | Lista toolsets y estado | Token | |
| PUT | `/api/tools/toolsets/{name}` | Activa/desactiva toolset | Token | |
| GET | `/api/tools/toolsets/{name}/config` / `/models` | Config y modelos del toolset | Token | |
| PUT | `/api/tools/toolsets/{name}/model` / `/provider` / `/env` | Modelo, proveedor y env | Token | |
| POST | `/api/tools/toolsets/{name}/post-setup` | Post-instalación | Token | |
| GET | `/api/tools/terminal/backends`; PUT `/backend` | Backends de terminal | Token | local, docker, ssh… |
| GET | `/api/tools/computer-use/status`; POST `/permissions/grant` | Computer use | Token | |
| GET | `/api/skills` | Lista skills instaladas | Token | |
| PUT | `/api/skills/lock` / `/toggle` | Bloquea / activa | Token | |
| GET/PUT | `/api/skills/content` | Lee / edita SKILL.md | Token | |
| POST | `/api/skills` | Crea skill | Token | |
| POST | `/api/skills/hub/install` / `/uninstall` / `/update` | Hub de skills | Token | |
| GET | `/api/skills/hub/updates` / `/official` / `/sources` / `/search` / `/preview` / `/scan` | Descubrir y auditar | Token | |
| GET/POST/PUT | `/api/mcp/servers` | Lista / añade / edita servidores MCP | Token | |
| DELETE | `/api/mcp/servers/{name}` | Borra servidor | Token | |
| POST | `/api/mcp/servers/{name}/test` / `/auth` | Prueba / OAuth | Token | |
| PUT | `/api/mcp/servers/{name}/enabled` | Activa/desactiva | Token | |
| GET/DELETE | `/api/mcp/oauth/flows/{flow_id}` | Estado / cancela flujo | Token | |
| GET | `/api/mcp/oauth/callback/{server_name}` | Callback OAuth | Token (o cookie) | Valida el flujo por `state` |
| GET | `/api/mcp/catalog`; POST `/catalog/install` | Catálogo e instalación | Token | |
| GET | `/api/memory` | Vista de memoria del agente | Token | |
| PUT | `/api/memory/provider` | Cambia proveedor | Token | |
| POST | `/api/memory/reset` | Resetea memoria | Token | |
| GET/PUT/POST | `/api/memory/providers/{name}/config` / `/setup` | Configura proveedor de memoria | Token | |

### 2.5 Automatización: cron, pairing, webhooks y gateway (30 rutas)

| Método | Ruta | Propósito | Auth | Notas |
|---|---|---|---|---|
| GET | `/api/cron/jobs` / `/jobs/{id}` / `/jobs/{id}/runs` | Lista, detalle y ejecuciones | Token | |
| POST | `/api/cron/jobs` | Crea job | Token | |
| PUT | `/api/cron/jobs/{id}` | Edita job | Token | |
| POST | `/api/cron/jobs/{id}/pause` / `/resume` / `/trigger` / `/cancel` | Control | Token | |
| DELETE | `/api/cron/jobs/{id}` | Borra job | Token | |
| GET | `/api/cron/delivery-targets` / `/blueprints`; POST `/blueprints/instantiate` | Destinos, plantillas | Token | |
| POST | `/api/cron/fire` | Dispara un job (webhook Chronos) | JWT propio | Única excepción pública |
| GET/POST | `/api/pairing`; POST `/approve` / `/revoke` / `/clear-pending` | Emparejamiento de clientes | Token | |
| GET | `/api/webhooks` | Lista webhooks | Token | |
| POST | `/api/webhooks` / `/enable`; PUT/DELETE `/api/webhooks/{name}` (+`/enabled`) | Alta/edición/borrado | Token | |
| POST | `/api/gateway/start` / `/stop` | Arranca / para el gateway de mensajería | Token | Proceso separado |

### 2.6 Archivos, media y transferencia (25 rutas)

| Método | Ruta | Propósito | Auth | Notas |
|---|---|---|---|---|
| GET | `/api/media` / `/api/media/proxy` | Lista media / proxy remoto | Token | |
| GET | `/api/files` | Lista archivos | Token | |
| GET | `/api/files/read` | Lee archivo | Token | |
| POST | `/api/files/ticket` | Ticket ligado a ruta | Token | Solo superficie con browser_files |
| GET/HEAD | `/api/files/stream` | Streaming del archivo | Token/ticket | |
| GET | `/api/files/download` | Descarga | Token (también `?token=`) | Única ruta con token por query |
| POST | `/api/files/upload` / `/upload-stream` / `/mkdir` | Subida / directorio | Token | |
| DELETE | `/api/files` | Borra archivo | Token | |
| GET | `/api/fs/list` / `/read-text` / `/read-data-url` / `/git-root` / `/default-cwd` | Explorador FS del workspace | Token | |
| POST | `/api/fs/write-text` | Escribe texto | Token | |
| GET/HEAD | `/api/fs/download` | Descarga | Token | |
| GET | `/api/ops/backup/chunk` | Descarga backup por chunks | Token | |
| POST | `/api/ops/transfer/chunk` / `/restore` | Transferencia / restauración | Token | |

### 2.7 Git (21 rutas)

| Método | Ruta | Propósito | Auth | Notas |
|---|---|---|---|---|
| GET | `/api/git/status` / `/gh-auth` / `/worktrees` / `/branches` / `/base-branches` | Estado, auth GitHub, worktrees, ramas | Token | |
| GET | `/api/git/review/list` / `/diff` / `/commit-context` / `/rev-parse` / `/ship-info` | Revisión | Token | |
| GET | `/api/git/file-diff` | Diff de un archivo | Token | |
| POST | `/api/git/review/pr-list` / `/stage` / `/unstage` / `/revert` / `/commit` / `/push` / `/create-pr` | Acciones de revisión y PR | Token | Escribe en el repo del usuario |
| POST | `/api/git/worktree/add` / `/remove` / `/branch/switch` | Worktrees y ramas | Token | |

### 2.8 Ops, estado y diagnóstico (47 rutas)

| Método | Ruta | Propósito | Auth | Notas |
|---|---|---|---|---|
| GET | `/api/health` | Liveness mínima | Público | Handshake Desktop |
| GET | `/api/health/idle`; POST `/api/health/retirement` | Idle / retiro del backend | Token | |
| GET | `/api/status` | Versión, gateway, sesiones activas, auth | Público | Sin secretos |
| GET | `/api/host/identity` / `/api/ssh/ownership` | Identidad del host | Token | |
| GET | `/api/system/stats` | CPU/RAM/disco | Token | |
| GET | `/api/curator`; PUT `/paused`; POST `/run` | Curador de skills | Token | |
| GET | `/api/learning/graph`; GET/DELETE/PUT `/api/learning/node` | Grafo de aprendizaje | Token | |
| GET | `/api/portal` / `/api/cloud/agents` | Portal y agentes cloud | Token | |
| POST | `/api/ops/prompt-size` / `/dump` / `/config-migrate` / `/debug-share` | Diagnóstico | Token | |
| GET | `/api/logs` | Logs (filtrados) | Token | |
| GET/POST/DELETE | `/api/credentials/pool` (+`/{provider}/{index}`) | Pool de credenciales | Token | |
| POST | `/api/ops/doctor` / `/security-audit` / `/backup` / `/import` / `/import-upload` | Mantenimiento | Token | |
| GET | `/api/ops/backup/download` | Descarga backup | Token | |
| GET/POST/DELETE | `/api/ops/hooks` | Hooks de shell | Token | |
| GET | `/api/ops/checkpoints`; POST `/checkpoints/prune` | Checkpoints | Token | |
| GET/PUT | `/api/shared-metrics/consent` | Consentimiento de métricas | Token | |
| GET | `/api/analytics/usage` / `/api/analytics/models` | Analítica de uso | Token | |
| POST | `/api/gateway/restart` / `/migrate` / `/drain`; GET `/migrate/plan` | Control del gateway | Token | |
| GET | `/api/gateway/migrate/backends/plan` / `/status`; POST `/apply` / `/restore` | Migración de backend | Token | |
| POST | `/api/aida/update`; GET `/api/aida/update/check` / `/update/receipt`; GET `/api/actions/{name}/status` | Actualización y acciones async | Token | |

### 2.9 Gateway, conexiones y WebApp (28 rutas)

| Método | Ruta | Propósito | Auth | Notas |
|---|---|---|---|---|
| GET/POST | `/api/gateway-connections` | Lista / crea conexiones guardadas | Token | Solo superficie Webapp |
| DELETE | `/api/gateway-connections/{id}` | Borra conexión | Token | |
| POST | `/api/gateway-connections/launch-mode` / `/last-used` / `{id}/primary` / `{id}/test` | Preferencias y test | Token | |
| GET/POST/DELETE | `/api/gateway-connections/{id}/oauth` (+`/start`, `/complete`) | OAuth de la conexión | Token | |
| GET/POST/DELETE | `/api/gateway-connections/{id}/ssh` | Credencial SSH | Token | |
| GET | `/webapp/gateway-connections/oauth/callback` | Callback OAuth de una conexión | Público (valida `state`) | |
| GET | `/api/webapp-access/status`; POST `/start` / `/stop` / `/restart` | Control del Webapp | Token | |
| POST | `/api/webapp/window-ticket` / `/socket-ticket` | Tickets de ventana / socket | Token | Un solo uso |
| POST | `/webapp/window-session`; GET `/webapp/launch` / `/webapp/window` | Sesión y páginas del Desktop web | Launch link / cookie | |
| ANY+WS | `/api/relay/{connection_id}/{path}` | Proxy al gateway remoto (relay) | Token/ticket | Reenvía HTTP y WS |
| ANY | `/api/peer/{path}` | Proxy peer-to-peer entre gateways | Token | Permiso por ruta |

### 2.10 UI del dashboard, preferencias y plugins (27 rutas)

| Método | Ruta | Propósito | Auth | Notas |
|---|---|---|---|---|
| GET | `/api/dashboard/themes` | Temas disponibles | Público | |
| PUT | `/api/dashboard/theme`; GET/PUT `/font` | Tema y tipografía | Token | |
| GET | `/api/dashboard/plugins` | Manifiestos de plugins | Público | |
| GET | `/api/dashboard/plugins/rescan` / `/hub` / `/catalog`; GET/PUT `/auto-update` | Descubrimiento | Token | |
| POST | `/api/dashboard/agent-plugins/install` / `/update-all` / `/activate` | Instalación | Token | |
| POST | `/api/dashboard/agent-plugins/{name}/enable` / `/disable` / `/update`; DELETE `{name}` | Ciclo de vida | Token | |
| PUT | `/api/dashboard/plugin-providers` | Proveedores de plugins | Token | |
| POST | `/api/dashboard/plugins/{name}/visibility` | Oculta/muestra | Token | |
| GET | `/dashboard-plugins/@{profile}/{plugin}/{file}` / `/dashboard-plugins/{plugin}/{file}` | Assets de plugins | Token | Estáticos |
| GET/PATCH | `/api/ui-preferences` | Preferencias de UI | Token | Solo superficie Webapp |
| GET | `/api/desktop-plugins/root` / `/list` / `/read`; POST `/reconcile` | Plugins de escritorio | Token | Solo Webapp |

### 2.11 Auth del dashboard, SPA y estáticos (11 + frontend)

| Método | Ruta | Propósito | Auth | Notas |
|---|---|---|---|---|
| GET | `/login` | Página de login | Público | |
| GET | `/api/auth/providers` | Proveedores de auth disponibles | Público | |
| GET | `/auth/login` | Inicia login (redirige al IDP) | Público | |
| GET | `/auth/callback` | Callback OAuth | Público | |
| GET | `/auth/native/authorize` | Autorización nativa | Público | |
| POST | `/auth/password-login` | Login con usuario/password | Público | Proveedor basic |
| POST | `/auth/logout` | Cierra sesión | Cookie | |
| GET | `/api/auth/me` | Identidad de la sesión | Cookie/token | |
| POST | `/api/auth/ws-ticket` | Ticket de un solo uso para WS | Cookie | Clave para LUNES en modo gated |
| POST | `/auth/native/token` / `/refresh` | Tokens nativos | Público | Desktop |

Frontend: `GET /assets/*` (bundle hasheado, cache inmutable), `GET /assets/{filename}.css`, `GET /{full_path:path}` (catch-all que sirve la SPA; inyecta el token de sesión en el HTML salvo en superficies con `html_token=False`, donde entrega un bootstrap sin token), y `/assets/webapp-preview.html`, `/assets/webapp-guest.html`, `/assets/webapp-preview.js`.

---

## 3. Métodos JSON-RPC de `tui_gateway`

Protocolo: JSON-RPC 2.0 con frames delimitados por línea sobre WebSocket (`/api/ws`) o stdio. El catálogo contractual vive en `tui_gateway/contracts/*.py` (`method(...)` y `canonical_method(...)`); `register_method` rechaza nombres no declarados. La tabla agrupa por familia; los nombres van completos.

| Familia | Métodos | Propósito |
|---|---|---|
| Liveness | `ping`, `gateway.capabilities`, `client.capabilities`, `client.activity` | Handshake, capacidades y presencia del cliente. |
| Sesiones (ciclo) | `session.create`, `session.list`, `session.resume`, `session.most_recent`, `session.active_list`, `session.activate`, `session.delete`, `session.close`, `session.archive`, `session.set_hidden`, `session.title` | Crear, listar, reanudar, activar y administrar sesiones. |
| Sesiones (ramas/historial) | `session.branch`, `session.branch_whole`, `session.branch_stored`, `session.save`, `session.undo`, `session.history`, `session.status`, `session.usage`, `session.context_breakdown`, `session.compress`, `session.events.since`, `session.events.stats` | Ramificación, historial, estado, consumo, compresión y replay de eventos. |
| Sesiones (control) | `session.interrupt`, `session.steer`, `session.redirect`, `session.control`, `session.control.read`, `session.workspace.move`, `session.cwd.set`, `terminal.resize` | Interrumpir, corregir, control nativo y cwd/terminal. |
| Sesiones (canónico) | `session.info`, `session.stats`, `session.mutate`, `session.prune`, `session.export`, `session.transcript`, `session.detach`, `session.automation`, `session.account_usage` | Proyecciones y mutaciones del transporte `aida-gateway-v1`. |
| Prompt | `prompt.submit`, `prompt.receipt`, `prompt.cancel`, `prompt.resolve_unknown`, `prompt.steer_queued`, `prompt.replace_queued`, `prompt.background`, `prompt.btw` | Enviar turno, acuse, cancelar, corregir cola y preguntas laterales. |
| Adjuntos/entrada | `clipboard.paste`, `image.attach`, `image.attach_bytes`, `pdf.attach`, `file.attach`, `image.detach`, `input.detect_drop`, `preview.restart`, `paste.collapse` | Adjuntar imágenes/PDF/archivos y detectar drops. |
| Aprobaciones | `approval.pending`, `approval.received`, `approval.respond`, `request.answer`, `clarify.lock`, `clarify.respond` | Comandos peligrosos, preguntas al usuario y bloqueo de clarify. |
| Modelos/config | `model.options`, `model.save_key`, `model.disconnect`, `config.get`, `config.set`, `config.show` | Catálogo de modelos, claves y configuración. |
| Herramientas/ejecución | `tools.list`, `tools.show`, `tools.configure`, `toolsets.list`, `shell.exec`, `cli.exec`, `command.dispatch`, `command.resolve`, `command.observe`, `commands.catalog`, `slash.exec`, `browser.manage`, `process.list`, `process.kill`, `process.stop`, `agents.list`, `system.battery`, `reload.env`, `reload.mcp` | Toolsets, shell, slash commands, navegador y procesos. |
| Skills/aprendizaje | `skills.manage`, `skills.reload`, `learning.frames`, `learning.detail`, `learning.edit`, `learning.delete` | Gestión de skills y grafo de aprendizaje. |
| MCP/plugins | `mcp.catalog`, `mcp.servers.list`, `mcp.servers.status`, `mcp.servers.add`, `mcp.servers.set_api_key`, `mcp.servers.test`, `mcp.servers.remove`, `mcp.servers.oauth.start`, `mcp.servers.oauth.poll`, `mcp.servers.oauth.cancel`, `mcp.servers.oauth.callback`, `plugins.list`, `plugins.manage`, `plugins.catalog.lookup` | Servidores MCP, OAuth y plugins. |
| Vault | `vault.list`, `vault.sources`, `vault.source.set`, `vault.unlock`, `vault.lock`, `vault.add`, `vault.remove`, `vault.preview.fill` | Bóveda de credenciales y relleno de formularios. |
| Proyectos | `projects.list`, `projects.get`, `projects.create`, `projects.update`, `projects.archive`, `projects.delete`, `projects.add_folder`, `projects.remove_folder`, `projects.set_primary`, `projects.set_active`, `projects.for_cwd`, `projects.discover_repos`, `projects.record_repos`, `projects.tree`, `projects.project_sessions` | Proyectos multi-carpeta y su árbol. |
| Subagentes | `subagent.list`, `subagent.roster`, `subagent.steer`, `subagent.interrupt`, `subagent.tail`, `spawn_tree.save`, `spawn_tree.list`, `spawn_tree.load`, `delegation.status`, `delegation.pause` | Roster, control y snapshots de subagentes. |
| Grupos/salas | `groups.capabilities`, `groups.list`, `groups.create`, `groups.state`, `groups.send`, `groups.rename`, `groups.context`, `groups.log`, `groups.disband`, `groups.stop`, `groups.continue`, `groups.approve`, `groups.retry`, `groups.replicate`, `groups.replica_state`, `groups.promote`, `groups.demote`, `groups.peer.invite`, `groups.peer.register`, `groups.peer.revoke`, `groups.attachment.upload`, `groups.attachment.download`, `groups.discard` | Salas multi-agente y peers. |
| Bot relay | `bot_relay.roster.sync`, `bot_relay.outbox.drain`, `bot_relay.deliver`, `bot_relay.reply`, `bot_delivery.list` | Puente con los bots de mensajería. |
| Cron/automatización | `cron.manage`, `cron.submit`, `cron.recover`, `cron.status`, `cron.cancel`, `kanban.run`, `a2a.forward`, `worker.register`, `worker.adopt`, `worker.persist` | Cron, kanban, agent-to-agent y workers de ejecución. |
| Display/pets | `display.status`, `display.thumbnail`, `display.start`, `display.stop`, `display.observe`, `display.switchSandboxImage`, `display.install`, `display.lease.acquire`, `display.lease.release`, `pet.info`, `pet.info.meta`, `pet.cells`, `pet.gallery`, `pet.select`, `pet.remove`, `pet.export`, `pet.rename`, `pet.thumb`, `pet.disable`, `pet.scale`, `pet.cancel`, `pet.generate.status`, `pet.generate`, `pet.hatch` | Display remoto y mascotas. |
| Voz/wake | `voice.toggle`, `voice.record`, `voice.tts`, `wake.start`, `wake.stop`, `wake.pause`, `wake.resume`, `wake.status`, `wake.feed` | Voz y palabra de activación. |
| Billing | `billing.state`, `billing.step_up`, `subscription.state`, `subscription.preview`, `subscription.change`, `subscription.resume`, `subscription.upgrade`, `billing.charge`, `billing.charge_status`, `billing.auto_reload`, `billing.keep_going_on_credits`, `usage.bars` | Saldo, plan y límites. |
| Perfiles/onboarding | `profiles.list`, `profiles.create`, `profiles.describe`, `profiles.configure`, `profiles.set_asset`, `profiles.get_asset`, `onboarding.state`, `onboarding.set_run`, `onboarding.start`, `onboarding.skip` | Perfiles y alta inicial. |
| Conectores | `connectors.list`, `connectors.connect`, `connectors.tools`, `connectors.catalog`, `connectors.accounts`, `connectors.accounts.rename`, `connectors.accounts.remove`, `connectors.policy.get`, `connectors.policy.set`, `connectors.operation.status`, `connectors.operation.wake`, `connection.respond` | Conectores de apps y operaciones vivas. |
| Handoff/otros | `handoff.request`, `handoff.state`, `handoff.fail`, `message.react`, `llm.oneshot`, `insights.get`, `project.facts`, `verification.status`, `machine.facts`, `i18n.languages`, `i18n.catalog`, `image.generate`, `image.render`, `diagnostics.share_portal`, `rollback.list`, `rollback.restore`, `rollback.diff`, `rollback.session_diff`, `runtime.describe` | Handoff a mensajería, LLM one-shot, i18n, imágenes, rollback y descripción del runtime. |
| Métricas/free tier | `shared_metrics.status`, `shared_metrics.set`, `shared_metrics.slash_command`, `shared_metrics.startup_latency`, `shared_metrics.update_run`, `shared_metrics.desktop_feature_use`, `shared_metrics.desktop_friction`, `shared_metrics.desktop_onboarding`, `shared_metrics.desktop_dislike`, `shared_metrics.desktop_daily`, `shared_metrics.desktop_long_frames`, `free_tier.status`, `free_tier.provision`, `free_tier.ack_notice`, `free_tier.claim_nudge`, `free_tier.challenge_result` | Telemetría opt-in y nivel gratuito. |
| Espacio de plugins | `plugin.{plugin_id}.{name}` (namespace `plugin.`) | Métodos que cada plugin registra en runtime (`runtime.describe` anuncia la capability). |

Notas del protocolo:

- **Peticiones servidor→cliente** (15 contratos): `approval`, `clarify`, `secret`, `sudo`, `vault.code`, `vault.save_login`, `vault.unlock_prompt`, `preview.act`, `preview.read`, `terminal.read`, `window.read`, `theme.apply`, `theme.pick`, `tour`, `setup_beat`.
- **Eventos** (notificaciones `event`): ~70 tipos en `contracts/events.py`, p. ej. `gateway.ready`, `message.start|delta|interim|complete`, `thinking.delta`, `reasoning.delta`, `tool.start|generating|progress|complete`, `session.info`, `session.usage`, `sessions.changed`, `approval.cancelled`, `notification.show`, `skin.changed`, `voice.status`.
- Todo método tiene modelo Pydantic de `params`/`result`; las claves desconocidas se rechazan (`4000` + ruta de la clave).
- El transporte nativo canónico es `aida-gateway-v1`; los métodos `canonical_method(...)` se validan además contra `CANONICAL_METHODS` en `gateway/session_controls.py`.

---

## 4. Superficie ACP y comandos CLI clave

### 4.1 ACP (`aida acp`, `src/acp_adapter/`)

`aida acp` arranca AIDA como agente ACP por stdio (JSON-RPC de la Agent Client Protocol) para editores.
Flags: `--version`, `--check` (verifica dependencias), `--setup` (login de proveedor/modelo), `--setup-browser` (+`--yes`), y `--accept-hooks`.
Implementación en `acp_adapter/server.py` (`AIDAACPAgent`); variante gateway en `gateway_server.py`.

| Método ACP | Propósito |
|---|---|
| `initialize` | Handshake: capacidades del cliente y métodos de auth anunciados. |
| `authenticate` | Acepta el `method_id` anunciado (terminal setup o proveedor detectado). |
| `session/new` | Crea sesión para un `cwd` (y servidores MCP del cliente). |
| `session/load` | Carga una sesión existente y reproduce su historial al cliente. |
| `session/resume` | Reanuda sin replay completo. |
| `session/list` | Lista sesiones. |
| `session/fork` | Bifurca una sesión. |
| `session/prompt` | Envía el turno del usuario y streamea actualizaciones. |
| `session/cancel` | Interrumpe el turno en curso. |
| `session/set_model` | Cambia el modelo de la sesión. |
| `session/set_mode` | Cambia el modo de la sesión. |
| `session/set_config_option` | Ajusta una opción de configuración de la sesión. |

### 4.2 Comandos CLI clave

`aida` (REPL/TUI) y subcomandos (verificados en `subcommands/`): `dashboard`, `serve`, `web`, `webapp`, `gateway` (`run|status|start|stop|restart|attach|tickets|install|migrate`), `acp`, `sessions`, `profile`, `skills`, `mcp`, `memory`, `cron`, `tools`, `model`, `config`, `auth`, `login`, `logout`, `update`, `doctor`, `logs`, `insights`, `backup`, `checkpoints`, `vault`, `secrets`, `hooks`, `plugins`, `pets`, `journey`, `worktree`, `debug`, `dump`, `pairing`, `webhook`, `whatsapp`, `slack`, `egress`, `fallback`, `moa`, `curator`, `monitoring`, `peer`, `relay`, `desktop`, `gui`, `console`, `clipboard`, `computer-use`, `browser`, `codex-runtime`, `migrate`, `import`, `export`, `usage`, `verify`, `security`, `approvals`, `pause`, `resume`, `uninstall`.

Slash commands dentro de sesión: `COMMAND_REGISTRY` en `aida_cli/commands.py` (90 `CommandDef`). Los más útiles para LUNES: `/new`, `/resume`, `/history`, `/save`, `/retry`, `/undo`, `/rewind`, `/branch`, `/title`, `/compress`, `/rollback`, `/backup`, `/stop`, `/queue`, `/steer`, `/goal`, `/review`, `/plan`, `/status`, `/context`, `/model`, `/config`, `/tools`, `/toolsets`, `/skills`, `/memory`, `/cron`, `/kanban`, `/blueprint`, `/curator`, `/plugins`, `/reload`, `/usage`, `/insights`, `/help`, `/quit`.

---

## 5. Modelo de conexión y autenticación

**Endpoints por defecto**

| Servicio | URL | Cómo se arranca |
|---|---|---|
| Dashboard/serve (REST + WS + SPA) | `http://127.0.0.1:9119` (`--port 0` = efímero, `--host` configurable) | `aida dashboard` o `aida serve` |
| Webapp del gateway (opcional) | `http://127.0.0.1:9120` (`webapp.host`, `webapp.port`) | `webapp.enabled: true` en config |
| Webapp de bots | `http://127.0.0.1:8765` (`aida web --port`) | `aida web` |
| Gateway nativo | `api_origin` loopback efímero publicado en el control socket | `aida gateway run` / auto-start |
| TUI gateway | stdio (socketpair del proceso TUI) o `/api/ws` | `aida --tui` |
| ACP | stdio JSON-RPC | `aida acp` |
| Control socket | `aida-gw-<hash>/control.sock` (pipe con nombre en Windows) | Lo crea el gateway |

**Credenciales (nombres, no valores)**

- Token del dashboard: variable de entorno `AIDA_DASHBOARD_SESSION_TOKEN` (literal o `file:<ruta>`), generada con `secrets.token_urlsafe(32)` si no existe; muere con el proceso. Se inyecta en el HTML de la SPA.
- Cabeceras aceptadas: `X-AIDA-Session-Token: <token>` o `Authorization: Bearer <token>`.
- WebSocket: `?token=<token>` en loopback; en modo expuesto `?ticket=` (un solo uso, TTL 30 s), `?internal=` o access token de sesión. También subprotocolo `aida-gateway-ticket.<ticket>`.
- Ticket nativo del gateway: subprotocolos `aida-gateway-v1` + `aida-gateway-ticket.<ticket>` sobre `<api_origin>/api/ws`.
- OAuth/password del dashboard: `dashboard.oauth.client_id`, `dashboard.basic_auth.*`; cookie de sesión firmada. `/api/auth/ws-ticket` acuña tickets WS para el navegador.
- `AIDA_DASHBOARD_PUBLIC_URL` declara la URL pública y activa el gate cuando no es loopback.
- Tickets de archivos/terminal: `POST /api/files/ticket`, `POST /api/webapp/socket-ticket`, `POST /api/webapp/window-ticket` (un solo uso, ligados a ruta/socket).

**Cómo obtener URL y token sin exponer secretos**

1. URL del gateway nativo: `aida gateway attach --json` (campos `url`, `protocol`, `protocols`, `ticket`); o `aida gateway tickets --serve` por stdin si se llega por SSH.
2. URL del dashboard: el usuario la conoce por cómo lanzó `aida dashboard`/`serve`; el puerto real se publica en `AIDA_DESKTOP_READY_FILE` cuando lo usa el Desktop.
3. Token: lo pone el operador en `AIDA_DASHBOARD_SESSION_TOKEN` (o `file:<ruta>`), o se lee del HTML de la SPA ya abierta; nunca debe registrarse en logs.
4. Deshabilitar en LUNES el volcado de cabeceras y tickets; los documentos de AIDA ya tratan tickets como credenciales.

---

## 6. Top 25 operaciones prioritarias para LUNES

| # | Necesidad | Endpoint / método exacto | Por qué |
|---|---|---|---|
| 1 | Estado del sistema | `GET /api/status` | Versión, gateway, sesiones activas, auth; público. |
| 2 | Liveness | `GET /api/health` | Handshake barato. |
| 3 | Conectar al backend | `WS /api/ws` (+`?token=` o ticket) | Único canal vivo para chat/sesiones. |
| 4 | Crear sesión | RPC `session.create` | Devuelve `session_id` para el resto. |
| 5 | Enviar mensaje | RPC `prompt.submit` | Turno del agente; eventos `message.*`, `tool.*`. |
| 6 | Listar sesiones (vivo) | RPC `session.list` | Con filtros y resumen. |
| 7 | Reanudar con historial | RPC `session.resume` | Reconexión tras caída. |
| 8 | Leer historial | RPC `session.history` | Mensajes de la sesión. |
| 9 | Interrumpir | RPC `session.interrupt` | Corta un turno colgado. |
| 10 | Renombrar | RPC `session.title` | Organización. |
| 11 | Borrar | RPC `session.delete` | Limpieza. |
| 12 | Comprimir contexto | RPC `session.compress` | Control de coste. |
| 13 | Consumo | RPC `session.usage` + `GET /api/analytics/usage` | Tokens/coste. |
| 14 | Explorar sesiones (REST) | `GET /api/sessions` + `GET /api/sessions/{id}/messages` | Acceso sin WS. |
| 15 | Buscar | `GET /api/sessions/search` | Recuperar conversaciones. |
| 16 | Memoria | `GET /api/memory`, `PUT /api/memory/provider`, `POST /api/memory/reset` | Estado y control. |
| 17 | Proveedor de memoria | `GET/PUT /api/memory/providers/{name}/config` | Configuración fina. |
| 18 | Skills | `GET /api/skills`, `PUT /api/skills/toggle`, `POST /api/skills/hub/install` | Inventario y alta. |
| 19 | Skills en caliente | RPC `skills.manage`, `skills.reload` | Sin reiniciar. |
| 20 | Kanban | RPC `kanban.run` (o slash `/kanban`) | Tablero multi-perfil. |
| 21 | Modelos | `GET /api/model/options`, `POST /api/model/set`, RPC `model.options` | Elegir/cambiar. |
| 22 | Herramientas | `GET /api/tools/toolsets`, RPC `tools.list`/`tools.configure` | Qué puede hacer el agente. |
| 23 | MCP | `GET/POST /api/mcp/servers`, RPC `mcp.servers.*` | Conectar apps externas. |
| 24 | Cron | `GET/POST /api/cron/jobs`, RPC `cron.manage` | Automatizaciones. |
| 25 | Estado en vivo | `WS /api/events` + RPC `session.events.since` | Push/replay de eventos. |

Alternativas de respaldo: `aida gateway attach --json` para URL+ticket nativos; `aida acp` si LUNES prefiere el protocolo ACP en lugar de WS.

---

## 7. Estado en esta máquina

- `aida` está instalado y en PATH (`~\bin\aida.cmd`).
- No hay proceso `aida`/`uvicorn` corriendo y los puertos 9119, 9120 y 8765 están libres: **no hay servicio HTTP vivo ahora mismo**.
- `~\.aida` contiene solo `logs/`, `pets/`, `tools/`, `tui-pending-inputs/`, `.aida_history` y `tui-theme-boot.json` (sin `config.yaml` ni `.env` visibles): instalación mínima.
- Probable en vivo sin arrancar el servicio: CLI (`aida --version`, `aida --help`, `aida doctor`), ACP por stdio (`aida acp --version`/`--check`) y TUI (`aida --tui`). Cualquier llamada HTTP/REST/WS requiere que el usuario arranque `aida dashboard` (9119) o `aida serve`, y el gateway JSON-RPC nativo requiere `aida gateway run` o `aida gateway attach --start`.
- El árbol `aida-build` es legible pero no ejecutable in-place sin activar el entorno PM (`activate` / `activate.ps1`); no se tocó nada.
