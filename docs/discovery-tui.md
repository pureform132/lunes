# TUI de OpenCode 2.6.7 (`packages/tui/src`) — discovery para L.U.N.E.S.

> Fuente (solo lectura): `~\lunes-reference\opencode\packages\tui\src` (`@opencode/tui` 2.6.7). Complementa `docs/discovery-backend.md` (backend). Rutas relativas a `packages/tui/src` salvo indicación; evidencia = `archivo:símbolo` o `archivo:línea`.

## 1. Arquitectura de la TUI

- **Framework/renderer**: SolidJS (`solid-js`, `@solid-primitives/event-bus`) sobre **OpenTUI** (`@opentui/core`, `@opentui/solid`, `@opentui/keymap`) (`package.json:51-73`). Primitivas JSX: `<box>`, `<text>`, `<scrollbox>`, `<textarea>`, `<input>`, `<markdown>`, `<code>`, `<line_number>`, `<image>`, `<spinner>`, `<Portal>` y `<title_shimmer>` (custom). El render nativo/ANSI lo hace OpenTUI; la TUI describe árboles de componentes.
- **Entrada** (`index.tsx:1` re-exporta `run, type TuiInput`; `app.tsx:220` `run = Effect.fn("Tui.run")(...)`): construye el cliente `OpenCode.make({ baseUrl, headers, fetch: noTimeoutFetch })` (`@opencode/client`), resuelve la Location (`api.file.list` → fallback `api.location.get`), crea el renderer con `createCliRenderer(options)` (`externalOutputMode:"passthrough"`, `targetFps:60`, `gatherStats:false`, `exitOnCtrlC:false`, `useKittyKeyboard:{}`, `autoFocus:false`, `openConsoleOnError:false`, `useMouse: config.mouse`, `consoleOptions.keyBindings:[{name:"y",ctrl:true,action:"copy-selection"}]`) y monta `<App/>` con `render()` de `@opentui/solid`.
- **Árbol de providers** (`app.tsx:331-476`): Log → Exit → Epilogue → TuiApp → ErrorBoundary (`ErrorComponent`) → TuiPaths → Storage → TuiLifecycle → TuiTerminalEnvironment → TuiStartup → Clipboard → Args → Config → Keymap → Toast → Route → Client → Permission → Data → Location → SessionTabs → SessionTerminals → Theme (+`ThemeErrorToast`, `ClientMcp`) → Local → PromptStash → Dialog → Frecency → PromptHistory → PromptRef → EditorContext → Attention → UpdateNotification → Panel → Media → Plugin → App.
- **Estado**: contextos Solid en `context/*` (fábrica `createSimpleContext` en `context/helper.tsx`). Persistencia local con `context/storage.tsx` `createStorage` → JSON por clave en `<state>/<channel>/tui/<key>.json` (`Flock.withLock` + escritura atómica; `perServer`; `memory()` efímero). Config del usuario en `config/index.tsx` (`ConfigProvider`, `Config.resolve`, watch del archivo, defaults). Otros contextos: `args.tsx`, `attention.tsx`, `clipboard.tsx`, `editor.ts`, `epilogue.tsx`, `exit.tsx`, `interactivity.tsx`, `location.tsx`, `log.tsx`, `media.tsx`, `panel.tsx`, `permission.tsx`, `program-status.ts`, `prompt.tsx`, `runtime.tsx`, `session-tabs-model.ts`, `session-terminals.tsx`, `thinking.ts`, `update-notification.tsx`.
- **Conexión servidor** (`context/client.tsx`): `createClientConnection(api,{onEvent,reconnect})` + `createPersistentPtyClient` de `@opencode/client/solid`. El stream es `api.event.subscribe()` (SSE): el primer evento debe ser `server.connected`; los eventos se acumulan y publican en `batch` cada `flushInterval` (10 ms). Estados `connecting | connected | reconnecting`; `connectTimeout=2_000`, `defaultIdleTimeout=45_000`, `defaultReconnectDelay=1_000` (`packages/client/src/solid/connection.ts:33-36`).
- **Datos** (`context/data.tsx`): `createData({ api: withMediaRefs(client.api), event, connection, directory, omitToolFileData })` de `packages/client/src/solid/data.ts`: stores reactivos `session` (`info`, `message`, `pending`, `permission`, `form`, `active`), `location` (agent, model, provider, config, command, mcp, vcs, usage…), `project`. `data.session.status(id)` devuelve `"running" | "idle"` (`store.session.active`).
- **UI kit** (`ui/`): `dialog.tsx` (stack de diálogos), `dialog-select.tsx` (lista con búsqueda fuzzy), `dialog-prompt.tsx`, `dialog-confirm.tsx`, `dialog-alert.tsx`, `toast.tsx`, `spinner.ts`, `border.ts`, `layout.ts`, `file-path.tsx`.
- **Plugins** (`plugin/context.tsx`, `plugin/builtins.ts`, `plugin/render.tsx`): el chrome inferior (footers, sidebar) son plugins built-in sobre slots (`Slot path=`; buckets before/prepend/children/append/after/replace). Builtins: `HomeFooter`, `PromptFooter`, `PromptBtw`, `SidebarContext`, `SidebarLimit`, `SidebarMcp`, `SidebarTodo`, `SidebarFooter`, `Notifications`, `Plugins`, `Stats`, `Merman`, `Latex`, `DiffViewer` (+`Storybook` solo con `OPENCODE_STORY`).
- **Dos frontends en el paquete**: la TUI principal (Solid/OpenTUI, `app.tsx` + `routes/` + `component/`) y `src/mini/*` (`opencode mini`, exportada como `@opencode/tui/mini`, con scrollback propio y `footerStatuslinePolicy` en `mini/footer.width.ts`). Para L.U.N.E.S. (ANSI puro) la referencia estructural es la principal; `mini` aporta el modelo de statusline y el tema mapeado a 256 colores (`mini/theme.ts`).
- **Estado local / preferencias** (`context/local.tsx`): agente y modelo activos, drafts por sesión+agente, preferencias (`model.json`), slots fijados (`session.json`) y `permission.mode` (`prompt` | `autoaccept`, por `args.auto` o `session.permissions`).

## 2. Pantallas y rutas (`routes/`)

- **Rutas** (`context/route.tsx:7-27`): `Route = HomeRoute | SessionRoute | PluginRoute` → `{type:"home", prompt?, location?}`, `{type:"session", sessionID, prompt?}`, `{type:"plugin", id, name, data?}`. `RouteProvider` inicia en `{type:"home"}`; `navigate(route)` hace `setStore(reconcile(route))`. Ruta inicial forzable con `OPENCODE_STORY` / `OPENCODE_ROUTE` (`app.tsx:379-394`).

### Home (`routes/home.tsx:24` `Home`)
- Columna centrada; spacer flexible; `height 3`; `<Logo/>`; `height 1`; `UpdateNotification`; caja `width:"100%" maxWidth:75 paddingTop:1` con `<Prompt placeholders>`; spacer; `Slot "home.footer"`; opcional `FormPrompt` superpuesto abajo (`position:absolute; bottom:1; zIndex:2000`). Al enviar un prompt sin sesión se crea la sesión optimistamente y se navega a `{type:"session", sessionID}` (ver §7.1).
- **Logo** (`component/logo.tsx:8` + `logo.ts`): 4 líneas (ver §5). **No hay lista de sesiones recientes ni tips aparte**: los tips son solo el placeholder aleatorio del prompt (`routes/home.tsx:19-22` → `component/prompt/index.tsx:1805-1817`): normal `Ask anything… "<tip>"` con `["Fix a TODO in the codebase", "What is the tech stack of this project?", "Fix broken tests"]`; shell `Run a command… "<tip>"` con `["ls -la", "git status", "pwd"]`. Se recorta al ancho y se re-aleatoriza al cambiar de sesión.
- **UpdateNotification** (`routes/home.tsx:128`): `/update to install v<version>`, `/exit restart to use v<version>` o `remote server update available`, en `text.muted` (comando en `text.action.primary.selected`).
- **home.footer** (`feature-plugins/home/footer.tsx:7` `homeFooterVisibility`, `:77` `View`): visible si `height>=14 && width>=44`; padding lateral 2; `⊙ N MCP` (o `⊙ N MCP failed`) y `/mcps` si ancho>=64; `⊙ N plugin(s) failed` y `/plugins` si ancho>=80; `Slot "home.footer.status"`; spacer; versión en `text.muted` si ancho>=64.

### Sesión (`component/session-frame.tsx:31` `SessionFrame` + `routes/session/index.tsx:174` `Session`)
- **Layout**: fila con panel izquierdo (transcript + zona inferior) y panel derecho (sidebar / terminal / panel de plugin) + `PaneResizeHandle`. Tabs verticales a la izquierda si `tabs.layout === "vertical"` y `width >= 42 + 64 = 106` (`ui/layout.ts:11-13`, `app.tsx:657-666`).
- **Sidebar derecha** (`routes/session/sidebar.tsx:13` `Sidebar`): ancho `SESSION_SIDEBAR_WIDTH = 42` (`ui/layout.ts:1`); visible si la sesión no tiene `parentID` y (`sidebarOpen` o `config.session.sidebar !== "hide"` y `width - verticalTabsWidth > 120`) (`session-frame.tsx:109-114`); toggle `session.sidebar.toggle` (`<leader>b`) persiste `session.sidebar: "auto"|"hide"`. Fondo `theme.background.raised.base`, padding 1 vertical / 2 horizontal. Título `<title_shimmer>` con `withTimestampedFallback(session)` (BOLD; DIM si `title.pending` y animaciones off), `scrollbox` con `Slot "sidebar.content"` (gap 1) y pie `Slot "sidebar.footer"`. Si no es ancha (`<=120`) se dibuja como overlay con backdrop `RGBA(0,0,0,70)` (`session-frame.tsx:404-416`).
- **Header**: no hay barra de título sobre el transcript; el título está en la sidebar, las tabs y el título de terminal (`app.tsx:682-706`: `"OpenCode"` en home, `"OC | <title>"` recortado a 40 = 37+`…` en sesión, `"OC | <name>"` en ruta plugin).
- **Transcript** (`routes/session/index.tsx:1865-1915`): `<scrollbox stickyScroll={!navigationMessage() && !navigationSlack()} stickyStart="bottom" contentOptions={{layoutMode:"list"}}>`; padding lateral 2 (1 si ancho<44), `paddingBottom 1`; scrollbar oculta por defecto (`session.scrollbar=false`), carril `theme.decrease(theme.background.raised.base)` y thumb `theme.border.base`. Monta `visibleRows()` "tail-first" (`TRANSCRIPT_TAIL_ROWS=40`, `TRANSCRIPT_BACKFILL_CHUNK=60`, `mount-budget.ts`), `BackgroundToolHint` (a los 3000 ms: `Press <ctrl+b> to move running work to the background`), `RevertMessage` (`N messages reverted`, archivos con `+add -del`, `<redo> or /redo to restore`) y `navigationSlack`.
- **Fila entre transcript y composer** (`index.tsx:1917-1936`): derecha, `Loading session history…` (`text.feedback.info.base`) o `Jump to latest ↓` (hover `text.action.secondary.hovered`).
- **Zona inferior** (`index.tsx:1937-2017`): `QueuedPromptDock` (`N queued · <primer texto>`, si `!composer.open && !disabled && queuedPrompts>0`), `Slot "session.composer.top"`, `<Composer/>` (tabs Subagents/Shell/Jobs/Terminals) y un `Switch`: `Composer` si `composerVisible()`; `PermissionPrompt` si hay permisos; `FormPrompt` si hay forms; `SessionLocationMissing` si falta la location; si no `disabled`: `FindBar` (si find abierto) o `Prompt` (sin placeholders en sesión; `onSubmit` hace `toBottom()` salvo `session.submit_scroll === "keep"`).
- **Filas y grupos** (`routes/session/grouping/session.ts`, `rows.ts`, `group-view.tsx`, `activity-summary.ts`): `SessionRow` = `message | part | assistant-footer | turn-usage | compaction-queued | group`. `GroupKind = "activity" | "reasoning" | "exploration" | "instructions"`; `defaultVerbosity = "low"`; `explorationTools = read, glob, grep, webfetch, websearch`; en `low` todo tool/reasoning se envuelve en `activity` y se resume en una línea (`activitySummary`: `"3 commands, 1 edit, 2 thoughts, 4 reads"`; en curso `busyLabel`: `"Thinking…"`, `"Preparing <tool>…"`, `"Running <noun>…"` con `shell→command`, `execute→code`). Grupo `exploration`: `Explored: 2 reads, 1 search` / `Exploring: …`; `reasoning`: `Thought: <title> · N steps · <duration>` o `Thinking…`.
- **Mensajes y partes** (`routes/session/index.tsx:2309` `SessionMessageView`, `:2354` `SessionPartView`, `:2397` `AssistantFooter`; `message-parts.tsx`):
  - **Usuario** (`:2800` `UserMessage`): borde izquierdo `┃` del color del agente (`local.agent.color`), bg `background.raised.base` (hover `theme.decrease(...)`), texto, chips ` skill <name> `, ` file <name> ` / ` dir <name> ` (fondo `hue.accent[300 en light / 200 en dark]`, texto `background.raised.base`, bold), previews de imagen. Click → `DialogMessage` ("Message Actions": Jump to / Revert / Copy / Fork) o "Pending steer" (Move to queue / Delete) si `delivery === "steer"`.
  - **Texto assistant** (`TextPart:207`): `paddingLeft 3`, `<markdown streaming={time.completed === undefined} tableOptions={{style:"grid", cellPaddingX:1, borderColor: border.base}}>` en `markdown.text` sobre `background.base`.
  - **Razonamiento** (`ReasoningPart:51`): `paddingLeft 3`; en modo `hide` (default `session.thinking:"hide"`) una línea `+ Thought[: <title>] · <duration>` o `Spinner "Thinking[: <title>]"`; click despliega el markdown en `text.muted`; en `show` va abierto.
  - **Herramientas** (`ToolPart:3012`): despacho por `toolDisplay(name)` (`message-parts.tsx:29-49`: `shell, glob, read, grep, webfetch, websearch, write, edit, subagent, execute, patch, todowrite, question, skill`; resto `generic`).
  - **AssistantFooter** (`:2397`): `Agent · Model · <duration> · <x.x> tok/s · interrupted` (`paddingLeft 3`; modelo oculto con ancho<28; duración oculta entre 28 y 35; tok/s si `session.tps !== false`). Antes: `Error: <msg>` o `FreeLimitNotice`/`UsageLimitNotice`, y `AssistantRetry` (`⚠ Retrying in Ns · attempt N · <error>`).
  - **Compaction** (`:2566` `CompactionMessage`): línea `─ Compaction ─` (o `Provider compaction`), `spinner`/`✗`, `· cancelled`, `· N in · M out`, `· N match(es)`; cuerpo markdown plegable (`CompactionQueued` = `◇ Compaction queued`).
  - **Shell** (`ShellMessage:2781` → `ShellDisplay:3460`): `BlockTool` con borde izquierdo, comando `$ <cmd>` (prefijo `cd <workdir> && `), spinner + salida en streaming (polling `shell.output` cada 1 s, límite 1 MiB), badge `Background`, salida plegada a `maxLines=10`.
  - **Otros**: `SessionSwitchMessageV2` (`Switched agent from X to Y`, `switchLabel(model…)`, `↳ Moved to <dir>`), `SessionNoticeMessageV2` (`↳ <Actor> finished · <desc>` / `! <Actor> failed`…), `SessionSkillMessage` (`Skill <name>`), `RevertMessage`, `ExecutionError` (`Error: <msg>`).
  - **Tools con presentación propia** (`routes/session/index.tsx:3434-4148`): `Shell`, `Write` (`# Wrote <path>` + código + diagnósticos), `Glob` (`✱ Glob "<pattern>" (N matches)`), `Read` (`→ Read <path>[:offset-limit]` + `↳ Loaded <path>`), `Grep` (`✱ Grep "<pattern>" (N matches)`), `WebFetch` (`% WebFetch <url>`), `WebSearch` (`◈ Web Search via <Provider> "<query>"`), `Subagent` (`✓/↳/│ <Agent> Subagent — <desc> · <model> · $cost`), `Execute` (resumen de tool calls Code Mode), `Edit`/`ApplyPatch` (`← Edit`, `# Wrote`, `# Created`, `# Deleted`, `← Patched`, `# Patch failed` + `PatchDiff` split si ancho>120), `TodoWrite` (`# Todos`), `Question` (`# Questions`), `Skill` (`→ Skill "<name>"`), `GenericTool` (`✓/✗ <tool> <resumen>`).
- **Composer** (`routes/session/composer/index.tsx:22` `Composer`): abierto por `session.child.first` (default `down`), `Escape`/`ctrl+c`/`←`/`→`; tabs `Subagents`, `Shell`, `Jobs`, `Terminals` (si disponibles); `busyCounts` en `composer/tabs.ts:15`.
- **Modales**: todo pasa por `ui/dialog.tsx` (`DialogProvider`, zIndex 3000, backdrop `RGBA(0,0,0,150)`, ancho 60/88/116 = `medium/large/xlarge`, `paddingTop = height/4`, superficie `theme.surface("dialog")`). Toasts arriba-derecha (`ui/toast.tsx`, zIndex 2600, ancho máx `min(60, width-6)`).
- **Ruta plugin**: `PluginRoute` (`plugin/render.tsx:20`) con fallback `PluginRouteMissing`.

## 3. Inventario de componentes

| Componente | Qué hace | Evidencia |
|---|---|---|
| `app.tsx` `run`, `App` | Bootstrap Effect/renderer, providers, rutas, capas globales de keymap, toasts, overlays, título de terminal | `app.tsx:220-494`, `:496-1556` |
| `routes/home.tsx` `Home` | Pantalla Home (logo, update, prompt, footer, form overlay) | `routes/home.tsx:24-126` |
| `component/session-frame.tsx` `SessionFrame` | Paneles sesión/derecha, sidebar, terminal, panel de plugin, resize, foco | `session-frame.tsx:31-419` |
| `routes/session/index.tsx` `Session` | Transcript, scroll/montaje, grupos, comandos, cola, find, composer | `routes/session/index.tsx:174-2024` |
| `routes/session/sidebar.tsx` `Sidebar` | Shell de sidebar derecha (título + slots) | `sidebar.tsx:13-80` |
| `routes/session/message-parts.tsx` | `TextPart`, `ReasoningPart`, `InlineToolRow`, `SessionMedia`, `INLINE_TOOL_ICON_WIDTH=2` | `message-parts.tsx:27-370` |
| `routes/session/rows.ts` `createSessionRows` | Reduce mensajes/pending/revert a `SessionRow[]` | `rows.ts:47-200` |
| `routes/session/grouping/session.ts` | `partPath`, `messagePath`, `append`, `projectEntries`, `partitionPending`, `Verbosity` | `grouping/session.ts:14-184` |
| `routes/session/group-view.tsx` `SessionGroupView` | Render de grupos activity/instructions/reasoning/exploration + disclose | `group-view.tsx:36-300` |
| `routes/session/activity-summary.ts` | `summarizeActivity`, `activitySummary`, `busyLabel` | `activity-summary.ts:22-101` |
| `routes/session/permission.tsx` | `PermissionPrompt`, `SessionQuestion`, `RejectPrompt` | `permission.tsx:114-620`, `:273-406` |
| `routes/session/form.tsx` `FormPrompt` | Formularios del servidor (preguntas/elicitaciones MCP) con tabs por campo + Submit | `form.tsx:61-1178` |
| `routes/session/find-view.tsx` `FindBar` (+`find.ts`) | Buscar en sesión, contador, resaltado y salto | `find-view.tsx:32-200` |
| `routes/session/composer/*` | `Composer` + tabs `Subagents`, `Shell`, `Jobs`, `Terminals` y `busyCounts`/`busyTab` | `composer/index.tsx:22-143`, `composer/tabs.ts:15-95` |
| `routes/session/dialog-message.tsx`, `dialog-timeline.tsx`, `dialog-fork.tsx`, `dialog-execute.tsx` | Acciones de mensaje (Jump to/Revert/Copy/Fork), timeline de mensajes de usuario, fork, detalle de `execute` | `dialog-message.tsx:13-89`, `dialog-timeline.tsx:10-87` |
| `routes/session/location-missing.tsx` | `SessionLocationMissing`/`SessionLocationUnavailable` (elegir directorio) | `location-missing.tsx:14-81` |
| `component/prompt/index.tsx` `Prompt` | Composer: textarea, extmarks/chips, submit, interrupt armado, history/stash, autocomplete, metadata, footer | `index.tsx:215-2247` |
| `component/prompt/autocomplete.tsx` `Autocomplete` (+`draft-stash.ts`, `local-attachment.ts`) | Popup `/` (comandos) y `@` (archivos, agentes, skills, referencias), fuzzy; drafts por sesión; pegado de rutas locales (`MAX_LOCAL_ATTACHMENT_BYTES = 20 MiB`) | `autocomplete.tsx:61-1166`, `local-attachment.ts:7` |
| `component/prompt/metadata.tsx` `PromptMetadataRow` | Fila agente · modelo · provider · variante · límite | `metadata.tsx:8-174` |
| `component/prompt/move.tsx` `usePromptMove` | Crear worktree / mover sesión | `move.tsx:12-100` |
| `component/logo.tsx` `Logo` + `logo.ts` | Logo ASCII con variantes por ancho (`logo`, `go`) | `component/logo.tsx:8-79`, `logo.ts:1-9` |
| `component/spinner.tsx` `Spinner` | Spinner braille con shimmer opcional; fallback `⋯` si animaciones off; `spinner-renderable.ts` registra el nodo `<spinner>` | `spinner.tsx:12-50`, `spinner-frames.ts:1`, `spinner-renderable.ts` |
| `component/one-cell-spinner.tsx` `OneCellSpinner` + `ui/spinner.ts` | Spinner de 1 celda (`ui/one-cell-motion.ts`); `createFrames`, `createColors`, `deriveTrailColors`, `deriveInactiveColor` | `one-cell-spinner.tsx:7-75`, `ui/spinner.ts:199-360` |
| `component/session-tabs.tsx` `SessionTabs` + `session-tabs-rail.tsx` | Tabs horizontales (1 línea) y rail vertical (42 cols); `TAB_SPINNERS`, `TAB_UNREAD_MARKERS`, drag, menú contextual, marquee; botón `⌕` | `session-tabs.tsx:59-73`, `:506-542`, `:1277-1700`; `session-tabs-rail.tsx:8-94` |
| `component/command-palette.tsx` `CommandPaletteDialog` | Paleta de comandos + ajustes + salto a sesión por ID | `command-palette.tsx:24-159` |
| `component/dialog-model.tsx` `DialogModel` | Selector de modelo; `openAfterSignIn`; `DialogFreeModels` (`dialog-model-free.tsx`); `model-options.tsx` (`FavoriteMarker`, `isFreeModel`, `sortModelOptions`); `dialog-variant.tsx` (`DialogVariant`) | `dialog-model.tsx:38-279` |
| `component/dialog-session-list.tsx` `DialogSessionList` (+`dialog-session-rename.tsx`) | Lista de sesiones con búsqueda, categorías Pinned/Today/fecha, pin/delete/rename; `DialogSessionRename.show` | `dialog-session-list.tsx:28-340`, `dialog-session-rename.tsx:7-37` |
| `component/dialog-open.tsx` `DialogOpen` | Diálogo "Open": sesiones recientes + proyectos + worktrees | `dialog-open.tsx:39-491` |
| `component/dialog-agent.tsx`, `dialog-skill.tsx`, `dialog-theme-list.tsx`, `dialog-stash.tsx` | Selectores de agente, skills, temas (preview al mover) y stash | `dialog-agent.tsx:6-33`, `dialog-skill.tsx:15-94`, `dialog-theme-list.tsx:7-55`, `dialog-stash.tsx:30-88` |
| `component/dialog-config.tsx` | `settings` (37 ajustes: Appearance, Session, Tabs, Diffs, Input, Alerts, Terminal, Debug) y `DialogConfig` | `dialog-config.tsx:30-397`, `:403-509` |
| `component/dialog-status.tsx`, `dialog-mcp.tsx`, `dialog-debug.tsx`, `dialog-error-details.tsx` | Estado MCP, gestión MCP (connect/disconnect), info de debug (copiable), detalle de error | `dialog-status.tsx:6-50`, `dialog-mcp.tsx:36-184`, `dialog-debug.tsx:13-90`, `dialog-error-details.tsx:18-131` |
| `component/dialog-integration.tsx`, `dialog-go-upsell.tsx`, `go-upsell-art.ts` | Conectar integraciones (OAuth/comando/forms), upsell OpenCode Go | `dialog-integration.tsx:190` (DialogIntegration), `dialog-go-upsell.tsx:85` |
| `component/dialog-pair.tsx`, `dialog-highlights.tsx`, `dialog-update.tsx` | Pair device (QR), novedades de versión, actualizador | `dialog-pair.tsx:11-110`, `dialog-highlights.tsx:11-88`, `dialog-update.tsx:9-80` |
| `component/dialog-workspaces.tsx`, `dialog-workspace-file-changes.tsx`, `dialog-worktree-name.tsx` | Gestión de worktrees/workspaces y cambios por archivo | `dialog-workspaces.tsx:39-90` |
| `component/dialog-image-preview.tsx`, `dialog-shell-output.tsx` | Preview de imagen y salida de shell | `dialog-image-preview.tsx:13-85` |
| `component/dialog-experiments.tsx` | Registro `experiments` (`new-designs` default true, `client-mcp`, `session-find`, `compaction_fold`, `terminal-results`, `rich_media`) | `dialog-experiments.tsx:27-60` |
| `component/usage.tsx` | `DialogUsage`, `UsageLimitNotice`, `useUsageLimits`, `useLimitNotice`, `useUsageAlerts`, `limitLabel` | `usage.tsx:36-160` |
| `component/error-component.tsx`, `reconnecting.tsx`, `startup-loading.tsx`, `migration-overlay.tsx`, `theme-error-toast.tsx` | Pantalla de error del ErrorBoundary (Copy report / Restart / Quit), overlays de reconexión/arranque/migración, toast de error de tema | `error-component.tsx:11`, `reconnecting.tsx:5-40`, `startup-loading.tsx:5-63`, `migration-overlay.tsx:16`, `theme-error-toast.tsx` |
| `component/devtools-bar.tsx` | Barra de desarrollo (server/theme/tools/ui, experiments) si `debug.devtools` o canal local | `devtools-bar.tsx:30-80` |
| `component/patch-diff.tsx`, `terminal-pane.tsx`, `panel-host.tsx` | Diff con syntax highlighting; terminal PTY embebido (`EmbeddedTerminalRenderable`, WebSocket); host de `Slot "session.panel"` | `patch-diff.tsx`, `terminal-pane.tsx:27-80`, `panel-host.tsx:8-64` |
| `component/todo-item.tsx`, `retry-provider.tsx`, `use-connected.tsx` | Ítem de todo (`[✓]/[•]/[-]/[ ]`); rota el nombre del provider en WebSearch; ¿hay provider conectado? | `todo-item.tsx:5-27`, `retry-provider.tsx`, `use-connected.tsx:6-16` |
| `component/fade-in-text.tsx`, `shimmer-text.tsx`, `title-shimmer.tsx`, `tab-pulse.tsx`, `masked-text.ts`, `media-source.ts`, `plugin-route-missing.tsx` | Animaciones de texto/título/glow y helpers menores | archivos citados |
| `component/media/*` | `MediaStrip` (`strip.tsx`), `MediaViewer` (`viewer.tsx`), `PiP` (`pip.tsx`), `tile.tsx`, `zoom.ts`, `seek-bar.tsx`, `source.ts`, `file.ts`, `model.ts` (`viewerMedia`) | `media/viewer.tsx:1-80`, `media/model.ts` |
| `ui/dialog.tsx` (+`dialog-export-options.tsx`, `dialog-export-result.tsx`) | `Dialog`, `DialogHeader`, `DialogLayout`, `DialogFooter`, `DialogButtons`, `DialogBleed`, `useDialog`; `DIALOG_INSET=3`, `DIALOG_LIST_INSET=4`, `dialogWidth` 60/88/116; export de sesión | `ui/dialog.tsx:27-35`, `:41-570`, `dialog-export-options.tsx:27` |
| `ui/dialog-select.tsx` | `DialogSelect`, `DialogSelectChoice`; filtro fuzzy `fuzzysort`, `DEFAULT_TITLE_WIDTH=61`, marcador `▪` (new designs) / `●` (legacy) | `ui/dialog-select.tsx:136-1026` |
| `ui/dialog-prompt.tsx`, `dialog-confirm.tsx`, `dialog-alert.tsx`, `dialog-help.tsx` | Prompt de texto, confirmación sí/no, alerta, ayuda | `dialog-prompt.tsx:34-180`, `dialog-confirm.tsx:21-62`, `dialog-alert.tsx:11-51`, `dialog-help.tsx:5-40` |
| `ui/toast.tsx` | `Toast`, `ToastProvider`, `useToast`; duración por defecto 5000 ms, pausa en hover, click ejecuta `action`, cola `+N more` | `ui/toast.tsx:9-225` |
| `ui/border.ts`, `ui/layout.ts`, `ui/file-path.tsx` | `SplitBorder` (`┃`), `EmptyBorder`; constantes 42/5/12/72/44/64/108; `FilePath`, `truncateFilePath` | `ui/border.ts:1-21`, `ui/layout.ts:1-26`, `ui/file-path.tsx:14-112` |
| `ui/link.tsx`, `session-link.ts`, `inline-math.ts`, `pane-resize.ts`, `pane-resize-handle.tsx`, `select-controller.ts`, `working-directory-actions.tsx`, `animation.ts`, `subcell.ts` | Links clicables, links de sesión, math inline, resize de paneles, control de selección, acciones de directorio, `spring`/`tween`/`createAnimatable`, glifos subcell | archivos citados |
| `feature-plugins/home/footer.tsx` | Footer de Home (`homeFooterVisibility`) | `home/footer.tsx:7-116` |
| `feature-plugins/prompt/footer.tsx` `PromptFooter` | Estado bajo el prompt: contadores vivos, goal, contexto, coste, cache, hints (`promptFooterLayout`) | `prompt/footer.tsx:17-199` |
| `feature-plugins/prompt/btw.tsx`, `goal.tsx` | `/btw` ("Ask a side question") con `session.generate` y spinner `/btw`; goal: `createGoal`, `GoalStatus` (`◎ goal`, `◎ goal paused`, `◎ goal met`), `GoalDialog` | `prompt/btw.tsx:25-90`, `prompt/goal.tsx:16-120` |
| `feature-plugins/sidebar/context.tsx`, `limit.tsx` | Bloques `Context` (tokens, `% used`, `% cached` / `cold start · 0% cached`, `$ spent`, `$ subagents`) y `Limit` (`$X remaining`) | `sidebar/context.tsx:10-64`, `sidebar/limit.tsx:8-47` |
| `feature-plugins/sidebar/mcp.tsx`, `todo.tsx` | Bloque `MCP` (estado `Connected`/`Connecting`/`Error`/`Disabled`/`Sign in`) y bloque `Todo` (`TodoItem`, remaining) | `sidebar/mcp.tsx:5-102`, `sidebar/todo.tsx:6-57` |
| `feature-plugins/sidebar/footer.tsx` | `SidebarOnboarding` (tarjeta "Getting started" con `✕` y `/connect`) + `SidebarFooter` (ruta `dir:branch`, `FilePath maxWidth 38`) | `sidebar/footer.tsx:9-125` |
| `feature-plugins/system/notifications.ts` | `opencode.notifications`: `attention.notify` en form.created, permission.asked, execution succeeded/interrupted/failed (`Session done`, `Permission needs input`, `Input needs response`, `Session failed`) | `notifications.ts:34-102` |
| `feature-plugins/system/plugins.tsx`, `stats.tsx` | `opencode.plugins` (`/plugins`, `PluginsDialog`), `opencode.stats` (`/stats`, `StatsPoster`) | `plugins.tsx:12-354`, `stats.tsx:30-200` |
| `feature-plugins/system/diff-viewer.tsx` (+`diff-viewer-file-tree.tsx`, `diff-viewer-file-tree-utils.ts`, `diff-viewer-file-menu.tsx`, `diff-viewer-image.tsx`), `storybook/index.tsx` | `opencode.diffs` (panel/ruta `diff`, comandos `diff.*`, `/diff`, file tree, preview de imagen); `opencode.storybook` (solo `OPENCODE_STORY`) | `diff-viewer.tsx:1364-1381`, `storybook/index.tsx:144-155` |
| `routes/session/` auxiliares: `anchors.ts`, `anchor-view.tsx`, `gallery.ts`, `history.ts`, `message-navigation.ts`, `mount-budget.ts`, `render-context.tsx`, `thinking-syntax.ts` | Anclas de scroll y timeline, galería de media, precarga de historial, salto entre mensajes, presupuesto de filas montadas, contexto de render, sintaxis de “thinking” | archivos citados |
| `prompt/history.tsx`, `prompt/stash.tsx` | `PromptInfo`, `emptyPrompt`, `appendPrompt`, `removePrompt`, `usePromptHistory`, `promptServer`, `persistablePrompt`, `parsePromptInfo`, `prunePromptMedia`; `PromptStashProvider` (`MAX_STASH_ENTRIES=50`, `prompt-stash.jsonl` con flock) | `prompt/history.tsx:17-120`, `prompt/stash.tsx:18-121` |
| `prompt/display.ts`, `parse.ts` | `mentionTriggerIndex`, `slashTriggerIndex`, `promptOffsetIndex`; `parseFileLineRange`, `stripFileLineRange`, `parseSlashHead` | `prompt/display.ts:22-41`, `prompt/parse.ts:1-26` |
| `prompt/mention.ts`, `part.ts`, `attachment.ts`, `codec.ts`, `content.ts`, `restore.ts`, `traits.ts`, `frecency.tsx`, `directory-completion.ts`, `directory-recents.ts`, `reference-completion.ts` | Menciones/chips, expansión de placeholders, adjuntos, restauración de prompt, frecencia, completado de directorios/referencias | archivos citados |
| `util/session.ts` | `contextUsage`, `formatContextUsage`, `sessionFamily`, `ownedJobs`, `listedJobs`, `jobLabel`, `jobProgress` | `util/session.ts:11-145` |
| `util/permission.ts` | `permissionPresentation`, `permissionAlwaysLines`, `permissionOptionLabel` (`Allow once`/`Always allow`/`Reject`) | `util/permission.ts:23-176` |
| `util/locale.ts` `Locale` | `titlecase`, `time`, `datetime`, `number` (K/M), `duration` (`850ms`, `12.4s`, `3m 5s`, `2h 10m`, `1d 4h`), `truncate`, `takeWidth`, `truncateWidth`, `truncateLeft`, `truncateMiddle`, `graphemes` | `util/locale.ts:3-79`, `packages/util/src/duration.ts:2-22` |
| `util/tool-display.ts` | `canonicalToolName`, `toolDisplayContent`, `toolDisplayMetadata`, `executeCalls`, `executeCallSummary`, `fitExecuteCallSummary`, `primitiveInputSummary`, `finiteNumber` | `util/tool-display.ts` |
| `util/todo.ts`, `collapse-tool-output.ts`, `form.ts`, `error.ts`, `error-details.ts`, `renderer.ts` | `todoMarker`, `sessionTodos`; `collapseShellOutput`, `collapseToolOutput`; helpers de formulario (`formValidateValue`…); `errorMessage`/`cliErrorMessage`/`errorFormat`; `errorDetails`; `setTerminalTitle`, `destroyRenderer` | `util/todo.ts:17-43`, `util/form.ts:11-126`, `util/renderer.ts:6-15` |
| `util/string-width.ts`, `scroll.ts`, `terminal-dimensions.ts`, `persistence.ts`, `watch.ts`, `signal.ts`, `single-flight.ts`, `delayed-presence.ts` | `stringWidth`, `getScrollAcceleration`, `useTerminalDimensions`, `readJson`/`writeJsonAtomic`/`readText`/`writeText`, `safeWatch`, `createDebouncedSignal`/`createFadeIn`, `createSingleFlight`, `createDelayedPresence` | archivos citados |
| `util/marquee.ts`, `filetype.ts`, `model.ts`, `project.ts`, `path.ts`, `path-format.ts`, `diff.ts`, `connected-provider.ts`, `usage-limits.ts`, `highlights.ts`, `presentation.ts`, `system.ts`, `selection.ts`, `config-directories.ts`, `media.ts`, `record.ts` | Utilidades transversales (`parse`/`switchLabel`, `projectName`, `abbreviateHome`, `normalizePath`, `hasConnectedProvider`, `claim`, `epilogue`, `describeOS`/`describeTerminal`, `Selection`, `configDirectories`, …) | archivos citados |

## 4. Keybinds completos (`config/keybind.ts` `Definitions`)

`LeaderDefault = "ctrl+x"` (`config/keybind.ts:41`). `"none"` = sin tecla. Se puede sobrescribir en config `keybinds` (`TuiKeybind.KeybindOverrides`, validado por `parse`). Los keybinds v1 se migran con `config/v1/keybind.ts`. Formato: `id = teclas — descripción`.

Teclas inline fuera de `Definitions` (capas propias):
- Prompt vacío al inicio: `!` entra en shell mode; en shell mode `escape`, `ctrl+c` (vacío), `backspace` (inicio) salen (`component/prompt/index.tsx:1131-1175`). `ctrl+c` con texto limpia el input (`prompt.clear`); `ctrl+c`/`ctrl+d`/`<leader>q` con prompt vacío y enfocado salen (`app.tsx:1395-1402`). `return` en el textarea (`input.submit`) dispara `onSubmit` → `submit()` (`component/prompt/index.tsx:1997-2002`).
- Composer: `left`/`right` cambian tab, `escape`/`ctrl+c` cierran (`routes/session/composer/index.tsx:56-66`).
- Find: `return`/`down` siguiente, `shift+return`/`up` anterior, `escape` cerrar (`find-view.tsx:51-58`).
- Permiso: `left`/`h` y `right`/`l` opción, `return` confirmar, `escape` rechazar, `ctrl+f` fullscreen/minimizar (`routes/session/permission.tsx:441-497`). Rechazo en subagente: `return` confirmar, `escape` cancelar (`:285-308`).
- Diálogo modal: `escape` y `ctrl+c` cierran (`ui/dialog.tsx:454-495`). Lista de sesiones: `ctrl+a` alterna todas/actual, acciones `ctrl+f` pin, `ctrl+d` borrar (doble), `ctrl+r` renombrar (`dialog-session-list.tsx:257-333`). Open: `right` worktrees, `left` volver, `ctrl+n` nuevo worktree (`dialog-open.tsx:383-418`). Sidebar estrecha: `escape`/`ctrl+c` cierran (`routes/session/index.tsx:316-320`).

```text
leader = ctrl+x — Leader key for keybind combinations (LeaderDefault)
app.exit = ctrl+c,ctrl+d,<leader>q — Exit the application  ·  app.clear = ctrl+l — Clear the screen in mini  ·  app.debug = none — Toggle debug panel
app.console = none — Toggle console  ·  app.scrap = none — Open scrap screen  ·  app.toggle.animations = none — Toggle animations
app.toggle.file_context = none — Toggle file context  ·  app.toggle.diffwrap = none — Toggle diff wrapping  ·  app.toggle.paste_summary = none — Toggle paste summary
command.palette.show = ctrl+p,ctrl+shift+p,super+k — List available commands  ·  help.show = none — Open help dialog  ·  docs.open = none — Open documentation
opencode.settings = none — Open settings  ·  server.pair = none — Pair device  ·  service.restart = none — Restart service
location.reload = none — Reload configuration  ·  diff.open = none — Open diff viewer  ·  diff.close = escape,q — Close diff viewer
diff.down = j,down — Move diff viewer down  ·  diff.up = k,up — Move diff viewer up  ·  diff.page.down = pagedown,ctrl+f — Page diff viewer down
diff.page.up = pageup,ctrl+b — Page diff viewer up  ·  diff.half_page.down = ctrl+d — Scroll diff viewer down half a page  ·  diff.half_page.up = ctrl+u — Scroll diff viewer up half a page
diff.first = gg,home — Go to the start of the diff  ·  diff.last = shift+g,end — Go to the end of the diff  ·  diff.toggle = none — Deprecated: file tree is mouse-controlled
diff.expand = none — Deprecated: file tree is mouse-controlled  ·  diff.expand_all = none — Deprecated: file tree is mouse-controlled  ·  diff.collapse = none — Deprecated: file tree is mouse-controlled
diff.switch_focus = none — Deprecated: keyboard navigation always controls the diff  ·  diff.next_hunk = ] — Jump to next diff hunk  ·  diff.previous_hunk = [ — Jump to previous diff hunk
diff.next_file = n,alt+down — Jump to next diff file  ·  diff.previous_file = p,alt+up — Jump to previous diff file  ·  diff.toggle_file_tree = b — Toggle diff viewer file tree
diff.single_patch = s — Toggle single patch view  ·  diff.switch_source = d — Switch diff viewer source  ·  diff.toggle_view = v — Toggle diff viewer split or unified view
diff.toggle_fullscreen = f — Toggle diff viewer full screen  ·  diff.mark_reviewed = m — Toggle selected diff file reviewed  ·  diff.help = ?,shift+?,shift+/ — Show more diff viewer shortcuts
prompt.editor = <leader>e — Open external editor  ·  theme.switch = none — List available themes  ·  theme.switch_mode = none — Switch between light and dark theme mode
theme.mode.lock = none — Lock or unlock theme mode  ·  session.sidebar.toggle = <leader>b — Toggle sidebar  ·  pane.focus.left = <leader>left — Focus session pane
pane.focus.right = <leader>right — Focus right pane  ·  terminal.select = <leader>down — Select terminal  ·  terminal.toggle = <leader>t — Toggle terminal pane
terminal.close = <leader>up — Close terminal pane  ·  session.toggle.scrollbar = none — Toggle session scrollbar  ·  opencode.status = <leader>s — View status
opencode.debug = none — View debug info  ·  session.export = <leader>x — Export session to editor  ·  session.copy = none — Copy session transcript
session.copy.id = none — Copy session ID  ·  session.move = none — Manage workspaces  ·  session.new = <leader>n — Create a new session
session.list = <leader>l — List all sessions  ·  open.menu = ctrl+o — Open recent sessions and projects  ·  session.tab.next = ctrl+tab,alt+down — Switch to next open session tab
session.tab.previous = ctrl+shift+tab,alt+up — Switch to previous open session tab  ·  session.tab.history.back = none — Go back in session tab history  ·  session.tab.history.forward = ctrl+i — Go forward in session tab history
session.tab.next_unread = alt+shift+down — Switch to next unread session tab  ·  session.tab.previous_unread = alt+shift+up — Switch to previous unread session tab  ·  session.tab.close = <leader>w — Close current session tab
session.tab.reopen = ctrl+shift+t — Reopen last closed session tab  ·  session.timeline = <leader>g — Show session timeline  ·  session.find = <leader>f,super+f — Find in session
session.media.view = <leader>i — View session media  ·  session.fork = none — Fork session from message  ·  session.rename = ctrl+r — Rename session
session.delete = ctrl+d — Delete session  ·  session.share = none — Deprecated: session sharing was removed  ·  session.unshare = none — Deprecated: session sharing was removed
session.interrupt = escape — Interrupt current session  ·  session.background = ctrl+b — Background blocking session tools  ·  session.compact = <leader>c — Compact the session
session.aside = none — Ask a side question  ·  session.cd = none — Change working directory  ·  session.queued_prompts = <leader>q — Manage queued prompts
queued_prompt.undo = ctrl+u — Undo queued prompt  ·  queued_prompt.delete = ctrl+d — Delete queued prompt  ·  session.toggle.exploration_grouping = none — Toggle related tool call grouping
session.verbosity.cycle = none — Cycle transcript verbosity  ·  session.child.first = down — Toggle subagent picker  ·  session.child.next = right — Go to next child session
session.child.previous = left — Go to previous child session  ·  session.parent = up — Go to parent session  ·  session.pin.toggle = ctrl+f — Pin or unpin session in the session list
session.quick_switch.1 = <leader>1 — Switch to session in quick slot 1  ·  session.quick_switch.2 = <leader>2 — Switch to session in quick slot 2  ·  session.quick_switch.3 = <leader>3 — Switch to session in quick slot 3
session.quick_switch.4 = <leader>4 — Switch to session in quick slot 4  ·  session.quick_switch.5 = <leader>5 — Switch to session in quick slot 5  ·  session.quick_switch.6 = <leader>6 — Switch to session in quick slot 6
session.quick_switch.7 = <leader>7 — Switch to session in quick slot 7  ·  session.quick_switch.8 = <leader>8 — Switch to session in quick slot 8  ·  session.quick_switch.9 = <leader>9 — Switch to session in quick slot 9
session.tab.select.1 = <leader>1,ctrl+1 — Switch to session tab 1  ·  session.tab.select.2 = <leader>2,ctrl+2 — Switch to session tab 2  ·  session.tab.select.3 = <leader>3,ctrl+3 — Switch to session tab 3
session.tab.select.4 = <leader>4,ctrl+4 — Switch to session tab 4  ·  session.tab.select.5 = <leader>5,ctrl+5 — Switch to session tab 5  ·  session.tab.select.6 = <leader>6,ctrl+6 — Switch to session tab 6
session.tab.select.7 = <leader>7,ctrl+7 — Switch to session tab 7  ·  session.tab.select.8 = <leader>8,ctrl+8 — Switch to session tab 8  ·  session.tab.select.9 = <leader>9,ctrl+9 — Switch to session tab 9
session.tab.select.10 = <leader>0,ctrl+0 — Switch to session tab 10  ·  stash.delete = ctrl+d — Delete stash entry  ·  model.dialog.provider = ctrl+a — Open provider list from model dialog
model.dialog.favorite = ctrl+f — Toggle model favorite status  ·  model.dialog.usage = none — Deprecated: usage moved to /usage  ·  model.list = <leader>m — List available models
model.cycle_recent = f2 — Next recently used model  ·  model.cycle_recent_reverse = shift+f2 — Previous recently used model  ·  model.cycle_favorite = none — Next favorite model
model.cycle_favorite_reverse = none — Previous favorite model  ·  mcp.list = none — List MCP servers  ·  usage.show = none — View usage limits
provider.connect = none — Connect integration  ·  agent.list = <leader>a — List agents  ·  agent.cycle = shift+tab — Next agent
agent.cycle.reverse = none — Previous agent  ·  variant.cycle = ctrl+t — Cycle model variants  ·  variant.list = none — List model variants
session.page.up = pageup,ctrl+alt+b,kppageup — Scroll messages up by one page  ·  session.page.down = pagedown,ctrl+alt+f,kppagedown — Scroll messages down by one page  ·  session.line.up = ctrl+alt+y — Scroll messages up by one line
session.line.down = ctrl+alt+e — Scroll messages down by one line  ·  session.half.page.up = ctrl+alt+u — Scroll messages up by half page  ·  session.half.page.down = ctrl+alt+d — Scroll messages down by half page
session.first = ctrl+g,home,alt+home,kphome — Navigate to first message  ·  session.last = ctrl+alt+g,end,kpend — Navigate to last message  ·  session.message.next = none — Navigate to next message
session.message.previous = none — Navigate to previous message  ·  session.message.user.next = super+alt+] — Navigate to next user message  ·  session.message.user.previous = super+alt+[ — Navigate to previous user message
session.messages_last_user = alt+end — Navigate to last user message  ·  messages.copy = <leader>y — Copy message  ·  session.undo = <leader>u — Undo message
session.redo = <leader>r — Redo message  ·  session.toggle.thinking = none — Toggle thinking blocks visibility  ·  prompt.submit = none — Submit prompt
prompt.queue = <leader>return — Queue prompt  ·  prompt.editor_context.clear = none — Clear editor context  ·  prompt.images.view = <leader>i — View image attachments
prompt.skills = none — Open skill selector  ·  prompt.stash = none — Stash prompt  ·  prompt.stash.pop = none — Pop stashed prompt
prompt.stash.list = none — List stashed prompts  ·  prompt.clear = ctrl+c — Clear input field  ·  prompt.paste = ctrl+v (preventDefault:false) — Paste from clipboard
input.submit = return — Submit input  ·  input.newline = shift+return,ctrl+return,alt+return,ctrl+j — Insert newline in input  ·  input.move.left = left,ctrl+b — Move cursor left in input
input.move.right = right,ctrl+f — Move cursor right in input  ·  input.move.up = up — Move cursor up in input  ·  input.move.down = down — Move cursor down in input
input.select.left = shift+left — Select left in input  ·  input.select.right = shift+right — Select right in input  ·  input.select.up = shift+up — Select up in input
input.select.down = shift+down — Select down in input  ·  input.line.home = ctrl+a — Move to start of line in input  ·  input.line.end = ctrl+e — Move to end of line in input
input.select.line.home = ctrl+shift+a — Select to start of line in input  ·  input.select.line.end = ctrl+shift+e — Select to end of line in input  ·  input.visual.line.home = alt+a — Move to start of visual line in input
input.visual.line.end = alt+e — Move to end of visual line in input  ·  input.select.visual.line.home = alt+shift+a — Select to start of visual line in input  ·  input.select.visual.line.end = alt+shift+e — Select to end of visual line in input
input.buffer.home = none — Move to start of buffer in input  ·  input.buffer.end = none — Move to end of buffer in input  ·  input.select.buffer.home = shift+home — Select to start of buffer in input
input.select.buffer.end = shift+end — Select to end of buffer in input  ·  input.delete.line = ctrl+shift+d — Delete line in input  ·  input.delete.to.line.end = ctrl+k — Delete to end of line in input
input.delete.to.line.start = ctrl+u — Delete to start of line in input  ·  input.backspace = backspace,shift+backspace — Backspace in input  ·  input.delete = ctrl+d,delete,shift+delete — Delete character in input
input.undo = ctrl+-,super+z — Undo in input  ·  input.redo = ctrl+.,super+shift+z — Redo in input  ·  input.word.forward = alt+f,alt+right,ctrl+right — Move word forward in input
input.word.backward = alt+b,alt+left,ctrl+left — Move word backward in input  ·  input.select.word.forward = alt+shift+f,alt+shift+right — Select word forward in input  ·  input.select.word.backward = alt+shift+b,alt+shift+left — Select word backward in input
input.delete.word.forward = alt+d,alt+delete,ctrl+delete — Delete word forward in input  ·  input.delete.word.backward = ctrl+w,ctrl+backspace,alt+backspace — Delete word backward in input  ·  input.select.all = super+a — Select all in input
prompt.history.previous = up — Previous history item  ·  prompt.history.next = down — Next history item  ·  composer.subagent.up = up — Previous subagent
composer.subagent.down = down — Next subagent  ·  composer.subagent.select = return — Navigate to subagent  ·  composer.subagent.interrupt = ctrl+d — Interrupt subagent
composer.shell.up = up — Previous shell  ·  composer.shell.down = down — Next shell  ·  composer.shell.select = return — View shell output
composer.shell.kill = ctrl+d — Kill shell command  ·  composer.script.up = up — Previous script  ·  composer.script.down = down — Next script
composer.script.cancel = ctrl+d — Cancel script  ·  composer.terminal.up = up,k — Previous terminal  ·  composer.terminal.down = down,j — Next terminal
composer.terminal.select = return — Select terminal  ·  dialog.select.prev = up,ctrl+p — Move to previous dialog item  ·  dialog.select.next = down,ctrl+n — Move to next dialog item
dialog.select.page_up = pageup — Move up one page in dialog  ·  dialog.select.page_down = pagedown — Move down one page in dialog  ·  dialog.select.home = home — Move to first dialog item
dialog.select.end = end — Move to last dialog item  ·  dialog.select.submit = return — Submit selected dialog item  ·  dialog.prompt.submit = return — Submit dialog prompt
dialog.integration.rename = ctrl+r — Rename integration account  ·  dialog.integration.delete = ctrl+d — Delete integration account  ·  dialog.integration.copy = tab — Copy authorization link
dialog.worktree.generate = tab — Generate worktree name  ·  dialog.move_session.new = ctrl+a — New worktree  ·  dialog.move_session.move = ctrl+m — Move session to worktree
dialog.move_session.delete = ctrl+d — Delete worktree  ·  dialog.move_session.refresh = ctrl+r — Refresh worktrees  ·  prompt.autocomplete.prev = up,ctrl+p — Move to previous autocomplete item
prompt.autocomplete.next = down,ctrl+n — Move to next autocomplete item  ·  prompt.autocomplete.hide = escape — Hide autocomplete  ·  prompt.autocomplete.select = return — Select autocomplete item
prompt.autocomplete.complete = tab — Complete autocomplete item  ·  permission.prompt.fullscreen = ctrl+f — Toggle permission prompt fullscreen  ·  plugins.toggle = return — Toggle plugin
dialog.mcp.toggle = space — Toggle MCP server  ·  dialog.plugins.error = space — View plugin error  ·  dialog.plugins.update = ctrl+u — Update plugin from plugin dialog
dialog.plugins.check = ctrl+r — Check for plugin updates from plugin dialog  ·  terminal.suspend = ctrl+z — Suspend terminal  ·  terminal.title.toggle = none — Toggle terminal title
plugins.list = none — Open plugin manager dialog  ·  which-key.toggle = ctrl+alt+k — Toggle which-key panel  ·  which-key.layout.toggle = ctrl+alt+shift+k — Switch which-key layout
which-key.pending.toggle = ctrl+alt+shift+p — Toggle which-key pending preview  ·  which-key.group.previous = ctrl+alt+left,ctrl+alt+[ — Previous which-key group  ·  which-key.group.next = ctrl+alt+right,ctrl+alt+] — Next which-key group
which-key.scroll.up = ctrl+alt+up,ctrl+alt+p — Scroll which-key up  ·  which-key.scroll.down = ctrl+alt+down,ctrl+alt+n — Scroll which-key down  ·  which-key.page.up = ctrl+alt+pageup — Page which-key up
which-key.page.down = ctrl+alt+pagedown — Page which-key down  ·  which-key.home = ctrl+alt+home — Jump to first which-key binding  ·  which-key.end = ctrl+alt+end — Jump to last which-key binding
media.pip.toggle = <leader>p — Play or pause the picture-in-picture video  ·  media.pip.expand = <leader>o — Open the picture-in-picture video in the media viewer  ·  media.pip.close = none — Close the picture-in-picture video
```

## 5. Paleta / tema (`theme/` + `packages/theme/src/tui/`)

- **Estructura**: documento v2 `ThemeDocument` (`packages/theme/src/tui/schema.ts:313-332`) con `base` (tokens comunes + `categorical`), `light` y `dark`; cada modo tiene `hue` obligatorio (escalas 100..900 + alias `accent`, `interactive`, `neutral`) y overrides opcionales de tokens. `selectThemeMode` hace `mergeTheme(base, document[mode])` (`select.ts:8-17`); `expandTheme` rellena defaults (`text.muted ← text.base`, `text.faint ← text.muted`, `text.selection ← text.action.primary.$focused`, estados faltantes ← base, `@dialog.@footer` hereda de `@dialog`); `resolveThemeDocument` resuelve referencias `$...` y `$hue.<nombre>.<paso>` (`resolve.ts:55-86`). Superficies: `"dialog"` y `"dialog.footer"` (`@dialog`).
- **Tema por defecto**: `opencode` = `theme/assets/v2/opencode.json`; también `opencode-classic` (`assets/v2/opencode-classic.json`), 32 temas v1 en `assets/*.json` (`theme/v1.ts:37-70`: aura, ayu, catppuccin, catppuccin-frappe, catppuccin-macchiato, cobalt2, cursor, dracula, everforest, flexoki, github, gruvbox, kanagawa, material, matrix, mercury, monokai, nightowl, nord, one-dark, osaka-jade, orng, lucent-orng, palenight, rosepine, solarized, synthwave84, tokyonight, vesper, vercel, zenburn, carbonfox), `system` (generado desde la paleta del terminal, `theme/system.ts`) y temas custom `<config>/themes/*.json` (`theme/discovery.ts`). Default de `config.theme.name`: `"opencode"` (`context/theme.tsx:124,147`).
- **Valores resueltos del tema `opencode`** (`dark` / `light`):

| Token | dark | light |
|---|---|---|
| `text.base` | `#ffffff` | `#101010` |
| `text.muted` | `#808080` | `#808080` |
| `text.faint` | `#808080` | `#808080` |
| `text.selection` | `#ffffff` | `#101010` |
| `text.action.primary.{base,$focused,$hovered,$pressed}` | `#ffffff` | `#101010` |
| `text.action.primary.$disabled` | `#808080` | `#808080` |
| `text.action.primary.$selected` | `#7699fe` | `#6c8ffe` |
| `text.action.secondary.base` / `$hovered` / `$focused` | `#808080` / `#ffffff` / `#93a2b7` | `#808080` / `#101010` / `#6e7380` |
| `text.action.destructive.{base,$focused,$hovered,$pressed,$selected}` | `#080808` | `#ffffff` |
| `text.action.destructive.$disabled` | `#808080` | `#808080` |
| `text.formfield.base` | `#ffffff` | `#101010` |
| `text.formfield.$hovered/$focused/$pressed/$selected` | `#7699fe` | `#6c8ffe` |
| `text.formfield.$disabled` | `#808080` | `#808080` |
| `text.feedback.error.base` (= `.muted`) | `#ef6c6c` | `#ec6262` |
| `text.feedback.warning.base` (= `.muted`) | `#f5a742` | `#d68c27` |
| `text.feedback.success.base` (= `.muted`) | `#9ee77a` | `#62ec62` |
| `text.feedback.info.base` (= `.muted`) | `#7699fe` | `#6c8ffe` |
| `background.base` | `#080808` | `#ffffff` |
| `background.selection` | `#23344b` | `#d3ddf8` |
| `background.raised.base` / `.high` / `.max` | `#141414` / `#202020` / `#303030` | `#f2f2f2` / `#eeeeee` / `#e6e6e6` |
| `background.action.primary.{base,$selected,$disabled,$pressed}` | `transparent` | `transparent` |
| `background.action.primary.$hovered` | `#141414` | `#f2f2f2` |
| `background.action.primary.$focused` | `#23344b` | `#d3ddf8` |
| `background.action.secondary.*` | `transparent` | `transparent` |
| `background.action.destructive.*` | `#ef6c6c` | `#ec6262` |
| `background.formfield.*` | `#080808` | `#ffffff` |
| `background.feedback.{error,warning,success,info}.base` | `#080808` | `#ffffff` |
| `border.base` | `#484848` | `#b8b8b8` |
| `scrollbar.base` | `#606060` | `#a0a0a0` |
| `diff.text.added` / `.removed` / `.context` / `.hunkHeader` | `#4fd6be` / `#c53b53` / `#828bb8` / `#828bb8` | `#1e725c` / `#c53b53` / `#7086b5` / `#7086b5` |
| `diff.background.added` / `.removed` / `.context` | `#20303b` / `#37222c` / `#141414` | `#d5e5d5` / `#f7d8db` / `#f2f2f2` |
| `diff.highlight.added` / `.removed` | `#b8db87` / `#e26a75` | `#4db380` / `#f52a65` |
| `diff.lineNumber.text` | `#8f8f8f` | `#595959` |
| `diff.lineNumber.background.added` / `.removed` | `#1b2b34` / `#2d1f26` | `#c5d5c5` / `#e7c8cb` |
| `syntax.comment` / `keyword` / `function` / `variable` / `string` / `number` / `type` / `operator` / `punctuation` | `#808080` / `#9d7cd8` / `#fab283` / `#e06c75` / `#7fd88f` / `#f5a742` / `#e5c07b` / `#56b6c2` / `#eeeeee` | `#8a8a8a` / `#d68c27` / `#3b7dd8` / `#d1383d` / `#3d9a57` / `#d68c27` / `#b0851f` / `#318795` / `#1a1a1a` |
| `markdown.text` / `heading` / `link` / `linkText` / `code` / `blockQuote` / `emphasis` / `strong` / `horizontalRule` / `listItem` / `listEnumeration` / `image` / `imageText` / `codeBlock` | `#eeeeee` / `#9d7cd8` / `#fab283` / `#56b6c2` / `#7fd88f` / `#e5c07b` / `#e5c07b` / `#f5a742` / `#808080` / `#fab283` / `#56b6c2` / `#fab283` / `#56b6c2` / `#eeeeee` | `#1a1a1a` / `#d68c27` / `#3b7dd8` / `#318795` / `#3d9a57` / `#b0851f` / `#b0851f` / `#d68c27` / `#8a8a8a` / `#3b7dd8` / `#318795` / `#3b7dd8` / `#318795` / `#1a1a1a` |
| `@dialog.background.base` | `#141414` | `#fafafa` |
| `@dialog.background.action.primary.$hovered` / `.secondary.$hovered` | `#303030` | `#eeeeee` |
| `@dialog.@footer.text.muted` / `.faint` | `#b0b0b0` / `#808080` | `#505050` / `#808080` |
| `find.text.current` / `find.background.match` / `find.background.current` (defaults) | `#ffffff` / `#303030` / `#23344b` | `#101010` / `#e6e6e6` / `#d3ddf8` |

- **Hues del tema `opencode`** (índice = 100,200,300,400,500,600,700,800,900):
  - dark `gray`: `#ffffff #b0b0b0 #808080 #444444 #303030 #202020 #141414 #101010 #080808`
  - dark `blue`: `#f1f4ff #93a2b7 #6d7a8d #7699fe #426097 #23344b #162333 #0d1621 #050a12`
  - dark `orange`: `#f6f0eb #b09c8d #807770 #ecb081 #896b50 #42372c #2c241d #1b1612 #0d0907`
  - dark `purple`: `#f7f2ff #af9eba #7d7492 #a383e2 #685588 #3b3347 #241e2c #130f18 #0c080e`
  - dark `red`: `#fff2f2 #b09492 #90706f #ef6c6c #90494a #4a2e2e #2e1f1f #1a1313 #0d0909`
  - dark `green`: `#f1f1f1 #c5cfc5 #8f9c8f #9ee77a #499049 #2c422c #1f2e1f #131a13 #090d09`
  - light `gray`: `#101010 #505050 #808080 #b5b5b5 #e6e6e6 #eeeeee #f2f2f2 #fafafa #ffffff`
  - light `blue`: `#1b1f2e #6e7380 #9ba1b2 #6c8ffe #b9c9f5 #d3ddf8 #eaf0ff #f4f7ff #fbfcff`
  - light `orange`: `#2e241b #7d7670 #afa49d #c4713a #e8c7ad #f0dcce #fcf2ea #fdf8f4 #fefdfb`
  - light `purple`: `#231b2e #74707c #a29dae #9d78df #cdbee7 #e8e0f8 #f0ebfa #f8f5fc #fcfbfe`
  - light `red`: `#2e1b1b #7e6d6d #b09999 #ec6262 #eab8b8 #fbdada #fdeaea #fff6f6 #fffbfb`
  - light `green`: `#1b2e1b #6d7e6d #99b099 #62ec62 #b8eab8 #dafbda #eafdea #f6fff6 #fbfffb`
  - Alias en ambos modos: `accent = $hue.blue`, `interactive = $hue.blue`, `neutral = $hue.gray`. `categorical = ["blue","purple","green","orange","red"]`.
- **Tokens v1 (legacy, `assets/*.json` y customs v1)**: `Theme` plano en `packages/theme/src/tui/v1.ts:3-58`: `primary, secondary, accent, error, warning, success, info, text, textMuted, selectedListItemText, background, backgroundPanel, backgroundElement, backgroundMenu, border, borderActive, borderSubtle, diffAdded, diffRemoved, diffContext, diffHunkHeader, diffHighlightAdded, diffHighlightRemoved, diffAddedBg, diffRemovedBg, diffContextBg, diffLineNumber, diffAddedLineNumberBg, diffRemovedLineNumberBg, markdownText, markdownHeading, markdownLink, markdownLinkText, markdownCode, markdownBlockQuote, markdownEmph, markdownStrong, markdownHorizontalRule, markdownListItem, markdownListEnumeration, markdownImage, markdownImageText, markdownCodeBlock, syntaxComment, syntaxKeyword, syntaxFunction, syntaxVariable, syntaxString, syntaxNumber, syntaxType, syntaxOperator, syntaxPunctuation, thinkingOpacity, _hasSelectedListItemText`. Cada valor puede ser hex, referencia a `defs`, o variante `{dark, light}` (`v1.ts:63-76`). `migrateV1` (`v1-migrate.ts:52`) los convierte a v2 (p. ej. `primary → $hue.interactive`, `diffAdded → diff.text.added`, `error → text.feedback.error.base`, `backgroundPanel → background.raised.base`). `theme/color.ts`: `tint(base, overlay, alpha)` = interpolación RGB; `ansiToRgba(code)` para 16/256 colores; `ui/spinner.ts` deriva colores con `deriveTrailColors` / `deriveInactiveColor`.
- **`logo.ts`** (exacto; `left` y `right` de 19 columnas):
```text
logo.left:
"                   "
"█▀▀█ █▀▀█ █▀▀█ █▀▀▄"
"█__█ █__█ █^^^ █__█"
"▀▀▀▀ █▀▀▀ ▀▀▀▀ ▀~~▀"
logo.right:
"             ▄     "
"█▀▀▀ █▀▀█ █▀▀█ █▀▀█"
"█___ █__█ █__█ █^^^"
"▀▀▀▀ ▀▀▀▀ ▀▀▀▀ ▀▀▀▀"
go.left:  ["    ", "█▀▀▀", "█_^█", "▀▀▀▀"]   go.right: ["    ", "█▀▀█", "█__█", "▀▀▀▀"]
```
  Render (`component/logo.tsx:12-76`): `shadow = tint(theme.background.base, fg, 0.25)`; `_` → espacio con `bg=shadow`; `^` → `▀` con `fg=fg, bg=shadow`; `~` → `▀` con `fg=shadow`; `,` → `▄` con `fg=shadow`; resto literal. Si `height < 12` no se muestra; si `width < 22` → `go.right.slice(1)` (3 líneas, `text.base`, bold); si `width < 44` → `logo.left.slice(1)` (3 líneas, `text.muted`, normal) y debajo `logo.right` (4 líneas, `text.base`, bold); si `width >= 44` → `logo.left` y `logo.right` lado a lado con `gap 1` (`text.muted` / `text.base` bold).

## 6. Status line / footer

**TUI principal (sesión), de arriba a abajo de la zona de input:**
- **Fila de metadata dentro del prompt** (`component/prompt/metadata.tsx:8` `PromptMetadataRow`): `Agent` (color del agente; `Shell` en shell mode) · `auto` (si `permission.mode === "autoaccept"`, en `text.muted`) · `Model` · `Provider` (`text.base`, `text.muted`) · `· variant` (`text.feedback.warning.base`, bold) · texto de límite (`$X left` o `Limit reached`, en `text.feedback.error.base` si `danger`). En anchos <44 se omiten agente y provider; si no cabe, se trunca el modelo con `…` (`promptMetadataLayout`, `metadata.tsx:131-163`).
- **Fila bajo el prompt** (`component/prompt/index.tsx:2111-2194`): `Slot "prompt.footer"` → fallback `prompt.footer.status`: si la sesión está `running` → `<spinner interval=40>` + `PromptInterruptStatus` (`esc interrupt` / `esc again to interrupt`); si `move.progress()` → `Spinner "Creating worktree…"` + puntos; si `move.pendingNew()` → `(new worktree)` en `hue.accent[500]`; si no → `prompt.footer.location` = `directorio:branch` (`abbreviateHome`, `truncateFilePath`, `text.muted`, hover `text.base`); luego fallback `prompt.footer.file` = archivo/contexto del editor (`file#rango`, `text.muted`, `hue.accent[500]` si pending); finalmente el append `PromptFooter`.
- **`PromptFooter`** (`feature-plugins/prompt/footer.tsx:17`):
  - Contadores vivos (`busyCounts`): `N script(s) · N image(s) · N video(s) · N subagent(s) · N shell(s)`; prefijo con el atajo de `session.child.first` (default `down`) en `text.base`; click ↔ `session.child.first` con el tab correspondiente.
  - Goal: `◎ goal` / `◎ goal paused` (`text.feedback.warning.base`) / `◎ goal met` (`text.feedback.success.base`); click abre `GoalDialog`.
  - Núcleo de uso: `formatContextUsage(tokens, percent)` = `Locale.number(tokens)` + ` (percent%)` (p. ej. `12.3K (6%)`, `1.2M (20%)`) y coste total `Intl.NumberFormat("en-US",{style:"currency",currency:"USD"})` (`$0.0123`) si > 0.
  - Extras: `${cacheHitPercent}% cache` (oculto en `coldStart`) y `$<subagentCost> sub` (coste de descendientes).
  - Hints (si `config.prompt.hints !== false` y ancho >= 44): `shift+tab agents` (solo si no hay usage/live/goal) y `ctrl+p commands` (siempre). `showDetails` = `store.interrupt === 0 || ancho >= 80` (`component/prompt/index.tsx:1802`). El ancho útil se reduce con `promptFooterLayout` (`width-8`, `available = width - min(28, floor(width/2))`) soltando primero extras, luego hints y luego núcleo (`footer.tsx:174-195`). Modo shell: `esc exit shell mode` (o `esc shell` si ancho < 44).
- **Assistant footer** (por mensaje del assistant, `routes/session/index.tsx:2397-2454`): `Agent · Model · <duration> · <x.x> tok/s · interrupted`; `duration` = `message.time.completed - input.time.created`; `tok/s` = `output+reasoning` dividido por la suma de ventanas activas por paso (desde `firstToken` si existe, si no desde `created`; oculto hasta que todos los pasos han streameado; si los tokens superan 3000 tok/s en la ventana de decode, ese paso usa el tiempo total de la petición).
- **TurnTokenUsage** (solo `debug.turn_tokens`): `+ Tokens: N steps · latest: X new · Y cached (Z%) · T total · ! N likely cache busts`, desplegable a tabla `Step | New | Cached | Hit | Total` y tool calls en modo `verbose`.
- **Sidebar `Context`** (`feature-plugins/sidebar/context.tsx`): `Context`, `<tokens> tokens`, `<percent>% used`, `<cacheHitPercent>% cached` o `cold start · 0% cached`, `$<cost> spent`, `$<subagentCost> subagents`.
- **Mini (`opencode mini`) statusline** (`mini/footer.view.tsx`, `mini/footer.width.ts` `footerStatuslinePolicy`): orden de grupos `spinner, status, escape, queued, subagents, agent, model, context, provider, cost, menu`, separador ` · ` (` - ` en modo mono). Ejemplos: `⠋ Running`, `esc stop`, `2 pending`, `1 subagent`, `Build`, `Claude Sonnet 4.5 [high]`, `12.3K (6%)`, `45% cache`, `$0.0123`, `OpenCode`, `ctrl+p menu`. Se añaden por etapas mientras quepan (modelo 8 cols → 24 → completo, contexto compacto → completo+cache, coste, provider, menú).

## 7. Flujos clave

### 7.1 Enviar prompt (streaming, tools, razonamiento)
1. `return` → `input.submit` (`ui/keymap.tsx` `TextareaBindings`) → `onSubmit` del `<textarea>` (`setTimeout(()=>setTimeout(()=>submit(),0),0)` por IME) → `Prompt.submit()` → `submitInner("steer")` (`component/prompt/index.tsx:1285`). `<leader>return` = `prompt.queue` → `submit("queue")`.
2. Guardas: `disabled()`, `submitting`, autocomplete visible, `trimmed === ""` (en home/shell/queue no hace nada; en sesión con texto vacío llama `onEmptySubmit` = steer del primer queued). `exit`/`quit`/`:q` → `exit()`. `/comando` que coincide con un comando registrado con `slash` → limpia el prompt y ejecuta `command.run(args)` (p. ej. `/models`, `/rename <título>`, `/new`). `/comando` de servidor (`data.location.command.list`) → `session.command`.
3. Snapshot `entry = {...store.prompt, mode}` y `resetComposer()` síncrono antes del primer `await` (lo tecleado mientras tanto sobrevive). Error → toast `Failed to send prompt` y `restoreEntry()`.
4. Sin sesión (Home): `data.session.create({id, location, agent, model:{providerID,id,variant}})` optimista → `sessionID`; `gate` espera creación + `session.environment`; `prepareAgent` (`session.switchAgent` si difiere); `prepare = commitModel` (`session.switchModel`). Al final `route.navigate({type:"session", sessionID})`.
5. Shell mode (`!` al inicio): `client.api.session.shell({sessionID, command})` y vuelve a modo normal.
6. Normal: `data.session.prompt({sessionID, text, files, agents, skills, delivery, gate, prepare})` (`packages/client/src/solid/data.ts:2237-2281`): acuña `id = SessionMessage.ID.create()`, `admitLocal({id, sessionID, type:"user", delivery, payload})` (la fila aparece ya), `sendAdmission` ejecuta `prepare()` y `api().session.prompt({...request, id})`; si falla y la fila es `fresh`, `retractLocal` y relanza. El eco `session.inbox.enqueued`/`session.inbox.delivered` reconcilia la fila optimista.
7. Streaming de eventos (`data.ts:1373-1562`): `session.execution.started` → `active[sessionID]="running"`; `session.text.started/delta/ended` y `session.reasoning.started/delta/ended` mutan las partes; `session.tool.input.started/delta/ended`, `session.tool.called`, `session.tool.progress`, `session.tool.success/failed` mutan la tool; `session.step.ended` fija `cost/tokens/finish/error`; `session.execution.succeeded/failed/interrupted` → idle + fila `idle` (`outcome`).
8. Render: texto con `<markdown streaming>`; razonamiento con spinner `Thinking…` → `Thought: <title> · <duration>`; tools con spinner + etiqueta `Reading file…`, `Searching content…`, `Finding files…`, `Fetching from the web…`, `Searching web…`, `Preparing write…`, `Delegating…`, `Asking questions…`, `Loading skill…`, `Running command…`… y luego `✓`/`✗`; al terminar el assistant se añade `AssistantFooter`.

### 7.2 Cambiar modelo
1. `/models` o `<leader>m` (`ctrl+x m`) → comando `model.list` → `dialog.replace(<DialogModel/>)` (`app.tsx:956-965`).
2. `DialogModel` (`component/dialog-model.tsx:38`): `DialogSelect` título `Select model`, búsqueda en título `Search models`, `flat`, `skipFilter`, `current = local.model.current()`. Opciones: grupos `Favorites`, `Recent`, luego modelos no `deprecated` agrupados por provider (y `Free` al final); búsqueda fuzzy con `fuzzysort` sobre `title`/`category`; acciones `ctrl+a` (`model.dialog.provider`: conectar integración) y `ctrl+f` (`model.dialog.favorite`). Sin provider conectado y con `new-designs` abre `DialogFreeModels` (`Free models`).
3. Al seleccionar → `local.model.set({providerID, modelID}, {recent:true})`; si hay variants y la actual no es válida → `dialog.replace(<DialogVariant/>)` (Default + variants), si no `dialog.clear()`. `DialogVariant` (`dialog-variant.tsx`) lista `Default` y `local.model.variant.list()`.
4. En sesión la selección queda como draft (`context/local.tsx` `selectModel` → `setSessionDraft`) y se confirma en el siguiente envío con `session.switchModel({sessionID, model:{providerID,id,variant}})`, reconciliada por `session.model.selected`. `f2`/`shift+f2` (`model.cycle_recent[_reverse]`) recorren recientes; `ctrl+t` (`variant.cycle`) cicla variantes.
5. La fila de metadata del prompt muestra el cambio al instante (`PromptMetadataRow`).

### 7.3 Abrir command palette
1. `ctrl+p`, `ctrl+shift+p` o `super+k` → `command.palette.show` → `dialog.replace(<CommandPaletteDialog/>)` (`app.tsx:808-816`).
2. `CommandPaletteDialog` (`component/command-palette.tsx:24`): `DialogSelect` título `Commands`, `searchInTitle`, placeholder `Search commands`, `flat`, `filterThreshold 0.7`. Opciones: todos los comandos del keymap con `palette: true` salvo `command.palette.show` (título, grupo `category`, `footer` = atajos, `searchText` = id + descripción), los `settings` de `dialog-config.tsx` (`setting:<id>`, footer `Settings · <categoría>`) y, si el filtro parece un session ID (`parseSessionID` o sesión cargada), una opción `Session` para saltar a ella.
3. Con filtro vacío los comandos `suggested` aparecen primero bajo la categoría `Suggested`. `Enter` (`dialog.select.submit`) cierra el diálogo y ejecuta `run()`. `Esc` cierra (`modal` layer).

### 7.4 Aprobar permiso
1. Evento `permission.asked` → `data.session.permission.list(sessionID)`; en `Session` (`index.tsx:234-246`) se calcula `permissions = [sessionID, ...descendientes]`; con `permission.mode === "autoaccept"` solo quedan las de `metadata.required === true` (y las demás se responden solas `once`, `index.tsx:328-344`).
2. Si hay permisos, `PermissionPrompt` sustituye al `Prompt` (`index.tsx:1959-1968`) y `disabled()` bloquea el envío.
3. Presentación con `permissionPresentation()` (`util/permission.ts:23`): icono + título (`Edit <path>`, `Read <path>`, `Glob "<pattern>"`, `Grep "<pattern>"`, `Shell command`, `<Agent> Subagent`, `WebFetch <url>`, `Web Search…`, `LSP…`, `Access external directory <dir>`, `Publish…`, `Continue after repeated failures`, `Call tool <action>`); cuerpo según tipo (diff `PatchDiff`, `Patterns`, o líneas).
4. `SessionQuestion` (`permission.tsx:408`): cabecera `△ Permission required` (warning) + icono/título; opciones `Allow once`, `Always allow` (solo si `request.save?.length`), `Reject`; `←/h` y `→/l` mueven, `Enter` confirma, `Esc` = `reject`, `ctrl+f` fullscreen/minimizar (versión inline `maxHeight 15` vs overlay absoluto). Con `Always allow` el cuerpo muestra `permissionAlwaysLines()`: `This will always allow <action> for this project.` o `This will always allow the following patterns for this project.` + patrones.
5. `reply(decision)` → `data.session.permission.reply({sessionID, requestID, decision:"once"|"always"|"reject", message?})` → servidor; evento `permission.replied` quita la solicitud. En sesión hija (subagente) `Reject` abre `RejectPrompt` (textarea `Tell OpenCode what to do differently`, `enter confirm`, `esc cancel`) y envía `reply("reject", message)`.

### 7.5 Cambiar sesión
1. Con tabs (por defecto `tabs.mode: "auto"` → activas salvo `HERDR_ENV=1` o `HC_TERMINAL_ID`, `config/index.tsx:346-355`): strip horizontal de 1 línea arriba (`SessionTabs`) o rail vertical izquierdo (`tabs.layout: "vertical"`, ancho 42, `sessionTabsFitVertically` = total >= 42+64). `ctrl+tab`/`alt+down` siguiente, `ctrl+shift+tab`/`alt+up` anterior, `alt+shift+down/up` siguiente/anterior no leída, `<leader>w` cerrar, `ctrl+shift+t` reabrir, `<leader>1..9`/`ctrl+1..9` tab N, `<leader>0`/`ctrl+0` tab 10, `ctrl+i` historia hacia delante. Tabs persistidas en `tabs-<serverKey>.json` (`perServer`, `key: "sessionID"`).
2. Sin tabs: `<leader>1..9` (`session.quick_switch.N`) va a los slots fijados (`session.json` `pinned`, `ctrl+f` fija/desfija en la lista).
3. `/sessions` (alias `resume`, `continue`) o `<leader>l` → `DialogSessionList` (`dialog-session-list.tsx:28`): `DialogSelect` `Sessions` (large), placeholder `Search sessions` (debounce 150 ms), categorías `Pinned` + `Today`/fecha, footer con subruta relativa, gutter de estado (`!` permiso, `?` pregunta, spinner si running, número de slot), `ctrl+a` alterna todas las del proyecto / directorio actual, acciones `ctrl+f` pin/unpin (oculto con tabs), `ctrl+d` borrar (doble pulsación: `Press ctrl+d again to confirm`), `ctrl+r` renombrar. `Enter` fija `location` y navega `{type:"session", sessionID}`.
4. `ctrl+o` (`open.menu`) → `DialogOpen` (`dialog-open.tsx:39`): título `Open`, placeholder `Search sessions and projects…`, categorías `Sessions` (hasta `RECENT_LIMIT = 8`, footer `proyecto · <timeAgo>`, p. ej. `now`, `3m`, `2h`, `4d`) y `Projects` (footer ruta abreviada, `→` si es git); `right` sobre un proyecto abre `Project / Worktrees`, `left` vuelve, `ctrl+n` nuevo worktree. Seleccionar proyecto navega a `{type:"home", location}`.
5. `session.new` (`<leader>n`, `/new`) → `{type:"home"}` conservando agente/modelo; `session.clear` (`/clear`) cierra la tab actual y va a home; `session.deleted` del servidor: si es la actual → home + toast `Session "<title>" was deleted`.
6. Al cambiar de sesión se resetean el composer y la navegación (`index.tsx:1791-1799`); los drafts por sesión se guardan con `draft-stash.ts`.

### 7.6 Spinner y estados de espera
- **Prompt de sesión en ejecución**: `<spinner interval={40}>` con `createFrames({ color: agentColor ?? border.base, style:"blocks", inactiveFactor:0.6, minAlpha:0.3 })` (ancho 8, `holdStart` 30, `holdEnd` 9; glifos activos `■`, inactivo `⬝`) + `esc interrupt`; con animaciones off se muestra `[⋯]` estático (`component/prompt/index.tsx:2124-2139`, `ui/spinner.ts:272-329`).
- **`component/spinner.tsx` `Spinner`**: `SPINNER_FRAMES = ["⠋","⠙","⠹","⠸","⠼","⠴","⠦","⠧","⠇","⠏"]` (`spinner-frames.ts:1`), `interval 80`; fallback `⋯` / `⋯ <texto>` si `config.animations === false`.
- **Razonamiento y tools**: `Spinner "Thinking"` / `"Thinking: <title>"` mientras corre y luego `Thought…`; spinner en la fila inline o `BlockTool` mientras `streaming`/`running`; grupos de actividad con `✱`/`→`/`+`/`-` según estado.
- **Arranque**: `StartupLoading` (a los 500 ms, `zIndex 5000`, `bottom 1`, centrado, mínimo 3 s): `Spinner "Loading plugins…"` → `"Loading session…"` → `"Finishing startup…"`.
- **Reconexión**: `Reconnecting` (se muestra a los 5000 ms si `connecting`, 1000 ms si `reconnecting`; `zIndex 10000`; fondo `RGBA(0,0,0,150)`; caja ancho 48): `Spinner "Connection lost…"` o `"Restarting service…"` + texto muted `Reconnecting to the server automatically.` / `Your session will resume automatically.`.
- **Tabs**: corriendo → spinner (`TAB_SPINNERS`: dots `⠋…`, arcs `◜◝◞◟`, quadrants `◴◷◶◵`, line `|/-\`); atención permiso → `!`, pregunta → `?`; no leído → marcador `•` (`TAB_UNREAD_MARKERS`: `small-dot •`, `dot ●`, `square ▪`, `large-square ■`); error no leído en `text.feedback.error.base`; atención en `hue.accent[200]`.
- **Retry**: `⚠ Retrying in Ns · attempt N · <error>` en `text.feedback.warning.base` (cuenta atrás 1 s).
- **Toasts**: 5000 ms por defecto, pausa al hover, cola FIFO; `MigrationOverlay` arriba-derecha con spinner.

### 7.7 Interrumpir (`escape`)
1. El comando `session.interrupt` está en la capa del `Prompt` (`component/prompt/index.tsx:595-625`) y solo está `enabled` cuando `data.session.status(sessionID) === "running"` y el input está enfocado (no con autocomplete visible).
2. Si el modo es shell (`!`), `Esc` solo sale del shell mode (`:1152-1163`).
3. Primer `Esc`: `store.interrupt = 1` → `PromptInterruptStatus` muestra `esc again to interrupt` (color warning con flash `theme.decrease(warning.base, 2)`, animación 0.22 s); un temporizador de 5000 ms vuelve a 0 y cualquier cambio de estado a no-running también.
4. Segundo `Esc` dentro de la ventana: `interrupt(sessionID)` (`:438-465`):
   - `client.api.session.interrupt({ sessionID, resume: true })`.
   - Si el composer está vacío y no hay pending (`takeBack`), y la respuesta trae `interrupted: true`: espera `client.api.experimental.session.wait({sessionID})`, busca el último mensaje `user` y comprueba si hubo respuesta (assistant con texto o tool, shell, compaction, synthetic). Si no la hubo: `restorePrompt(message)`, `client.api.session.revert.stage({sessionID, messageID, files:false})`, `client.api.session.revert.commit({sessionID})` y reinyecta el prompt en el composer (`appendToSessionPrompt`, `redoable:false`).
   - Errores → toast con `errorMessage`.
5. En el servidor `session.execution.interrupted` → estado `idle` y fila `idle` (`outcome: "interrupted"`); el `AssistantFooter` añade `· interrupted`. Con diálogo abierto o sidebar estrecha abierta, `Esc` cierra antes esas capas (modal layer / `index.tsx:316-320`); con autocomplete visible oculta el popup (`prompt.autocomplete.hide`).
6. Alternativas: `ctrl+b` (`session.background`) mueve tools bloqueantes a background; `/undo` reversiona el último mensaje.

## 8. Superficies a replicar (ordenadas por visibilidad)

1. **Home**: logo ASCII (variantes por ancho), caja de prompt (`maxWidth 75`, placeholder tip aleatorio), aviso de update, footer `⊙ N MCP`, `⊙ N plugin(s) failed`, versión.
2. **Prompt composer** (Home y sesión): borde izquierdo `┃` con color de acento (color del agente o `border.base`), sombra inferior `▀` en `theme.decrease(background.raised.base)` con esquina `╹`, textarea sin borde, fila de metadata (`Agent · auto · Model Provider · variant · limit`), fila de footer (estado/ubicación/spinner + hints + contadores vivos).
3. **Transcript**: bloque de usuario con borde `┃` coloreado y chips (`skill`, `file`/`dir`), markdown del assistant, razonamiento plegable, resumen de grupos activity (`3 commands, 1 edit…`, `Explored: …`), filas de tools (`→ Read`, `✱ Glob`, `✱ Grep`, `% WebFetch`, `◈ Web Search`, `→ Skill`, `# Wrote`, `← Edit`, `$ shell`, `✓/✗ generic`), footer por assistant (`Agent · Model · duración · tok/s · interrupted`), filas de compaction/revert/notice, `Jump to latest ↓` / `Loading session history…`.
4. **Estados de espera/streaming**: spinner del prompt (`■`/`⬝` blocks, 40 ms) + `esc interrupt` → `esc again to interrupt`; spinners braille 80 ms en tools/grupos/razonamiento; `[⋯]` si animaciones off; spinner en tabs; overlays de arranque y reconexión.
5. **Permission prompt y FormPrompt**: sustituyen al prompt; `△ Permission required`, opciones `Allow once` / `Always allow` / `Reject`, pie `⇆ select · enter confirm · ctrl+f fullscreen`; `RejectPrompt` con textarea.
6. **Sidebar de sesión** (42 cols, `background.raised.base`): título shimmer, `Context`, `Limit`, `MCP`, `Todo`, `Getting started`, ruta `dir:branch`.
7. **Tabs de sesión**: strip horizontal de 1 línea o rail vertical de 42 cols; indicadores `!`, `?`, spinners, marcadores de no leído; número y título; `+` para nueva sesión; overflow `‹N`/`N›`.
8. **Composer tabs** (`Subagents`, `Shell`, `Jobs`, `Terminals`), `QueuedPromptDock` (`N queued · …`), `FindBar` (`Find in session...`, `Find · i of n`).
9. **Command palette** y **diálogos** `DialogSelect` (título/búsqueda en cabecera, categorías, fila seleccionada con `background.action.primary.focused`, marcador actual `▪`/`●`, footer de atajos) + `DialogPrompt`, `DialogConfirm`, `DialogAlert`, `DialogHelp`.
10. **Toasts** arriba-derecha (borde `┃` izquierdo y derecho del color del variant, fondo `background.raised.high`, título bold, `x`/`› acción`, `+N more`).
11. **Paneles derechos**: terminal PTY embebido (`TerminalPane`), paneles de plugin (`SessionPanel`, p. ej. `DiffViewer`), `MediaViewer`/`PiP`, `DevToolsBar`, `MigrationOverlay`.
12. **Pantalla de error** (`ErrorComponent`: `c` copiar reporte, `r` restart, `q` quit), `PluginRouteMissing`, `SessionLocationUnavailable`.
13. **Mini TUI** (`opencode mini`): scrollback + statusline de una línea con spinner de una celda y grupos `spinner · status · escape · queued · subagents · agent · model · context · provider · cost · menu`.

## 9. Notas para L.U.N.E.S. (implementación ANSI pura)

- Sustituir primitivas OpenTUI por un layout propio (`border`, `padding`, `flexDirection row/column`, `flexGrow/flexShrink`, `width/height`, `position absolute`, `zIndex` y overlays por composición de celdas). Las constantes exactas están en `ui/layout.ts` y `ui/dialog.tsx`.
- Colores: implementar `tint(base, overlay, alpha)` (`theme/color.ts:43-48`), `decrease(color, amount)` = bajar pasos en la escala `hue` (`resolve.ts:189-211`), y `ansiToRgba` para terminales sin truecolor.
- Animaciones: `config.animations ?? true` en los componentes (el ajuste `Animations` de `dialog-config.tsx:53-60` declara default `false` para mostrar el valor); cuando es `false` los spinners se convierten en `⋯` / `[⋯]` y los textos nuevos no hacen fade-in (`createFadeIn`).
- Persistencia: stores (`layout`, `tabs`, `session-list`, `system-theme`…) en `<state>/<channel>/tui/<key>.json` (`context/storage.tsx`); archivos sueltos en `<state>/`: `model.json`, `session.json`, `prompt-history.jsonl`, `prompt-stash.jsonl` (`context/local.tsx:174,533`, `prompt/history.tsx:279`, `prompt/stash.tsx:45`).
- Los plugins built-in son la fuente de verdad de qué se añade por slot (`plugin/builtins.ts:17-35`); los slots son `app`, `home.footer`, `home.footer.status`, `prompt.footer`, `prompt.footer.status`, `prompt.footer.file`, `session.composer.top`, `session.panel`, `sidebar.content`, `sidebar.footer` (`packages/plugin/src/tui/context.ts:196-208`).
