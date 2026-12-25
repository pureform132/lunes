# Especificación de subsistemas: memoria, auto-skills y Kanban

## A. Memoria persistente

### Modelo

`memory_entries(id, kind[soul|memory], section, content, source, importance 0-1, created_at, updated_at, last_accessed_at, access_count, hash UNIQUE)`.

### Archivos espejo

- `~/.lunes/memory/soul.md` — identidad, tono, valores (una entrada `soul`).
- `~/.lunes/memory/memory.md` — hechos duraderos, agrupados por `## sección` y viñetas.

La base de datos es canónica; los archivos se regeneran tras cada escritura. Al arrancar, si el hash del archivo cambió respecto al último render, se reimporta (el usuario manda si edita a mano).

### Deduplicación

Hash del contenido normalizado (minúsculas, espacios colapsados). Guardar un duplicado no crea filas: sube `importance` en +0.05 (máx 1.0) y actualiza la fecha.

### Recuperación (`retrieve`)

```
relevancia = Σ idf(t) para t en query ∩ doc / sqrt(tokens del doc)
idf(t)      = ln(1 + N/df(t))
recencia    = exp(-ln2 · edad / vidaMedia)
uso         = min(1, ln(1+accesos)/ln4)
score       = 0.55·relevancia + 0.20·importancia + 0.15·recencia + 0.10·uso
              (+10 si es soul y se inyecta)
```

Coincidencia exacta o por raíz (≥ 5 caracteres comunes). Selección por score con dedup por hash y presupuesto de tokens (`memory.tokenBudget`, por defecto 2000); el alma siempre cabe. Las entradas usadas actualizan `last_accessed_at`/`access_count`.

### Aprendizaje

`afterTurn` extrae como máximo 3 candidatos por turno con patrones deterministas: correcciones (0.9), órdenes de recordar (0.85), preferencias (0.75), identidad (0.9) y proyectos (0.6). Se ignoran frases < 12 o > 400 caracteres.

### Herramientas y API

`memory_save`, `memory_search`, `memory_forget`. REST: `GET/POST /api/memory`, `DELETE /api/memory/:id`, `GET /api/memory/export`, `POST /api/memory/import`. CLI: `lunes memory …`.

### Privacidad y control

Todo es local, editable y borrable; export/import JSON; `clear(kind)` vacía por tipo. Las claves de API nunca entran en la memoria.

### Pruebas

`packages/memory/test/memory.test.ts`: creación de archivos, dedup, reinicio con nueva conexión, reimport de ediciones, olvido, export/import, ranking, presupuesto, extracción, hooks y tools.

---

## B. Auto-creación de skills

### Estados

`skill_signals` (prompt, herramientas, éxito) → `skill_proposals(pending|approved|rejected)` → `skills(active|draft|archived)` + `skill_versions`.

### Detección

Agrupa turnos por Jaccard de tokens ≥ 0.45. Un grupo con al menos `minOccurrences` (2 por defecto) turnos exitosos y con herramientas genera un candidato. Nombre = slug de las 3 palabras más frecuentes; herramientas = unión ordenada por frecuencia; pasos = plantilla por herramienta; confianza = `min(0.95, 0.5 + 0.1·éxitos + 0.2·tasaÉxito)`.

### Borrador `SKILL.md`

```markdown
---
name: <slug>
description: <una frase>
allowed-tools: [read, grep, edit, bash]
metadata:
  origin: auto
  confidence: 0.80
  occurrences: 3
---
# <título>
## Cuándo usarla
## Pasos
## Herramientas
## Ejemplos
## Verificación
```

### Validación (sandbox estático)

Nombre slug válido, descripción ≤ 240, sección `## Pasos`, tamaño ≤ 12 000, y toda herramienta declarada debe existir en el registro. Un borrador inválido nunca se propone.

### Aprobación

`skills.approval = "manual"` (por defecto) deja la propuesta pendiente para la UI/TUI (`a` aprueba, `x` rechaza); `"auto"` la registra al momento. Aprobar escribe `~/.lunes/skills/<nombre>/SKILL.md`, incrementa la versión y guarda `skill_versions`.

### Reutilización y fusión

El prompt incluye el índice (nombre + descripción) de skills activas. `/skill <nombre>` o mencionar el nombre la activa y registra uso. La deduplicación (mismo nombre o Jaccard > 0.7 con propuestas pendientes) evita duplicados; una skill existente se actualiza subiendo versión cuando cambia el contenido.

### Pruebas

`packages/autoskills/test/autoskills.test.ts`: clustering, exigencia de éxito, borrador válido/inválido, flujo manual completo (propuesta → aprobación → versión → índice → archivo), no duplicación y flujo automático.

---

## C. Kanban y dispatcher

### Modelo de datos

- `kanban_boards(id, name, created_at)`.
- `kanban_cards(id, board_id, title, description, prompt, status, priority, labels JSON, assignee, checklist JSON, artifacts JSON, session_id, attempts, max_attempts, next_retry_at, locked_by, locked_at, position, created_at, updated_at)`.
- `kanban_events(id, card_id, type, from_status, to_status, data JSON, created_at)`.

### Columnas

`backlog → ready → in_progress → review → blocked → done`.

### Ciclo del dispatcher (cada `kanban.intervalMs`, 70 s por defecto)

1. **Reclaim**: tarjetas `in_progress` con `locked_at` más viejo que `staleLockMs` (10 min) y sin ejecución viva → `ready`, evento `dispatch.stale-reclaimed`.
2. **Claim** (transacción SQLite): selecciona `ready` con `next_retry_at` vencido por `priority DESC, position, created_at`, limitado a slots libres; cada una se marca `in_progress`, `locked_by = instancia`, `attempts+1` con `WHERE status='ready'`. Solo una instancia puede ganar: detección idempotente de tareas nuevas.
3. **Ejecución** asíncrona con `AbortController` por tarjeta y límite `concurrency`.
4. **Transiciones por evidencia**:
   - éxito + checklist completo → `done`;
   - éxito + checklist pendiente → `review`;
   - `testsPassed === false` → `blocked`;
   - fallo con intentos restantes → `ready` con `next_retry_at = ahora + base·2^(intentos-1)`;
   - fallo sin intentos → `blocked`;
   - cancelación → `blocked`.
5. Cada transición escribe `kanban_events` y emite al bus (`kanban.card.*`) para la UI en vivo.

### Controles

`start`, `stop`, `pause`, `resume`, `tick` manual, `cancel(cardID)`. Estado consultable (`running`, `paused`, `intervalMs`, `active`, `ticks`).

### Evidencia de cierre

El ejecutor real crea una sesión por tarjeta, corre al agente y devuelve `{ok, summary, sessionID, testsPassed, artifacts}`: fallos de `bash` → `testsPassed=false`; archivos escritos → artefactos. La tarjeta guarda la sesión para auditar el historial completo.

### Herramientas del agente

`kanban_create`, `kanban_list`, `kanban_move`, `kanban_check` (la UI/TUI además permite crear, mover, cancelar, pausar y ver eventos).

### Pruebas

`packages/kanban/test/kanban.test.ts`: CRUD/filtros/eventos/stats, tools, prioridad y concurrencia, reintentos con backoff hasta bloqueo, pausa/reanudación/cancelación, reclaim de lock rancio sin doble dispatch y checklist → review. Demo en vivo: `docs/evidence/live-kanban.log` (intervalo real de 70 s y modelo NVIDIA).
