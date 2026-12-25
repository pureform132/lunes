# TUI de L.U.N.E.S. · v5 (jardín japonés, ratón + teclado)

`lunes` (sin argumentos) abre la TUI. Es un renderer propio en ANSI 24-bit
(`packages/tui`) sin dependencias nativas, para Windows PowerShell y Windows Terminal.
Mantiene la estructura de la TUI de referencia con marca, textos y paleta propias de L.U.N.E.S.

## Novedades de la v5

- **Todo es clicable con el ratón**: pestañas de sesión, pestañas de vista, chips de la barra de acciones, filas de todas las listas, filas y botones de los diálogos, chips de acción de cada vista, tarjetas de tools, razonamiento, enlaces, MCP de la barra lateral, bloque de contexto y opciones/botones de los modales.
- **Chat ordenado**: mensajes del usuario siempre visibles (`❯` + banda `panelAlt`), respuestas del agente con markdown (negrita, código en línea, bloques de código con colores de diff, enlaces clicables con OSC 8, nombres de archivo resaltados en su propio color), razonamiento colapsable (`∴ ▸ Razonamiento · N caracteres`) y **tarjetas grises de tools** (`▸ 4 comandos · 1 edición`) que se expanden/contraen con un clic o con `Ctrl+O`.
- **Selector `@` de skills**: al escribir `@` aparece la lista **completa** de skills activas (las 61 instaladas), filtrable por nombre o descripción; `Enter` inserta `@nombre ` y el turno activa esa skill.
- **Contexto y caché visibles**: la barra lateral y la línea de estado muestran el contexto real de la última petición (`ctx 10.6K/4.2M (0%)`), el porcentaje de tokens servidos desde caché del proveedor (`caché 99% · 10.5K reutilizados`) y el acumulado de la sesión (`acumulado … · $coste`), separados para no confundir contexto actual con consumo acumulado. Hacer clic abre el detalle «Contexto y caché».
- **Más atajos rápidos**: `Ctrl+E` conversaciones, `Ctrl+N` nueva conversación, `Ctrl+R` ciclo de permisos, `Ctrl+B` barra lateral, `Ctrl+O` expandir/contraer tarjetas, `Ctrl+T` tema, `Ctrl+K` modelo, `Ctrl+P` comandos.
- **10 vistas**: Chat, Sesiones, Kanban, Memoria, Skills, Modelos, MCP, Permisos, Claves y Ayuda.
- **Claves API**: vista «Claves» con edición enmascarada; se guardan en `~/.lunes/secrets.json` (local) o se leen de las variables de entorno; nunca se muestran ni se registran.
- **Modos de permisos**: «Preguntar siempre», «Intermedio (solo los peligrosos)» y «Completos» con botón en la barra de acciones, `Ctrl+R`, vista Permisos y persistencia en `~/.lunes/config.json`.
- **Estructura del código**: `keys.ts` (parser de teclado y ratón), `screen.ts` (pantalla alternativa + mouse tracking), `canvas.ts` (celdas con color/estilo/enlace OSC 8), `richtext.ts` (markdown en línea, ajuste de líneas con estilos, tarjetas de tools), `components.ts` (cabecera, sidebar, composer, diálogos y modales), `views.ts` (transcript y vistas de lista), `render.ts` (composición completa del frame y regiones `HitRegion`), `app.ts` (orquestación, estado, eventos, acciones de teclado y ratón), `garden.ts` (cerezo, luna/sol, bonsái, pétalos), `burst.ts` (ráfagas de flores).
- **MCP fácil**: vista MCP con estado, login OAuth (abre el navegador y muestra la URL en un modal), reconectar, cerrar sesión, activar/desactivar, añadir y eliminar; también desde la barra lateral y la paleta.

## Diseño (sin bordes)

- **Sin líneas ni cajas**: no hay filetes bajo el header, ni separador vertical de la sidebar, ni caja alrededor del composer o del home. Los paneles se separan por fondo (`panel` / `panelAlt` / `panelHigh`) y espaciado.
- **Ventana de 120×34 por defecto** (se adapta al tamaño real del terminal).
- **Header** (fila 0): `❀ L.U.N.E.S.` + chip `+` (nueva conversación) + pestañas de sesión abiertas (la activa con fondo sakura, `⚡` si está trabajando; cada pestaña tiene su botón `✕` para cerrarla — la conversación sigue disponible en la vista Sesiones) + `✦ proveedor · modelo` a la derecha (clicable → selector de modelo).
- **Home** (sin mensajes): logo L.U.N.E.S. en bloques con degradado sakura, línea de musgo, tagline, versión/proveedor/modelo/modo de permisos, **mini bonsái pixel-art en maceta**, caja de prompt plana `❯`, sesiones recientes clicables y el **cerezo grande** con luna/sol y pétalos.
- **Chat**:
  - Usuario: `❯` sakura + texto sobre banda `panelAlt`; los adjuntos se muestran como `[Image N] nombre.png` o `[Archivo] nombre`.
  - Agente: `❀` sakura; markdown con negrita, listas, citas, encabezados, código en línea (`pal.code`), bloques de código con fondo `codeBg` y colores de diff, **URLs clicables** (OSC 8 + clic abre el navegador) y **nombres de archivo resaltados** (`pal.file`).
  - Razonamiento: `∴ ▸ Razonamiento · N caracteres` (colapsado); clic para expandir/contraer.
  - Tools: se agrupan por ejecución en una **tarjeta gris** (`pal.card`) con resumen por categoría (`4 comandos · 1 edición · 2 lecturas`), errores en rojo. Al expandir muestra cada llamada con su glifo y argumento, la salida (6 primeras líneas por tool) y `… +N líneas · clic para ver todo` (abre un modal con la salida completa).
  - Streaming en vivo con el mismo formato; el mensaje del usuario aparece de inmediato antes de que responda el modelo.
- **Sidebar** (≥ 104 columnas y visible): cerezo en medio-bloques, `Contexto` (ctx actual / ventana, barra `█`/`░`, `%`, `caché P% · N reutilizados`, `acumulado … · $coste`, proveedor/modelo), `MCP` con glifos `❀/◌/✿/○/✕` y filas clicables + `› abrir panel MCP`, `Sesión`, y mini bonsái abajo si cabe.
- **Composer** (2 filas): `❯ texto ▌` con cursor real y edición (`←/→/Home/End/Supr/Ctrl+A/Ctrl+U/Ctrl+W`), placeholder con `@ skill · / comandos · ctrl+e chats`; segunda fila con `agente · proveedor · modelo` (clic → selector de modelo) y pista de teclado.
- **Status line**: `agente · modelo · tiempo · tok/s`, actividad a continuación (`⠋ pensando… esc para interrumpir`), derecha `ctx X/Y (%) · caché P% · $coste` (clic → detalle de contexto).
- **Fila de vistas**: `❀ 1 Chat  2 Sesiones  3 Kanban  4 Memoria  5 Skills  6 Modelos  7 MCP  8 Permisos  9 Claves  0 Ayuda` (todas clicables).
- **Barra de acciones**: `← Chat` (en vistas), `❀ Comandos`, `✦ Modelo`, `✧ Esfuerzo: <nivel>`, `✎ Build` / `✎ Plan`, `≡ Chats`, `+ Nueva`, `◈ Permisos: <modo>`, `◐ Tema`, `✕ Salir` — cada chip ejecuta la acción con un clic. El chip «Esfuerzo» abre el selector de `reasoning_effort` (Por defecto, Mínimo, Bajo, Medio, Alto, Máximo) y el chip «Build/Plan» alterna el modo de la conversación.
- **Varias conversaciones a la vez**: cada chat tiene su propio turno en vivo (`RunState` por sesión: texto, razonamiento, tools, cronómetro, tokens). Si una conversación está trabajando puedes crear otra (`+`, `Ctrl+N`), cambiar de pestaña y enviar mensajes en ella; `Esc`/`Ctrl+C` cancelan solo el turno de la conversación activa. Los comandos internos (`/abort`, `/effort`, `/help`…) funcionan aunque el turno esté en curso.
- **Ancho real de glifos** (`packages/tui/src/width.ts`): `⚡`, CJK y emoji ocupan 2 columnas en la terminal; el Canvas los escribe en 2 celdas y recorta/envolver por columnas reales. Sin esto, cada fila con un glifo ancho desbordaba la terminal, envolvía y desplazaba toda la pantalla (cabecera y fila de vistas «filtradas» entre líneas).
- **Panel del enjambre** (`renderSwarmLines`): un bloque por subagente con glifo de estado (`✓`/`✗`/`◐`/`○`), `i/N · título`, meta (rol · agente · pasos · tiempo) e informe o error. La vista Sesiones oculta por defecto las sesiones hijas de `/swarm`; pulsa `s` (o el chip) para verlas.
- **Comandos slash**: `/` abre la paleta con todos los comandos internos (los de la referencia v2.5.1 + `effort`, `plan`, `build`, `swarm`…) y skills. También se pueden escribir completos (`/effort high`, `/plan`, `/build`, `/swarm <tarea>`, `/undo`, `/redo`, `/compact`, `/help`…). Lista completa en `docs/commands.md`.

## Ratón (`packages/tui/src/keys.ts`, `screen.ts`, `render.ts`)

- Al entrar se activa `ESC[?1000h` (click y rueda) + `ESC[?1006h` (SGR); al salir se desactiva (`ESC[?1006l ESC[?1000l`).
- El parser reconoce `ESC[<botón;x;yM/m` (coordenadas 1-based → 0-based), incluidas secuencias partidas entre chunks, botón izquierdo, rueda arriba/abajo y modificadores Shift/Alt/Ctrl.
- En cada frame se construye una lista de `HitRegion` (rectángulo + callback). El clic izquierdo ejecuta la región más superficial que contenga el punto; la rueda desplaza el chat, mueve la selección en listas/diálogos o desplaza los modales de detalle.
- La selección de texto del terminal sigue disponible manteniendo `Shift` (comportamiento estándar de xterm con mouse tracking).

## Diálogos y modales

| Panel | Cómo se abre | Contenido | Cómo se cierra |
|---|---|---|---|
| Comandos | `Ctrl+P`, `/` o chip «Comandos» | Búsqueda, secciones `Comandos`, `Vistas`, `Acciones`, `Skills`, `MCP`; cada fila ejecuta con clic | `↑↓`, `Enter`/`Tab`, `Esc`, clic en `esc ✕` |
| Seleccionar modelo | `Ctrl+K`, chip «Modelo», cabecera derecha o `m` en Modelos | Búsqueda, modelos agrupados por proveedor (`NVIDIA`, `SubQ`, `SubQ 2`, `Google`), activo `❀`, contexto e id | `↑↓`, `Enter`/clic cambia el modelo en caliente, `Esc` |
| Esfuerzo (effort) | Chip `✧ Esfuerzo`, `/effort` o `/variants` | Por defecto + 5 niveles (`minimal`, `low`, `medium`, `high`, `max`) con etiqueta y descripción | `↑↓`, `Enter`/clic aplica y persiste en `~/.lunes/config.json`, `Esc` |
| Agentes | `/agents` | Agentes disponibles y agente activo de la conversación | `↑↓`, `Enter`/clic aplica, `Esc` |
| Conversaciones | `Ctrl+E` o chip «Chats» | Búsqueda, `+ Nueva conversación`, lista de sesiones con tiempo y tokens | `↑↓`, `Enter`/clic abre, `Esc` |
| Mencionar skill | Escribir `@` en el chat | Lista completa de skills activas filtrada por `@texto` | `↑↓`, `Enter`/`Tab`/clic inserta `@nombre `, `Esc` |
| Permiso | Lo pide el agente | Descripción, `herramienta: patrón`, opciones `Permitir una vez`, `Permitir siempre (esta sesión)`, `Rechazar` | `↑↓` + `Enter`, `y`, `n`, `Esc` o clic |
| Pregunta del agente | Herramienta `question` | Pregunta, opciones (clic para responder) y campo de respuesta | `Enter` responde, `Esc` cancela |
| Entrada | Kanban (`n`), Memoria (`n`), MCP (`a`) | Campo de texto | `Enter` guarda, `Esc` cancela |
| Clave API | Claves (`Enter`/clic) | Campo enmascarado (`•`) | `Enter` guarda, `Esc` cancela |
| Confirmación | Sesiones (`d`), Memoria (`d`), MCP (`x`) | Título | `y` / clic en Sí, `n`/`Esc` |
| Detalle | Kanban (eventos), Memoria, Skills, salida larga de tools, contexto | Texto completo con desplazamiento | `↑↓`/`PgUp`/`PgDn`/rueda, `Esc`, botones `↑ ↓ Cerrar` |

## Teclas rápidas

| Tecla | Acción |
|---|---|
| `Ctrl+E` | Cambiar de conversación (selector rápido) |
| `Ctrl+N` | Nueva conversación (sin detener las que ya trabajan) |
| `Ctrl+K` | Seleccionar modelo (todos los proveedores) |
| `Ctrl+P` | Paleta de comandos y skills |
| `Ctrl+R` | Ciclar modo de permisos: Preguntar siempre → Intermedio → Completos |
| `Ctrl+T` | Tema jardín de noche / de día |
| `Ctrl+B` | Mostrar / ocultar barra lateral |
| `Ctrl+O` | Expandir / contraer todas las tarjetas de tools y razonamientos |
| `Tab` / `Shift+Tab` | Siguiente / anterior vista |
| `1..9`, `0` | Ir directo a una vista (fuera del chat) |
| `@` | Mencionar skill (lista completa) |
| `/` | Comandos desde el chat (también skills) |
| `Enter` | Enviar · abrir · confirmar · activar |
| `Esc` | Cerrar diálogo/modal · volver al chat · interrumpir el turno de esta conversación |
| `/` | Paleta de comandos internos (incluye `/effort`, `/plan`, `/build`, `/swarm`…) y skills |
| `PgUp` / `PgDn` | Desplazar transcript o lista |
| `↑` / `↓` (campo vacío) | Historial de mensajes enviados; si no, desplaza el chat |
| `Ctrl+U` / `Ctrl+W` / `Ctrl+A` | Borrar hasta el inicio · borrar palabra · inicio de línea |
| `Ctrl+C` | Salir (o cancelar el turno de la conversación activa) — funciona en cualquier estado |
| Rueda del ratón | Desplaza chat / listas / modales |

## Comandos, effort y Build / Plan

- **Effort**: `REASONING_EFFORTS` en `packages/core/src/effort.ts` define `minimal`, `low`, `medium`, `high` y `max`. Se envía al proveedor como `reasoning_effort` (Google `max`→`xhigh`, NVIDIA `max`→`high`, SubQ tal cual). Se cambia con el chip `✧ Esfuerzo`, el comando `/effort <nivel>` (o `/variants`, `/thinking`), y se refleja en el composer, la barra de estado y la portada. Persiste en `~/.lunes/config.json`.
- **Modo Build / Plan**: `✎ Build` ↔ `✎ Plan` cambia el agente de la conversación (`session.agent`), con `/plan`, `/build`, `/agent <nombre>` o el selector de agentes (`/agents`). En Plan el agente solo tiene herramientas de solo lectura.
- **`/swarm <tarea>`**: hasta 15 subagentes especializados creados al vuelo, máximo 5 a la vez, con sesión hija por subtarea, eventos en vivo (`⚡ Enjambre…`) y síntesis final en la conversación principal. Detalle en `docs/commands.md`.
- Lista completa de comandos (paridad con la referencia v2.5.1 + extras): `docs/commands.md`.

## Vistas

| Vista | Contenido | Acciones (teclado y clics) |
|---|---|---|
| 1 Chat | Conversación, streaming, `@` skills, `/` comandos | Escribir, `Enter`, `Esc`, clic en enlaces/tarjetas/razonamiento |
| 2 Sesiones | Todas las conversaciones | `Enter`/clic abre · `n` nueva · `d` borra · `f` ramifica; chips clicables |
| 3 Kanban | Tablero y dispatcher | `n` crea · `m` siguiente columna · `r` ready · `t` tick · `s` start/stop · `p` pausa · `x` cancela · `e`/`Enter` eventos |
| 4 Memoria | Memoria a largo plazo (alma + hechos) | `n` añade · `Enter` detalle · `d` olvida; se inyecta sola en cada conversación |
| 5 Skills | Skills activas, propuestas y estado de auto-creación | `Enter` detalle · `a` aprueba propuesta · `x` rechaza · `d` re-escanea |
| 6 Modelos | Todos los modelos de SubQ, SubQ 2, NVIDIA y Google (catálogo remoto completo) | `Enter`/clic activa en caliente · `m` selector |
| 7 MCP | Servidores locales/remotos, estado, herramientas | `Enter` conectar / iniciar sesión / detalle · `l` login · `r` reconectar · `o` logout · `t` activar/desactivar · `a` añadir · `x` eliminar |
| 8 Permisos | Modo activo, 3 modos, pendientes y reglas | Clic en un modo, `↑↓` + `Enter`, `Ctrl+R`; chip «Ctrl+R Ciclar modo» |
| 9 Claves | Estado de claves por proveedor | `Enter`/clic editar clave (enmascarada) · `d` borrar guardada · `r` refrescar |
| 0 Ayuda | Referencia de teclas, clics y vistas | — |

### Añadir un servidor MCP desde la TUI

En la vista MCP pulsa `a` (o el chip «a Añadir») y escribe:

- Remoto: `nombre https://servidor/mcp` (p. ej. `docs https://mcp.ejemplo.com/mcp`).
- Local: `nombre comando con argumentos` (p. ej. `echo bun ruta/al/servidor.ts`, admite comillas: `local node "mi server.js"`).

Se guarda en `~/.lunes/config.json`, se conecta al momento y, si es remoto y pide autorización, aparece el estado `Iniciar sesión`; pulsa `Enter` para lanzar OAuth (se abre el navegador y el modal muestra la URL por si hay que copiarla).

## Contexto, caché y coste

- Cada petición al proveedor lleva: identidad + **diccionario de personalidad** (`<persona-guide>`, ~5.6k tokens; `packages/core/src/persona.ts` / `~/.lunes/persona.md`) + entorno + reglas + índice de skills (61 descripciones recortadas, orden alfabético estable) + skills activas + memoria relevante + catálogo de herramientas diferidas. Los esquemas de herramientas se envían ordenados por nombre: los nativos (31, incluidas `tool_search` y `skill_load`) siempre; las MCP/plugins en bloque todo-o-nada — si todas caben en el presupuesto (`LUNES_TOOL_SCHEMA_BUDGET`, 24 000 caracteres) y 48 herramientas, se envían completas; si no, no se envía ninguna y se agrupan por servidor MCP en `<deferred-tools>` con su número de herramientas para cargarlas con `tool_search` bajo demanda (máximo 10 descubiertas por turno).
- El prefijo estable se mantiene idéntico entre turnos para que el proveedor lo sirva desde caché. La línea de estado y la sidebar muestran `cacheRead / input` de la última petición.
- `ctx X/Y` es el tamaño del **contexto actual** (tokens de entrada de la última petición), no el acumulado; `acumulado` es la suma de la sesión y el coste es el de la sesión.
- Las salidas largas de tools se recortan al reenviarse en el historial (`LUNES_TOOL_OUTPUT_CHARS` 6 000, `LUNES_TOOL_OUTPUT_OLD_CHARS` 1 200 para resultados antiguos, `LUNES_TOOL_OUTPUT_RECENT` 4 recientes): se conservan cabeza y cola y se marca cuántos caracteres se omitieron; la salida completa sigue en la sesión y en la TUI.

## Permisos

- **Preguntar siempre**: solo las herramientas de solo lectura (`READ_ONLY_TOOLS`) se ejecutan sin preguntar; el resto pide confirmación.
- **Intermedio (solo los peligrosos)**: reglas de `config.permissions`; por defecto lecturas, ediciones (`write/edit/patch`), comandos normales y tools MCP con verbo de lectura se permiten; comandos peligrosos (`rm`, `Remove-Item`, `git push`, `iwr | iex`, `curl … | …`, `pip install`, etc.) piden confirmación y los catastróficos (`rm -rf /`, `format *`, `diskpart*`, `bcdedit*`, `del /s /q *`, …) se deniegan. Los comandos compuestos se evalúan por partes (`&&`, `||`, `;`, `|`, `&`, `$(…)`, backticks, `cmd /c`, `powershell -Command`, `bash -c`): si cualquier subcomando es catastrófico se deniega, y si alguno es peligroso se pregunta.
- **Completos**: nunca pide confirmación, incluidos comandos destructivos (es el modo de acceso total).
- El modo se cambia con `Ctrl+R`, el chip «Permisos» de la barra inferior, la vista Permisos o el selector de escritorio; se persiste en `~/.lunes/config.json` (`permissionMode`).

## Claves API

- Vista «Claves» (9): lista los proveedores configurados y muestra si la clave viene de `~/.lunes/secrets.json` (`guardada en secrets.json`) o de la variable de entorno (`variable SUBQ1_API_KEY`), o si falta.
- `Enter` o clic sobre una fila abre un campo enmascarado; al guardar, la clave se escribe en `~/.lunes/secrets.json` con permisos de usuario y se usa en la siguiente petición sin reiniciar (el proveedor lee la clave en cada petición).
- La clave nunca se muestra, no se imprime en la TUI, no viaja en eventos ni se escribe en logs. `d` borra la clave guardada (las de entorno siguen disponibles).
- También se puede hacer desde la CLI: `lunes keys list|set <proveedor> <clave>|delete <proveedor>`, o en la app de escritorio: Ajustes → Claves API.

## Memoria y auto-creación de skills

- **Memoria entre sesiones y a largo plazo**: `MemoryStore` persiste en SQLite (`memory_entries`) y en `~/.lunes/memory/soul.md` + `memory.md`; tras cada turno se extraen hechos duraderos (recuerda/remember, prefiero/prefer, me llamo/my name is, etc.) y en cada turno se inyecta el bloque `<memory>` con recuperación por relevancia y decaimiento. La vista 4 (Memoria) permite añadir, ver, olvidar y ver el alma.
- **Auto-creación de skills**: `AutoSkillCurator` observa cada turno (prompt + herramientas usadas), agrupa turnos similares entre sesiones y, con `skills.autoCreate: true` y `skills.approval: "auto"`, redacta y guarda un `SKILL.md` validado y versionado en `~/.lunes/skills/<nombre>/SKILL.md` sin aprobación manual. La vista 5 (Skills) muestra las propuestas y el estado de auto-creación.

## Jardín procedural (`packages/tui/src/garden.ts`)

- **Medio-bloques (`▀`)**: cada celda terminal lleva 2 píxeles verticales y 2 colores (arriba/abajo), duplicando la resolución del árbol (p. ej. sidebar 38×22 px; home ~43×54 px).
- **Árbol de cerezo**: tronco con raíces, vetas de madera y ramas; copa con 8 lóbulos en 4 tonos (claro, sakura, medio, profundo) + sombra inferior y dithering; flores `❀` brillantes sobre la copa.
- **Ventisca suave**: `windAt(t) = 0.65·sin(t/2.1s) + 0.45·sin(t/3.7s + 1.1)`; la copa se desplaza por filas (`swayAt`, amplitud 5 % del ancho, creciente hacia arriba) y el tronco acompaña. 34 pétalos (`✿ ❀ • ·`) caen con velocidad propia, deriva sinusoidal y empuje del viento; solo aterrizan en huecos de ≥ 3 celdas vacías para no tapar texto.
- **Día y noche**: modo oscuro = cielo ciruela `#120d14`, estrellas que titilan, **luna creciente** pixel-art (`drawMoon` en `pal.moon #f7ecd2`) y cerezo rosa brillante; modo claro = washi `#f3ebdc`, **sol pálido** y rosa más profundo. `Ctrl+T` alterna.
- **Mini bonsái en maceta** (`drawBonsai`, arte 24×16 px): maceta cerámica con sombra, musgo, tronco curvo y copa rosa. Aparece en el home (a la derecha del logo) y al final de la sidebar si hay espacio.
- **Animación**: frame cada 90 ms (~11 fps); `LUNES_ANIMATION=0`, `LUNES_REDUCED_MOTION=1` o `data-motion="reduced"` la desactivan (se dibuja un frame estático).

## Ráfagas de flores (`packages/tui/src/burst.ts`)

- Al escribir: pequeñas ráfagas de 2 pétalos de forma ocasional y suave.
- Al pulsar acciones (enviar con `Enter`, `Tab`, elegir en palette, activar modelo, acciones de vistas): 8–12 flores disparadas desde el control.
- Al cerrar un diálogo o modal (`Esc`, `Enter`, confirmación): 16–20 flores repartidas alrededor del panel.
- Las partículas solo se dibujan en celdas vacías, caen con gravedad suave y se desvanecen en ∼0,5–0,9 s; máximo 260 partículas.

## Paleta de texto enriquecido y tarjetas

| Elemento | Oscuro | Claro |
|---|---|---|
| Texto principal | `#f3e9df` | `#2a1c20` |
| Texto atenuado / tenue | `#b09aa6` / `#7a6673` | `#6b565c` / `#9a858a` |
| Enlaces (OSC 8, subrayados) | `#7fc8ff` | `#1f5f9e` |
| Código en línea | `#f2c879` | `#8a5a00` |
| Fondo de bloque de código | `#1d1522` | `#ece0cc` |
| Nombres de archivo | `#9be0b0` | `#2f6b3a` |
| Tarjeta de tools (fondo) | `#231a29` (`card`) · `#2e2237` (`cardHover`) | `#eee3d1` |
| Texto de tarjeta / tenue | `#a696a3` / `#7d6b79` | `#5d4d52` / `#8a7a7e` |
| Acento sakura | `#ff9ec4` | `#d6487f` |
| Éxito / error / aviso | `#8fd694` / `#ff7b7b` / `#e8c27a` | `#2f7d3a` / `#b42318` / `#a8751b` |

## Proveedores configurados

`~/.lunes/config.json` declara cuatro proveedores:

| Proveedor | Base URL | Variable | Modelos |
|---|---|---|---|
| `subq` (por defecto) | `https://api.subq.ai/v1` | `SUBQ1_API_KEY` | `subq-savant-1.5`, `subq-savant-latest`, `subq-snap-1.3` (`temperature: 1` obligatoria) |
| `subq2` (SubQ 2) | `https://api.subq.ai/v1` | `SUBQ2_API_KEY` (guardada en `secrets.json`) | mismos modelos con su propia clave independiente |
| `nvidia` | `https://integrate.api.nvidia.com/v1` | `NVIDIA_API_KEY` | `qwen/qwen4-35b-a3b`, `nvidia/nemotron-3-ultra-550b-a55b`, `nvidia/nemotron-3.5-lightning-30b-a3b` + catálogo remoto |
| `google` | `https://generativelanguage.googleapis.com/v1beta/openai` | `GEMINI_API_KEY` | `gemini-2.5-flash`, `gemini-3.1-pro-preview`, `gemini-2.5-pro` + catálogo remoto (`models/` se recorta con `stripModelPrefix`) |

Las claves se pueden guardar desde la vista Claves (se escriben en `~/.lunes/secrets.json`) o definir en las variables de entorno; si existe una clave guardada para el proveedor, tiene prioridad sobre la variable de entorno.

## Evidencia

- `docs/evidence/tui-qa.txt` / `tui-qa-console.txt`: QA de usuario con teclado y clics SGR (`script/tui-qa.ts`, **139 comprobaciones**, incluidas la paleta `/` con comandos internos, `/effort`, `/plan`, `/build`, `/status`, `/help`, el chip de effort, el chip Build/Plan, el `✕` de las pestañas y dos conversaciones trabajando a la vez con un proveedor HTTP lento).
- `docs/evidence/desktop-commands-check.txt`: E2E del escritorio (`script/desktop-commands.ts`, **43/43**): selector de modelos por proveedor, effort, Build/Plan, comandos, pestañas con ✕, dos chats a la vez y `/swarm`.
- `docs/evidence/tui-live-chat.txt` / `tui-live-chat-console.txt`: dos turnos reales en la TUI; el segundo se sirve al 99 % de caché (`script/tui-live-chat.ts`).
- `docs/evidence/context-cache.txt`: tamaño de prompt/tools con los 294 tools reales (31 enviados, 263 diferidos), 13.802 tokens de entrada y 99,2 % de caché del proveedor (`script/check-context-cache.ts`).
- `docs/evidence/persona-stats.txt`: tamaño real del diccionario de personalidad (17.880 caracteres, 5.613 tokens en SubQ) (`script/persona-stats.ts --live`).
- `docs/evidence/providers-check.txt`: catálogo completo de los 4 proveedores (124 modelos) y petición real a cada uno (`script/check-providers.ts --live`).
- `docs/evidence/tui-preview.html` y `docs/evidence/tui-*.ansi.txt`: frames reales de todas las vistas (`script/tui-preview.ts`); `tui-frame-*.png` con `script/tui-preview-png.cjs`.
- `docs/evidence/tui-smoke.txt` y `docs/evidence/tui-palette.txt`: recorridos automatizados.
- `script/tui-startup.ts`: tiempo al primer frame.
