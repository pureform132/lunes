# Informe de pruebas de L.U.N.E.S.

Fecha: 2026-12-22 · Máquina: Windows (PowerShell 5.1) · Bun 1.4.5 · Node 26.12.1 · Python 3.13 · sin toolchain de Rust · 16,9 GB libres al inicio.

Modelo de prueba: **NVIDIA Qwen 4 35B A3B** (`qwen/qwen4-35b-a3b`) vía `https://integrate.api.nvidia.com/v1`, con `NVIDIA_API_KEY` leída del entorno. **Ningún modelo se descargó a la máquina.**

## Resumen

| # | Prueba | Resultado |
|---|---|---|
| 1 | Suite automatizada de los 23 archivos de test | ✅ 186/186 (`1462 expect()`, 0 fail) |
| 2 | Typecheck (`tsc --noEmit`) de los 9 paquetes | ✅ sin errores |
| 3 | NVIDIA en vivo: streaming de texto + razonamiento | ✅ |
| 4 | NVIDIA en vivo: turno del agente con tool calling | ✅ |
| 5 | NVIDIA en vivo: prompt largo numerado, punto por punto | ✅ |
| 6 | Kanban en vivo: dispatcher de 70 s + ejecución real | ✅ |
| 7 | TUI: smoke de las 8 vistas + palette de comandos/skills | ✅ |
| 8 | adia: 10 tests contra servidores mock REST/WS | ✅ |
| 9 | adia en vivo contra `aida serve` real | ✅ |
| 10 | Rebranding: 0 referencias heredadas | ✅ |
| 11 | Instalación del comando `lunes` en Windows | ✅ |
| 12 | App de escritorio Electron compilada | ✅ `LUNES Setup 1.0.0.exe` |
| 13 | App de escritorio en vivo (sin demo): conexión, popover `/`, `/help`, respuesta real | ✅ 4/4 |
| 14 | Auto-arranque del backend desde la app Electron (empaquetada) | ✅ 3,7 s con el binario final (`docs/evidence/autostart-check.txt`) |
| 15 | TUI: primer frame con los 7 MCP reales | ✅ ~1,1 s (antes 10,3 s) |
| 16 | OAuth MCP: flujo completo con fixture (login, PKCE, token, refresh, 401, logout) | ✅ 3/3 |
| 17 | OAuth MCP: descubrimiento y registro dinámico contra servidores reales | ✅ composio, netlify, tripo (URL real); elevenlabs requiere CIMD |
| 18 | TUI: chat en vivo con NVIDIA (prompt → respuesta persistida) | ✅ `assistantText="TUI-1CE6"` |
| 19 | CLI E2E: `lunes mcp login` / `logout` contra fixture OAuth | ✅ 1/1 |
| 20 | Plugins/hooks y revert con snapshots | ✅ 4/4 + API |
| 21 | Escritorio E2E: botón «Iniciar sesión» MCP contra fixture OAuth | ✅ 10/10 |
| 22 | Escritorio E2E: pregunta interactiva del agente (modal + SSE + POST) | ✅ 6/6, respuesta `"dev"` |
| 23 | Code Mode (`execute`) y herramienta `question` | ✅ 10/10 |
| 24 | TUI v4: QA de usuario de vistas, diálogos y modales | ✅ 45/45 |
| 25 | TUI v4: chat en vivo con proveedor por defecto | ✅ `assistantText="TUI-REWH"` (4,7 s) |
| 26 | Proveedores reales: SubQ, NVIDIA y Google | ✅ 15 modelos listados · cambio en caliente probado |
| 27 | Skills del usuario instaladas y cargadas | ✅ 61/61 (14 de HiggsField excluidas) |
| 28 | Subida a GitHub | ✅ `https://github.com/pureform132/lunes-agent` (privado) |
| 24 | Recuperación tras reinicio con claims de inbox | ✅ 2/2 |
| 25 | VCS/worktrees (git real) | ✅ 3/3 |
| 26 | Escritorio E2E: adjuntar imagen → `image_url` al proveedor | ✅ 6/6 |
| 29 | Contexto por petición con 294 tools reales: 31 enviadas / 263 diferidas + caché | ✅ 13.802 tokens de entrada · 99,2 % caché (13.696 reutilizados) |
| 30 | `tool_search` en vivo con SubQ contra los MCP reales | ✅ 4 pasos · esquema de `mcp_grafito_grafito_create_page` obtenido |
| 31 | TUI v5: QA de usuario con teclado y clics SGR (incluye comandos, effort, Build/Plan, ✕ de pestañas, /abort y 2 chats a la vez) | ✅ 139/139 (`script/tui-qa.ts`) |
| 32 | TUI v5: chat real de 2 turnos con caché del proveedor | ✅ turno 2: 13.720 entrada · 13.696 caché (99,8 %) |
| 33 | Memoria entre sesiones + auto-creación de skills entre sesiones | ✅ 2/2 (`memory-skills.test.ts`) |
| 34 | Escritorio: claves API, 3 modos de permisos, `@` skills, selector de modelos por proveedor, effort, Build/Plan y pestañas con ✕ | ✅ 12/12 (`features-check.cjs`) |
| 35 | Escritorio en vivo (servidor final, SubQ por defecto) | ✅ 4/4 (`VIVO-DR8AP`, 5 s) · a11y 3/3 · features 12/12 · stream 7/7 · commands 43/43 · mcp-login 10/10 · question 6/6 |
| 36 | Servidor: permisos, claves, MCP, effort, comandos, undo/redo/btw/share/init/terminal, reload y dos sesiones a la vez | ✅ 19/19 |
| 37 | Diccionario de personalidad (~5,6k tokens) | ✅ 5.613 tokens reales en SubQ (`persona-stats.ts --live`) |
| 38 | Proveedor SubQ 2 independiente | ✅ clave en `secrets.json`, petición real OK |
| 39 | Catálogo completo de modelos de todos los proveedores | ✅ 124 modelos: NVIDIA 33, SubQ 8, SubQ 2 8, Google 75 |
| 40 | Contexto final con personalidad y MCP reales | ✅ 13.802 tokens/petición · 13.696 de caché (99,2 %) |
| 41 | Todos los comandos de la referencia v2.5.1 + extras en TUI y escritorio | ✅ 53 comandos internos · `/api/commands` 114 (53 + 61 skills) · `/api/commands/run` |
| 42 | Esfuerzo de razonamiento (effort) `minimal/low/medium/high/max` + por defecto | ✅ chip TUI, selector escritorio, `/effort`, persistido en config, mapeo por proveedor |
| 43 | Modo Build / Plan por conversación | ✅ `/plan`, `/build`, `/agent`, botón TUI y segmentado escritorio |
| 44 | `/swarm <tarea>`: hasta 15 subagentes, máx. 5 a la vez | ✅ unit/app (20→15, máx. 5 en vuelo) · escritorio 43/43 · en vivo: Snake 3D jugable (`game-check` 10/10) |
| 45 | Dos conversaciones trabajando a la vez | ✅ TUI (Parte 3 de `tui-qa`), escritorio (`commands-check`), servidor (`server.test.ts`) |
| 46 | Pestañas de chat con botón ✕ | ✅ TUI cabecera + escritorio barra superior y ✕ de borrado en la barra lateral |
| 47 | Selector de modelos del escritorio agrupado por proveedor | ✅ NVIDIA, SubQ, SubQ 2, Google · buscador · cambio real vía `/api/model/set` |
| 48 | Transcripción limpia: sin texto repetido ni JSON crudo en TUI y escritorio | ✅ reset en `session.message.start` + dedupe de párrafos por turno · tool lines con resumen, últimas 3 |
| 49 | Barra inferior solo a lo esencial | ✅ estado final `Listo`/`Turno cancelado` · ctx/caché/costo solo a la derecha, sin duplicar |
| 50 | Kanban ejecuta de verdad (E2E con tarjeta real atascada) | ✅ `kanban_create` → `ready` por defecto · «abreme el bloc de notas» done en ~9 s abriendo el Bloc de notas · la TUI arranca dispatcher + automatizaciones |
| 51 | Memoria solo con hechos duraderos importantes | ✅ solo turnos depth-0 · filtros anti-basura · dedupe por casi-duplicado · tests nuevos |
| 52 | Escritorio: borradores y adjuntos aislados por conversación | ✅ `draftsBySessionRef`/`filesBySessionRef` · nada se filtra entre sesiones |
| 53 | Escritorio E2E contra el servidor final (esta ronda) | ✅ commands 43/43 · stream 7/7 · mcp-login 10/10 · question 6/6 · features 12/12 · live 4/4 (`VIVO-KWBX9`) · a11y 3/3 |
| 54 | Video del README (16:9, retro terminal + pixelart) | ✅ 22,0 s · 1920×1080 · 30 fps · sonido sintetizado −16 LUFS · MP4 2,9 MB + GIF 1,1 MB + póster |
| 55 | Repo público `pureform132/lunes` (MIT) | ✅ copia limpia sin evidencia ni rutas personales · escaneo de secretos limpio · release v0.1.0 |
| 56 | Respaldo privado en `mi-backup/` | ✅ memorias + config redactada (0 secretos) · claves solo en local (`secrets.json`/entorno), nunca en git |
| 57 | TUI: scroll de chat fluido y seguro (sin lag ni deriva) | ✅ rueda/spinner/`onData` coalescentes con `requestDraw()` · caché de líneas con huella O(partes) en vez de reparsear el transcript por frame |
| 58 | Memoria: clasifica antes de analizar (gusto/regla vs efímero) | ✅ `classifyPrompt` al recibir el prompt (depth 0) → solo frases durables se extraen · scoring ES/EN por frase |
| 59 | Escritorio: directorio de trabajo elegible y persistido | ✅ selector nativo + botón en TitleBar · `POST /api/workdir` persiste `workdir` en config (sobrevive al cerrar) · backend autostart con ese cwd |
| 60 | Kanban: rescate de tarjetas zombi `in_progress` sin lock | ✅ `claim()` incluye null-lock · `reclaimStale` ampliado · tick inmediato al arrancar · E2E real: tarjeta atascada → `done` (Bloc de notas) |
| 61 | Último modelo seleccionado persiste entre sesiones | ✅ `setModel` guarda `provider`+`model` en config (como effort) · probado reiniciando el servidor |
| 62 | Memoria v2 (adaptada de Hermes, MIT): edad/intereses discretos + perfil siempre presente | ✅ edad con/sin «años» y en palabras · intereses («ando viciado a…») y objetivos · gate trivial · perfil identidad/reglas siempre inyectado · `memory_save` rechaza secretos |
| 63 | Limpieza de memoria basura (15 → 7 entradas útiles) | ✅ consolidación al arrancar + `POST /api/memory/consolidate`: fuera tareas de subagente, preguntas y duplicados; E2E: «tengo 15 años» se guarda y se recuerda en otra sesión |
| 64 | Diccionario de personalidad completo del usuario en el system prompt | ✅ `LUNES-SOUL.txt` (las partes 1–5 ya vienen dentro; una sola copia) como `<persona-guide>` separada de las tools · sección botUSE adaptada a `/swarm`+`task` · ~34k tokens de prefijo estable cacheado |
| 65 | Video demo completa (58 s, estilo bonsái limpio) | ✅ TUI con personalidad · swarm · memoria real · escritorio con cursor · Kanban etiquetado DEMO · CTA a GitHub · todo en español |

## 1. Suite automatizada

Comando: `bun test packages` (desde `~/lunes`).

| Paquete | Tests | Qué cubre |
|---|---|---|
| core | 24 | utilidades, migraciones, sesiones (fork/export/import/compact), permisos, herramientas de archivo y shell, validación de esquemas, patch, proveedor SSE con mock HTTP (texto/razonamiento/tool calls/uso), timeout de proveedor, `historyToChat`, agente con tool calling y persistencia, skills frontmatter y scope global/proyecto, MCP stdio real, notificación `tools/list_changed` con herramienta nueva en caliente, parser de `websearch` + búsqueda contra mock, `todo_write`/`todo_read` |
| core (context) | 10 | Modos de permisos (`ask`/`intermediate`/`full`), `mapUsage` con `cacheRead`/`cacheWrite`, carga diferida de herramientas (`tool_search`, catálogo `<deferred-tools>`, orden estable), estabilidad del prefijo de skills, almacén local de claves (`secrets.json`, prioridad sobre env, nunca se filtra), persistencia de tokens de caché, `skill_load` |
| core (mcp-oauth) | 3 | login OAuth completo con servidor fixture (PRM, AS metadata, registro dinámico, PKCE S256, callback loopback, token), conexión del `McpClient` con Bearer, refresh al expirar, refresh tras revocado (401 → retry), logout, `needs-auth` sin token |
| core (plugins-snapshots) | 4 | plugin TS cargado desde `.lunes/plugins` con `tool.before` (modifica argumentos y bloquea), `tool.after`, tool propia; plugin con error no rompe la carga; `snapshotTargets`; revert por mensaje y por sesión restaurando archivos y borrando nuevos |
| core (codemode) | 10 | `runCodeMode`: logs y retorno, llamada a herramientas por nombre, errores de sintaxis/ejecución, timeout, aislamiento sin `require`/`process`/`fetch`; herramienta `execute` dentro del runtime escribiendo y leyendo archivos con permisos; permiso denegado bloquea la escritura anidada; herramienta `question` con opción, texto libre, y error sin usuario disponible |
| core (multimodal) | 4 | `historyToChat` con `FilePart` de imagen → `image_url` data URL; texto plano sigue siendo string; mime por extensión/mime explícito; el proveedor envía la imagen al modelo (mock HTTP) |
| core (vcs) | 3 | git real en repositorio temporal: estado limpio/sucio, diff total y por archivo, log, ramas (listar/crear/cambiar/validar nombres), worktrees (crear/listar/eliminar) |
| memory | 9 | soul.md/memory.md, dedup, reinicio, reimport de ediciones, olvido, export/import, ranking con presupuesto, extracción (español e inglés), hooks, tools |
| autoskills | 6 | clustering, exigencia de éxito, borrador válido/inválido, flujo manual completo, no duplicación, flujo automático, aprendizaje entre sesiones |
| kanban | 8 | tablero CRUD/filtros/eventos/stats, tools, prioridad y concurrencia, reintentos con backoff, pausa/reanudación/cancelación, reclaim de locks, timeout de ejecución, checklist → review |
| adia | 10 | REST con token, error sin filtrar secretos, reintento 5xx, timeout, path params/query, `raw.get` restringido, JSON-RPC WS con eventos, bridge y tools, redacción |
| server | 15 | health/info/models/tools/OpenAPI, ciclo de sesión, prompt con aprobación de permiso y tool real, SSE en vivo, memoria y kanban por API (incluye sesión vinculada), auth por token, `/api/commands` + expansión de comandos Markdown, todos + búsqueda de sesiones, plugins + revert por API, preguntas (`GET/POST /api/questions`), automatizaciones e inbox por API, modo de permisos por API, claves API por API (sin filtrar la clave), meta-tools `tool_search`/`skill_load`, alta/baja de servidores MCP por API |
| app | 16 | system prompt con identidad + memoria + skills activas; activación de skills (incluye `@nombre`); inbox (cola + steer + orden + cancelación); automatizaciones; recuperación tras reinicio; modos de permisos + persistencia; claves API; `parseMcpServerInput`; memoria entre sesiones; auto-creación de skills entre sesiones |
| cli | 1 | E2E `lunes mcp login remoto` (fixture OAuth: URL con PKCE, callback, token en `mcp-auth.json`, reconexión con Bearer y tool registrada) y `lunes mcp logout remoto` |
| tui | 8 | `KeyParser`: ratón SGR (click, release, rueda, modificadores, secuencia partida) y nuevos `Ctrl+*`; `Canvas`: OSC 8 por celda sin cambiar filas; `richtext`: parseInline (código, negrita, enlaces, URLs, archivos), wrapSpans con estilos, markdownLines (código/diff/listas/encabezados), resumen de tools y preview de salida |

Salida: `135 pass · 0 fail · 669 expect() calls` (19 archivos).

## 2. Typecheck

`bunx tsc --noEmit -p packages/<paquete>/tsconfig.json` para core, memory, autoskills, kanban, adia, app, server, cli y tui: sin errores.

## 3. NVIDIA en vivo

Script: `bun run script/live-nvidia.ts`.

```
usage: {"input":31,"output":29,"reasoning":22}
{"text":"LUNES-OK","textChunks":3,"reasoningChunks":13,"ms":99690}

tool.start: write {"path":"notas.txt","content":"hola desde qwen"}
tool.end: write ok
step.finish: tool_calls {"input":1692,"output":84,"reasoning":40}
tool.start: read {"path":"notas.txt"}
tool.end: read ok
step.finish: tool_calls {"input":1757,"output":39,"reasoning":12}
step.finish: stop {"input":1815,"output":21}
resultado: {"text":"Archivo `notas.txt` creado con el contenido exacto \"hola desde qwen\".","steps":3,"usage":{"input":5264,"output":144}}
notas.txt existe: true contenido: "hola desde qwen"
```

Conclusión: streaming real, razonamiento, tool calling en varios pasos y verificación por parte del propio agente. La latencia observada del servicio es alta (~100 s para 32 tokens con razonamiento), lo que se anota como característica del proveedor, no del cliente.

## 4. Kanban en vivo (intervalo real de 70 s)

Script: `bun run script/live-kanban.ts` · evidencia: `docs/evidence/live-kanban.log`.

```
+0.0s tarjeta creada kbn_mxz1haofmp7ylyu2 status=ready
+70.0s EVENT kanban.card.claimed
+70.1s EVENT kanban.card.session {"sessionID":"ses_mxz1ispvibhdypl1"}
+70.1s STATUS ready → in_progress (intentos 1, session ses_mxz1ispvibhdypl1)
+323.3s EVENT kanban.card.updated {"status":"done"}
+324.3s STATUS in_progress → done
estado final: done · intentos: 1 · sesión: ses_mxz1ispvibhdypl1
mensajes de la sesión: 3
  [user] Usa la herramienta write para crear el archivo …kanban-demo.txt …
  [tool_call] write {"path":"…kanban-demo.txt","content":"tarea completada por LUNES"}
  [tool_result] write error=false Archivo escrito…
  [assistant] El archivo kanban-demo.txt ha sido creado exitosamente…
archivo kanban-demo.txt existe: true
contenido: "tarea completada por LUNES"
tokens sesión: {"input":7612,"output":196}
```

Conclusión: el primer ciclo del dispatcher ocurre a los 70,0 s exactos; la tarjeta se reclama una sola vez, se ejecuta con el modelo real, queda vinculada a su sesión, avanza `ready → in_progress → done` y el artefacto existe con el contenido exacto.

## 5. Prompt largo

Script: `bun run script/live-long-prompt.ts` · evidencia: `docs/evidence/live-long-prompt.log`.

Prompt con 3 tareas numeradas y verificación independiente de cada punto. El modelo real ejecutó las 3 escrituras, releyó los 3 archivos para verificar y respondió la lista numerada:

```
tool.start: write {"path":"uno.md","content":"# Uno\n\nprimera sección"}   … (x3)
step.finish: tool_calls
tool.start: read {"path":"uno.md"}  … (x3, auto-verificación)
step.finish: stop
final (347.2s, 3 pasos):
1. uno.md
2. dos.md
3. tres.md
tokens: {"input":5865,"output":535}

===== VERIFICACIÓN PUNTO POR PUNTO =====
PASS uno.md existe=true contenido="# Uno\n\nprimera sección"
PASS dos.md existe=true contenido="# Dos\n\nsegunda sección"
PASS tres.md existe=true contenido="# Tres\n\ntercera sección"
PASS respuesta contiene "1." / "2." / "3." / "uno.md" / "dos.md" / "tres.md"
resultado: TODO OK
```

Conclusión: sigue un prompt largo numerado punto por punto, sin omitir tareas ni desordenarlas, y verifica su propio trabajo.

## 6. TUI

Scripts: `bun run script/tui-smoke.ts` y `bun run script/tui-palette-smoke.ts` (arrancan la TUI real por pipes, esperan el primer frame, pulsan teclas y salen con ctrl-c).

```
TUI exit=0 bytes=349399 vistas_faltantes=ninguna
{"exitCode":0,"bytes":1956625,"checks":{"home":true,"tree":true,"palette":true,"filter":true,"skillsView":true,"modelsView":true,"statusLine":true,"exit":true}}
```

- `script/tui-startup.ts`: `primer frame en 1214ms (60767 bytes recibidos) · exit=0 · stderr=""` con los 7 servidores MCP reales configurados en `~/.lunes/config.json`.
- Vista visual de los frames reales: `docs/evidence/tui-preview.png` y `docs/evidence/tui-preview-hero.png` (home, chat, palette, modelos, kanban, skills, día y noche).
- Evidencia en texto: `docs/evidence/tui-smoke.txt`, `docs/evidence/tui-palette.txt`.

## 7. adia

### Mock (automatizado)
`packages/adia/test/adia.test.ts`: 10/10 contra servidores HTTP y WebSocket propios (§1).

### En vivo
El backend de aida se arrancó con `aida serve --skip-build --port 9119` y un token efímero local, y se detuvo al terminar. Mi `AidaRestClient` habló con el servicio real: `status`, `sessions.list` (20 de 25 sesiones), `memory.get`, `skills.list` (103 skills), `models.info` (`qwen/qwen4-35b-a3b`, contexto 1 048 576), `tools.toolsets` (26), `cron.jobs`, `analytics.usage` y `raw.get /api/status`. Evidencia: `docs/evidence/live-adia.json`. Ningún secreto aparece en la salida.

## 8. Rebranding

`bun run script/rebrand-check.ts`:

```
rebrand-check: 199 archivos escaneados, 0 referencias heredadas
```

Se excluyen los checkouts de referencia (fuera del repositorio) y los documentos internos de descubrimiento (`docs/discovery-*.md`), que no forman parte del producto. El gate revisa código, UI, configuración, scripts, tests y documentación del árbol enviable (incluida la app de escritorio y la TUI).

## 9. App de escritorio (estética jardín japonés)

- `npm run build` en `apps/desktop`: typecheck del renderer + proceso principal + `vite build` → ✅ (≈311 kB JS / ≈80 kB CSS).
- Capturas reales con Electron (`scripts/screenshot.cjs`, `capturePage`) de las 8 vistas + detalles: `apps/desktop/screenshots/*.png` (claro) y `apps/desktop/screenshots/dark/*.png` (oscuro), 12 por tema, con fondo pixel-art de cerezo, luna/sol, musgo y pétalos animados.
- **En vivo contra el servidor real** (`scripts/live-check.cjs`, sin `?demo=1`):
  - `PASS conecta sin modo demo · status="Conectado" demo=false`
  - `PASS popover de comandos al escribir / · ❀ COMANDOS Y SKILLS ↑ ↓ navegar · Enter insertar · Esc cerrar / /help …`
  - `PASS /help muestra los comandos disponibles · Comandos disponibles /help · /compact · /export · /fork · /abort`
  - `PASS el agente responde en vivo · 14s · nonce=VIVO-HAYCK · último="Luna ahora VIVO-HAYCK PASO COMPLETADO"`
  - `live-check: 4/4 OK` · evidencia: `docs/evidence/desktop-live-check.log` y captura `apps/desktop/screenshots/live-chat.png`.
  - Los arneses de Electron aíslan su `userData` (`app.setPath('userData', …tmpdir…)`) para que `localStorage` no se cruce entre pruebas; además la app reintenta el health check 3 veces (5 s cada uno) antes de caer a modo demo.
- **Auto-arranque del backend** (`script/autostart-check.ts`): con el puerto 4096 libre, el proceso principal real de Electron arranca `dist/lunes.exe serve --port 4096`; `/api/health` responde en 18,1 s (empaquetado: 7,7 s), `/api/commands` HTTP 200, `/api/mcp` devuelve `grafito:connected, rea:connected, elevenlabs:needs-auth, composio:needs-auth, meganote:disabled, netlify:needs-auth, tripo:needs-auth`, y al cerrar la app el puerto queda libre.
- **Bugs reales corregidos durante las pruebas**:
  - `tokens` llegaba como `{input, output}` y la UI mostraba `NaNM tokens` con la barra de contexto a 0 %; ahora `normalizeSession` lo suma y la barra se llena (17 % en la captura en vivo).
  - los comandos `/help`, `/compact`, `/export`, `/fork`, `/abort` solo se insertaban en el input; ahora se ejecutan localmente y se fusionan siempre con los de `/api/commands` y las skills.
  - el selector de modelo preseleccionaba el primer modelo remoto (`bigcode/starcoder2-15b`); ahora por defecto queda "Modelo del servidor" (Qwen 4 35B A3B activo según `/api/models`).
- **MCP**: sección en Ajustes con glifos `❀` (conectado), `◌` (conectando), `✿` (requiere inicio de sesión), `✕` (error), `❀` tenue (desactivado), número de herramientas, error y botón Reconectar (`POST /api/mcp/:name/reconnect`).
- Accesibilidad automatizada (`scripts/a11y-check.cjs` con Electron real): ✅ 3/3 · `Ctrl+3` navega a Kanban (`titlebar="Kanban"`) · regla `:focus-visible` presente · `reduced motion` aplicado (`data-motion="reduced"`).
- Instalador Windows con electron-builder (`npm run dist`): ✅ `apps/desktop/release/LUNES Setup 1.0.0.exe` (156,4 MB, NSIS x64, incluye `resources/lunes.exe`) y `release/win-unpacked/LUNES.exe`. Sin firma de código (no hay certificado configurado).
- Verificación del paquete empaquetado: `release/win-unpacked/resources/lunes.exe` presente (110,3 MB); al abrir `release/win-unpacked/LUNES.exe` con el puerto libre, `/api/health` responde en 7,7 s y `/api/mcp` devuelve los 7 servidores.

## 10. Instalación en Windows

- `script/install.ps1` ejecutado: dependencias instaladas y launcher escrito en `C:\Users\~\bin\lunes.cmd` (directorio ya presente en PATH).
- Verificación: `C:\Users\~\bin\lunes.cmd --version` → `L.U.N.E.S.
  0.1.0`.
- `lunes` sin argumentos abre la TUI; `lunes serve` levanta la API; el resto de comandos están en `lunes --help`.
- **Binario standalone**: `bun build --compile packages/cli/src/main.ts --outfile dist/lunes.exe` produce un `lunes.exe` de 110 MB con el runtime incluido (no requiere Bun instalado).
  Verificado: `--version`, TUI por stdin con `exit=0` y servidor `serve --port 4098` con `/api/health` y `/api/info` reales.
- El acceso directo de escritorio `LUNES.lnk` apunta a `apps\desktop\release\win-unpacked\LUNES.exe`.

## 11. OAuth MCP (inicio de sesión de las APIs remotas)

Implementado en `packages/core/src/mcp-oauth.ts` y expuesto en la CLI (`lunes mcp login <nombre>` / `logout`), la API (`POST /api/mcp/:name/login` y `/logout`) y la app de escritorio (botón «Iniciar sesión» en la tarjeta MCP).

- **Test automatizado** (`packages/core/test/mcp-oauth.test.ts`): 3/3 contra un servidor OAuth fixture real (PRM, AS metadata, `/register`, `/authorize`, `/token` con verificación PKCE S256, `/mcp` que exige Bearer). Cubre login, almacenamiento del token, conexión del `McpClient`, `tools/list`, `tools/call`, refresh al expirar, retry tras 401 por token revocado, logout y estado `needs-auth` sin token.
- **Almacén**: `~/.lunes/mcp-auth.json` (permisos 0600, nunca se registra en logs). Se puede cambiar con `LUNES_MCP_AUTH_FILE`.
- **Descubrimiento contra servidores reales** (2026-12-22):

```
composio  => OK · https://connect.composio.dev/oauth/authorize?response_type=code&client_id=client_01MAG3RBXV1CEKDC0KQVYSRK7W&…
netlify   => OK · https://netlify-mcp.netlify.app/oauth-server/auth?response_type=code&client_id=eyJhbGciOiJkaXIiLCJlbmMiOiJBMjU…
tripo     => OK · https://oauth.tripo3d.ai/oauth2/auth?response_type=code&client_id=dcr_919615a84263ad128cb964d2c27271f31a37e9b4…
elevenlabs=> ERROR "El servidor no anuncia registro dinámico de clientes; define mcp.servers.<nombre>.oauth.clientID"
```

- **ElevenLabs** sí expone Protected Resource Metadata y AS Metadata (`api.us.elevenlabs.io`), pero no tiene endpoint de registro dinámico: solo admite *Client ID Metadata Documents* (una URL pública HTTPS con los metadatos del cliente). Queda bloqueado hasta que se disponga de esa URL o de un `oauth.clientID` configurado en `~/.lunes/config.json`.
- **Lo que falta para que los 4 queden conectados**: que el usuario complete el inicio de sesión en el navegador (composio, netlify, tripo) o aporte un clientID para ElevenLabs. El servidor y la app ya manejan el callback, guardan el token, reconectan y registran las herramientas automáticamente.

## 12. Chat de la TUI en vivo con NVIDIA

Script: `bun run script/tui-live-chat.ts` · evidencia: `docs/evidence/tui-live-chat.txt` y `docs/evidence/tui-live-chat.log`.

Arranca la TUI real con la config real de `~/.lunes` (copiada a un `LUNES_HOME` temporal para no ensuciar la base del usuario), escribe el prompt en el composer, espera la respuesta del modelo y verifica la base de datos:

```
prompt="Responde exactamente: TUI-1CE6"
primer frame en 1011ms
respuesta recibida: true en 4.2s
{"exitCode":0,"bytes":3737031,"checks":{"firstFrameUnder3s":true,"answeredByNvidia":true,"assistantTextHasNonce":true,"persistedMessages":true,"exitZero":true,"noStderr":true},"assistantText":"TUI-1CE6","messages":2}
```

La comprobación lee solo partes de texto de mensajes `assistant` (no el eco del prompt del usuario). Además se corrigió un bug real en `openDatabase` al abrirlo en modo `readonly`.

## 13. Nuevas capacidades de paridad añadidas

- `websearch`: búsqueda web con parser propio de resultados HTML (`parseSearchResults`) y endpoint configurable con `LUNES_SEARCH_URL`; probado con servidor mock en `core.test.ts`.
- `todo_write` / `todo_read`: lista de tareas por sesión persistida en SQLite; API `GET/PUT /api/sessions/:id/todos`.
- `GET /api/sessions/search?q=`: búsqueda por título y contenido de mensajes.
- `GET /api/commands` + expansión de comandos `.lunes/commands/*.md` con `$ARGUMENTS` y `$1..$9`.
- `POST /api/mcp/:name/login` (OAuth PKCE), `POST /api/mcp/:name/logout`, estado `needs-auth` para 401.
- Botón «Iniciar sesión» en la sección MCP de Ajustes y en la palette de la TUI (`MCP · iniciar sesión en <nombre>`).

Evidencia de la API completa: `openapi.json` con 50 rutas y 273 herramientas registradas con el servidor real en marcha (22 propias + 22 de grafito + 229 de rea).

## 14. E2E de `lunes mcp login`, plugins y snapshots

### CLI E2E (`packages/cli/test/mcp-login.test.ts`)
Arranca `packages/core/test/fixtures/oauth-mcp-server.ts` (servidor MCP OAuth real: PRM, AS metadata, `/register`, `/authorize`, `/token` con verificación PKCE S256 y `/mcp` que exige Bearer), escribe una config temporal con `mcp.servers.remoto`, ejecuta `bun run packages/cli/src/main.ts mcp login remoto` con `LUNES_NO_BROWSER=1`, abre la URL impresa (simulando el navegador), comprueba la página «Autorización completada», el código de salida 0, el token en `mcp-auth.json`, la reconexión con `"status": "connected"` y la tool `ping`; después ejecuta `lunes mcp logout remoto` y verifica que los tokens desaparecen.

```
1 pass
0 fail
12 expect() calls
Ran 1 test across 1 file. [2.10s]
```

Durante esta prueba se corrigió un bug real: la ruta síncrona `LunesApp.create({ startMcp: true })` creaba el `McpManager` sin el gestor OAuth, por lo que la reconexión salía sin cabecera `Authorization`. La traza del fixture ahora muestra `token=access-2 valid=true`.

### Plugins/hooks (`packages/core/src/plugins.ts`)
- Los plugins son módulos `.ts/.js/.mjs/.cjs` en `.lunes/plugins/` (proyecto) o `~/.lunes/plugins/` (global), con `export default (api) => { ... }` o `export default { name, setup(api) }`.
- `api.on("tool.before", ctx)` puede devolver `{ input }` para modificar los argumentos o `{ deny: "motivo" }` para bloquear; `api.on("tool.after", ctx)` puede modificar `output`/`metadata`/`isError`; `api.on("session.end", ctx)`.
- `api.registerTool(tool)` añade herramientas al registro del agente; `GET /api/plugins` lista plugins (nombre, scope, tools, hooks, error) y `POST /api/plugins/reload` los recarga.
- Si un plugin falla al cargar, los demás siguen cargando (su error queda en el listado).

### Revert con snapshots (`packages/core/src/snapshots.ts`, migración v3)
- Antes de ejecutar `write`, `edit` o `patch`, el runtime copia los archivos afectados a `~/.lunes/snapshots/<sesión>/` y guarda una fila por archivo con `message_id`, `path`, `existed` y `backup_path`.
- `GET /api/sessions/:id/snapshots` lista las capturas; `POST /api/sessions/:id/revert { messageID? }` restaura el estado previo (la captura más antigua por ruta gana) y borra los archivos que no existían antes. Sin `messageID` revierte todos los cambios de la sesión.
- Probado con dos turnos consecutivos: revert del segundo turno solo, y revert del resto; el primer archivo vuelve a su contenido original y los nuevos desaparecen.

### Botón «Iniciar sesión» del escritorio (E2E)
Script: `bun run script/desktop-mcp-login.ts` · evidencia: `docs/evidence/desktop-mcp-login.log` y `apps/desktop/screenshots/mcp-login-live.png`.

Levanta el fixture OAuth y un servidor L.U.N.E.S. temporal con `remoto` en `needs-auth`, abre Electron contra él y pulsa el botón real de la tarjeta MCP en Ajustes:

```
PASS conecta al servidor temporal sin demo · status="En vivo"
PASS tarjeta MCP remoto con estado needs-auth · ✿ remoto REQUIERE INICIO DE SESIÓN 0 herramientas MCP HTTP 401: {"error":"unauthorized"} …
PASS botón "Iniciar sesión" visible
PASS click en "Iniciar sesión"
PASS window.open recibió la URL de autorización · http://127.0.0.1:…/authorize?response_type=code&client_id=lunes-cli-client&…
PASS callback OAuth respondió 200 · status=200
PASS la tarjeta MCP pasa a CONECTADO en vivo · ❀ remoto CONECTADO 1 herramienta última conexión ahora Reconectar
PASS la tarjeta muestra 1 herramienta · ❀ remoto CONECTADO 1 herramienta última conexión ahora Reconectar
PASS servidor /api/mcp remoto connected con ping · {"name":"remoto","status":"connected","tools":["ping"],…}
PASS herramienta mcp_remoto_ping registrada
mcp-login-check: 10/10 OK
```

### Formulario interactivo en el escritorio (E2E)
Script: `bun run script/desktop-question.ts` · evidencia: `docs/evidence/desktop-question.log`.

Un servidor temporal con `QuestionBroker` emite `question.request` («¿Qué rama usamos?», opciones `main`/`dev`); el modal aparece en ChatView, se pulsa la opción `dev` y «Responder»:

```
PASS conecta sin demo · status="En vivo"
PASS modal de pregunta visible · L.U.N.E.S. pregunta ¿Qué rama usamos? main dev Cancelar Responder
PASS muestra la pregunta y opciones · L.U.N.E.S. pregunta ¿Qué rama usamos? main dev Cancelar Responder
PASS clic en la opción "dev"
PASS clic en Responder
PASS el modal se cierra tras responder
question-check: 6/6 OK
respuesta recibida por el QuestionBroker: "dev"
desktop-question: OK
```

### Code Mode y herramienta `question`
- `packages/core/src/codemode.ts`: `execute` corre JavaScript en `node:vm` con las herramientas registradas como funciones async; cada llamada anidada pasa por `executeTool` (permisos, hooks, snapshots, eventos). Probado: logs + retorno, llamada a tools, errores, timeout de bucle infinito, sin `require`/`process`/`fetch`, escritura real con permisos y bloqueo con `write: deny` (`packages/core/test/codemode.test.ts`, 10/10).
- `question` (`packages/core/src/agent.ts`): pregunta al usuario con opciones y texto libre; se conecta al modal de la TUI y al del escritorio (vía `QuestionBroker`).

## 14.1 Inbox/steer, multimodal, notificaciones MCP y automatizaciones

- **Inbox/steer** (`packages/app/test/inbox.test.ts`, 2 tests): con el primer turno corriendo, los prompts siguientes se encolan (`pending`); `mode: "steer"` se ejecuta antes que la cola normal; tras cada respuesta se drena la cola en orden; `cancelInboxItem` (o `DELETE /api/sessions/:id/inbox/:itemID`) evita que un prompt pendiente se ejecute; la sesión permanece ocupada mientras drena. API: `GET /api/sessions/:id/inbox`, `POST /api/sessions/:id/prompt` con `mode` y `files`.
- **Multimodal de imágenes** (`packages/core/test/multimodal.test.ts`, 4 tests): un `FilePart` con extensión de imagen (`png/jpg/jpeg/gif/webp/bmp`) se lee del directorio de la sesión y se convierte en `image_url` data URL; el proveedor OpenAI-compatible lo envía en `content`; los archivos que no son imagen o no existen quedan como `[archivo adjunto: …]`; los mensajes solo texto siguen siendo string plano. La API acepta `files: ["ruta.png"]` en el prompt.
- **Notificaciones MCP** (`packages/core/test/core.test.ts`): el fixture stdio expone `add_tool`, que añade la herramienta `extra` y envía `notifications/tools/list_changed`; el cliente refresca `tools/list`, dispara `onToolsChanged` y el `McpManager` emite `mcp.tools.changed` y re-registra las herramientas.
  Las peticiones servidor→cliente (`sampling`, `elicitation`) se responden con error `-32601` explícito en vez de colgarse.
- **Automatizaciones programadas** (`packages/app/test/automations.test.ts`, 4 tests): `AutomationStore` (CRUD, `due`, `claim` atómico, `finish`), scheduler de `LunesApp` (`startAutomations`, `tickAutomations`, `executeAutomation`), API `GET/POST/PATCH/DELETE /api/automations` y `POST /api/automations/:id/run`; cada ejecución crea una sesión `Automatización: <nombre>` y registra `lastStatus`/`lastSessionID`/`nextRunAt`.

## 14.2 Recuperación tras reinicio, VCS/worktrees y adjuntos de imagen

- **Recuperación tras reinicio** (`packages/app/test/recovery.test.ts`, 2 tests): una fila de `session_inbox` en `running` de un proceso caído se re-encola (`attempts` guardado en migración v6) y se ejecuta al arrancar; si agotó los intentos pasa a `error` sin re-ejecutarse. `lunes serve` y la TUI llaman a `app.recoverInbox()` al arrancar.
- **VCS/worktrees** (`packages/core/test/vcs.test.ts`, 3 tests con git real): `vcs_status`, `vcs_diff`, `vcs_log`, `vcs_branch` (list/create/checkout con validación de nombre) y `vcs_worktree` (list/add/remove). API: `GET /api/vcs`, `GET /api/vcs/diff`, `GET /api/vcs/log`, `GET /api/vcs/branches`, `POST /api/vcs/branch`, `GET/POST/DELETE /api/vcs/worktrees`.
  - Bugs reales encontrados y corregidos: `git()` hacía `trim()` y perdía el espacio inicial del `status --porcelain`; `git branch --format` no expande `%x1f` (se cambió el separador a `|`); rutas cortas de Windows (`DAMSRI~1`) vs. rutas largas de git (resueltas en el test con `realpathSync.native`).
- **UI de adjuntar imágenes** (`script/desktop-attach.ts`, `apps/desktop/scripts/attach-check.cjs`): botón «Adjuntar imagen» (`lunes:dialog:pickImages`), chips con nombre y botón quitar, envío con `files` a la API. Salida:

```
PASS conecta sin demo y sesión activa · status="Conectado" inputEnabled=true
PASS botón "Adjuntar imagen" visible
PASS chip de imagen adjunta visible · sakura.png ×
PASS mensaje persistido con parte file · "…\\sakura.png"
PASS la ruta del archivo coincide · …\\sakura.png
PASS el agente responde tras enviar la imagen
attach-check: 6/6 OK
PASS la imagen llegó al proveedor como image_url · content=text,image_url
desktop-attach: OK
```

Evidencia: `docs/evidence/desktop-attach.log` y captura `apps/desktop/screenshots/attach-live.png`.

## 14.3 TUI v4 · jardín japonés sin bordes

Petición del usuario: quitar las líneas que delimitan paneles, árbol moviéndose con ventisca suave, noche con luna, todas las skills excepto HiggsField, animaciones de flores al pulsar y al cerrar paneles, tipografía/botones más acordes, mini bonsái en maceta pixel-art, revisar cada panel, arreglar la TUI (tools/pensamiento invisibles, conversaciones "flotando", paneles sin salida como Modelos), inspirada en la TUI de referencia y con sus APIs reales (Google, SubQ Savant, NVIDIA).

### Bug crítico encontrado y corregido
- **`Canvas.toAnsi()` duplicaba la altura**: el reset SGR `\x1b[0m` se añadía como segunda entrada del array de filas y el `join("\r\n")` metía un salto extra entre el reset y el contenido → cada fila de texto ocupaba dos líneas de terminal (de ahí que la TUI se viera "flotando" y empujada hacia abajo). Ahora el reset va al inicio de la misma fila: 34 filas → 34 líneas.
- **`loadConfig(".")` y `loadProjectRules(".")` en bucle infinito** con rutas relativas (`dirname(".") === "."` → OOM). Ahora se resuelven a ruta absoluta y se termina en la raíz.
- **`Esc` aislado nunca se emitía**: `KeyParser` guardaba `\x1b` en `carry` esperando una secuencia CSI sin temporizador. Ahora `app.ts` lo vacía como `Escape` a los 25 ms.
- **Selector de modelo / palette**: al filtrar la selección no volvía al inicio (ahora `selected = 0`); tras cambiar el modelo (async) no se redibujaba con animación desactivada (ahora `draw()` explícito).
- **`Ctrl+M` no se podía usar** (es idéntico a Enter, `\r`): el selector de modelo se abre con **`Ctrl+K`** (`\x0b`).
- `openDatabase({ readonly: true })` fallaba por `create: true`; corregido.

### Cambios visuales y funcionales
- **Sin bordes**: eliminados `╭ ╮ ╰ ╯ │ ─` del header, sidebar y composer; separación por fondo y espaciado.
- **Árbol en medio-bloques (`▀`)**: 2 píxeles verticales por celda con 2 colores (resolución duplicada), tronco con raíces y vetas, ramas, copa en 4 rosas + sombra y dithering; flores `❀` sobre la copa; 34 pétalos con deriva y viento; estrellas titilando; luna creciente de noche y sol pálido de día (dibujados tras el árbol para que siempre se vean).
- **Ventisca**: `windAt(t) = 0.65·sin(t/2.1s) + 0.45·sin(t/3.7s+1.1)` mueve la copa por filas y empuja los pétalos; solo caen en huecos de ≥3 celdas vacías.
- **Mini bonsái pixel-art** (24×16 px) en el home (a la derecha del logo) y al pie de la sidebar si hay espacio.
- **Ráfagas de flores**: 2 pétalos ocasionales al escribir, 8–12 al pulsar acciones (`Enter`, `Tab`, `1..8`, seleccionar en palette/modelo), 16–20 al cerrar diálogos/modales; solo sobre celdas vacías, con gravedad y desvanecimiento.
- **Chat**: transcript alineado arriba; usuario con banda `panelAlt` y marca `▌`; agente con `❀`; razonamiento `∴` en itálica tenue; tools con glifo por tipo (`→ # ✎ $ ⌕ ✱ ≡ % ⌘ ❯ ? ❀ ▦ ◈ ⑂ ☑`); resultados `↳` y errores `✗`; streaming con cursor `▌`.
- **Sidebar**: árbol + `Contexto` (barra `█/░` que se llena, tokens, %, coste, proveedor/modelo), `MCP` con `❀` conectado, `◌` conectando, `✿` iniciar sesión, `✕` error, `❀` tenue desactivado; `Sesión`.
- **Selector de modelo (`Ctrl+K` o palette o `m` en Modelos)**: diálogo «Seleccionar modelo» con búsqueda, modelos agrupados por proveedor (`SubQ`, `NVIDIA`, `Google`), activo marcado `❀` y cambio en caliente (`app.setModel` → `POST /api/model/set`).
- **Palette (`Ctrl+P` o `/`)**: diálogo «Comandos» con búsqueda, secciones `Vistas`, `Acciones`, `Skills`, `MCP`, ventana con scroll y selección invertida; incluye `Iniciar sesión en <mcp>` para servidores `needs-auth`.
- **Esc universal**: cierra modal/diálogo, vuelve al chat desde cualquier vista y cancela el turno; `Ctrl+C` sale siempre (también con diálogos abiertos).
- **Vistas**: `Enter` en Modelos activa el modelo; `Enter` en Skills/Memoria/Kanban abre el detalle con scroll; `d` en Sesiones/Memoria pide confirmación; `n` crea; `a`/`x` aprueban/rechazan propuestas; `s`/`p`/`t`/`x` controlan el dispatcher.
- **Arranque**: los modelos configurados se usan de inmediato y el catálogo remoto se refresca en segundo plano (antes bloqueaba el primer frame esperando la red); canvas sin asignaciones por celda (~2,2× más rápido por frame en el benchmark local).

### Proveedores (`~/.lunes/config.json`)
- `subq` (por defecto): `https://api.subq.ai/v1`, `SUBQ1_API_KEY`, `temperature: 1` obligatoria, modelos `subq-savant-1.5`, `subq-savant-latest`, `subq-snap-1.3`.
- `nvidia`: `https://integrate.api.nvidia.com/v1`, `NVIDIA_API_KEY`, `qwen/qwen4-35b-a3b` + Nemotron.
- `google`: `https://generativelanguage.googleapis.com/v1beta/openai`, `GEMINI_API_KEY`, `stripModelPrefix: "models/"`, `gemini-2.5-pro`, `gemini-2.5-flash`, `gemini-3.1-pro-preview`, `gemini-3.7-flash`.

### Skills
61 skills instaladas de forma nativa en `~/.lunes/skills` desde `~/.agents/skills` y la carpeta de skills del cliente local, excluidas las 14 de HiggsField y las 2 sin `SKILL.md`.
Script reproducible `script/install-skills.ts`, verificación con `discoverSkills()` en `script/verify-skills.ts` (61 cargadas, 61 `global`, 0 `higgsfield*`) y documento `docs/skills-installed.md`.

### Evidencia
- QA de usuario (v4): `bun run script/tui-qa.ts` → **45/45 OK**, `exit=0` (home sin bordes, 8 vistas, palette con secciones, selector de modelos con los 3 proveedores, cambio Gemini ↔ SubQ en caliente, tema, memoria, kanban, sesiones, skills, cierre con `Ctrl+C`). La QA vigente de la v5 está en `docs/evidence/tui-qa.txt` (105/105).
  - `PASS Enter en selector cambia el modelo en caliente · Modelo activo: Gemini 2.5 Pro (Google)`
  - `PASS Se puede volver a SubQ Savant · Modelo activo: SubQ Savant 1.5 (SubQ)`
- Smokes: `tui-smoke` (`exit=0`, `vistas_faltantes=ninguna`), `tui-palette-smoke` (8/8 checks), `tui-startup` (primer frame medido: ~1–7 s según carga de la máquina).
- Chat en vivo en la TUI: `bun run script/tui-live-chat.ts` → `assistantText: "TUI-KEMR"` (ver `docs/evidence/tui-live-chat.log`).
- Capturas de frames reales en `docs/evidence/tui-frame-*.png` (generadas con `script/tui-preview.ts` + `script/tui-preview-png.cjs`).

## 14.4 TUI v5, contexto/caché, permisos, claves y MCP (2026-12-23)

### Diagnóstico del contexto y la caché

- En `~/.lunes/lunes.db`, las sesiones reales tenían peticiones de **77.387–81.789 tokens de entrada** para prompts de una línea (`"ok?"`, `"?"`): 5 mensajes sumaban **390.218 tokens de entrada**. El medidor de la TUI/escritorio sumaba el acumulado de la sesión y lo mostraba como «contexto», por eso 5 preguntas parecían 500k de contexto.
- Causa principal: se enviaban **282 herramientas con esquema completo** al proveedor (251 de MCP: 229 de `rea` + 22 de `grafito`), **297.406 caracteres** de JSON de tools por petición, más el índice de 61 skills con descripciones completas (27.228 caracteres). Además, el índice se ordenaba por `usageCount` (cambiaba al usar una skill e invalidaba el prefijo de caché) y no se persistían ni mostraban los `cached_tokens` que sí devuelve el proveedor.
- Solución (`packages/core/src/agent.ts`, `prompt.ts`, `skills.ts`, `provider.ts`, `db.ts`, `session.ts`):
  - `selectProviderTools`: las tools nativas (31, incluidas `tool_search` y `skill_load`) se envían siempre; las MCP/plugins solo si caben en el presupuesto (`LUNES_TOOL_SCHEMA_BUDGET`, 24.000 caracteres) y 48 herramientas. Si no, se listan por nombre en `<deferred-tools>` y se descubren con `tool_search` (cuya descripción y esquema quedan disponibles en el siguiente paso). `skill_load` carga el contenido completo de una skill a petición.
  - Las tools que se envían van ordenadas por nombre; las skills se ordenan alfabéticamente (`skillsPromptIndex`, límite 100) y sus descripciones se recortan a 160 caracteres. Las skills activas y la memoria relevante se añaden justo después del bloque estable (identidad, entorno, reglas, índice de skills) y antes de `<deferred-tools>`.
  - `mapUsage` extrae `cached_tokens` / `prompt_cache_hit_tokens` / `cache_read_input_tokens` y `cache_creation_input_tokens`; la migración v7 añade `tokens_cache_read`/`tokens_cache_write` a `messages` y `sessions`. La TUI y el escritorio muestran el contexto de la última petición y el % de caché, separados del acumulado; la API expone los tokens crudos (`input`, `output`, `cacheRead`, `cacheWrite`).

### Evidencia (salidas reales)

`bun run script/check-context-cache.ts` (`docs/evidence/context-cache.txt`):

```
proveedor: subq/subq-savant-1.5
tools registradas: 282
tools enviadas al modelo: 31 (15700 chars) vs 282 completas (297406 chars)
tools diferidas (catálogo en prompt): 251
system prompt: 20303 chars · skills indexadas: 61
estimado por petición: ~9001 tokens (texto+esquemas)
petición 1: input=10686 output=64 cacheRead=0 (0.0% caché) 1540ms
petición 2: input=10686 output=64 cacheRead=10624 (99.4% caché) 1102ms
5 preguntas «ok?» estimadas ahora: ~53.430 tokens de entrada (antes: ~390.218)
```

`bun run script/tui-live-chat.ts` (dos turnos reales en la TUI con las 61 skills; `docs/evidence/tui-live-chat-console.txt` y `docs/evidence/tui-live-chat.txt`):

```
{"exitCode":0,"checks":{"firstFrameFast":true,"answer1":true,"answer2":true,"userMessagesVisibleInTui":true,"secondRequestCached":true,"contextSmall":true,"exitZero":true,"noStderr":true},"turn1":{"input":13699,"cacheRead":0,"text":"TUI-O37G"},"turn2":{"input":13720,"cacheRead":13696,"cachePct":"99.8%","text":"TUI-ON2S"}}
```

`lunes run` en vivo con los MCP reales (`docs/evidence/live-tool-search.txt`): el modelo llamó a `tool_search` 3 veces, obtuvo el esquema de `mcp_grafito_grafito_create_page` y respondió con sus parámetros; la sesión terminó en `4 paso(s) · 38534+657 tokens · 9.4s`.

### TUI v5 (`packages/tui`)

- **Chat**: mensaje del usuario siempre visible (`❯` + banda `panelAlt`), incluido de inmediato al enviar (mensaje optimista); markdown en las respuestas (negrita, código en línea, bloques con diff, listas, citas); **enlaces OSC 8 clicables** que abren el navegador; **nombres de archivo** en color propio; razonamiento colapsable (`∴ ▸ Razonamiento · N caracteres`); **tarjetas grises de tools** (`▸ 4 comandos · 1 edición`) expandibles/contraíbles con clic o `Ctrl+O`, con salida y modal de detalle para salidas largas; streaming con el mismo formato.
- **Ratón**: se activa SGR 1000 + 1006 al entrar y se desactiva al salir; `KeyParser` decodifica clics, rueda y modificadores (incluidas secuencias partidas entre chunks); cada frame registra `HitRegion` para pestañas de sesión/vista, chips de la barra de acciones, chips de acción de cada lista, filas de listas, botones y opciones de modales, MCP de la sidebar, bloque de contexto, tarjetas de tools, razonamiento y enlaces. Rueda: desplaza chat, listas y modales de detalle.
- **`@` skills**: lista completa de skills activas (61 de 61 en el QA) con filtro por nombre/descripción; `Enter`/`Tab`/clic inserta `@nombre ` y `activateMatchingSkills` reconoce menciones `@`.
- **Atajos**: `Ctrl+E` conversaciones, `Ctrl+N` nueva, `Ctrl+R` ciclo de permisos, `Ctrl+B` barra lateral, `Ctrl+O` tarjetas, `Ctrl+T` tema, `Ctrl+K` modelo, `Ctrl+P` comandos, `Tab` vistas, `1..9`/`0` vistas directas, `@` skills, `/` comandos, `PgUp/PgDn` scroll, historial con `↑/↓`, edición (`Ctrl+U/W/A`, `←/→`, `Home/End`, `Supr`).
- **10 vistas**: Chat, Sesiones, Kanban, Memoria, Skills, Modelos, MCP, Permisos, Claves, Ayuda.
- **Claves API**: vista «Claves» con modal enmascarado (`•`) que guarda en `~/.lunes/secrets.json`; `resolveApiKey` lee el archivo en cada petición y el proveedor se actualiza en caliente. CLI `lunes keys`, API `/api/keys`, escritorio Ajustes → Claves API.
- **Permisos**: modos `ask` («Preguntar siempre»), `intermediate` («Intermedio (solo los peligrosos)», por defecto) y `full` («Completos»); `PermissionManager.setMode`, persistencia en `config.json`, botón clicable y chip en la barra de acciones, `Ctrl+R`, vista Permisos, `POST /api/permissions/mode` y selector en PermissionsView del escritorio. `true` del asker permite una vez; `"always"` recuerda en la sesión.
- **MCP fácil**: vista MCP con estado por servidor, `Enter` conectar/login/detalle, `l` login OAuth, `r` reconectar, `o` logout, `t` activar/desactivar, `a` añadir (`nombre URL` o `nombre comando`), `x` eliminar; API `/api/mcp/servers`, `DELETE /api/mcp/servers/:name`, `POST /api/mcp/servers/:name/toggle`, `POST /api/mcp/reload`; escritorio permite añadir desde Ajustes → MCP.
- **Memoria y auto-skills**: memoria SQLite + `soul.md`/`memory.md` con extracción tras cada turno (español e inglés) e inyección entre sesiones; `AutoSkillCurator` agrupa señales de todas las sesiones (últimas 200) y con `skills.approval: "auto"` crea el `SKILL.md` validado y versionado solo. `afterTurn` recibe solo los mensajes del turno actual.

### QA de la TUI v5 (teclado + ratón)

`bun run script/tui-qa.ts` → **105/105 OK** (`docs/evidence/tui-qa-console.txt`, `docs/evidence/tui-qa.txt`), con dos procesos reales de `lunes`:
- Parte 1 (copia de la config real con 61 skills y MCP vacío): home, 10 vistas, CRUD de sesión/kanban/memoria y detalle de skills, modelos, añadir/conectar/desactivar/reactivar/eliminar un MCP real por stdio (fixture `mcp-echo-server.ts`: 2 herramientas), modos de permisos por teclado y por clic (y persistencia), guardado/borrado de clave enmascarada, `@` con 61 de 61 skills, `Ctrl+E`, paleta, rueda del ratón, tema por teclado y clic, clic en el modelo del composer, clics en pestañas/chips/filas/chips de lista y salida con «Salir» desde la paleta (`exit=0`, sin stderr, ratón desactivado).
- Parte 2 (sesión sembrada + proveedor mock): mensaje de usuario visible, enlaces OSC 8, color de archivo `#9be0b0`, tarjeta gris colapsada/expandida con clic, razonamiento colapsado/expandido con clic, clic en enlace (`Abriendo https://lunes.test/docs`), `@` con 5 de 5 skills y turno en vivo con respuesta `❀ ok`, `Ctrl+B`, `Ctrl+O`, `Ctrl+N`.

Además: `script/tui-smoke.ts` → `vistas_faltantes=ninguna`, `script/tui-palette-smoke.ts` → 8/8, `script/tui-preview.ts` → 17 frames (`docs/evidence/tui-preview.html`).

### Correcciones tras la auditoría independiente

Una auditoría de solo lectura encontró varios puntos que se corrigieron antes de cerrar:

- **Aislamiento de agentes restringidos (`plan`, `explore`)**: `executeTool` valida el filtro de herramientas del agente y `tool_search`/`execute` solo ven y ejecutan las permitidas. Test nuevo: el agente `plan` no puede descubrir ni ejecutar `write` (`packages/core/test/context.test.ts`, `aislamiento de herramientas por agente`).
- **Comandos compuestos en permisos**: `splitShellSegments` (en `packages/core/src/util.ts`) descompone `&&`, `||`, `;`, `|`, `&`, saltos de línea, `$(…)`, backticks y envoltorios `cmd /c`, `powershell -Command`, `bash -c`; `PermissionManager` evalúa la cadena completa y cada subcomando y aplica la acción más restrictiva (`deny` > `ask` > `allow`). Tests nuevos: `echo ok && rm -rf /` → `deny`, `cmd /c rd /s /q C:\` → `deny`, `powershell -Command "Remove-Item …"` → `ask`, `curl … | iex` → `ask`. El modo «Completos» sigue permitiendo todo por diseño (documentado).
- **Cambiar de conversación durante un turno en curso**: `openSession` limpia el streaming y las tarjetas de la sesión anterior y el `finally` de `send` ya no sobrescribe los mensajes de la conversación que el usuario está viendo.
- **Clics y teclado**:
  - El clic en el modelo del composer ahora abre el selector (se eliminó la región no-op que lo tapaba).
  - En listas con acciones sobre la fila seleccionada (Sesiones, Kanban, Memoria, Skills, MCP, Claves) el primer clic selecciona y el segundo activa; los chips de acción operan sobre la fila seleccionada.
  - «Salir» desde la paleta cierra la TUI limpiamente (se detiene el bucle principal al marcarse `exitRequested`).
  - El modal de confirmación responde a `Enter`/`y` = sí y `Esc`/`n` = no; las demás teclas no lo cierran.
- **`kanban_check`**: se corrigió el id en `CORE_TOOL_IDS` y en los permisos por defecto (figuraba como `kanban_update`, que no existe).
- **Archivos corruptos**: `patchGlobalConfig` lanza error sin sobrescribir un `config.json` con JSON inválido; `saveApiKey` respalda el `secrets.json` ilegible como `secrets.json.corrupt-<ts>.bak` antes de escribir. Test nuevo en `context.test.ts`.
- **`tool_search`**: la respuesta indica exactamente qué herramientas quedan disponibles en el siguiente paso (límite de 10 por turno) y respeta el filtro del agente.
- **`DEFAULT_CONFIG`**: proveedor y modelo por defecto `subq`/`subq-savant-1.5` (coherente con `~/.lunes/config.json` y la documentación).
- **Enlaces**: `openUrl` solo acepta `http://` y `https://`; en Windows abre con `rundll32.exe url.dll,FileProtocolHandler` (sin `cmd`/shell).
- **Uso**: `RunResult.usage` acumula también `cacheRead`/`cacheWrite`.
- **Escritorio**: `ContextMeter` muestra `· caché X%` cuando el proveedor reporta caché y el selector `@` filtra solo skills activas.
- **Documentación**: corregidas las cifras de rutas (72 rutas OpenAPI / 85 endpoints), colores de tarjeta, descripción de atajos (`Home/End` editan en el composer; `PgUp/PgDn` desplazan), política todo-o-nada de tools y afirmaciones sobre caché.

### App de escritorio

- `npm run build` OK; `live-check.cjs` → **4/4 OK** (`VIVO-EB1B8`, respuesta real en 6 s); `a11y-check.cjs` → **3/3 OK**; `features-check.cjs` → **8/8 OK** (tarjetas Claves API con 3 proveedores y campos enmascarados, 3 modos de permisos con el modo activo de la configuración marcado, `@` con 61 skills y filtro `@swift` → `write-swift`); `desktop-mcp-login.ts` → **10/10 OK**; `desktop-question.ts` → **6/6 OK**.
- `RichText` del escritorio enlaza URLs y resalta archivos; `ContextMeter` usa los tokens de entrada del último mensaje del asistente (no el acumulado de la sesión) y muestra también `· caché X%`.
- `npm run dist` reconstruyó el instalador con el nuevo `dist/lunes.exe` y el nuevo `app.asar`: `exit=0`, `LUNES Setup 1.0.0.exe` 156,5 MB (19:30:25), `release/win-unpacked/resources/lunes.exe` 110,5 MB (19:25:39) y `app.asar` 0,4 MB (19:27:38) con el build nuevo de Vite.

### Archivos de evidencia añadidos

`docs/evidence/context-cache.txt`, `docs/evidence/live-tool-search.txt`, `docs/evidence/tui-qa-console.txt`, `docs/evidence/tui-qa.txt`, `docs/evidence/tui-live-chat-console.txt`, `docs/evidence/tui-live-chat.txt`, `docs/evidence/desktop-live-check.txt`, `docs/evidence/desktop-a11y-check.txt`, `docs/evidence/desktop-features-check.txt`, `docs/evidence/desktop-mcp-login-check.txt`, `docs/evidence/desktop-question-check.txt`, `docs/evidence/desktop-dist.txt`, y los frames `docs/evidence/tui-*.ansi.txt` / `frame-*.html` / `tui-frame-*.png`.

## 14.5 Personalidad, SubQ 2, catálogo completo de modelos y contexto (2026-12-23, tarde)

### Diccionario de personalidad (~5.6k tokens)
- Archivo canónico: `packages/core/src/persona.ts` (`DEFAULT_PERSONA_GUIDE`, `PERSONA_TOKEN_TARGET = 5600`, `loadPersonaGuide()`, `personaGuideStats()`); copia en `docs/persona.md` y en `~/.lunes/persona.md`.
- `buildSystemPrompt` lo inyecta como `<persona-guide>` justo después de la identidad.
- Contenido: regla de oro de primera persona («yo» / «tú», nunca «el usuario»), identidad, **Sello L.U.N.E.S.** (voz seca con filo, veredicto primero, opiniones propias, sarcasmo bisturí), ritmo veredicto → motivo → detalle, tono (humana, suelta, clara, creativa, fría hasta cierto punto, muy sarcástica), humor/memes/películas con moderación, cómo hablar de ti y de la memoria, reacción a cada tipo de mensaje, creatividad, formato, anti-patrones, **cambios obligatorios de frases de chatbot** («¡Claro que sí!» → «Vale.»/«Hecho.», «¡Excelente pregunta!» → responder, «Espero que esto te ayude» → «Pruébalo y me dices.», etc.), ejemplos y checklist.
- Muestra de voz real con SubQ (`docs/evidence/voice-check.txt`): saludo, identidad, opinión y chiste generados con el diccionario nuevo (p. ej. «Que son el equivalente verbal de un portero que te abre la puerta con una reverencia para dejarte pasar a un portal vacío.»).
- Medición real (`bun run script/persona-stats.ts --live`, `docs/evidence/persona-stats.txt`):
  ```
  persona: C:\Users\~\.lunes\persona.md
  chars=17880 estimatedTokens=4470 target=5600
  builtinChars=17881 usesFile=true
  live provider=subq/subq-savant-1.5 baselineInput=32 withPersonaInput=5645 personaTokens=5613
  ```
  (5.613 tokens según `prompt_tokens` de SubQ menos la línea base; el estimador interno chars/4 da 4.470 porque SubQ tokeniza ~3,2 caracteres por token).

### SubQ 2 (proveedor independiente)
- `~/.lunes/config.json` añade `subq2`: name `SubQ 2`, baseURL `https://api.subq.ai/v1`, `apiKeyEnv: "SUBQ2_API_KEY"`, `temperature: 1`, mismos 3 modelos configurados que SubQ.
- Clave guardada en `~/.lunes/secrets.json` bajo `subq2` (source `file`); SubQ sigue con `SUBQ1_API_KEY` del entorno (source `env`). No se imprimió ni se commiteó.
- `script/check-providers.ts --live` → `subq2 · SubQ 2 · clave=secrets.json · configurados=3 · catálogo=8` y `vivo: OK en 1491ms · modelo=subq-savant-1.5 · input=107 output=24 ... texto="OK"`.

### Catálogo completo de modelos (NVIDIA y Google)
- Causa: `listAllModels()` solo añadía modelos remotos del proveedor activo; los demás se quedaban con los 3/4 configurados.
- Nuevo: `LunesApp.refreshCatalog()`, `catalogModels()`, `listAllModels()` fusiona configurados + activos + catálogo remoto por proveedor; `GET /api/models/all` y `GET /api/providers` refrescan; la TUI se actualiza con `models.refreshed`; `apps/desktop` usa `allModels()` en ModelsView.
- Resultado real (`docs/evidence/providers-check.txt`): 124 modelos — NVIDIA 33, SubQ 8, SubQ 2 8, Google 75. Peticiones reales OK con `qwen/qwen4-35b-a3b` (NVIDIA), `subq-savant-1.5` (SubQ y SubQ 2) y `gemini-2.5-flash` (Google).
- `gemini-2.5-pro` respondió 404 «no longer available to new users»; se reordenó el catálogo configurado para que `gemini-2.5-flash` sea el primero en Google.

### Contexto: causa restante y recorte
- Sesión real `ses_my0lm2x42dnl3eek`: 4 mensajes del usuario → 26 respuestas del asistente/peticiones al modelo (bucle de tool calls de `bash`/`composio`), 572.258 tokens de entrada acumulados, de ellos **516.864 reutilizados de caché (90,3 %)**. Primera petición: 10.740 tokens; última: 33.725. No había una duplicación del contexto: cada paso del bucle reenvía el historial y, al acumular 25 salidas de tool (53.081 caracteres, hasta 15.910 en una sola), este crecía. Lo que se ve como «200k por mensaje» es el acumulado de una sesión con muchas llamadas internas.
- Replay de los 30 mensajes de esa sesión con `historyToChat` + recorte: las salidas de tool reenviadas pasan de 53.081 a 22.085 caracteres (30.996 omitidos, 58,4 % menos) y el total del historial de 65.176 a 34.180 caracteres.
- Cambios: recorte de las salidas de tool en el historial que se reenvía (`historyToChat`: 6.000 caracteres para los últimos 4 resultados, 1.200 para los antiguos, con marca de caracteres omitidos; la salida completa sigue en SQLite/TUI); catálogo compacto de tools diferidas (solo grupos y número); etiquetas «acum.» en el escritorio y «acumulado» en la TUI; persona fija.
- Medición final (`docs/evidence/context-cache.txt`, 294 tools registradas): 31 tools enviadas (15.700 chars) frente a 328.464 completas; 263 diferidas; system prompt 31.043 chars (incluye la persona); `petición 1: input=13802 output=31 cacheRead=0 (0.0% caché) 1089ms`; `petición 2: input=13802 output=58 cacheRead=13696 (99.2% caché) 1102ms`; 5 preguntas «ok?» ≈ 68.475 tokens (antes 390.218), con >99 % cacheables.
- Tests nuevos: `packages/app/test/catalog.test.ts` (catálogo remoto de todos los proveedores y activación de modelo remoto), `historyToChat` recorta salidas, persona inyectada en `buildSystemPrompt`.
- Suite final: `bun test packages` → **139 pass · 0 fail · 698 expect() calls** en **20 archivos**.

## 14.6 «No responde» con el Mario 2D y logs en vivo del escritorio (2026-12-23, noche)

### Qué pasó realmente

- La petición «oye creame un mario bros en 2d,en un solo html» está en la sesión `ses_my0q7krz4wfw4qkn` (creada desde el escritorio a las 18:50:33; mensaje a las 18:50:49). El inbox quedó en `running` y no hubo texto ni tool visibles hasta las 22:55:51 UTC (~5 min): SubQ Savant 1.5 emitió primero 202.520 caracteres de razonamiento cifrado (`rt1.1…`) y siguió con pasos de razonamiento enormes (un paso con 51.461 tokens de salida). El turno terminó a las 23:05:30 UTC tras 32 respuestas/peticiones del modelo, 1.264.209 tokens de entrada acumulados (1.203.200 de caché = 95,2 %) y 133.403 de salida.
- **El archivo sí se creó**: `~/lunes\mario.html` (48.298 bytes, 19:04:40). Verificado en Electron: título `Super LUNES Bros`, canvas 800×480, 3.785 muestras no vacías, 0 errores de consola; captura en `docs/evidence/mario-generated.png`.
- El último mensaje del modelo fue solo líneas vacías, así que la conversación no mostraba una respuesta final clara. En el escritorio el streaming SSE sí funcionaba (`script/desktop-stream.ts` → 7/7), pero durante minutos solo había un bloque de razonamiento colapsado y cifrado: el chat parecía vacío. Además, la UI no consultaba el inbox al abrir una sesión en marcha ni tenía fallback si se perdía un evento SSE.

### Cambios

- **Escritorio (`apps/desktop/src/views/ChatView.tsx`)**:
  - Cronómetro visible: «Luna está trabajando · razonando · 12s» y meta de la burbuja en vivo («pensando…», «razonando…», «escribiendo…», «12s»).
  - Línea de progreso con spinner: «Pensando la respuesta…» / «Razonando… N caracteres · 12s».
  - El razonamiento cifrado de SubQ (`rt1.1…`) se etiqueta «Razonamiento interno» y no se muestra como galimatías al expandirlo.
  - Sincronización con `GET /api/sessions/:id/inbox`: al abrir una sesión que ya está trabajando se muestra el estado en marcha; mientras trabaja se refrescan los mensajes cada 2 s (fallback si se pierde un evento SSE); si el inbox queda libre, se cierra el estado.
  - Se ocultan las burbujas de asistente sin contenido visible.
- **TUI (`packages/tui/src/views.ts`)**: se omiten los mensajes de asistente sin texto, razonamiento ni tools.
- **Núcleo (`packages/core/src/agent.ts`)**: una sesión titulada «Nueva conversación» (la que crea el escritorio) toma el título del primer prompt, igual que «Nueva sesión».
- **Personalidad**: diccionario reforzado con «Sello L.U.N.E.S.», ritmo veredicto → motivo → detalle y cambios obligatorios de frases de chatbot («¡Claro que sí!» → «Vale.»/«Hecho.», «¡Excelente pregunta!» → responder, «Espero que esto te ayude» → «Pruébalo y me dices.»…). Medición final: 17.880 caracteres, **5.613 tokens reales en SubQ** (`docs/evidence/persona-stats.txt`); `LUNES_IDENTITY` recuerda seguir `<persona-guide>` y no sonar a asistente genérico.

### Evidencia

- `docs/evidence/mario-generated.png`: captura real del juego generado por LUNES (`mario.html`).
- `bun run script/desktop-stream.ts` → `stream-check: 7/7 OK` (`docs/evidence/desktop-stream-check.txt`): razonamiento, texto y tool «write Completado» visibles **antes** de `session.done`.
- `docs/evidence/persona-stats.txt` → `chars=17880 estimatedTokens=4470 target=5600` · `withPersonaInput=5645 personaTokens=5613`.
- `docs/evidence/voice-check.txt`: respuestas reales con el diccionario nuevo (saludo, identidad, opinión sobre chatbots, chiste).
- SSE de larga duración: conexión abierta 135 s sin desconexión (heartbeats cada 15 s).

## 14.7 Comandos completos, effort, Build/Plan, `/swarm`, pestañas y conversaciones en paralelo (2026-12-24)

Petición: llevar a L.U.N.E.S. **todos los comandos slash de la referencia v2.5.1** (y que cada uno funcione en TUI y escritorio), añadir **botón/selector de effort**, **botón Build/Plan**, **botón ✕ en las pestañas de chat**, el comando **`/swarm`** (hasta 15 subagentes, máx. 5 a la vez), permitir **varias conversaciones a la vez**, añadir en el escritorio un **selector de modelos agrupado por proveedor** como el de la TUI, y probarlo todo creando un juego 3D.

### 1. Registro de comandos (53 internos + alias + 61 skills)

- `packages/core/src/commands.ts`: `BUILTIN_COMMANDS` (53 comandos), `parseSlashCommand`, `findBuiltinCommand`, `commandNames`, `commandHelpLines` y el contrato `CommandOutcome`.
- Cobertura de los 39 slash commands de la referencia v2.5.1 (extraídos de su binario): `/cd`, `/editor`, `/skills`, `/worktrees`, `/rename`, `/timeline`, `/find`, `/fork`, `/compact`, `/undo`, `/redo`, `/copy`, `/export`, `/terminal`, `/sessions` (alias `resume`, `continue`), `/new`, `/clear`, `/open` (alias `projects`, `project`), `/models`, `/agents`, `/usage`, `/mcps`, `/variants` (alias `thinking`, `effort`), `/connect` (alias `login`, `auth`), `/highlights`, `/settings`, `/status`, `/update`, `/pair` (alias `web`), `/restart`, `/reload`, `/debug`, `/themes`, `/help`, `/exit` (alias `quit`, `q`), `/btw`, `/diff`, `/plugins`, `/stats`.
- Extras de L.U.N.E.S.: `/effort`, `/plan`, `/build`, `/agent`, `/model`, `/swarm`, `/permissions`, `/memory`, `/kanban`, `/context`, `/details`, `/abort`.
- Ejecución centralizada en `LunesApp.executeCommand()` (`packages/app/src/index.ts`): devuelve `action` para la UI (`new-session`, `open-models`, `open-view`, `detail`, `toggle-theme`, `toggle-details`, `copy`, `editor`, `exit`…) y `lines` para modales de detalle. `/swarm`, los comandos Markdown de `.lunes/commands/*.md`, `/skill` y skills devuelven `handled: false` y se envían como turno.
- API: `GET /api/commands` (53 internos + personalizados + 61 skills = **114** en la instalación real) y `POST /api/commands/run`; más `GET/POST /api/effort`, `POST /api/reload`, `POST /api/sessions/:id/{undo,redo,btw,init,share}`, `DELETE /api/sessions/:id/share`, `POST /api/terminal`. OpenAPI: **81 rutas / 96 operaciones**.
- TUI: `/` abre la paleta con sección «Comandos» (ordenados por prefijo), `/help` abre modal con todos, `/status`, `/effort`, `/plan`, `/build`, `/help effort`… probados en `script/tui-qa.ts` (139/139).
- Escritorio: popover `/` con los 114 comandos; `Enter` con el nombre exacto ejecuta, `Tab` completa `/nombre `; `script/desktop-commands.ts` (**43/43**).
- CLI: nuevos `lunes agents`, `lunes effort [nivel]`, `lunes commands`, `lunes stats`, `lunes debug`, `lunes plugins`, y `lunes run --effort <nivel> --model <prov/modelo>` (`packages/cli/test/commands.test.ts`, 4/4).

### 2. Esfuerzo de razonamiento (effort)

- `packages/core/src/effort.ts`: `REASONING_EFFORTS` = `minimal` (Mínimo), `low` (Bajo), `medium` (Medio), `high` (Alto), `max` (Máximo) y «Por defecto» (no se envía nada). `effortForProvider`: Google `max`→`xhigh`, NVIDIA `max`→`high`, SubQ tal cual.
- Sonda real contra las APIs (sin imprimir claves): SubQ acepta `minimal/low/medium/high/max/xhigh` y rechaza `none` («Thinking cannot be disabled for this model»); Google acepta `minimal/low/medium/high/xhigh/none` y rechaza `max` («Invalid reasoning_effort: max. Valid values are: high, low, medium, minimal, none, xhigh») → por eso se mapea a `xhigh`.
- `OpenAICompatibleProvider.stream()` añade `reasoning_effort` al cuerpo; si el proveedor responde HTTP 400 quejándose de `reasoning_effort`, reintenta una vez sin el campo en vez de tumbar el turno.
- `AgentRuntime.setEffort()` + snapshot por turno; `LunesApp.setEffort()` valida, persiste `"effort"` en `~/.lunes/config.json` y emite `effort.changed`. Variables: `LUNES_EFFORT`.
- UI: chip `✧ Esfuerzo: <nivel>` en la barra de acciones de la TUI (selector con Por defecto + 5 niveles), botón `✧ ESFUERZO <nivel>` en la barra del chat del escritorio, `/effort [nivel]` (alias `/variants`, `/thinking`) y `/model proveedor/modelo#effort`.

### 3. Modo Build / Plan

- `LunesApp.setSessionAgent()` actualiza `session.agent` y emite `session.agent.changed`; el runtime aplica el agente por sesión (`plan` usa `READ_ONLY_TOOLS`).
- TUI: chip `✎ Build` / `✎ Plan` en la barra de acciones; `/plan`, `/build`, `/agent <nombre>`, `/agents`.
- Escritorio: segmentado `Build / Plan` en la barra del chat (llama a `PATCH /api/sessions/:id`), `/plan`, `/build`, `/agents` (modal con todos los agentes).
- Verificado: `app/test/commands.test.ts` (agente cambia en SQLite), `script/tui-qa.ts` (`/plan`, `/build`, clic en el chip), `script/desktop-commands.ts` (clic en Plan/Build y comandos).

### 4. `/swarm <tarea>`

- `packages/core/src/swarm.ts`: `MAX_SWARM_SUBAGENTS = 15`, `MAX_SWARM_CONCURRENCY = 5`, `parseSwarmPlan()` (acepta `{subtasks}`, `{tasks}`, `{plan:{tasks}}`, array, bloques ```json; recorta a 15), `runWithConcurrency()`.
- `AgentRuntime.runSwarm()` (`packages/core/src/agent.ts`):
  1. El modelo planificador recibe la tarea y devuelve JSON con `strategy` y `subtasks` (título, rol, agent `general|explore`, prompt). Si el primer intento no da JSON válido se reintenta una vez con un recordatorio corto y 32.768 tokens de salida (`SWARM_MAX_OUTPUT_TOKENS`); si sigue fallando, un subagente hace la tarea completa.
  2. Por cada subtarea se registra un agente dinámico `swarm-<n>-<rol>` (modo subagent, solo lectura si la subtarea es `explore`) y se crea una sesión hija (`parentID`, título `⚡ i/N · título`, metadata `swarm*`).
  3. Se ejecutan con `runWithConcurrency` como máximo 5 a la vez (config `agent.swarmConcurrency` o `LUNES_SWARM_CONCURRENCY`, cap duro 5).
  4. Eventos en vivo: `session.swarm.plan`, `session.swarm.subtask.start`, `session.swarm.subtask.end`, `session.swarm.done` (la TUI los pinta en las líneas del turno; el escritorio como tarjetas `⚡ Enjambre i/N`).
  5. El modelo principal sintetiza los informes en la respuesta final (guardada en la conversación principal); si falla, se muestra un resumen determinista.
- Tests: `core/test/commands.test.ts` (plan de 20 → 15, máx. 5 en vuelo, 15 subsesiones, agentes dinámicos limpiados, fallback sin JSON, `/swarm` sin tarea); `app/test/commands.test.ts`; `script/desktop-commands.ts` (enjambre de 3 en el escritorio con síntesis `SÍNTESIS-SWARM` y 3 subsesiones).

#### Prueba real: LUNES creando un Snake 3D con `/swarm`

Comando ejecutado en `~/lunes\demos\snake-3d`:

```powershell
bun run ../../packages/cli/src/main.ts run "/swarm Crea un juego de Snake en 3D llamado \"Snake 3D\" en un unico archivo HTML autosuficiente llamado snake-3d.html en este directorio. …" --yes --json
```

- Sesión principal `ses_my1ovceyncr527me`; terminó a los **620 s** (10 min 20 s), sin abortar (`docs/evidence/live-swarm-snake.txt`, `exit=0`).
- El planificador eligió 1 subtarea por ser un único archivo (`⚡ 1/1 · Implementar Snake 3D autocontenido y verificado`, estrategia: «Una sola tarea atómica dueña del archivo final snake-3d.html para evitar conflictos de escritura…»). El límite de 15 y la concurrencia de 5 se verifican con los tests de arriba.
- Uso devuelto por `run`: `{"input":828880,"output":94559,"reasoning":1998,"cacheRead":765184}`, `steps: 23`, `aborted: false`. La subsesión `ses_my1ovw65skeega7a` (agente `swarm-1-desarrollador-de-juegos-`) hizo 22 mensajes y consumió 826.710 / 90.440 tokens.
- Entregable: `demos/snake-3d/snake-3d.html` (**38.673 bytes**), HTML+CSS+JS en un solo archivo con Three.js 0.160.0 por importmap desde jsDelivr: tablero 21×21, cámara en perspectiva que sigue a la serpiente, flechas/WASD, comida, puntuación, velocidad creciente, colisiones con muros y cuerpo, pantallas de inicio, pausa y Game Over con «Reiniciar», sombras y sonido WebAudio.
- Verificación en navegador real (Electron) con `npx electron apps/desktop/scripts/game-check.cjs` → **game-check: 10/10 OK** (`docs/evidence/snake-3d-check.txt`), capturas `docs/evidence/snake-3d-start.png`, `snake-3d-playing.png`, `snake-3d-gameover.png`:

```
PASS el HTML carga y crea el canvas 3D · {"canvas":true,"w":1280,"h":768,"title":"Snake 3D"}
PASS la pantalla de inicio 3D se dibuja (píxeles no vacíos en la captura) · 1396/15360 muestras con color (1280×768)
PASS la pantalla de inicio muestra título, botón Jugar y HUD · …
PASS clic en «Jugar» inicia la partida · {"startHidden":true,"gameoverHidden":true,"score":"0","speed":"x1.00","length":""}
PASS la escena 3D anima y la serpiente avanza sola · diferencia entre frames=15.5% · no vacíos=1836
PASS la tecla P pausa el juego y ofrece «Continuar» · {"visible":true,"resume":"CONTINUAR"}
PASS clic en «Continuar» reanuda la partida
PASS al chocar con la pared aparece Game Over con motivo, puntuación y botón Reiniciar · {"reason":"Te estampaste contra la pared. La pared sigue ahí.","score":"0","length":"3","restart":"Reiniciar"}
PASS «Reiniciar» empieza una partida nueva con el marcador a 0 · {"gameoverHidden":true,"startHidden":true,"score":"0"}
PASS sin errores de consola ni de carga · avisos=1
game-check: 10/10 OK
```

- **Segunda ejecución con el código final** (`docs/evidence/live-swarm-6-subagents.txt`): sesión `ses_my1pkulvx4r19pht`, con el planificador actualizado. Devolvió **6 subtareas** y creó 6 agentes dinámicos distintos (`swarm-1-disenador-visual-ui`, `swarm-2-ingeniero-de-graficos-3d`, `swarm-3-programador-de-logica-de`, `swarm-4-especialista-en-interacc`, `swarm-5-ingeniero-de-integracion`, `swarm-6-qa-verificador`); se ejecutaron con `concurrency=5` (la 6.ª arrancó al liberarse un hueco) y terminaron **6/6 OK** (`total=6 ok=6 failed=0`). El juego resultante (`demos/snake-3d-swarm/snake-3d.html`, 42.521 bytes) también pasa `game-check` en Electron: **8/8 OK** (`docs/evidence/snake-3d-swarm-check.log`; ese juego no implementa pausa y la prueba lo indica y omite esa comprobación). La síntesis del modelo no devolvió texto en ese turno y se mostró el resumen determinista de respaldo con los 6 informes; por eso `SWARM_MAX_OUTPUT_TOKENS` se subió a 32.768. En esa sesión convivieron el primer proceso CLI (1 subagente) y la ejecución del enjambre de 6 sobre la misma sesión principal, porque el servidor final re-encoló el item que seguía «running» al arrancar (`recoverInbox`); el aviso queda documentado en el propio archivo de evidencia.

### 5. Varias conversaciones a la vez

Causas encontradas y corregidas:
- **TUI**: había un único `state.busy`/`streamText`/`controller` global y `handleChatKey` hacía `if (!state.busy) void send()`; con un chat trabajando no se podía ni crear otro ni enviar. Ahora hay un mapa `runs: Map<sessionID, RunState>` (`packages/tui/src/state.ts`, `packages/tui/src/app.ts`): cada conversación tiene su turno, texto, razonamiento, tools, cronómetro, tokens y `AbortController`; `syncActiveRun()` copia a la vista solo el turno de la sesión activa. Se puede crear (`+`, `Ctrl+N`), cambiar (pestañas, `Ctrl+E`) y enviar en otra mientras la primera trabaja; `Esc`/`Ctrl+C` cancelan solo la activa. La cabecera marca `⚡` en las pestañas con turno en curso.
- **Escritorio**: `running` y `stream` eran únicos y se reseteaban al cambiar de sesión. Ahora son `streams: Record<sessionID, LiveStream>` y `runningIds: Record<sessionID, boolean>`; los eventos SSE se enrutan por `sessionID` sin descartar los de otras conversaciones; la barra lateral marca `trabajando…` con punto animado; la app permite crear/cambiar/enviar mientras otra trabaja.
- **Runtime** (`packages/core/src/agent.ts`): cada turno toma una foto de `provider`, `model`, `effort`, `config` y `depth` al empezar; `depth` viaja por contexto (WeakMap de `ToolContext`) en vez de un campo compartido `this.depth` que se pisaba entre sesiones.
- **Inbox** (`packages/app/src/index.ts`): `releaseSession()` comprueba de forma síncrona si quedan elementos pendientes antes de borrar la marca de sesión activa, evitando que un prompt que llegue entre el último drain y el delete se quede atascado en `pending`. Además, la migración v9 añade `session_inbox.owner_pid` / `heartbeat_at`: cada item en ejecución registra el PID dueño y `recoverInbox()` **no toca** los items cuyo proceso sigue vivo (así arrancar el servidor del escritorio mientras la TUI trabaja no duplica el turno); solo recupera los de procesos muertos (`app/test/recovery.test.ts`).

Evidencia:
- `bun run script/tui-qa.ts` Parte 3 (proveedor HTTP lento, 139/139): con A trabajando (`tarea LENTA`), `Ctrl+N` crea y abre otra conversación; B recibe `RESPUESTA-RAPIDA` mientras A sigue en marcha; al volver a la pestaña de A aparece `RESPUESTA-LENTA`; ambas sesiones guardan 2 mensajes.
- `bun run script/desktop-commands.ts`: «con A trabajando se puede crear y abrir otra conversación · 142ms», «con A trabajando, B recibe su respuesta sin esperar a A · B=133ms · A sigue en marcha=true», «cada conversación guarda su propio turno completo (A=LENTA, B=RAPIDA)».
- `core/test/commands.test.ts`: dos turnos simultáneos conservan su propio modelo/effort (`p1:m1:low` y `p2:m2:high`) aunque el global se cambie a mitad.
- `app/test/commands.test.ts`: dos sesiones en paralelo, B termina antes que A y ambas respuestas quedan guardadas en su sesión.
- `server.test.ts`: dos `POST /api/sessions/:id/prompt` simultáneos responden en sus dos sesiones.

### 6. Botón ✕ en las pestañas de conversación

- **TUI** (`packages/tui/src/components.ts`, `app.ts`, `state.ts`): la cabecera muestra las pestañas abiertas (`state.openTabs`) como ` título ✕ `; el título abre la conversación y el `✕` cierra la pestaña (si era la activa, salta a la siguiente; la conversación sigue en la vista Sesiones donde `d` la borra). La cabecera ya no se llena sola: cerrar una pestaña la quita de la barra.
- **Escritorio** (`apps/desktop/src/views/ChatView.tsx`, `chat.css`): barra superior `.chat-tabs` con una pestaña por conversación abierta y su `.chat-tab-close` (✕) que cierra la pestaña sin borrar la sesión; además cada fila de la barra lateral tiene un `✕` (`.session-close`) que elimina la conversación tras confirmación.
- Verificado en `script/tui-qa.ts` («clic en ✕ cierra la pestaña de la conversación» + «la conversación cerrada sigue disponible en la vista Sesiones») y `script/desktop-commands.ts` («clic en ✕ cierra la pestaña sin borrar la conversación del servidor», «confirmar el ✕ elimina la conversación de la lista y del servidor»).

### 7. Selector de modelos del escritorio agrupado por proveedor

- `apps/desktop/src/components/ModelPicker.tsx`: botón `✦ PROVEEDOR Modelo` + popover con buscador, secciones por proveedor en el orden del servidor (`NVIDIA`, `SubQ`, `SubQ 2`, `Google`), contador por grupo, `❀` en el activo, contexto y marca `razona`, pie con total de modelos/proveedores y botón «Actualizar».
- Usa `/api/models/all` (catálogo remoto completo de todos los proveedores) y cambia el modelo de verdad con `POST /api/model/set` (`{providerID, modelID, sessionID}`), actualizando la sesión y el runtime; el refresco de la lista se hace con `modelsResource.reload()`.
- `ModelsView.tsx` corrige el activo comparando `providerID + id` (SubQ y SubQ 2 comparten id de modelo) y permite activar cualquier modelo con el botón «Activar».
- Verificado en `script/desktop-commands.ts`: grupos `["❀\nMOCK UNO","❀\nALTERNATIVA"]`, filtro `alt` → solo el grupo `Alternativa`, selección → `/api/info` cambia a `alt/alt-1` y el botón muestra «ALTERNATIVA Alt 1»; y en `features-check.cjs` (12/12) contra el servidor real: `["❀ NVIDIA","❀ SUBQ","❀ GOOGLE","❀ SUBQ 2"]`.

### 8. Verificación final de esta ronda

```
bun test packages
 176 pass · 0 fail · 1378 expect() calls · Ran 176 tests across 23 files.

bun run typecheck
 ✓ core ✓ memory ✓ autoskills ✓ kanban ✓ adia ✓ app ✓ server ✓ cli ✓ tui
 typecheck: todos los paquetes OK

bun run script/tui-qa.ts
 tui-qa: 139/139 OK

bun run script/desktop-commands.ts
 commands-check: 43/43 OK · exit electron: 0 · desktop-commands: OK

npx electron scripts/features-check.cjs   → features-check: 12/12 OK
npx electron scripts/live-check.cjs      → live-check: 4/4 OK (VIVO-DR8AP, 5 s)
bun run script/desktop-stream.ts         → stream-check: 7/7 OK
npx electron scripts/a11y-check.cjs      → a11y-check: 3/3 OK
bun run script/desktop-mcp-login.ts      → mcp-login-check: 10/10 OK
bun run script/desktop-question.ts       → question-check: 6/6 OK
npx electron scripts/game-check.cjs     → game-check: 10/10 OK

bun run script/rebrand-check.ts
 rebrand-check: 313 archivos escaneados, 0 referencias heredadas

bun run script/secret-scan.ts
 secret-scan: 357 archivos escaneados, 0 hallazgos

bun run script/check-context-cache.ts
 petición 1: input=13802 output=60 cacheRead=0 (0.0% caché) 2155ms
 petición 2: input=13802 output=64 cacheRead=13696 (99.2% caché) 2092ms
 5 preguntas «ok?» estimadas ahora: ~69.010 tokens de entrada (antes: ~390.218)
```

Artefactos finales:
- `dist/lunes.exe` — 110,6 MB, 12:25:28, SHA256 `FCB31D252F22FC4CF11D7E7562A4C7174097F33EC924145446D814B02559AFAA`.
- `apps/desktop/release/win-unpacked/resources/lunes.exe` — mismo SHA256.
- `apps/desktop/release/win-unpacked/resources/app.asar` — 0,5 MB, 12:28:49.
- `apps/desktop/release/LUNES Setup 1.0.0.exe` — 156,5 MB, 12:32:28.
- Servidor en marcha: `dist/lunes.exe serve --port 4096` (PID 8436, arrancado 12:25:48), OpenAPI 81 rutas / 96 operaciones.

Archivos principales de esta ronda:
- Core: `packages/core/src/{commands.ts,effort.ts,swarm.ts,agent.ts,session.ts,snapshots.ts,provider.ts,config.ts,db.ts,types.ts,index.ts}` y tests `packages/core/test/commands.test.ts`.
- App/servidor/CLI: `packages/app/src/index.ts`, `packages/server/src/routes.ts`, `packages/cli/src/main.ts`, tests `packages/app/test/commands.test.ts`, `packages/cli/test/commands.test.ts`, `packages/server/test/server.test.ts`.
- TUI: `packages/tui/src/{app.ts,components.ts,render.ts,state.ts,actions.ts,views.ts}`.
- Escritorio: `apps/desktop/src/views/{ChatView.tsx,ModelsView.tsx}`, `apps/desktop/src/components/{ModelPicker.tsx,EffortPicker.tsx}`, `apps/desktop/src/lib/{api.ts,demo.ts,types.ts,sse.ts}`, `apps/desktop/src/styles/chat.css`.
- Tests/evidencia: `script/tui-qa.ts`, `script/tui-preview.ts`, `script/desktop-commands.ts`, `apps/desktop/scripts/{commands-check.cjs,game-check.cjs,features-check.cjs,live-check.cjs}`, `docs/commands.md`, `docs/evidence/{tui-qa-console.txt,desktop-commands-check.txt,live-swarm-snake.txt,snake-3d-check.txt,snake-3d-*.png}` y `demos/snake-3d/snake-3d.html`.

## 14.8 La TUI «bugueada» con el enjambre: ancho de glifos, panel por agente y sesiones limpias (2026-12-24)

Capturas del usuario: (1) en Chat, las pestañas de la cabecera con `⚡` se “filtraban” en la fila de vistas y

`effort medioenter enviar…` aparecía pegado; (2) en Sesiones, decenas de sesiones hijas `swarm-*` con títulos truncados a lo bruto; (3) el enjambre de Pac-Man (8 subagentes) “falló”: solo 1/8 terminó bien.

### Causas raíz (verificadas en la BD y con un emulador VT)

1. **Ancho de terminal mal contado + línea extra por frame.** `Canvas` contaba cada glifo como 1 columna, pero `⚡` (y CJK/emoji) ocupan **2** en la terminal; cada fila con un glifo ancho desbordaba, la terminal envolvía y desplazaba la pantalla alternativa (scroll acumulado). Además `toAnsi()` anteponía `\x1b[H` como elemento separado del `join("\r\n")`, añadiendo una línea por frame. Verificación: emulador VT alimentado con un frame real a 150 columnas daba `scrolls=6, diffs=34` (y 25 con glifos anchos) antes del arreglo; después, **`scrolls=0, diffs=0`** en Chat y Sesiones.
2. **Sesiones hijas mezcladas con conversaciones.** `SessionStore.list()` devolvía también las sesiones de subagentes (`agent swarm-…`), que llenaban pestañas de cabecera, home y vista Sesiones con títulos cortados por caracteres sin elipsis.
3. **El enjambre Pac-Man (sesión `ses_my1rbxlvg6zx15ie`)**: los 8 subagentes se crearon a las 16:14:38 UTC y:
   - `4/8` agotó el presupuesto de salida razonando (`finish_reason: length`, 16.384 tokens de razonamiento = `outputLimit`);
   - `5/8` y `6/8` terminaron con `reason: aborted` tras comandos `bash` largos (salida truncada a «exit 143» y un `write` con argumentos cortados);
   - `7/8` y `8/8` **nunca arrancaron** (quedaron en cola) porque a las 16:17:49 UTC el turno padre ya estaba cancelado/abortado;
   - la síntesis corrió con la señal abortada y devolvió el resumen de respaldo («1/8 correctos»).
   Es decir: no fue un fallo del panel, fue el límite de tokens de salida por paso + cancelación. El panel de entonces solo emitía líneas de tool `⚡ [i/N] → título`, ilegibles mezcladas con el chat.

### Cambios

- **Ancho real de glifos** (`packages/tui/src/width.ts`, nuevo): `charWidth`, `stringWidth`, `clipByWidth` (rangos zero-width y wide tipo wcwidth, incluido `⚡` = 2). `Canvas.put()` escribe glifos anchos en 2 celdas (continuación vacía) y combina marcas diacríticas en la celda anterior; `text`/`textClipped`, `wrapSpans`, `wrapped()` y `drawInputWithCursor` miden en columnas reales; `drawLines` coloca el marcador con su ancho real. `toAnsi()` ya no añade la línea extra: devuelve `"\x1b[H" + filas.join("\r\n")` y la fila inferior sigue sin escribir la última celda.
- **Panel de enjambre dedicado** (TUI: `renderSwarmLines()` en `views.ts`; `RunState.swarm` en `state.ts`; eventos en `app.ts`):
  ```
  ⚡ Enjambre · 1/2 terminados · 1 trabajando · máx. 5 a la vez
  Estrategia: …
  ✓ 1/2 · Parte uno
      disenador · general · 3 pasos · 1s
      └ INFORME-SUBAGENTE-1
  ◐ 2/2 · Parte dos
      programador · general · trabajando 3s
  ○ … en cola
  ```
  Los eventos `session.swarm.*` llegan ahora con `role`, `dynamicAgent`, `aborted` y `error`. Las líneas sueltas `⚡ [i/N] →` desaparecen; la línea de estado muestra `Enjambre X/Y · trabajando · en cola · esc cancela`. En vistas distintas del Chat, la actividad muestra `⚡ N conversación(es) trabajando` en vez de «pensando…».
- **Escritorio**: `SwarmPanel` en `ChatView.tsx` (un bloque por agente con glifo de estado, título, rol/agente/pasos/tiempo e informe o error) alimentado por los mismos eventos; CSS `.swarm-panel` en `chat.css`. Ya no se crean tarjetas de tool falsas para el enjambre.
- **Lista de sesiones limpia**: `SessionStore.list({ excludeSubagents })` filtra `agent LIKE 'swarm-%'`; `GET /api/sessions?excludeSubagents=1` (y la app de escritorio lo pide siempre). En la máquina real: **37 sesiones → 15 conversaciones** (22 hijas ocultas; solo quedan `build` y `plan`). La TUI además tiene interruptor `s` / chip «s Subagentes» en la vista Sesiones para verlas cuando se quiera.
- **Cancelación del enjambre coherente** (`agent.ts`): `aborted` se calcula una vez (señal o cualquier subagente abortado); si se canceló, **no** se gasta la llamada de síntesis y se guarda un resumen claro («Enjambre cancelado: X/Y…») con el detalle por agente. Presupuesto de planificador/síntesis: `SWARM_MAX_OUTPUT_TOKENS = 32.768`.
- **Comandos internos con el turno en curso**: en TUI y escritorio, `/abort`, `/effort`, `/help`, `/plan`… se ejecutan aunque la conversación esté trabajando; solo los prompts esperan. (Antes `/abort` tecleado con un turno vivo era ignorado por la guarda de `busy`.)
- **Paleta `/`**: al escribir un espacio tras el nombre ya no se queda atrapado en el filtro: la paleta se cierra y los argumentos siguen en el composer.
- **Chip Build/Plan**: el glifo `⚒` (ancho en varias terminales) se sustituye por `✎`.
- **Recuperación de inbox** (migración v9, `owner_pid`/`heartbeat_at`): `recoverInbox()` salta los items cuyo proceso dueño sigue vivo (p. ej. la TUI abierta mientras arranca el servidor) en vez de re-ejecutarlos; solo recupera procesos muertos y devuelve `skipped`.

### Evidencia

```
Emulador VT (frame real 150×34, glifos anchos = 2):
view=sessions emojiWide=2 scrolls=0 diffs=0
view=chat     emojiWide=2 scrolls=0 diffs=0

bun run script/tui-qa.ts
 tui-qa: 139/139 OK   (panel por agente, sin líneas «⚡ [i/N] →», fila de vistas intacta,
                       Sesiones sin hijas por defecto, tecla s para mostrarlas)

bun run script/desktop-commands.ts
 commands-check: 43/43 OK  (panel .swarm-panel con agentes done e INFORME-SUBAGENTE visibles)

bun test packages
 176 pass · 0 fail · 1378 expect() calls · Ran 176 tests across 23 files.
```

Archivos: `packages/tui/src/{width.ts,canvas.ts,components.ts,richtext.ts,views.ts,render.ts,state.ts,app.ts}`, `packages/core/src/{agent.ts,session.ts,db.ts}`, `packages/app/src/index.ts`, `packages/server/src/routes.ts`, `apps/desktop/src/views/ChatView.tsx`, `apps/desktop/src/styles/chat.css`, `apps/desktop/src/lib/{api.ts,demo.ts}`, `script/tui-qa.ts`, `apps/desktop/scripts/commands-check.cjs`.

## 14.9 Texto repetido/sucio, barra inferior limpia, Kanban que sí ejecuta, memoria selectiva y sesiones del escritorio aisladas (2026-12-24)

Reporte del usuario: (1) el texto del asistente se repetía y se veía sucio en TUI y escritorio; (2) la barra inferior y la zona de mensajes estaban sobrecargadas; (3) Kanban no ejecutaba nada — la tarjeta «abreme el bloc de notas» llevaba desde el día anterior en `backlog` sin un solo intento — y la TUI ni siquiera arrancaba el dispatcher; (4) la memoria guardaba basura; (5) en el escritorio los borradores se filtraban entre conversaciones y se podía enviar a dos a la vez.

### Causas raíz (verificadas en la BD real)

1. **Texto repetido**: el stream en vivo y los mensajes persistidos se renderizaban a la vez sin reiniciar el stream al empezar el mensaje (`session.message.start`); además SubQ devuelve razonamiento cifrado enorme por paso, así que cada paso repite su introducción y el transcript mostraba el mismo párrafo varias veces por turno. Las líneas de tool en vivo además volcaban JSON crudo.
2. **Barra inferior duplicada**: el estado final repetía contexto/caché ya visibles a la derecha («Listo · ctx 5.0K · caché 0 · salida 1   ctx 5.0K/100.0K…»), con placeholder e hints largos ocupando el composer.
3. **Kanban parado**: `kanban_create` creaba por defecto en `backlog`, y el dispatcher solo reclama tarjetas `ready` — es decir, todo lo creado por el agente quedaba aparcado para siempre. La tarjeta real `kbn_my0qddzv9n21dd1t` («abreme el bloc de notas», creada 2026-12-23T22:55Z) tenía **0 intentos**. Y la TUI no arrancaba ni el dispatcher ni las automatizaciones al abrirse.
4. **Memoria con basura**: la extracción corría sobre cualquier turno — incluidos subagentes (depth>0), el propio comando `/swarm creame un juego…`, preguntas retóricas («como me llamo?») y texto interno de los wrappers de subagente («Tarea completa del usuario:…») — con triggers laxos (`siempre`, `nunca`, `quiero que`, `soy`/`uso` a secas). En la BD real había 16 entradas, con esas clases de ruido.
5. **Escritorio mezclaba sesiones**: el borrador era un único estado compartido; al cambiar de pestaña el texto tecleado en una conversación podía enviarse a otra.

### Cambios

- **Transcripción limpia (TUI y escritorio)**: al llegar `session.message.start` se reinicia el stream en vivo y se recargan los mensajes persistidos (un solo origen de verdad). En la TUI, `buildChatLines` deduplica párrafos repetidos (>30 caracteres normalizados) por turno y elimina la línea en blanco entre pasos del mismo turno; las líneas de tool en vivo se formatean con glifo + resumen corto (sin JSON crudo), se suprimen duplicados consecutivos y se muestran las últimas 3. En el escritorio, `dedupeRepeatedTexts()` aplica la misma limpieza.
- **Barra inferior a lo esencial**: el estado final es solo `Listo` / `Turno cancelado`; contexto, caché y costo viven únicamente a la derecha, sin duplicar. Placeholder acortado a «Escribe un mensaje…» e hints reducidos en ambas UIs.
- **Kanban ejecuta**: `kanban_create` crea por defecto en `ready` (y usa el título como prompt si no se da otro), de modo que el dispatcher lo toma y lo ejecuta; `status:"backlog"` explícito sigue aparcando sin ejecutar. La TUI ahora arranca el dispatcher de Kanban y las automatizaciones cuando están activados.
- **Memoria solo con hechos duraderos importantes**: la extracción solo corre en turnos de usuario de profundidad 0 (el runtime salta `afterTurn` para subagentes); se descartan slash commands, prompts wrapper de swarm/subagente, preguntas y frases con pinta de secreto; se eliminan los triggers laxos. `MemoryStore.saveEntry` añade dedupe por casi-duplicado (contención de tokens: ≥3 compartidos y ≥75 % del conjunto menor) además del exacto.
- **Escritorio con sesiones aisladas**: borrador y archivos adjuntos por sesión (`draftsBySessionRef`/`filesBySessionRef`, guardados/restaurados al cambiar `activeId`); lo tecleado en una conversación jamás se envía a otra. El cliente demo también filtra agentes `swarm-*` de la lista de sesiones.

### Evidencia

```
# Kanban E2E con la tarjeta real atascada (kbn_my0qddzv9n21dd1t):
#   backlog (0 intentos, desde 2026-12-23T22:55Z)
#   → movida a ready vía API → dispatcher la reclama
#   → sesión ses_my1z1mvgonx1fkzs ejecuta Start-Process notepad
#   → done en ~9 s · notepad queda abierto (PID 13384 al probar)
#   → GET /api/kanban tras la ronda: status=done, attempts=1

bun test packages
 179 pass · 0 fail · 1399 expect() calls · Ran 179 tests across 23 files.
 (con --timeout 180000: la primera corrida completa bajo carga de la máquina
  dio 5 timeouts de test —5 s/30 s por test— sin fallos de código)

bun run typecheck                      → todos los paquetes OK (exit 0)
npm --prefix apps\desktop run typecheck → exit 0
npm --prefix apps\desktop run build     → ✓ built (exit 0)

bun run script/tui-qa.ts
 tui-qa: 139/139 OK  (estado final «Listo» sin duplicar ctx/caché, transcript sin repetidos;
                      salida en docs/evidence/tui-qa.txt)

# Escritorio contra el servidor final (dist/lunes.exe en 127.0.0.1:4096), salidas en docs/evidence/desktop-*.txt:
desktop-commands: 43/43 OK · desktop-stream: 7/7 OK · desktop-mcp-login: 10/10 OK
desktop-question: 6/6 OK (respuesta "dev") · features: 12/12 OK · live: 4/4 OK (nonce VIVO-KWBX9, 7 s)
a11y: 3/3 OK

npm run dist (apps/desktop)  → exit 0 · release\LUNES Setup 1.0.0.exe (164.104.592 bytes)
  lunes.exe empaquetado == dist\lunes.exe · SHA256 66173D187DDC6902AF907D1F61F897BB2A361811FD4CC774CC2293CFD9837323
  (salida completa en docs/evidence/desktop-dist.txt)
```

Archivos: `packages/tui/src/{app.ts,views.ts,components.ts}`, `apps/desktop/src/views/ChatView.tsx`, `packages/kanban/src/tools.ts`, `packages/memory/src/{intelligence.ts,store.ts}`, `packages/core/src/agent.ts`, `packages/{memory,kanban,core,app}/test/…`, `script/tui-qa.ts`, `docs/testing-report.md`.

## 14.10 Dos repos (privado con mi respaldo + público MIT) y video del README (2026-12-24)

A petición del usuario: (1) conservar todo lo suyo en un repo **privado** — el propio
`pureform132/lunes-agent` más la carpeta `mi-backup/` con sus memorias — y (2) publicar
aparte un repo **público** `pureform132/lunes` con licencia MIT para que cualquiera pueda
descargar y usar L.U.N.E.S. como harness/asistente, con buen SEO (descripción, topics,
README de nivel agencia) y un **video** mostrando una tarea ejecutándose en la TUI
(estilo retro-terminal, el favorito del usuario) y en el escritorio (estilo pixel-art),
con mucho movimiento, humor y la honestidad de «v0.1.0 todavía verde».

### Decisiones

- **Las claves API nunca suben a GitHub — ni al repo privado.** `mi-backup/` guarda
  `memory.md`, `soul.md`, `persona.md` y `config.redacted.json` (verificado: 0 valores
  secreto; los nombres de variable se conservan). `secrets.json`, `mcp-auth.json` y
  `lunes.db` quedan fuera del repo (guía de restauración en `mi-backup/README.md`).
- **Repo público = copia limpia** desde el `HEAD` confirmado: sin `docs/evidence/`,
  con las rutas personales saneadas (`~/…`), escaneo de secretos limpio, `LICENSE`
  (MIT), `.env.example` sin valores y el `.gitignore` reforzado.

### Video (`video/demo.html` + `video/render.mjs`, pipeline `seek(t)`)

22 s, 16:9, 128 BPM, sonido sintetizado (kick/hats/clap/bajo + blips de tecleo,
ticks de la bola con pitch creciente, whooshes, booms de slam y riser):

1. **S1 Retro terminal** (0–5,6 s): `C:\> lunes`, prompt tecleado
   «hazme un snake 3d y abre el bloc de notas», `/swarm` crea el juego,
   Kanban `backlog -> ready -> done` abre el Bloc de notas (el caso real de §14.9).
2. **S2 Pixel-art desktop** (6,2–12,2 s): bola pixel con gravedad constante que salta
   sidebar → input (escribe el prompt) → burbuja (LISTO) → pestaña 2 (la ✕ la cierra
   con poof) → sellos Kanban de la burbuja.
3. **S3 Feature slam** (12,5–18,8 s): 53 comandos+swarm ×15 · Kanban que ejecuta ·
   memoria que aprende sin basura · 124 modelos · cero modelos locales · TUI + escritorio.
4. **S4 Todavía verde** (19–22 s): bonsái pixel que brota, «v0.1.0, recién brotando»
   y end card con `github.com/pureform132/lunes`.

Render en 8 bloques `.mkv` de 2,75 s (la máquina se reinicia bajo carga sostenida;
cada bloque sobrevive y se verifica por duración/frames) + audio aparte
(`video/audio.mjs`) → MP4 final normalizado.

### Evidencia

```
ffprobe assets/lunes-demo.mp4: duration=21.996 · 1920x1080 · 30/1 fps · h264+aac
assets: lunes-demo.mp4 2.927.209 bytes · lunes-demo.gif 1.072.074 bytes (12 s) · póster 169.623 bytes
video/final.mp4 loudnorm I=-16 TP=-1.5 (render.mjs) · frames clave verificados (póster 5,3 s y end card 21,5 s)
```

Archivos: `video/{demo.html,render.mjs,audio.mjs,fetch-fonts.ps1,fonts/}`,
`assets/lunes-demo.{mp4,gif}`, `assets/lunes-demo-poster.jpg`, `LICENSE`,
`.env.example`, `mi-backup/`, `README.md` (nuevo, de agencia), `.gitignore`.

## 14.11 Scroll de la TUI, memoria que clasifica primero, directorio de trabajo del escritorio y rescate Kanban (2026-12-25)

Reporte del usuario: (1) la TUI no dejaba deslizar — lag/freeze a ~3 fps y seguía deslizando tras soltar;
(2) la memoria guardaba datos poco importantes; pide clasificar el prompt *antes* de analizarlo
(gusto personal / reglas del usuario / cosas efímeras del proyecto); (3) el escritorio debe dejar
elegir el directorio de trabajo y guardarlo al cerrar, como Claude Code/Codex; (4) Kanban no ejecutaba
una tarea puesta hacía dos días.

### 1. Scroll de la TUI: causa raíz y arreglo

Cada evento de rueda llamaba a `draw()` **síncrono** (7 ramas del handler) y `onData` dibujaba otra vez:
dos renders completos por evento, cada uno reparsing todo el transcript (`buildChatLines` + markdown
por línea). Con la inundación de eventos de un gesto de rueda, el bucle se saturaba (~3 fps) y los
eventos en cola seguían moviendo el scroll tras soltar el ratón.

- **Coalescencia**: rueda, spinner (90 ms) y el final de `onData` usan ahora `requestDraw()`
  (throttle 33 ms con draw inmediato si ya pasó la ventana): un gesto de rueda = ráfaga de updates
  baratos de `state.scroll` + un solo render por ventana. Al soltar, la cola se drena en µs; no hay deriva.
- **Caché de líneas**: `cachedChatLines` en `views.ts` (WeakMap por `State`) con huella O(partes):
  ids de mensajes/partes + longitudes de texto + tarjetas expandidas + ancho + tema; en vivo añade
  longitudes de stream, snapshot del swarm y cubo de 1 s. Deslizar ya no reparsea nada.

### 2. Memoria: clasificar primero, extraer después

- Nuevo `MemoryClassification` en core: `IntelligenceHooks.classifyPrompt` se invoca en `run()`
  (depth 0) **antes de analizar la petición**; el veredicto viaja a `afterTurn` como `memoryClass`.
- `classifyPromptForMemory` puntúa cada frase (ES/EN): señales durables fuertes (+2: recuerda/memoriza,
  me llamo, reglas tipo «nunca hagas…», «siempre que…», from now on), suaves (+1: me gusta/prefiero/odio,
  soy desarrollador…, vivo en…, mi editor es…, uso… al inicio, por defecto, nombre del proyecto) y
  señales efímeras (+2: «en este proyecto», temporalmente/por ahora, preguntas; +1: imperativos de tarea
  al inicio, «quiero que…», hoy/ahora mismo, rutas de archivo). Frase durable si score_durable ≥ 2
  (o ≥1 sin señal efímera) sin ser superada por lo efímero. Categoría: `durable | mixed | ephemeral`.
- `extractMemoryCandidates` solo mina las frases durables (la tarea de un prompt mixto se descarta).
  Patrones nuevos: sección `reglas` y gustos con odio/detesto; identidad por rol/datos/entorno.

### 3. Directorio de trabajo en el escritorio

- **Backend**: `config.workdir` (+ env `LUNES_WORKDIR`); `LunesApp.create()` lo usa como directorio
  efectivo si no le fijan otro; `setWorkdir()` valida, persiste con `patchGlobalConfig({workdir})`
  (sobrevive a cerrar/reabrir) y emite `workdir.changed`. `GET/POST /api/workdir`.
- **Electron**: diálogo nativo `lunes:dialog:pickDirectory` (preload + tipos); el autostart del backend
  lee el `workdir` guardado y arranca con ese `cwd` + `LUNES_WORKDIR`.
- **UI**: botón de carpeta en la TitleBar (nombre de la carpeta; ruta completa en el tooltip) que abre
  el selector nativo y guarda al instante (espejo en `localStorage` para el primer frame); el campo de
  Ajustes ahora lee el directorio real del servidor y guarda al salir del campo. Las sesiones nuevas
  (y Kanban/automatizaciones) heredan el directorio; las existentes conservan el suyo (`/cd` para mover una).

### 4. Kanban: la tarjeta zombi y el rescate

Evidencia en la BD real: tarjeta `kbn_my24tjxny2gxnc4o` («abreme el bloc de notas», prioridad urgent)
creada en `backlog` y movida a mano a `in_progress` (evento `card.moved`) quedando con
`locked_by/locked_at = NULL` y `attempts = 0`: el dispatcher solo reclamaba `ready`, y `reclaimStale`
exigía `locked_at NOT NULL` — invisible para siempre (el dispatcher del servidor sí corría: 504 ticks).

- `claim()` incluye `in_progress` con lock nulo (guarda atómica `locked_at IS NULL`, segura con dos
  dispatchers en procesos distintos) y registra el `from_status` real.
- `reclaimStale()` también rescata locks nulos envejecidos. `start()` hace tick inmediato al arrancar.

**E2E en vivo (2026-12-25)**: reiniciado el servidor con el nuevo `lunes.exe`, la secuencia en
`kanban_events` fue `dispatch.stale-reclaimed → claimed (intento 1) → retry ×2 → claimed (intento 3)`
con motivo `HTTP 402 Insufficient credit balance` de SubQ (saldo agotado: el usuario debe recargarlo),
y tras moverla a `ready` con el modelo en NVIDIA: `claimed → dispatch.completed → done` con resumen
«Listo. El Bloc de notas ya está abierto» y, en la sesión ejecutora `ses_my31uywsxca1zyzj`, la tool
`bash` `Start-Process notepad` con exit 0. La maquinaria dispatcher/estados queda probada de punta a
punta; el único bloqueo restante fue externo (crédito SubQ), visible en el motivo de la tarjeta.

### Evidencia

```
bun test packages --timeout 180000
 183 pass · 0 fail · 1430 expect() calls · Ran 183 tests across 23 files. (exit 0;
 4 nuevos: rescate Kanban null-lock, tick inmediato, clasificador de memoria, /api/workdir)

bun run typecheck → todos los paquetes OK · desktop typecheck + build OK
bun run script/tui-qa.ts → tui-qa: 139/139 OK

Desktop contra el servidor final (exe nuevo): commands/stream/mcp-login/question/a11y exit 0 ·
features 13/13 (nuevo: botón de directorio en la TitleBar con nombre+ruta) ·
live 4/4 con NVIDIA (nonce VIVO-Y0BY4, 6 s; con SubQ la llamada se colgó >240 s —
saldo 402/latencia del proveedor, no de la interfaz).

Kanban E2E (tarjeta real atascada): stale-reclaimed → claimed ×4 (402 SubQ) → claimed (NVIDIA) →
dispatch.completed → done · sesión con bash «Start-Process notepad» exit 0.
lunes.exe recompilado: SHA256 8566A0B6863BE2671C15FDD7653ACDA4B938CABB89927AD9E753302E8C18610E
npm run dist → exit 0 · release\LUNES Setup 1.0.0.exe (164.107.123 bytes) ·
  lunes.exe empaquetado == dist\lunes.exe (mismo SHA256)
```

Archivos: `packages/tui/src/{app.ts,views.ts}`, `packages/core/src/{agent.ts,config.ts}`,
`packages/memory/src/intelligence.ts`, `packages/app/src/index.ts`, `packages/kanban/src/dispatcher.ts`,
`packages/server/src/routes.ts`, `apps/desktop/{electron/{ipc.ts,preload.ts,main.ts},src/lib/{api.ts,demo.ts,types.ts},src/components/TitleBar.tsx,src/views/SettingsView.tsx,src/styles/base.css,scripts/features-check.cjs}`,
tests en `packages/{kanban,memory,server}/test/`.

## 14.12 Último modelo persistido y memoria v2 (Hermes-adaptada) con limpieza real (2026-12-26)

Reporte del usuario: (1) el modelo elegido en la TUI no se quedaba al salir/volver («no aparece
seleccionado el último modelo»); (2) la memoria sigue sin saber qué guardar — le dijo que tenía 15
y no lo guardó — y acumula basura; pide mejorar el autoaprendizaje incluso con intereses dichos de
forma disimulada, limpiar la memoria, y copiar/mejorar el sistema de memoria de Hermes Agent
(`NousResearch/hermes-agent`, MIT © 2025 Nous Research; adaptación con atribución, sin copiar
código del manager/proveedores, que no es el almacén builtin).

### 1. Persistencia del último modelo

`LunesApp.setModel()` nunca escribía config (a diferencia de `setEffort`): al reiniciar se volvía
al `provider`/`model` del archivo. Ahora `setModel` persiste `provider`+`model` con
`patchGlobalConfig` (envuelto en try/catch: persistir jamás rompe el cambio) y actualiza la config
en memoria. El selector de la TUI ya marcaba activo el modelo del runtime, así que al volver a entrar
aparece seleccionado el último. Prueba en vivo: `POST /api/model/set` (NVIDIA) → reinicio del
servidor → `/api/info` sigue en NVIDIA; restaurado después a SubQ/`subq-savant-1.5` en config.

### 2. Memoria v2: clasificar mejor + perfil siempre presente + consolidación

Diagnóstico de «tengo 15» no guardado: sin «años» no había señal; en frase mixta con tarea, el
empate ganaba lo efímero; y aunque hubiera entrado, la recuperación descartaba entradas sin solape
con la consulta (el modelo «no sabía»). Cambios (conceptos adaptados de Hermes: gate de prompts
triviales, perfil de usuario siempre inyectado, scrub de secretos en todo guardado, revisión/
consolidación periódica):

- **Señales de identidad fuertes (+2)**: edad con dígitos con o sin «años» y en palabras
  (ES: quince, dieciséis…; EN: fifteen…), «cumplo N», vivo en…, mascota/cumpleaños.
- **Intereses discretos (+1)**: «ando viciado a…», «me flipa/me mola», «no paro de…», «fan de…»,
  «mi juego/serie/libro favorito es…» → sección `intereses`. **Objetivos** («quiero aprender…»,
  «mi meta es…») → `objetivos`. **Reglas** con forma de prohibición («nunca borres…», «no sobrescribas…»)
  → `reglas`.
- **Gate trivial**: saludos/acks («hola», «vale, gracias») nunca se minan.
- **Extracción**: mínimo de frase 8 caracteres («tengo 15» entra); hasta 2 hechos por frase si el
  segundo es de sección-hecho (identidad/reglas/intereses/objetivos).
- **Perfil siempre presente**: `retrieve()` puntúa las secciones `identidad`/`reglas` (+5, exentas
  del skip por relevancia cero) y `formatMemoryBlock` las presenta como «Perfil del usuario
  (siempre presente)»; el hook además las fusiona si el presupuesto las dejó fuera (máx. 12).
- **`memory_save` rechaza secretos** (mismo `SECRET_RE` que la extracción).
- **Consolidación**: `MemoryStore.consolidate(isJunk)` poda basura (slash-tareas, wrappers de
  subagente, preguntas guardadas como hechos, y entradas `source=conversation` que el clasificador
  actual marca efímeras) y fusiona casi-duplicados por contención conservando la mejor copia.
  Corre sola al crear los hooks (arranque) y bajo demanda con `POST /api/memory/consolidate`.

**Limpieza real de la memoria del usuario**: 15 entradas → 6 útiles tras el arranque con el nuevo
exe (fuera: 2× «Tarea completa del usuario:…», «como me llamo?», `/swarm creame…`, el encargo del
Pac-Man y el «Objetivo: inventariar…» efímeros, y el fragmento duplicado del nombre), más borrado
manual de la especificación de pájaros de Angry Birds (sobrevivía por contener «por defecto») y de
la copia duplicada de la regla de Descargas. Quedan: nombre completo, regla de Descargas (+detalle
de subcarpeta HTML), nunca sobrescribas, nunca borres y reglas de seguridad.

**E2E en vivo (con NVIDIA, restaurado después)**: sesión A «tengo 15 años y últimamente ando
viciado al baloncesto…» → la frase se guardó como identidad; sesión B (nueva, sin contexto)
«¿Cuántos años tengo y a qué ando viciado?» → «Tienes 15 años y ando viciado al baloncesto.»
(ambos datos recuperados). El dato de prueba del baloncesto se borró tras verificar; la edad
(que el usuario sí declaró) queda guardada limpia: «El usuario tiene 15 años.» (identidad, 0.9).

### Evidencia

```
bun test packages --timeout 180000
 186 pass · 0 fail · 1460 expect() calls · Ran 186 tests across 23 files. (exit 0;
 3 nuevos de memoria: edad/intereses/objetivos/trivial, perfil en retrieval, consolidación)
bun run typecheck → todos los paquetes OK
bun run script/tui-qa.ts → 139/139 OK (una corrida dio 138/139 por flakiness de timing
 en «t desactiva el servidor MCP»; la repetición: 139/139)

lunes.exe recompilado: SHA256 B7567C04C72938700DACB809AD931C2D8E2BC8D622DE3FCC6915AE795276AD59
memoria real: 15 → 6 entradas (consolidación al arrancar) + edad guardada = 7 útiles
E2E memoria: sesión B responde «Tienes 15 años y ando viciado al baloncesto.» desde memoria
E2E modelo: setModel NVIDIA → reinicio → /api/info sigue en nvidia/qwen4-35b-a3b → restaurado SubQ
npm run dist → exit 0 · release\LUNES Setup 1.0.0.exe (164.108.675 bytes) ·
  lunes.exe empaquetado == dist\lunes.exe (mismo SHA256 B7567C04…)
```

Archivos: `packages/app/src/index.ts`, `packages/memory/src/{intelligence.ts,store.ts,retrieval.ts}`,
`packages/server/src/routes.ts`, tests en `packages/{memory,app,server}/test/`.

## 14.13 Diccionario de personalidad completo (SOUL del usuario) en el system prompt (2026-12-26)

El usuario entrega su diccionario de comportamiento «casi humano» en 6 txt de Descargas
(`LUNES-SOUL.txt` + `parte1-emociones`, `parte2-conversacion`, `parte3-humor`,
`parte4-vinculo`, `parte5-nucleo`) y pide cargarlo en el system prompt, como guía de
comportamiento separada de la guía de herramientas.

### Integración (decisiones con evidencia)

- **Una sola copia**: verificado que `LUNES-SOUL.txt` (141.364 bytes, 1.602 líneas) ya contiene
  el documento completo — identidad + núcleo + partes 1–4 (los inicios de cada parte aparecen
  literalmente dentro). Cargar SOUL + partes duplicaría ~137 KB sin aportar nada.
- **Adaptación botUSE → mecanismos reales**: la sección de identidad mandaba delegar con
  `bot_assign`/`bot_message`/`bot_list`, herramientas que L.U.N.E.S. no tiene. Se reescribió como
  «tu enjambre» sobre `/swarm` (reparto en paralelo con planificador) y la tool `task`, conservando
  la regla (tú coordinas/revisas/entregas; excepciones: conversación casual y respuestas de una línea).
  Verificado: 0 menciones a botUSE/bot_assign tras la adaptación.
- **Carga**: el texto adaptado vive en `packages/core/src/persona-guide.md` (integrado vía
  `import … with { type: "text" }`, `DEFAULT_PERSONA_GUIDE`) y en `~/.lunes/persona.md`
  (override del usuario, editable sin recompilar). Se inyecta como bloque `<persona-guide>`
  estable y separado del catálogo de herramientas en `buildSystemPrompt`.
- **Tamaño**: 136.388 caracteres ≈ **34.097 tokens estimados** (antes ~5.6k). Es un prefijo
  estable (caché del proveedor ~99 % como en §14.4), pero cada turno paga la lectura cacheada de
  ~34k tokens y los modelos de contexto corto pueden ir justos: recortable en cualquier momento
  editando `~/.lunes/persona.md`. `PERSONA_TOKEN_TARGET` pasa a 35.000.

### Evidencia

```
script/persona-stats.ts → chars=136388 estimatedTokens=34097 target=35000
bun test packages/core/test/context.test.ts → 17/17 (diccionario nuevo en el system prompt,
  sin bot_assign, override de guía personalizada intacto)

Turnos reales (NVIDIA, restaurado a SubQ/Savant‑1.5 después):
· «¿Quién eres?» → «Soy Lunes, la agente que lleva tu código, tu máquina y tus ocurrencias
  desde que Cesar me creó. Gerente de mi propio enjambre, sarcasmo incluido, y siempre de tu lado.»
· «hoy estoy cansado…» → respuesta cálida/burlona con iniciativa («modo batería al 3%… ¿a base
  de café y ansiedad? Pregunto en-serio, te conozco»), sin muletillas de call-center.
bun test packages --timeout 180000
 186 pass · 0 fail · 1462 expect() calls · Ran 186 tests across 23 files. (exit 0;
 los 2 fallos iniciales fueron mocks con ventana 8192 ante la guía de ~34k tokens —
 corregidos alineando los mocks a ventanas reales ≥100k en provider.ts/inbox.test)
bun run typecheck → todos los paquetes OK (el import de texto .md rompía la cascada;
 sustituido por persona-guide.ts generado con script/gen-persona-guide.ts)
bun run script/tui-qa.ts → 139/139 OK
lunes.exe recompilado: SHA256 B95A5ECB171DAB47DD3FE0EE0BD79D5484E8C6A03BCE13C0CC79FA8A1A4FD87B
npm run dist → exit 0 · release\LUNES Setup 1.0.0.exe (164.148.469 bytes) ·
  lunes.exe empaquetado == dist\lunes.exe (mismo SHA256 B95A5ECB…)
```

Archivos: `packages/core/src/{persona.ts (reescrito),persona-guide.md + persona-guide.ts (generado)}`,
`script/gen-persona-guide.ts`, `packages/core/src/provider.ts` (ventana mock realista),
`packages/core/test/context.test.ts`, `mi-backup/persona.md` (respaldo refrescado),
`~/.lunes/persona.md` (guía viva adaptada).

## 14.14 Video demo completa de L.U.N.E.S. (58 s, estilo bonsái limpio) (2026-12-26)

Nueva demo de producto estilo SaaS (skill `explainer-default` + refuerzos de
`explainer-high-energy`, dirección `impeccable` sobre el sistema visual incumbente:
tokens sakura/paper/musgo de `apps/desktop/src/styles/tokens.css`), en español y con el
producto en uso:

1. **Apertura** sobre papel washi con seda lenta: «Conoce a LUNES.»
2. **Título** «Tu agente de IA, en tu idioma.» con resaltado sakura y push-in de cámara.
3. **TUI con personalidad**: prompt tecleado («hoy estoy cansado…») y respuesta cálida/burlona
   de Lunes en directo dentro de la ventana retro-terminal.
4. **Swarm**: `/swarm créame un snake 3d jugable` → panel con 4 subagentes (barras + checks
   escalonados) y cierre «Listo: snake-3d.html creado, verificado y jugable».
5. **Memoria**: sesión nueva con «¿cuántos años tengo?» → «Tienes 15 años…» (recuperación real
   de §14.12) con chip de memoria y resaltado.
6. **Escritorio**: ventana bonsái limpia con **cursor animado** que abre el selector de modelos
   (click + ripple), pasa el ratón sobre «Savant 1.5» y cierra la pestaña «Ideas» con su ✕.
7. **Kanban en demo**: tablero con chip «DEMO · EN CONSTRUCCIÓN»; la tarjeta se mueve
   backlog → listo → hecho, con la nota honesta «el dispatcher ya ejecuta tareas de verdad —
   esta vista se está puliendo».
8. **Cierre/CTA**: palabra rotativa («para programar/investigar/crear/organizar»), end card con
   la URL tecleada `github.com/pureform132/lunes` y llamada «dale una estrella en GitHub».

Audio sintetizado suave a 104 BPM (plucks pentatónicos, ticks de tecleo sincronizados con los
typewriters, clicks del cursor, notas por subagente completado, campana final), normalizado −16 LUFS.
Render por bloques `.mkv` de 5,8 s (30 fps, motion blur ×2, 1 worker — la máquina se reinicia bajo
carga sostenida) + audio aparte, mismo pipeline que §14.10. Las coordenadas del cursor se calibraron
contra el layout real medido en stills (botón del picker, fila del modelo, ✕ de pestaña).

### Evidencia

```
ffprobe assets/lunes-demo-completa.mp4: duration=58.000 · 1920x1080 · 30/1 fps · h264+aac
assets: lunes-demo-completa.mp4 7.041.477 bytes · .gif 1.642.718 bytes (segmento swarm, 12 s) ·
póster 118.597 bytes · render en 20 bloques .mkv de 2,9 s (30 fps, sin subframes: la máquina
reinicia bajo carga sostenida; reanudados por bloques verificando duración)
stills de control: check-demo.png (18 frames) + check2/check3 (coordenadas del cursor calibradas
contra el layout: picker, fila del modelo y ✕ de pestaña) · frame final verificado (end card)
```

Archivos: `video/demo-completa.html` (fuente, pipeline `seek(t)`), `assets/lunes-demo-completa.mp4`,
`assets/lunes-demo-completa.gif`, `assets/lunes-demo-completa-poster.jpg`, README con la demo destacada.

## 15. Puntos bloqueados y limitaciones

1. **Paridad con el backend de referencia**: `docs/parity-matrix.md` documenta 25 capacidades ✅, 14 🟡 y 1 ⛔ de las 40 mínimas, con el hueco exacto de cada una. El único ⛔ es PTY persistente (37), bloqueado en Windows sin un módulo nativo tipo `node-pty`/ConPTY (no hay toolchain C++ en esta máquina). Es la limitación principal del proyecto.
2. **CLI de Claude Code**: no existe como comando independiente en esta máquina (`where claude` falla, sin paquete npm, sin WSL); solo está la app de escritorio, que es la que se inspeccionó. La TUI de Claude no pudo replicarse byte a byte.
3. **Tipografías de Claude**: `Anthropic Sans/Serif/Mono` son propietarias y no están disponibles; se documenta el fallback (`Segoe UI Variable` y `Cascadia Code`).
4. **Análisis semántico del ASAR**: REA alcanzó el límite de 240 s por fuente y devolvió evidencia parcial; el inventario de 2811 archivos y la extracción de CSS/HTML sí se completaron.
5. **Capturas lado a lado de Claude**: no se hicieron para no exponer conversaciones privadas del usuario; la comparación es contra tokens y estructura medidos.
6. **MCP remotos que requieren OAuth** (`elevenlabs`, `composio`, `netlify`, `tripo`): el flujo OAuth (PKCE + registro dinámico + callback + refresh) ya está implementado y probado con un fixture, y la app tiene botón «Iniciar sesión» (la TUI lo tiene en la palette). Queda pendiente que el usuario complete la autorización en el navegador para cada proveedor. ElevenLabs además no ofrece registro dinámico y requiere un `oauth.clientID` (Client ID Metadata Document alojado en una URL pública) en `~/.lunes/config.json`.
7. **`meganote`**: apunta a `C:\Users\~\Downloads\meganote\mcp_server.py`, que ya no existe en disco; queda desactivado en `~/.lunes/config.json`.
8. **Comandos de la app de escritorio**: el popover `/` lista los 53 comandos internos + comandos personalizados + 61 skills; `Enter` con el nombre exacto ejecuta en el servidor (`POST /api/commands/run`), `Tab` completa `/nombre ` para añadir argumentos; un comando personalizado de `.lunes/commands/*.md` se expande en el servidor al enviarse como prompt. `/share` es local (copia JSON + Markdown en `~/.lunes/shares`, no sube nada a internet) y `/update` refresca el catálogo y muestra versión/repositorio (no descarga binarios).
9. **Credenciales de adia**: el servicio se pudo probar en vivo porque se arrancó localmente; con OAuth/password o bind público haría falta que el usuario aportara la credencial.
10. **Latencia NVIDIA**: variable (~8–350 s); el proveedor tiene timeout configurable (`LUNES_REQUEST_TIMEOUT_MS`, 10 min por defecto) y el dispatcher de Kanban tiene timeout por tarjeta (30 min por defecto).
11. **Sin toolchain de Rust**: Tauri no se compiló; se eligió Electron (ADR-003).
12. **Sin modelos locales**: por restricción explícita; todo el modelo va por API.

## 16. Reproducción

```powershell
cd ~/lunes
bun install
bun test packages
bun run typecheck
bun run script/rebrand-check.ts
bun run script/tui-smoke.ts
bun run script/tui-palette-smoke.ts
bun run script/tui-preview.ts
bun run script/live-nvidia.ts      # requiere NVIDIA_API_KEY
bun run script/live-kanban.ts      # 70 s + modelo real
bun run script/live-long-prompt.ts
bun run script/autostart-check.ts  # app Electron + backend auto
bun run script/tui-startup.ts

# app de escritorio
cd apps\desktop
npm run build
npx electron scripts/a11y-check.cjs
npx electron scripts/live-check.cjs   # requiere servidor en 127.0.0.1:4096
npm run dist
```
