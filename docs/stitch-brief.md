# Brief de diseño para Stitch · L.U.N.E.S. Desktop

> **Nota (2026-12-22):** este brief corresponde a la exploración visual de Stitch Canvas.
> La dirección vigente del producto es el jardín japonés retro-terminal (sakura + bonsái) en
> claro y oscuro (`docs/design-system.md`). El diseño de Stitch se conserva como alternativa
> en `design/stitch/`.

Generado para Stitch Canvas (v0.14.0). La app de escritorio se construye en `apps/desktop`
(Electron + React + Vite) y consume la API local de L.U.N.E.S.

## Dirección de arte

- **Solo 3 colores**: `#F5F3EE` (paper, base neutra cálida), `#16171B` (ink, tinta), `#5B6CFF` (accent, acento único). Profundidad por opacidad y mezcla (`color-mix`), nunca un cuarto color.
- **Estética**: producto premium inspirado en apple.com. Aireada, jerárquica, mucho espacio en blanco, tipografía precisa.
- **Superficies**: glassmorphism sutil (`backdrop-filter: blur(20px) saturate(1.2)`), borde 1 px translúcido, sombras suaves, radios 16–24 px, layout mosaico de tarjetas.
- **Tipografía**: Segoe UI Variable / Inter; títulos grandes con tracking negativo; micro-etiquetas en mayúsculas con tracking positivo.
- **Motion intencional**: transición de vista 220 ms `cubic-bezier(0.22,1,0.36,1)`, stagger de tarjetas 40 ms, hover/press feedback, respeto a `prefers-reduced-motion`.
- **Accesibilidad**: contraste AA, foco visible (anillo accent), navegación completa por teclado, estados vacío/loading/error escritos.

## Ventana

1280×820 (mínimo 980×640), frameless con barra de título propia arrastrable, marca L.U.N.E.S. e icono de luna. Sidebar de navegación con 8 vistas.

## Vistas

1. **Chat** — lista/selector de sesiones, transcript con burbujas usuario/agente, razonamiento colapsable, tool calls como tarjetas con estado (spinner/✓/✗), streaming en vivo, composer fijo (Enter envía, Shift+Enter salto), botón abortar, selector de agente (build/plan) y modelo, título editable.
2. **Sesiones** — grid mosaico de tarjetas (título, fecha, tokens, coste, padre/rama); abrir, renombrar, borrar, exportar JSON, importar, ramificar.
3. **Kanban** — 6 columnas (`backlog`, `ready`, `in_progress`, `review`, `blocked`, `done`) con scroll horizontal; tarjetas con prioridad, etiquetas, checklist, intentos y sesión; drag & drop entre columnas; crear/editar/borrar; panel de detalle con historial de eventos; controles del dispatcher (start/stop/pause/resume/tick e intervalo) y estado en vivo.
4. **Memoria** — dos paneles (Alma `soul.md` y Memoria `memory.md`), búsqueda, crear/editar/borrar, import/export, contador de tokens.
5. **Skills** — lista con estado, versión y uso; detalle con el `SKILL.md`; propuestas auto-generadas pendientes con aprobar/rechazar; botón re-escanear.
6. **Modelos** — tarjetas de proveedor; modelos con contexto, límites, tool calling y reasoning; modelo activo; estado de la API key solo por nombre de variable, nunca el valor.
7. **Permisos** — reglas por herramienta (allow/ask/deny, solo lectura) y bandeja de peticiones pendientes con aprobar/denegar en vivo.
8. **Ajustes** — URL del servidor, token (input password, guardado local con advertencia), tema (solo el sistema de 3 colores), toggle reduced motion, directorio de trabajo, versión y reconexión con estado.

## Contrato de datos

La UI habla con `http://127.0.0.1:4096` (configurable): `/api/sessions`, `/api/sessions/:id/messages`,
`POST /api/sessions/:id/prompt`, `/api/events` (SSE), `/api/permissions`, `/api/skills`,
`/api/memory`, `/api/kanban`, `/api/adia/*`, `/api/models`, `/api/mcp`. Token opcional por
`X-Lunes-Token`. Si el servidor no responde, modo demo con badge visible.

## Comandos

```powershell
stitch login                                     # OAuth o --api-key
stitch status                                    # authenticated: true
stitch create project --title "L.U.N.E.S. Desktop" --json
stitch create message "<brief>" --wait --project <id> --json
stitch url project <id>                          # URL canónica del proyecto
stitch download screen <screen-id> -o apps/desktop/stitch
```
