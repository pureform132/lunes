<p align="center">
  <img src="https://img.shields.io/badge/Licencia-MIT-green.svg" alt="Licencia MIT">
  <img src="https://img.shields.io/badge/Windows-10%2F11-0078D6?logo=windows&logoColor=white" alt="Windows 10/11">
  <img src="https://img.shields.io/badge/Bun-1.4-000000?logo=bun&logoColor=white" alt="Bun">
  <img src="https://img.shields.io/badge/versi%C3%B3n-0.1.0-brightgreen" alt="Versión 0.1.0">
</p>

# L.U.N.E.S.

### Local Unified Neural Execution System — tu agente de IA personal para Windows

> **Personal AI agent for Windows** with a retro-terminal TUI and a desktop app, multi-model routing (124 models, 4 providers), MCP tools, a swarm of up to 15 sub-agents, a Kanban board that actually executes tasks, and persistent memory. No local models to download — bring your own API key.

<p align="center">
  <img src="assets/lunes-demo-completa.gif" alt="Demo completa de L.U.N.E.S.: la TUI con personalidad, el enjambre swarm, la memoria y el escritorio bonsái en uso" width="100%">
</p>

<p align="center">
  <a href="assets/lunes-demo-completa.mp4"><b>▶ Ver la demo completa (MP4, 58 s, con sonido)</b></a>
  — un usuario usando Lunes de verdad: TUI con personalidad, swarm, memoria, escritorio y Kanban (aún en demo).
  <br>
  <sub>Versión corta anterior (22 s, retro + pixel-art): <a href="assets/lunes-demo.mp4">lunes-demo.mp4</a></sub>
</p>

<p align="center"><b>⭐ Si te gusta, dale una estrella en GitHub</b> — ayuda a que más gente lo descubra.</p>

---

## Qué es esto

L.U.N.E.S. es un **agente de IA completo para tu PC con Windows**: vive en una
**TUI de terminal retro** (verde fósforo, jardín japonés: sakura, bonsái y musgo)
y en una **app de escritorio** con la misma estética. Habla con modelos remotos
(SubQ, SubQ 2, NVIDIA y Google — **124 modelos**), usa herramientas reales
(archivos, shell, MCP), tiene **memoria persistente** entre sesiones, crea
**skills automáticamente**, y puede lanzar un **enjambre de hasta 15 subagentes**
(5 a la vez, con panel de progreso por agente). Su tablero **Kanban** no es
decorativo: el dispatcher ejecuta las tarjetas de verdad — la prueba: le pedimos
«abre el bloc de notas» y el Bloc de notas se abrió. Solo.

**Estado honesto: v0.1.0 — todavía verde, recién brotando.** Funciona, se usa a
diario, y aún le quedan cosas por pulir (abajo tienes el roadmap sin maquillaje).

## ✨ Lo bueno, sin humo

| | |
|---|---|
| 🖥️ **TUI retro-terminal** | Interfaz de jardín japonés sin bordes, ratón completo, pestañas de conversación con ✕, panel de enjambre por agente y **varias conversaciones a la vez**. |
| 🪟 **App de escritorio** | Electron con la misma alma visual: selector de modelos agrupado por proveedor, effort, Build/Plan, permisos y borradores **aislados por conversación**. |
| ⚡ **`/swarm`** | Divide una tarea en hasta **15 subagentes especializados** (máx. 5 concurrentes) y sintetiza el resultado. Sí, generó un Snake 3D jugable en su primera prueba. |
| 🗂️ **Kanban que ejecuta** | Crea tarjetas (`kanban_create` → `ready`) y el dispatcher las ejecuta con sesiones reales, reintentos y timeouts. |
| 🧠 **Memoria selectiva** | Aprende hechos duraderos de tus mensajes (nunca de subagentes) y filtra el ruido: nada de guardar «¿cómo me llamo?». |
| 🛠️ **53 comandos + skills** | `/help`, `/effort`, `/plan`, `/swarm`, `/undo`, `/btw`… y **61 skills** instalables (Higgsfield, diseño, video…) cargadas bajo demanda. |
| 🔌 **MCP de verdad** | Servidores MCP stdio y remotos con OAuth (PKCE), herramientas diferidas (`tool_search`) para no inflar el contexto. |
| 🎚️ **Effort por conversación** | `minimal → max` (+ por defecto del proveedor), mapeado por proveedor y persistido. |
| 🔐 **Permisos con criterio** | Modos `ask` / `intermediate` / `full`; tus claves viven en `~/.lunes/secrets.json`, **fuera del repo**, y nunca se commitean. |
| 🚫 **Cero descargas de modelos** | Todo es API remota. Nada de modelos locales de varios GB devorando tu disco. |

## 🚀 Quickstart (Windows)

Necesitas: **Windows 10/11**, [Bun](https://bun.sh) y la clave API de **al menos
un** proveedor (abajo).

```powershell
git clone https://github.com/pureform132/lunes.git
cd lunes
bun install

# --- tus claves (elige uno o varios proveedores; NUNCA las subas a git) ---
# Opción A: variables de entorno (PowerShell, sesión actual)
$env:SUBQ1_API_KEY   = "..."   # SubQ
$env:NVIDIA_API_KEY  = "..."   # NVIDIA
$env:GEMINI_API_KEY  = "..."   # Google
# Opción B: ~/.lunes/secrets.json  (clave de SubQ 2 y overrides locales)

# --- arranca lo que quieras ---
bun run tui                      # TUI retro-terminal (la estrella)
bun run server                   # backend en http://127.0.0.1:4096
bun run cli                      # CLI

# --- app de escritorio (Electron) ---
cd apps\desktop
npm install
npm run dist                     # genera release\LUNES Setup 1.0.0.exe
```

> El comando diario es `lunes` en tu terminal (con `bun run tui` tienes la TUI;
> el servidor arranca solo al abrir la app de escritorio).

## 🔑 Proveedores

| Proveedor | Clave | Modelos |
|---|---|---|
| **SubQ** (por defecto) | `SUBQ1_API_KEY` | 8 |
| **SubQ 2** (independiente) | `SUBQ2_API_KEY` o `~/.lunes/secrets.json` | 8 |
| **NVIDIA** | `NVIDIA_API_KEY` | 33 |
| **Google** | `GEMINI_API_KEY` | 75 |

Cambia de modelo en caliente desde la TUI (`Ctrl+E`) o desde el selector del
escritorio — agrupado por proveedor, con buscador. La caché de contexto se
mantiene estable entre turnos (~99 % de reutilización medida en vivo).

## 🧭 Cómo se organiza

```
packages/
  core/     runtime del agente, sesiones, herramientas, /swarm, effort, snapshots
  tui/      TUI retro-terminal (render ANSI propio, ratón, pestañas, panel swarm)
  server/   backend HTTP/SSE en :4096  (/api/commands, /api/effort, Kanban…)
  app/      lógica compartida (comandos, inbox/steer, automatizaciones)
  memory/   memoria persistente + extracción selectiva
  kanban/   tablero + dispatcher que ejecuta tarjetas
  autoskills/ creación automática de skills desde la experiencia
  adia/     cliente para el servicio adia (REST/WS)
  cli/      comando `lunes`
apps/desktop/  Electron + React (build:win → instalador NSIS)
docs/       commands.md · tui.md · parity-matrix.md · testing-report.md
demos/      juegos generados por L.U.N.E.S. como prueba (Snake 3D y Snake 3D-swarm)
video/      fuente del video de este README (demo.html + render.mjs, reproducible)
```

Lee la [guía de comandos](docs/commands.md), la [TUI](docs/tui.md), la
[matriz de paridad](docs/parity-matrix.md) y el
[informe de pruebas](docs/testing-report.md) para el detalle completo.

## 🌱 Todavía verde (roadmap honesto)

- **PTY persistente** (ConPTY/`node-pty`): el único ⛔ de la matriz de paridad.
- **OAuth de MCPs concretos** (ElevenLabs, Netlify, Tripo…): el flujo existe;
  falta que *tú* autorices en el navegador (y un `clientID` CIMD para ElevenLabs).
- Pulido continuo de la TUI y del escritorio con el uso diario.

## 🔒 Seguridad

- Las claves jamás entran al repo: viven en variables de entorno o en
  `~/.lunes/secrets.json` (gitignore asegurado).
- Modos de permisos `ask`/`intermediate`/`full` controlan herramientas y shell.
- Todo corre en tu máquina; solo salen las llamadas API a tu proveedor de modelos
  (y a los MCP remotos que tú conectes).

## 🤝 Contribuir

Issues y PRs bienvenidos. Antes de nada: `bun install`, `bun test packages`
y `bun run typecheck` en verde. Si tu cambio abre el Bloc de notas sin que nadie
se lo pida, probablemente es un bug — o un feature. Depende.

## 📄 Licencia

**MIT** — úsalo, cópialo, modifícalo y compártelo. Mira [LICENSE](LICENSE).

---

<p align="center"><i>Local Unified Neural Execution System — un bonsái de agente: pequeño por fuera, raíces profundas, y todavía creciendo.</i></p>
