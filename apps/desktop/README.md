# L.U.N.E.S. Desktop

Cliente de escritorio para **L.U.N.E.S.** (Local Unified Neural Execution System). Habla con el
servidor local en `http://127.0.0.1:4096` (configurable) y, si no responde, entra en **modo demo**
con datos sembrados para que todas las pantallas se puedan explorar y capturar.

Stack: Electron + Vite + React 18 + TypeScript. Sin frameworks CSS: tokens propios y CSS por vista.

Estética: **jardín japonés retro-terminal** — bonsái + cerezo (sakura) sobre papel washi de día o
ciruela nocturno, con un fondo pixel-art animado por código.

## Comandos

```bash
npm install
npm run dev        # Vite + Electron en modo desarrollo
npm run build      # tsc (renderer + main) + vite build
npm start          # abre la app ya compilada
npm run screenshot # compila y guarda PNGs de las vistas en screenshots/
npm run dist       # instalador de Windows con electron-builder
```

`dev` compila primero el proceso principal y espera a Vite antes de abrir Electron.

> Nota: algunas versiones de npm bloquean los _install scripts_ de Electron. Si tras
> `npm install` falta `node_modules/electron/dist/electron.exe`, ejecuta
> `node node_modules/electron/install.js` una vez.

## Arquitectura

```
electron/
  main.ts            Ventana frameless, IPC de ventana, HTTP y stream SSE
  preload.ts         Puente contextBridge → window.lunes
src/
  lib/api.ts         Cliente HTTP tipado (timeout, errores, normalizadores)
  lib/sse.ts         Suscripción SSE, parseo de eventos y reconexión con backoff
  lib/types.ts       Tipos del dominio y contrato LunesClient (incluye McpServer y Command)
  lib/mcp.ts         Estados MCP (glifo, etiqueta en español y normalización)
  lib/demo.ts        DemoClient con datos sembrados realistas
  lib/demo-data.ts   Semillas de sesiones, mensajes, kanban, memoria, skills, MCP y comandos
  lib/use-resource.ts Hook de carga con estados loading/error/reload
  lib/format.ts      Fechas, tokens, formatTokenCount (12.3K / 1.0M) y descargas JSON
  store/app-store.ts Estado global con useSyncExternalStore + localStorage (aplica data-theme
                      y data-motion antes de montar React)
  components/
    BonsaiMark.tsx        Bonsái en maceta pixel-art en SVG (rejilla 24×24, tokens CSS)
    SakuraBackground.tsx  Canvas fijo con el jardín pixel-art (cielo, luna/sol, estrellas,
                            cerezo con dithering, musgo y pétalos cayendo)
    ContextMeter.tsx      Barra de contexto role="progressbar" (tokens / contextWindow)
    ui.tsx / Icons.tsx / TitleBar.tsx / Sidebar.tsx / RichText.tsx
  views/             Chat, Sesiones, Kanban, Memoria, Skills, Modelos,
                     Permisos y Ajustes (incluye sección MCP)
  styles/            tokens.css + garden.css + base.css + una hoja por vista
public/
  favicon.svg        Bonsái pixel-art estático (colores del tema claro)
  bonsai.png         Icono de ventana 512×512 (transparente) para Electron
scripts/
  dev.mjs            Orquestador de desarrollo
  screenshot.cjs     Captura automática de vistas con capturePage (claro y oscuro)
  a11y-check.cjs     Comprobación de teclado, foco visible y reduced motion
```

### Red y eventos

El renderer **nunca** llama al servidor directamente en Electron: `window.lunes.http` viaja por IPC
al proceso principal, que hace `fetch` con timeout. El stream `/api/events` se abre también en el
proceso principal, se parsea SSE (`event:` + `data:`) y se reenvía al renderer. `src/lib/sse.ts`
gestiona la reconexión con backoff exponencial (0,7 s → 15 s) y mantiene el último transcript
mientras se reconecta. En un navegador sin preload hay fallback directo con `fetch`/`EventSource`.

Endpoints nuevos usados por la interfaz:

- `GET /api/commands` → `{ name, description, template?, kind: 'command' | 'skill' }[]`.
  Alimenta el popover de comandos/skills del composer de Chat.
- `GET /api/mcp` → `{ name, status, error?, tools: string[], lastConnectedAt? }[]`.
  La sección **MCP** de Ajustes muestra el estado, las herramientas y el error de cada servidor.
- `POST /api/mcp/:name/reconnect` → botón **Reconectar** de cada servidor MCP.

### Modo demo

Al arrancar se sondea `/api/health` (2,2 s). Si falla, el store cambia a `DemoClient`: mismas
métodos que el cliente HTTP, respuestas sembradas y badge **DEMO** visible en la barra de título y
en la sidebar. `?demo=1` fuerza el modo demo (lo usan las capturas). El streaming del chat también
se simula: el demo emite los mismos eventos `run.started`, `session.text.delta` y `session.done`.
El modo demo sirve MCP con `grafito` y `rea` conectados, `elevenlabs`, `composio`, `netlify` y
`tripo` pendientes de inicio de sesión y `meganote` en error; `/api/commands` devuelve los comandos
base (`help`, `compact`, `export`, `fork`, `abort`, `skill`) y las skills sembradas.

## Dirección de arte

### Paleta sakura (jardín japonés)

Todos los nombres de token viven en `src/styles/tokens.css`. Los tokens históricos (`--paper`,
`--paper-1..3`, `--ink`, `--ink-04..90`, `--accent`, `--accent-05..60`, `--accent-ink`,
`--accent-deep`, `--glass*`, `--shadow*`, `--radius*`, `--ease*`, `--dur*`) se conservan.

Semánticos nuevos: `--sakura`, `--sakura-soft`, `--sakura-deep`, `--moss`, `--moss-deep`,
`--moss-dark`, `--wood`, `--wood-dark`, `--gold`, `--danger`, `--success`, `--garden-sky`,
`--garden-sky-deep`, `--panel-border` (más `--panel-border-soft` y `--scrim`).

| Token | Modo claro (washi) | Modo oscuro (ciruela) |
| --- | --- | --- |
| `--paper` | `#f3ebdc` | `#120d14` |
| `--paper-1` | `#f8f1e5` | `#1a121d` |
| `--paper-2` | `#fbf6ec` | `#221828` |
| `--paper-3` | `#efe4d0` | `#2a1e31` |
| `--ink` | `#2a1c20` | `#f3e9df` |
| `--accent` / `--sakura` | `#d6487f` | `#ff9ec4` |
| `--accent-ink` / `--sakura-soft` | `#b03364` | `#ffc4dc` |
| `--accent-deep` / `--sakura-deep` | `#7e2248` | `#d4558a` |
| `--moss` / `--moss-deep` / `--moss-dark` | `#4f7a45` / `#355a30` / `#24401f` | `#a3c47c` / `#5d8a4f` / `#2f4a2c` |
| `--wood` / `--wood-dark` | `#7a4a2a` / `#4e2e18` | `#8a5a3a` / `#5a3a24` |
| `--gold` | `#a8751b` | `#e8c27a` |
| `--danger` | `#b42318` | `#ff7b7b` |
| `--success` | `#2f7d3a` | `#8fd694` |
| `--garden-sky` / `--garden-sky-deep` | `#f7efe1` / `#e6d6bc` | `#1e1424` / `#0c080f` |
| `--panel-border` | `rgba(42, 28, 32, 0.14)` | `rgba(255, 158, 196, 0.14)` |

El modo oscuro es el tema por defecto (`DEFAULT_SETTINGS.theme = 'dark'`); el claro es washi paper
de día. `:root` define el claro y `:root[data-theme='dark']` el oscuro, ambos completos.

### Tipografía editorial

Tokens en `src/styles/tokens.css`; las tres familias están instaladas en `C:\Windows\Fonts`
(`SitkaVF.ttf`, `SegUIVar.ttf`, `CascadiaCode.ttf` / `CascadiaMono.ttf`):

| Token | Valor | Uso |
| --- | --- | --- |
| `--font-display` | `'Sitka Display', 'Sitka', 'Palatino Linotype', 'Constantia', Georgia, serif` | Títulos de vista (`h1`, `.page-title`, `.view-title`), título de chat, marca L.U.N.E.S. (sidebar y barra de título), modales, cabeceras de tarjetas y rich text |
| `--font-sans` | `'Segoe UI Variable Text', 'Segoe UI', system-ui, -apple-system, sans-serif` | Cuerpo, navegación, formularios y botones |
| `--font-mono` | `'Cascadia Code', 'Cascadia Mono', Consolas, ui-monospace, 'SF Mono', monospace` | Código, IDs, tokens, métricas y endpoints |

- Títulos con `--tracking-display` (`-0.03em`) y peso 640; la marca L.U.N.E.S. usa `-0.01em` para
  compensar los puntos.
- Micro-etiquetas en mayúsculas con tracking positivo (`--tracking-eyebrow: 0.18em`):
  `.eyebrow` (11 px), `.field-label` (11 px), `.nav-label` y `.rail-eyebrow` (11 px),
  `.stat-label` y `dt` de entorno (9,5–10 px).
- `--inverse-text` (`#fff8f0` en claro, `#1a1218` en oscuro) es el texto que va sobre sakura plena.

### Botones

En `src/styles/base.css` (`.btn`, `.btn-primary`, `.btn-accent`, `.btn-secondary`, `.btn-ghost`,
`.btn-danger`, `.btn-sm`, `.btn-lg`, `.icon-btn`):

- Forma píldora (`--radius-pill: 999px`) en `.btn`; `.icon-btn` es circular.
- Borde de 1 px con `--panel-border` y fondo `--paper-1` / `--paper-2`; hover con elevación suave
  (`translateY(-1px)` + `--shadow-sm`) y borde `--sakura`.
- `:active` baja a `scale(0.97)`; `:focus-visible` pinta un contorno sakura de 2 px con offset.
- `.btn-accent` usa fondo `--sakura` y texto `--inverse-text`; `.btn-primary` tinta plena;
  `.btn-secondary` papel con borde; `.btn-ghost` transparente y discreto; `.btn-danger` en rojo.
- `.btn-sm` (30 px) y `.btn-lg` (44 px) escalan padding y tipografía de forma coherente.
- Transición de 160 ms sólo sobre propiedades de estado (`background-color`, `border-color`,
  `color`, `box-shadow`, `transform`); se desactiva con `prefers-reduced-motion` o
  `data-motion="reduced"`.

### Bonsái pixel-art (`BonsaiMark`)

`src/components/BonsaiMark.tsx` dibuja un bonsái en maceta de cerámica clara sobre una rejilla
lógica de 24×24 celdas (`viewBox="0 0 48 48"`): rectángulos SVG de 2–4 unidades,
`shape-rendering="crispEdges"`, sin curvas ni antialiasing. Acepta `size` (48 por defecto) y
`title` opcional (si falta, el SVG queda decorativo con `aria-hidden`).

- Colores por tokens: `--sakura`, `--sakura-soft`, `--sakura-deep` (copa y flores),
  `--moss`, `--moss-deep`, `--moss-dark` (pads de musgo), `--wood`, `--wood-dark` (tronco, ramas
  y sustrato), `--ceramic`, `--ceramic-light`, `--ceramic-shade` (maceta) e `--ink-20` (sombra).
  Se adapta solo a los temas claro y oscuro.
- Se usa en la marca de la sidebar (`.brand-mark`), en el hero del chat vacío
  (`.chat-hero-mark`, versiones normal y compacta) y en la pantalla de arranque (`.boot-mark`).
- `public/favicon.svg` y `public/bonsai.png` (512×512, fondo transparente) son el mismo diseño
  con colores fijos: lo usan `index.html` como favicon y `electron/main.ts` como icono de ventana.

### Fondo de jardín (`SakuraBackground`)

`src/components/SakuraBackground.tsx` monta un `<canvas class="garden-canvas">` fijo detrás de todo
(`position: fixed; inset: 0; z-index: 0; pointer-events: none; image-rendering: pixelated`), con el
shell de la app por encima (`z-index: 1`). Se dibuja en una rejilla lógica de bloques de 4 px con
`ImageData`:

- Cielo por bandas sutiles (`--garden-sky` → `--garden-sky-deep`) con transición en dithering.
- Luna creciente en modo oscuro y sol pálido en modo claro, con halo en dithering.
- Estrellas tenues parpadeando (11, con destellos en cruz cuando brillan).
- Cerezo pixel-art generado por código: tronco con raíces y vetas (`--wood`, `--wood-dark`),
  ramas y copa en 4 tonos de rosa (`--sakura-soft`, `--sakura`, `--sakura-deep` y un rosa sombra
  mezclado con el cielo) con dithering, meciéndose por filas con una sinusoide.
- Flores que parpadean de vez en cuando sobre la copa.
- 24 pétalos cayendo con deriva sinusoidal, velocidades distintas, tamaños de 1–2 bloques y fading.
- Musgo y briznas de hierba en la base; más visibles en el tema claro.
- Se limita a ~30 fps con `requestAnimationFrame` y se adapta a `data-theme` (observa el atributo
  en `<html>`). Con `data-motion="reduced"` o `prefers-reduced-motion: reduce` dibuja un único
  frame estático.

Los paneles (`.card`, sidebar, rail de sesiones, composer, etc.) usan fondos `--paper` /
`--paper-1` / `--paper-2` suficientemente opacos para que el texto siga siendo legible sobre el
canvas.

### Barra de título

`TitleBar.tsx` muestra la marca `❀ L.U.N.E.S.`, la vista actual, un indicador de conexión con punto
semántico (musgo = en vivo, dorado = conectando/reconectando, sakura = demo, rojo = sin conexión) y
un botón **Cambiar tema** (`aria-label="Cambiar tema"`) que alterna claro ↔ oscuro y persiste con
`appStore.saveSettings({ theme })`.

### Barra de contexto (`ContextMeter`)

`src/components/ContextMeter.tsx` pinta una barra `role="progressbar"` con `aria-valuenow` y el
texto `12.3K / 1.0M · 3%`. El ancho es proporcional a `tokens / contextWindow`, donde
`contextWindow` sale de `/api/info` (`model.contextWindow`; en demo `1_048_576`). Se muestra en la
cabecera de Chat y en el rail de sesiones; sin sesión o con 0 tokens indica `0%`.

### Comandos y skills en el composer

Cuando el textarea de Chat empieza por `/`, aparece encima del composer un popover
`role="listbox"` con los comandos de `GET /api/commands` filtrados por el texto tras la barra. Cada
fila muestra el nombre en mono (`/nombre`) y su descripción. `↑`/`↓` navegan, `Enter` o `Tab`
insertan `/nombre ` en el input, `Escape` cierra y el clic también inserta. Si el backend no devuelve
comandos, se usa un fallback con `help`, `compact`, `export`, `fork`, `abort` más las skills de
`/api/skills` como `/skill <name>`.

### MCP en Ajustes

La sección **MCP** de `SettingsView` consume `GET /api/mcp` y muestra cada servidor con su glifo y
estado en español:

| Estado | Glifo | Color | Etiqueta |
| --- | --- | --- | --- |
| `connected` | `❀` | sakura | Conectado |
| `connecting` | `◌` | dorado | Conectando |
| `error` | `✕` | rojo | Error |
| `disabled` | `❀` | tenue | Desactivado |
| `needs-auth` | `✿` | dorado | Requiere inicio de sesión |

Cada fila muestra el número de herramientas, la última conexión, el error truncado (con el texto
completo en `title`) y un botón **Reconectar** que llama a `POST /api/mcp/:name/reconnect`.

### Microinteracciones

- Cards tipo mosaico con glassmorphism sutil, radios 16–24 px, tipografía grande y aire.
- Transición de vista, stagger de cards, hover/press y spring suave. Todo se desactiva con
  `prefers-reduced-motion` o el toggle de Ajustes.
- Foco visible (`:focus-visible` con 2 px de sakura), navegación completa por teclado
  (`Ctrl+1…8` cambia de vista), estados de carga, vacío y error en cada pantalla.
- En modo demo los status MCP y los comandos se pueden probar sin servidor.

## Capturas

`npm run screenshot` (o `npx electron scripts/screenshot.cjs`) arranca Electron sobre el build en
modo demo y guarda en `screenshots/`:

`chat.png`, `sessions.png`, `kanban.png`, `memory.png`, `skills.png`, `models.png`,
`permissions.png`, `settings.png`, `settings-bottom.png`, `kanban-detail.png`,
`chat-commands.png` y `chat-streaming.png`.

Con `$env:LUNES_SHOT_THEME='dark'; npx electron scripts/screenshot.cjs` se generan los mismos
archivos en `screenshots/dark/`.

## Limitaciones

- El contrato no expone un endpoint para cambiar el modelo activo: el selector de modelo del Chat
  es una preferencia local. El agente (build/plan) sí se envía en `POST /prompt`.
- Los comandos del composer sólo insertan el texto `/nombre ` en el input; la ejecución del comando
  depende del servidor/agente.
- `POST /api/memory` no tiene `PATCH`: editar una entrada crea una nueva y borra la anterior, como
  se avisa en el diálogo.
- El token se guarda sin cifrar en `localStorage` (la UI lo advierte) y se envía como
  `X-Lunes-Token`.
- La CSP permite scripts inline para no romper el HMR de Vite. La seguridad real de Electron
  descansa en `contextIsolation`, `sandbox` y `nodeIntegration: false`.
- Sólo hay una conexión SSE por ventana; una segunda ventana reutilizaría el mismo canal del main.
- Las reglas de permisos son de solo lectura: el contrato permite consultarlas y decidir entradas
  pendientes, no editarlas.
- ADIA está integrado en el cliente HTTP (`operations`, `status`, `invoke`) y en Ajustes se listan
  sus operaciones; no tiene pantalla dedicada.
- El fondo pixel-art usa una rejilla fija de 4 px por bloque y `image-rendering: pixelated`; en
  pantallas con escala fraccionaria de Windows los bloques pueden variar ±1 px.
