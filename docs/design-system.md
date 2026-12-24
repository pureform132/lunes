# Sistema de diseño de L.U.N.E.S. · Jardín japonés retro-terminal

Estética: parque japonés sereno y vivo — cerezo (sakura), bonsái, musgo, madera, washi paper — con espíritu de terminal retro y negociación estructural heredada de la inspección de Claude Code (`docs/claude-code-inspection.md`) y de la TUI de referencia (`docs/discovery-tui.md`).

## 1. Paleta

Dos modos completos. `data-theme="light" | "dark"` en la app de escritorio; `Ctrl+T` o `LUNES_THEME=light|dark` en la TUI.

### Modo oscuro (noche del jardín · por defecto)

| Token | Valor | Uso |
|---|---|---|
| `--paper` / `--garden-sky` | `#120d14` | Fondo de página (ciruela profundo) |
| `--garden-sky-deep` | `#0c0810` | Base del cielo |
| `--paper-1` | `#1a121d` | Superficie 1 |
| `--paper-2` | `#221828` | Paneles |
| `--paper-3` | `#2a1e31` | Controles / hover |
| `--ink` | `#f3e9df` | Texto principal (papel) |
| `--accent` / `--sakura` | `#ff9ec4` | Acento sakura: selección, foco, marca |
| `--sakura-soft` / `--accent-ink` | `#ffc4dc` | Highlights de copa |
| `--sakura-deep` / `--accent-deep` | `#d4558a` | Copa en sombra |
| `--sakura-shadow` | `#8f2f5c` | Sombra de copa |
| `--moss` | `#a3c47c` | Musgo: éxito / conectado |
| `--moss-deep` | `#5d8a4f` | Musgo profundo |
| `--moss-dark` | `#2f4a2c` | Sustrato |
| `--wood` / `--wood-dark` | `#8a5a3a` / `#5a3a24` | Tronco |
| `--gold` | `#e8c27a` | Atención / oro / tool calls |
| `--danger` | `#ff7b7b` | Error |
| `--success` | `#8fd694` | Éxito |
| `--moon` | `#f7ecd2` | Luna |
| Bordes | `#3b2b3f` · `#2a1f2e` · `#5c4260` | Borde, borde suave, borde brillante |
| Texto secundario | `#b09aa6` | Muted |
| Texto terciario | `#7a6673` | Faint |

### Modo claro (mañana en washi · jardín de día)

| Token | Valor | Uso |
|---|---|---|
| `--paper` | `#f3ebdc` | Washi paper |
| `--paper-1` | `#f8f1e5` | Superficie 1 |
| `--paper-2` | `#fbf6ec` | Paneles |
| `--paper-3` | `#efe4d0` | Controles |
| `--ink` | `#2a1c20` | Texto |
| `--accent` / `--sakura` | `#d6487f` | Sakura |
| `--sakura-soft` | `#f3a8c4` | Copa iluminada |
| `--sakura-deep` | `#b03364` | Copa sombra |
| `--moss` / `--moss-deep` | `#4f7a45` / `#355a30` | Musgo |
| `--wood` / `--wood-dark` | `#7a4a2a` / `#4e2e18` | Tronco |
| `--gold` | `#a8751b` | Atención |
| `--danger` / `--success` | `#b42318` / `#2f7d3a` | Error / éxito |

Regla: solo colores del jardín. No hay azules ni morados ajenos; los estados usan rosa sakura (activo/selección), musgo (conectado/éxito), oro (atención/tool), rojo (error).

## 2. Tipografía

- Sans: `Segoe UI Variable Text` → `Segoe UI` → `system-ui`.
  Display: `Sitka Display` → `Sitka` → `Palatino Linotype` → `Constantia` → `Georgia` (serif editorial del sistema, comprobada en `C:\Windows\Fonts`: `SitkaVF.ttf`, `pala.ttf`, `constan.ttf`, `georgia.ttf`).
- Mono: `Cascadia Code` → `Cascadia Mono` → `Consolas` → `ui-monospace`.
- Alternativa documentada: Claude usa `Anthropic Sans/Serif/Mono`, no disponibles en la máquina.
- Aplicación en escritorio: `--font-display` en títulos de vista, títulos de chat, marca, modales y cabeceras de tarjetas; `--font-sans` en cuerpo y controles; `--font-mono` en código, ids y etiquetas técnicas.
  `--tracking-display: -0.03em` y `--tracking-eyebrow: 0.18em`.
- TUI: tipografía del terminal con jerarquía por peso, fondo sakura/inverso y glifos; el árbol y el bonsái son pixel-art de medio-bloque.
- Escala (de la referencia): caption 12 · footnote 13 · code 13 · body 14 · prose 15 · heading 15 · title 22 · page-title 24 · display 28.
- Pesos: 400 regular · 435 control · 500 badge · 520 header · 580 semibold · 600 bold.
- Títulos con tracking negativo; micro-etiquetas 11–12 px en mayúsculas con tracking positivo.

## 3. Espaciado, radios y sombras

- Espaciado en base 4: 4, 8, 12, 16, 24, 32, 48, 64. Gaps de referencia: 8 / 12 / 16 / 28 / 40.
- Radios: `sm 6` · `md 10` · `lg 14` (composer) · `xl 16` · `2xl 20` · pill.
- Sombras: `xs` 1 px · `sm` sutil · `md` paneles · `lg` modales. En oscuro las sombras son negras más profundas y el trabajo lo hace el borde.
- Panel típico: `--paper-2` con borde `1px` y radio `lg`.

## 4. Motion

- Duraciones: `fast 90 ms` (hover/press) · `base 180 ms` (transición de vista) · `slow 300 ms` (entrada de paneles). Permiso de hasta 300 ms para animaciones funcionales.
- Curvas: `ease-out cubic-bezier(0,0,.2,1)` · `spring cubic-bezier(.34,1.3,.64,1)` · `in-out`.
- Pétalos cayendo continuamente (~30 fps), vaivén sinusoidal de la copa del cerezo, parpadeo ocasional de estrellas y flores.
- `prefers-reduced-motion` o `data-motion="reduced"`: un solo frame estático, sin transiciones.

## 5. Fondo del jardín (canvas procedural)

Generado por código, sin imágenes externas:

- Cielo por bandas con dithering (`--garden-sky` → `--garden-sky-deep`), luna creciente (oscuro) / sol pálido (claro), estrellas tenues que parpadean (pocas).
- Cerezo pixel-art: tronco con raíces, vetas de madera y ramas; copa en 4 tonos de rosa (soft, sakura, deep, shadow) con dithering de bordes; musgo y hierba en la base.
- 24 pétalos/flores cayendo con deriva sinusoidal, velocidades distintas y fading; flores que parpadean en la copa.
- El fondo nunca tapa el texto: los paneles son opacos y los pétalos solo caen en las zonas de jardín.

## 6. Componentes de interfaz

| Componente | Especificación |
|---|---|
| Marca | `❀ L.U.N.E.S.` en sakura + `BonsaiMark` pixel-art (SVG propio, 24×24, `shape-rendering="crispEdges"`) en sidebar, hero del chat y pantalla de arranque; favicon e icono de ventana con el bonsái |
| Navegación | Sidebar con las 8 vistas: Chat, Sesiones, Kanban, Memoria, Skills, Modelos, Permisos, Ajustes |
| Burbuja de usuario | Fondo `--ink-05`, radio 18, máx. 85 % de medida |
| Mensaje del agente | Sin burbuja; texto plano 14 px con ancho de lectura acotado |
| Tool call | Tarjeta compacta: glifo del tipo de herramienta + nombre mono + estado (spinner/✓/✗) + resultado expandible |
| Composer | Caja multilínea radio 14, foco sakura, botón Enviar / Detener |
| Menú de comandos | Popover sobre el composer al escribir `/`: comandos base, `/api/commands`, skills; `↑↓`, `Enter`, `Tab`, `Esc` |
| Barra de contexto | Barra de progreso `role="progressbar"` con ancho `tokens / contextWindow`, relleno sakura, texto `48.2K / 1.0M · 5 %` |
| MCP | `❀` sakura conectado · `◌` oro conectando · `✿` oro requiere inicio de sesión · `✕` rojo error · `❀` tenue desactivado |
| Modal | Panel `--paper-2`, radio 16, sombra `lg`, foco atrapado, Esc cierra |
| Toast | Esquina inferior derecha, borde neutro, 4 s |
| Skeleton | Bloques `--ink-06` con pulso de opacidad |

## 7. TUI (terminal)

Misma identidad en ANSI de 24 bits (v5, ver `docs/tui.md`):

- Header: `❀ L.U.N.E.S.` + chip `+` + pestañas de sesión clicables (activa en sakura con texto inverso) + `✦ proveedor · modelo` clicable.
- Home: logo L.U.N.E.S. en bloques con degradado sakura, línea musgo, tagline, versión/proveedor/modelo/modo de permisos, mini bonsái pixel-art, caja de prompt plana `❯`, sesiones recientes clicables y cerezo grande con luna/sol + pétalos.
- Conversación: usuario `❯` sakura sobre banda `panelAlt`; agente `❀` sakura con markdown (negrita, código en línea `#f2c879`, bloques `codeBg` con diff, enlaces OSC 8 `#7fc8ff`, archivos `#9be0b0`); razonamiento `∴ ▸ Razonamiento · N caracteres` colapsable; tools agrupadas en tarjetas grises (`card #231a29`, texto `cardText #a696a3`) con resumen (`4 comandos · 1 edición`) y expansión al clic; errores en `danger`; streaming en vivo.
- Sidebar: cerezo en medio-bloques, `Contexto` (`ctx X/Y (%)`, barra, `caché P% · N reutilizados`, `acumulado … · $coste`, proveedor · modelo), `MCP` con glifos `❀/◌/✿/○/✕` y filas clicables, `Sesión` y bonsái si cabe.
- Composer de 2 filas sin caja, con cursor real y edición; segunda fila `agente · proveedor · modelo` + pista de teclas.
- Status line: `agente · modelo · tiempo · tok/s`, actividad central, derecha `ctx X/Y (%) · caché P% · $coste` (clicable → modal «Contexto y caché»).
- Fila de 10 vistas (`❀ 1 Chat … 0 Ayuda`, activa en sakura) y barra de acciones con chips clicables (`❀ Comandos`, `✦ Modelo`, `≡ Chats`, `+ Nueva`, `◈ Permisos: <modo>`, `◐ Tema`, `≡ Panel`, `✕ Salir`).
- Diálogos: Comandos (`Ctrl+P`/`/`), Seleccionar modelo (`Ctrl+K`), Conversaciones (`Ctrl+E`), Mencionar skill (`@`, lista completa de skills activas), Permiso (`Permitir una vez` / `Permitir siempre (esta sesión)` / `Rechazar`), Pregunta, Entrada, Clave API (enmascarada), Confirmación y Detalle con scroll; todos con filas/botones clicables.
- Ratón: SGR 1000 + 1006 (clic izquierdo y rueda) con regiones de hit por frame.
- Tema claro (`Ctrl+T`): washi `#f3ebdc` con sakura `#d6487f`; tema oscuro: ciruela `#120d14` con sakura `#ff9ec4`.

En la app de escritorio, además, Ajustes → **Claves API** guarda las claves en `~/.lunes/secrets.json` (campos `type="password"`, nunca se muestran) y Permisos tiene un selector de 3 modos (Preguntar siempre / Intermedio (solo los peligrosos) / Completos).

## 8. Accesibilidad

- Contraste AA: tinta sobre papel y sakura sobre paper-2 oscuro verificados por los valores; el texto sobre sakura usa `--inverseText` (oscuro).
- Foco visible de 2 px en escritorio; foco de teclado siempre indicado en la TUI.
- Navegación completa por teclado: `Ctrl+1…8` (vistas), `Tab`/`Shift+Tab` en la TUI, palette por `Ctrl+P`/`/`.
- Estados nunca solo por color: glifo + etiqueta.
- `prefers-reduced-motion` desactiva animaciones y deja un frame estático.
