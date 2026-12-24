# Inspección de Claude Code para Windows · Informe de ingeniería inversa

Fecha: 2026-12-22 · Solo lectura: no se modificó ni redistribuyó nada del producto original.

## 1. Objetivo localizado

| Superficie | Estado | Evidencia |
|---|---|---|
| App de escritorio | ✅ Instalada | MSIX `Anthropic.Claude` 19.39161.7.0 en `C:\Program Files\WindowsApps\Claude_19.39161.7.0_x64__pzs8sxrjxfjjc` |
| Datos de usuario | ✅ | `%LOCALAPPDATA%\Claude-Data\claude_pzs8sxrjxfjjc` (incluye `claude-code-sessions`), `%LOCALAPPDATA%\Claude`, `~\.claude\skills` |
| CLI `claude` | ⛔ No instalada como binario independiente | `where claude` no lo encuentra; no hay paquete `@anthropic-ai/claude-code` en npm/bun global; no hay alias en `WindowsApps`; WSL no está instalado |
| Claude Code dentro del escritorio | ✅ | Directorio de sesiones `claude-code-sessions` en los datos de la app |

**Bloqueo declarado**: la CLI de Claude Code no existe como comando en esta máquina, así que su TUI no pudo inspeccionarse byte a byte. Sí se inspeccionó la app de escritorio, que es donde corre Claude Code en esta instalación.

## 2. Método

1. **REA** (`reverse-engineer-anything`): `analyze_javascript_application` sobre `app\resources\app.asar` (137,5 MB) con `integrity_policy=record-and-continue` porque un binding nativo desempaquetado (`@ant/claude-native/claude-native-binding.node`) no coincide con la integridad declarada por el empaquetador (bytes observados retenidos como no confiables).
2. El análisis semántico alcanzó el presupuesto de 240 s por fuente y devolvió **evidencia parcial retenida** (`ev_51b08caf…`); no se repitió la llamada. Para el diseño no hacía falta el grafo JS completo.
3. **Extracción dirigida del ASAR** con un lector propio de solo lectura (`script/asar-extract.ts`): inventario de 2811 archivos (193,4 MB descomprimidos) y extracción de 321 archivos de texto (21,5 MB): 40 CSS, 11 HTML, JSON, SVG y fuentes.
4. **Análisis de tokens CSS** (`script/css-tokens.ts`, `script/css-declarations.ts`) sobre el bundle real de la ventana principal (385 909 bytes, 1056 propiedades personalizadas).

Evidencia en `docs/evidence/`: `claude-main-window-tokens.json`, `claude-main-window-extra.json`, `claude-dark-tokens.txt`.

## 3. Hallazgos medidos

### 3.1 Sistema de diseño
- Nombre interno: **Claude Design System**, prefijo `cds-` (895 de las 1056 variables).
- Temas: `[data-mode="light"]` / `[data-mode="dark"]`, clase `.darkTheme` y `prefers-color-scheme`.

### 3.2 Paleta
Escala neutra completa `--cds-gray-0 #fff` → `--cds-gray-900 #0b0b0b` en 45 pasos (10,20…100,150…900).

| Semántica | Claro | Oscuro |
|---|---|---|
| `surface-0` (página) | `#f9f9f9` | `#0b0b0b` |
| `surface-1` | `#fcfcfc` | `#191919` |
| `surface-2/3` (paneles) | `#ffffff` | `#1f1f1f` |
| `surface-popover` | `#ffffff` | `#1f1f1f` |
| `border` | tinta al 55 % | blanco al 55 % |
| `bg-neutral` | tinta 5 % | blanco 5 % |

La escala neutra se **invierte** en oscuro (`neutral-0 = gray-900`, `neutral-900 = gray-0`). Los colores de rol (accent, danger, success, warning, git) existen como matices funcionales; la UI de chrome es neutra.

### 3.3 Tipografía
- Familias propietarias: `Anthropic Sans`, `Anthropic Sans Display`, `Anthropic Serif`, `Anthropic Mono`, más la fuente de iconos `Anthropicons-Variable`.
- Tamaños: caption 12, footnote 13, code 13, body 14, prose 15, heading 15, title 22, page-title 24, display 28 px.
- Pesos: regular 400, control 435, header 520, badge 500, semibold 580, bold 600.
- Fallback declarado por el propio producto: `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", "Noto Sans", Arial`.

### 3.4 Espaciado, radios y sombras
- Gaps: xs 8, sm 12, md 16, lg 28, xl 40 px (base `rem-scale`).
- Radios: composer 14 px; burbuja de mensaje `radio base + 4` (18 px); controles 6–10 px.
- Sombras: sm `0 1px 2px #0000000d`; md `0 4px 6px -1px #0000001a, 0 2px 4px -2px`; lg `0 10px 15px -3px #0000001a, 0 4px 6px -4px`; popover `0 8px 24px #0000001f, 0 2px 6px #00000014`.

### 3.5 Motion
- Duraciones: fast 60 ms, snap 120 ms, base 200 ms, sheet 300 ms, slow 450 ms.
- Curvas: out `cubic-bezier(0,0,.2,1)`, snap `cubic-bezier(.32,.72,0,1)`, overshoot `cubic-bezier(.34,1.3,.64,1)`, fade `cubic-bezier(.1,1.18,0,1)`.

### 3.6 Ventana rápida (tema oscuro propio)
`cq-*`: fondo `#171717`, panel `#1a1a1af7`, tinta `#d8d8d8`, línea `#333`, sombra `#00000080`.

## 4. Matriz de superficies

Estado: **O** = observado en artefactos (CSS/tokens/estructura extraída) · **I** = inferido a partir de la estructura observada y del producto L.U.N.E.S. existente · **B** = bloqueado (no inspeccionable en esta máquina).

| Superficie | Estructura / jerarquía | Métricas | Interacción / estados | Claro+Oscuro | Estado |
|---|---|---|---|---|---|
| Chat: mensaje de usuario | Burbuja compacta alineada a la derecha, fondo neutro | Burbuja 18 px, padding 16/12, medida 85 % | Hover revela acciones (opacidad → 1, 120 ms snap) | Ambos (tokens `bg-user-message`, `surface-*`) | O/I |
| Chat: respuesta del agente | Texto plano sin burbuja, ancho de lectura acotado | Inset 4 px, stop `clamp(0, (100%-384px)*.175, 56px)`, body 14 px | Streaming por deltas; acciones al hover | Ambos | O/I |
| Razonamiento | Bloque colapsable con encabezado tenue | 12–13 px, gap 8 | Expandir/colapsar | Ambos | I |
| Markdown (listas, tablas, código) | Jerarquía por peso y espacio | code 13 px mono; body 14 px | Copiar código | Ambos | O/I |
| Tool calls y resultados | Bullet + nombre de herramienta + estado; resultado anidado truncado con "ver más" | 12–13 px, gap 8 | spinner → ✓/✗; expandir; diffs rojo/verde funcionales | Ambos | I |
| Compositor | Caja multilínea con placeholder, adjuntos, menciones y botón de envío | Radio 14 px, borde 1 px, foco anillo 1 px | Enter envía, Shift+Enter salto; deshabilitado durante envío | Ambos (`radius-composer`, `composer-ring`) | O/I |
| Diálogos de permiso | Tarjeta modal con comando, detalle y acciones | Radio de card, sombra popover | Aprobar, rechazar, "no volver a preguntar"; foco atrapado | Ambos | I |
| Spinners / progreso / "esc to interrupt" | Indicador inline + texto de estado | 12 px, 120 ms snap | Interrumpible por tecla | Ambos | I |
| Status line | Barra inferior de una línea: modelo, tokens, coste, contexto, modo, rama, directorio | 11–12 px mono | Solo lectura | Ambos | I |
| Selector de modelo / proveedor | Popover con búsqueda y lista | Radios 6–10 px | Teclado + ratón | Ambos | I |
| `/help`, paleta de comandos, autocompletado | Overlay de lista filtrable | 13–14 px | Flechas, Tab, Enter, Esc | Ambos | I |
| Skills / comandos / agentes | Listas y detalle | 13–14 px | Abrir, activar | Ambos | I |
| Configuración e historial de sesiones | Paneles y tarjetas | Gaps 16/28 | Formularios | Ambos | I |
| Modo plan, todos, banners, toasts | Banners de una línea + lista de tareas | 12–13 px | Editar todos; dismiss toast | Ambos | I |
| Estados vacío / carga / error / reconexión | Mensaje + acción; skeleton de carga | 13–14 px | Reintentar / reconectar | Ambos | I |
| App de escritorio: ventana, barra lateral, paneles, menús | Frameless, sidebar y paneles de cristal opaco | Ver §3 | Navegación, menús | Ambos | O/I |
| CLI/TUI | No disponible como binario | — | — | — | **B** |

Las filas marcadas **I** no afirman haber sido leídas en el binario: se derivan de los tokens/estructura observados y de las superficies equivalentes ya implementadas en L.U.N.E.S. La reconstrucción completa del grafo React quedó fuera del presupuesto de análisis.

## 5. Limitaciones

1. **CLI ausente**: no hay `claude` instalado; la TUI de Claude Code no se pudo inspeccionar. Claude Code corre dentro de la app de escritorio (sesiones en `claude-code-sessions`).
2. **Tipografías propietarias** (`Anthropic Sans/Serif/Mono`) no están disponibles; L.U.N.E.S. usa `Segoe UI Variable` + `Cascadia Code` como alternativa documentada.
3. **Análisis REA parcial**: 240 s por fuente; evidencia parcial retenida. El inventario de archivos sí es completo (2811 entradas).
4. **Integridad**: un binding nativo desempaquetado difiere de su hash declarado; se registró como no confiable y se continuó.
5. **Sin capturas lado a lado de Claude**: capturar la app en ejecución mostraría conversaciones privadas del usuario. La comparación se hace contra los tokens y la estructura medidos, no contra píxeles de la app en uso.
6. Los colores de rol funcionales (danger/success/git) existen en el producto original; L.U.N.E.S. solo los usa donde son funcionales (errores y diffs).

## 6. Lo que L.U.N.E.S. adopta

- Monocromo estricto con escala neutra e inversión semántica en oscuro.
- Tipografía y escala medidas (§3.3), con fallback documentado.
- Duraciones y curvas de §3.5.
- Composer de 14 px, burbujas de 18 px, sombras y gaps.
- Modo claro y oscuro completos en escritorio (tokens `data-theme`) y en la TUI (Ctrl+T / `LUNES_THEME`).
- Status line con modelo, tokens, coste, modo y directorio.
