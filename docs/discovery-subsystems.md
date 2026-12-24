# Discovery: tres subsistemas de hermes-agent (para reimplementar en TypeScript)

Repo de referencia (solo lectura): `~\lunes\vendor\hermes-agent`. Todo lo citado son rutas relativas a ese checkout. Los `.md` de `apps/docs/` son la documentación oficial del producto y coinciden con el código; se citan solo donde aportan detalle que el código no dice de forma obvia.

---

## A) MEMORIA PERSISTENTE DEL USUARIO

### Archivos clave

| Rol | Archivo / símbolo |
|---|---|
| Identidad (persona) | `SOUL.md` (raíz del perfil) + `agent/prompt_builder.py::load_soul_md` |
| Memoria curada del agente | `~/.hermes/memories/MEMORY.md` (perfil `user` → `USER.md`) |
| Store de memoria | `tools/memory_tool_store.py::MemoryStore` |
| Tool del modelo | `tools/memory_tool.py` (`MEMORY_SCHEMA`, `memory_tool`, `apply_memory_pending`) |
| Gate de aprobación | `approval/write_approval.py` (usado desde `_gate_or_stage`) |
| Orquestador de proveedores | `agent/memory_manager.py::MemoryManager` |
| Contrato de proveedor | `agent/memory_provider.py::MemoryProvider`, `RecallStatus` |
| Fencing de recall | `agent/memory_context.py::build_memory_context_block`, `StreamingContextScrubber` |
| Ensamblado del prompt | `agent/system_prompt.py::build_system_prompt_parts`, `_memory_parts`, `_identity_parts` |
| Revisión en background | `agent/background_review.py` (`_MEMORY_REVIEW_PROMPT`, `_SKILL_REVIEW_PROMPT`, `_COMBINED_REVIEW_PROMPT`) |
| Señales de cadencia | `agent/review_signals.py::skill_review_due`, `build_review_signals` |
| Superficies | `hermes_cli/subcommands/memory.py`, `hermes_cli/web_routers/ops.py` (`/api/memory*`), `hermes_cli/cli_commands_mixin.py::_handle_memory_command` |

### Modelo de datos

- Dos stores de texto plano: `MEMORY.md` (notas del agente: entorno, convenciones, lecciones) y `USER.md` (perfil del usuario). Viven en `get_memory_dir()` = `HERMES_HOME/memories/`.
- Formato: entradas unidas por `ENTRY_DELIMITER = "\n§\n"`. UTF-8 (se lee `utf-8-sig` para tolerar BOM). Cada entrada es texto libre multilínea; no hay estructura por dentro.
- Presupuesto en **caracteres**, no tokens: `memory_char_limit=2200`, `user_char_limit=1375` (`hermes_cli/config_defaults.py` § `memory`). Se cuentan sobre el archivo entero unido.
- Estado en memoria: `MemoryStore.memory_entries` / `user_entries` (vivo) y `_system_prompt_snapshot` (congelado al cargar). El bloque renderizado es `MEMORY (your personal notes) [67% — 1,474/2,200 chars]`, cabecera separada por 46 `═`.
- `SOUL.md` NO es memoria: es la identidad del agente, un archivo aparte, también inyectado en el system prompt. Los locks son archivos hermanos `MEMORY.md.lock` / `USER.md.lock`.
- Los proveedores externos (Honcho, Hindsight, Mem0, Supermemory…) guardan su propio estado; el core solo ve la interfaz `MemoryProvider`.

### Algoritmo

1. **Arranque.** `agent_init` construye `MemoryStore` con los límites de config y llama `load_from_disk()`. Por cada target: `_read_file(path)`; deduplicación preservando orden con `dict.fromkeys`; `_set_entries`; aviso si el archivo ya excede el límite (nunca se trunca una memoria del usuario); y `_system_prompt_snapshot[target] = _render_block(...)` con cada entrada pasada por `scan_for_threats(scope="strict")`. Una entrada sospechosa se sustituye SOLO en el snapshot por `[BLOCKED: …]`; la lista viva conserva el texto para que el usuario pueda borrarlo.
2. **Ensamblado del system prompt.** `build_system_prompt_parts` arma tres tiers ordenados por estabilidad de cache: `stable` (identidad `SOUL.md` o `DEFAULT_AGENT_IDENTITY`, guías, skills preauto, briefing de código), `context` (mensaje del caller, archivos de proyecto `AGENTS.md`, snapshot del workspace) y `volatile` (índice de skills, bloques de memoria, bloque del proveedor externo, línea de perfil activo, timestamp, hints de entorno). La memoria va al final a propósito: es lo que más cambia entre sesiones.
3. **Congelado.** El prompt se cachea en `agent._cached_system_prompt` y no se re-renderiza a media sesión (invariante de prefix-cache). Solo `invalidate_system_prompt()` tras compresión lo reconstruye, y antes recarga memoria de disco y limpia el snapshot de secciones de plugins. Las escrituras a MEMORY.md dentro de una sesión persisten a disco pero no cambian el prompt actual; las respuestas del tool sí muestran el estado vivo.
4. **Recall por relevancia (proveedores externos).** En cada turno `MemoryManager.prefetch_all(query)`: (a) quita el andamiaje de skills del mensaje (`extract_user_instruction_from_skill_message`); (b) descarta prompts triviales/slash (`TRIVIAL_PROMPT_RE`); (c) redacta secretos antes de salir al proveedor (`_redact_for_provider`); (d) por proveedor externo lanza un hilo con contexto copiado y espera como máximo `_EXTERNAL_PREFETCH_TIMEOUT_S=8s`; (e) un `_StuckCallGate` por (home, proveedor) limita a `_MAX_INFLIGHT_CALLS=16` y corta tras `_MAX_STUCK_CALLS=4` llamadas vencidas (`_PROBE_INTERVAL_S=60` deja pasar una sonda); (f) el resultado se recorta con `spill_if_oversized` si excede el spill configurado. Al final del turno `queue_prefetch_all` deja preparado el recall del siguiente y `sync_turn` persiste el turno en background.
5. **Fencing del recall.** `build_memory_context_block` envuelve el texto en `<memory-context>` con una nota de sistema ("es memoria recuperada, no input nuevo"). Antes pasa `sanitize_context`, deduplica bullets repetidos por sección (`_drop_repeated_recall_lines`: un bullet idéntico ya dicho en la misma sección no se repite, y los duplicados cuestan tokens en cada request futuro) y `StreamingContextScrubber` elimina esos fences del output del modelo, incluso si el tag llega partido entre deltas.
6. **Escritura.** `memory_tool` valida target (`memory|user`, error si el store está deshabilitado), forma (`operations[]` es la única forma anunciada; la forma plana `action/content/old_text` se acepta por compatibilidad de transcripciones), escanea contenido inyectable, aplica el gate de borrado en background (`_background_delete_gate`: `patch`/`remove` nunca se aplican sin supervisión; se staged) y el gate de aprobación (`_gate_or_stage`: inline en CLI interactiva, staged fuera). Luego `MemoryStore._mutate`.
7. **`_mutate` = sección crítica.** (a) lock exclusivo sobre el `.lock` hermano (fcntl/msvcrt; nunca sobre el archivo de datos, que se reemplaza atómicamente); (b) relectura estricta del archivo; si existe pero no se puede leer → error `read_failed` (tratar un archivo ilegible como vacío lo borraría); (c) chequeo de *drift*: si una entrada individual supera el límite total (texto libre pegado sin `§`, o límite bajado), se rechaza la escritura y se guarda `.bak.<epoch>` antes; (d) se ejecuta la closure de mutación sobre las entradas; (e) el batch valida contra el **presupuesto final** (permite borrar/acortar y añadir en una sola llamada, todo o nada); (f) `atomic_write_text` con prefijo `.mem_`; (g) se actualiza el estado vivo y una versión sha256 de 16 hex (`_entries_version`) que los proveedores externos pueden consumir.
8. **Matching de `old_text`.** `_find_unique_match`: primero coincidencia exacta de entrada completa; si no, `_substring_matches` byte-exacto; si no, plegado tipográfico (`_normalize_for_match`: comillas/dashes/espacios, `\n` literal). Múltiples entradas distintas → error `ambiguous` con previews. Cero → error `no_match` con las 3 entradas más parecidas por solapamiento de palabras. `patch` exige que el span aparezca UNA vez dentro de la entrada (`_span_occurrences`); si no, rechaza en vez de editar todas.
9. **Deduplicación.** En carga (`dict.fromkeys`), en `add` (si la entrada ya existe responde `unchanged=True` sin escribir) y en batch (`add` duplicado se salta, no falla). No hay merge semántico automático: consolidar es trabajo del modelo.
10. **Límite lleno.** Un `add` que no cabe devuelve `current_entries` vivos y el déficit exacto, pidiendo UN batch que borre/acorte y añada. Tras `_MAX_CONSOLIDATION_FAILURES_PER_TURN=3` fallos de consolidación en el turno, responde `done=True` terminal para que el modelo deje de reintentar y conteste al usuario.
11. **Edición/borrado.** `patch` (span), `remove` (entrada completa), `replace` (legacy, ya no se anuncia), `hermes memory reset --target all|memory|user`, `POST /api/memory/reset` del dashboard. No hay import/export propio de memoria: el backup/import es a nivel de perfil (`hermes backup`, `hermes import`). Tampoco hay decaimiento ni prioridad entre entradas: lo que entra se inyecta entero, por eso el límite es duro.
12. **Revisión automática.** Contadores por turno (`_turns_since_memory`, `_iters_since_skill`, intervalos por defecto 10): al vencer, `background_review` bifurca un agente con el snapshot de la conversación, whitelist de tools memoria+skills, mismo provider/model (cache caliente) y prompts que exigen hechos *grounded* y enrutar cada hecho a UN solo store (USER.md = quién es el usuario; MEMORY.md = entorno). `write_approval` aplica igual a foreground y fork.

### Decisiones de diseño que vale la pena conservar

- **Snapshot congelado + estado vivo separado**: protege el prefix cache y a la vez el tool siempre puede mostrar la verdad actual.
- **Delimitador único `§` y presupuesto en caracteres**: independiente del tokenizer del modelo.
- **Batch atómico contra el presupuesto final**: convierte "no cabe" en una tarea resoluble (consolidar + añadir) en una sola llamada.
- **Guardas de pérdida de datos explícitas**: archivo ilegible, drift con entrada oversized y `.bak` antes de negarse; nunca "asumir vacío".
- **Lock en archivo hermano + reemplazo atómico**: lectores nunca ven un archivo truncado.
- **Decodificación estricta y `utf-8-sig`**: un BOM de Notepad no corrompe la primera entrada para siempre; bytes indecodificables no se reescriben con pérdida.
- **Una sola memoria externa activa**, fallos aislados por proveedor, prefetch acotado y gate de llamadas colgadas: un backend lento no puede bloquear el turno ni el proceso.
- **Recall fenceado y limpiado del stream**: la memoria recuperada no debe filtrarse como si fuera respuesta del modelo.
- **Escaneo de amenazas en escritura Y carga**: la memoria persiste entre sesiones; una inyección escrita una vez se reinyecta siempre.
- **Prompts de revisión con "un hecho, un store" y lista de lo que NO capturar**: evita duplicar y evita convertir fallos de entorno en reglas permanentes.
- **Sin compactación automática**: el usuario nunca pierde memoria sin decidir; el modelo consolida.

### Trampas a evitar

- Dos procesos escribiendo el mismo `HERMES_HOME` (la doc lo advierte): cada uno carga al inicio y compone entradas que ninguno de los dos escribió.
- Leer-modificar-escribir sin lock o desde un snapshot viejo: se pierden entradas concurrentes.
- Tratar un archivo ilegible/bloqueado como vacío y guardar encima.
- Validar el límite por operación en vez del resultado final del batch.
- Devolver `current_entries` en CADA error de batch: el contexto crece justo cuando se intenta reducirlo.
- Resetear el contador de fallos con cualquier respuesta, o no caparlo por turno (bucles).
- Meter lecciones de una tarea en MEMORY.md: eso es una skill (se carga solo cuando aplica); la memoria se paga en todos los turnos.
- Mutar el system prompt a media sesión por una escritura de memoria: rompe la cache.
- Guardar en el prompt una entrada con texto libre sin `§`: se convierte en "entrada oversized" y bloquea todas las escrituras hasta resolverlo.
- Confiar en `errors="replace"` al leer para luego reescribir: se persiste la pérdida.

---

## B) AUTO-CREACIÓN DE SKILLS

### Archivos clave

| Rol | Archivo / símbolo |
|---|---|
| Tool de creación/edición | `tools/skill_manager_tool.py::skill_manage`, `_create_skill`, `_patch_skill`, `_delete_skill`, `_write_file`, `_validate_frontmatter` |
| Guardas de escritura | `tools/skill_manager_guards.py`, `tools/skill_manager_batch.py`, `tools/skill_manager_scan.py`, `tools/skills_guard.py::scan_skill` |
| Telemetría/provenance | `tools/skill_usage.py` (`.usage.json`, estados, `archive_skill`) |
| Formato/descubrimiento | `agent/skill_utils.py::parse_frontmatter`, `iter_skill_index_files`, `SKILL_PROMPT_DESC_LIMIT=60` |
| Autoría `/learn` | `agent/learn_prompt.py` (`_AUTHORING_STANDARDS`, `_KNOWLEDGE_SKILL_STANDARDS`, `build_learn_prompt`) |
| Detección/auto-mejora | `agent/review_signals.py`, `agent/background_review.py` |
| Mantenimiento | `agent/curator.py`, `agent/curator_backup.py`, `hermes_cli/curator.py` |
| Visualización | `agent/learning_graph.py` (nodos skill + chunks de memoria, aristas `related_skills`) |
| Estándares | `skills/AGENTS.md` |

### Modelo de datos

- Layout: `<skills root>/[categoría/]<nombre>/SKILL.md` + opcional `references/ templates/ scripts/ assets/` (`ALLOWED_SUBDIRS`). Raíces: perfil (`~/.hermes/skills`), proyecto (`.hermes/skills`, `.agents/skills` si el root es de confianza), `skills.external_dirs` y `skills.create_dir`.
- `SKILL.md`: frontmatter YAML + cuerpo Markdown. Campos: `name`, `description`, `version`, `author`, `license`, `platforms`, `metadata.hermes.tags|category|related_skills|config`.
- Límites del schema del tool: nombre ≤64 (`VALID_NAME_RE`), descripción ≤1024, contenido ≤100.000 chars, archivo de apoyo ≤1 MiB. El estándar de autoría exige descripción ≤60 (el índice del prompt la trunca a eso).
- `.usage.json` (sidecar por nombre, nunca en el frontmatter): `use_count`, `view_count`, `patch_count`, `last_activity_at`, `state` (`active|stale|archived`), `pinned`, `created_by`, `provenance`.
- Otros artefactos bajo `skills/`: `.archive/` (skills archivadas, restaurables), `.locks/` (locks por skill y por target real), `.curator_state` (JSON de scheduler/estado), `.curator_backups/<ts>/` (`skills.tar.gz` + `manifest.json`), `.curator_ledger.jsonl` (auditoría por mutación con hashes before/after y blobs).

### Algoritmo

1. **Detección.** Tres disparadores: (a) contador de iteraciones con tool-calling: `_iters_since_skill` sube por iteración si `skill_manage` está disponible y se resetea al usarlo; `skill_review_due()` compara con `skills.creation_nudge_interval` (10 por defecto); (b) contador de turnos de usuario `_turns_since_memory` con `memory.nudge_interval`; (c) explícito: `/learn`, `/refine`, `hermes curator run`.
2. **Propuesta.** Al vencer, el turno finalizador decide si bifurca `background_review`. El prompt (`_SKILL_REVIEW_PROMPT` / `_COMBINED_REVIEW_PROMPT`) lista señales (corrección de estilo o workflow del usuario, técnica nueva, skill cargada que estaba mal) y un **orden de preferencia**: 1) parchear una skill cargada en la sesión; 2) parchear un umbrella existente; 3) añadir archivo de apoyo (`references/`, `templates/`, `scripts/`); 4) crear un umbrella nuevo de nivel clase. Prohíbe nombres de artefacto de sesión (`fix-X`, nº de PR, error literal).
3. **Borrador.** El modelo llama `skill_manage(action="create", name, content, category)`, o `action="patch"` con `old_string/new_string` (motor fuzzy compartido con el tool `patch`), o `write_file` para archivos de apoyo.
4. **Validación (antes de tocar disco).** `_validate_name` + `_validate_category` + `_validate_frontmatter` (debe abrir y cerrar `---`, `name`/`description` presentes) + `_validate_content_size` + `_description_budget_error` + `_validate_file_path`. Después: `_find_skill` para no duplicar nombre; locks; guardas de pins/provenance; `_security_scan_skill` (opt-in `skills.guard_agent_created`, SIEMPRE en la revisión background) y gate de aprobación (`skills.write_approval`, staging con `/skills pending`).
5. **Escritura.** `_create_skill`: `mkdir(exist_ok=False)`, jamás adopta un directorio existente que no esté vacío y sea un dir real; `_guarded_write` escribe `SKILL.md`; si falla, `rmdir` solo si quedó vacío. `_patch_skill` relee, aplica fuzzy replace, revalida frontmatter y tamaño, y escribe.
6. **Versionado/auditoría.** `version` en frontmatter; el ledger append-only registra cada mutación con hashes; `hermes curator rollback <entry-id>` restaura una mutación y `rollback` completo restaura un snapshot; los backups se toman antes de un pase del curator que reescribe contenido.
7. **Registro.** `skill_manage` escribe el registro en `.usage.json` con `created_by: "agent"` (nunca se infiere por ubicación). El índice de skills se renderiza en el tier `volatile` del system prompt, con descripción recortada a 60 chars y condiciones de plataforma/entorno/apps.
8. **Reutilización.** `skill_view` la carga; comandos slash de skill la inyectan como mensaje de usuario (nunca al system prompt); `skills.auto_load` la precarga en el tier estable; el curator la mantiene viva.
9. **Mantenimiento (curator).** `maybe_run_curator` corre al inicio de sesión si está habilitado, no pausado, con intervalo vencido (`curator.interval_hours`, 7 días por defecto) e inactividad suficiente (`min_idle_hours`, 2 h), con claim por archivo `skills/.locks/curator-run` (una pasada por home entre procesos). `run_curator_review`: (a) `apply_automatic_transitions` puro, sin LLM: mueve `active→stale` a los 14 días y `→archived` a los 30 (config `stale_after_days`, `archive_after_days`), salta pinned, skills referenciadas por cron, bloqueadas y bundled protegidas; siembra línea base para skills nunca vistas; nunca archiva una skill jamás usada más joven que el umbral; (b) si `curator.consolidate` (OFF por defecto) hay fork auxiliar con toolset solo `skills`, prompt de consolidación y hasta 9999 iteraciones; (c) escribe `REPORT.md`, actualiza `.curator_state` y notifica. Los borrados del fork se convierten en `archive_skill` (recoverable) y `absorbed_into` debe existir.
10. **Deduplicación/fusión.** No hay dedupe automático de skills: el curator propone fusiones al LLM (umbrella + absorción), los renames se mapean en el reporte, y las referencias de cron se reescriben si una skill consolidada desaparece.

### Decisiones de diseño que vale la pena conservar

- **Un solo tool con acciones** (`create/patch/edit/delete/write_file/remove_file`) en vez de N tools; la superficie del modelo queda pequeña.
- **Orden de preferencia explícito** que empuja a mejorar lo existente antes de crear: evita la biblioteca plana de skills de una sesión.
- **Read-before-write exigido** antes de parchear o sobrescribir archivos existentes: la revisión debe basar el cambio en lo que acaba de leer, no en lo que citó antes el transcript.
- **Telemetría en sidecar** `.usage.json`: `SKILL.md` queda limpio y las skills bundled/hub no se contaminan.
- **Archivar, nunca borrar** en el mantenimiento; pinned exento de toda transición automática; restauración disponible.
- **Provenance guard**: bundled y hub-installed son intocables por el agente; el curator solo toca `created_by: "agent"`.
- **Locks por nombre y por target real**, adquiridos en orden estable: batches sin deadlock y perfiles que comparten un directorio symlinkeado se serializan.
- **El fork de revisión no tiene `terminal`**: cualquier mutación pasa por `skill_manage`, que deja rastro en el ledger; no hay `mv/rm` que evada el rollback.
- **Backup antes del pase LLM**, no antes del prune determinista: el prune es un rename a `.archive/` (su propio undo) y cada edición va al ledger; el fork reescribe in place.
- **Separación máquina de estados pura vs. pase LLM**: el prune corre siempre (barato y determinista); la consolidación es opt-in y acotada.

### Trampas a evitar

- Capturar fallos dependientes del entorno (binario ausente, credencial sin configurar) como reglas permanentes: se convierten en constraints autoimpuestos que muerden después.
- Capturar afirmaciones negativas sobre tools/features ("X no funciona"): se endurecen como rechazos citados contra uno mismo.
- Narrar la incidencia (fechas, nº de PR, citas) en vez de la regla generalizable con su porqué.
- Un archivo `references/` por sesión: es el "umbrella hoarding", no profundidad.
- Duplicar la misma lección en MEMORY.md y en SKILL.md hasta llenar ambos.
- Crear una skill con nombre de artefacto de sesión.
- Resetear `block_recurrences` al desbloquear: es exactamente la amnesia que deja el bucle bloquear→desbloquear sin límite.
- Correr el pase LLM sin candidatos o sobre skills bundled/deshabilitadas: quema llamadas y el fork reintenta lecturas que `skill_view` rechaza.
- Lanzar el fork en un hilo pelado que pierde el scope del perfil (ContextVars): acaba leyendo y escribiendo la home del proceso, no la del perfil.
- Leer `stale_after_days < 1` y usarlo: masifica archivados; el código lo rechaza y usa el default.
- Borrar en vez de archivar desde el curator: pierde la promesa de recuperabilidad.

---

## C) KANBAN + DISPATCHER

### Archivos clave

| Rol | Archivo / símbolo |
|---|---|
| Núcleo de datos | `hermes_cli/kanban_db.py` (`SCHEMA_SQL`, `Task`, `Run`, `Event`, `create_task`, `claim_task`, `complete_task`, `block_task`, `unblock_task`, `promote_task`, `recompute_ready`, `release_stale_claims`, `archive_task`) |
| Dispatcher | `hermes_cli/kanban_db_dispatch.py` (`dispatch_once`, `_dispatch_once_locked`, `_run_reclaim_phase`, `_tick_spawn_budget`, `_dispatch_lane_task`, `_default_spawn`, `_record_task_failure`, `run_daemon`) |
| Respawn guard | `hermes_cli/kanban_db_respawn_guard.py::check_respawn_guard` |
| Conexión/locks | `hermes_cli/kanban_db_connect.py` (`_dispatch_tick_lock`, `_maybe_checkpoint_wal`, `_cross_process_init_lock`) |
| Programación | `hermes_cli/kanban_db_schedule.py` (`schedule_task`, `wake_due_scheduled`) |
| Workspaces | `hermes_cli/kanban_db_workspace.py`, `kanban_db_graph.py`, `kanban_db_notify.py` |
| Watcher del gateway | `gateway/kanban_watchers.py`, `kanban_watchers_dispatcher.py`, `kanban_watchers_common.py`, `kanban_watchers_notifier.py` |
| Tools del modelo | `tools/kanban_tools.py`, `tools/kanban_tools_schemas.py`, `tools/kanban_toolset_context.py` |
| CLI | `hermes_cli/kanban.py` (facade) + `kanban_parser.py`, `kanban_ops.py`, `kanban_workflow.py`, `kanban_constants.py`, `kanban_output.py`, … |
| Dashboard | `plugins/kanban/dashboard/plugin_api.py` (router REST) |
| Resumen oficial | `cron/AGENTS.md` § Kanban, `apps/docs/content/en/user-guide/features/kanban.md` |

### Modelo de datos

- **Board** = una SQLite + `workspaces/` + `logs/` propios. `default` en `<home>/kanban.db` (compat), el resto en `<home>/kanban/boards/<slug>/kanban.db`. Board es la frontera dura de aislamiento; `tenant` es un namespace blando dentro del board.
- Tablas (`SCHEMA_SQL`): `tasks`, `task_links(parent_id, child_id)`, `task_comments`, `task_events(id, task_id, run_id, kind, payload JSON, created_at)`, `task_runs`, `task_attachments`, `kanban_notify_subs(task_id, platform, chat_id, thread_id, …, delivery_mode, last_event_id)`, más índices por status/tarea/tiempo.
- `tasks` (resumen): `id` = `t_` + 8 hex, `title`, `body`, `assignee` (nombre de perfil), `status`, `priority` (mayor = antes), `workspace_kind` (`scratch|worktree|dir`) y `workspace_path`, `claim_lock` + `claim_expires`, `tenant`, `result`, `idempotency_key`, `consecutive_failures`, `worker_pid` + `worker_started_at` (fingerprint de arranque), `last_failure_error`, `max_runtime_seconds`, `last_heartbeat_at`, `current_run_id`, `skills` (JSON), overrides de modelo/proveedor/razonamiento, `max_retries`, `goal_mode`/`goal_max_turns`, `session_id`, `block_kind` + `block_recurrences`, `completion_contract`, `scheduled_until`.
- **Estados del tablero** (`kanban_workflow.py::DEFAULT_WORKFLOW`): `triage → todo → scheduled → ready → running → blocked → review → done`, y `archived` fuera del workflow (toggle de filtro). Hay una matriz `manual` de movimientos permitidos para humanos; el kernel tiene sus propias transiciones condicionales.
- **Runs** = un intento por claim: `status running|done|blocked|crashed|timed_out|failed|released`; `outcome completed|blocked|crashed|timed_out|spawn_failed|gave_up|reclaimed|rate_limited`; guarda perfil, claim, pid, heartbeat, runtime cap, summary, metadata y error del handoff.
- **Eventos** (append-only, lista observada de `_append_event`): `created, claimed, claim_extended, claim_rejected, promoted, promoted_manual, blocked, dependency_wait, unblocked, completed, review_requested, changes_requested, review_reopened, gave_up, reclaimed, reconciled, stale, timed_out, heartbeat, archived, assigned, commented, linked, unlinked, edited, reprioritized, scheduled, specified, decomposed, attached, attachment_removed, respawn_guarded, skipped_nonspawnable, spawned, worker_registered, terminal_worker_reaped, completion_blocked_empty_result, completion_blocked_hallucination, suspected_hallucinated_references, descendant_invalidated, pr_acceptance, workspace_cleanup_deferred_shared, tip_scratch_workspace, archive_worker_termination`.
- Persistencia: SQLite WAL, `busy_timeout` 120 s por defecto, init de schema idempotente por (dev, inode, schema_version), checkpoint PASSIVE cada 300 s desde el tick.

### Algoritmo (ciclo del dispatcher)

1. **Arranque del watcher.** `_kanban_dispatcher_boot` lee config; sale si `kanban.dispatch_in_gateway` es false o `HERMES_KANBAN_DISPATCH_IN_GATEWAY=0`; adquiere el lock singleton de máquina `kanban/.dispatcher.lock` en modo no bloqueante. Si otro gateway lo tiene, este no despacha. Config se relee en cada tick solo para caps y auto-decompose.
2. **Ciclo.** Cada `dispatch_interval_seconds` (60 s, mínimo 1 s): cosecha zombies (`reap_worker_zombies`); si `_kanban_dispatch_allowed()` es false (estop global `hermes pause`), no despacha; refresca caps; opcionalmente descompone tareas `triage` (`auto_decompose`, máx 3 por tick); recorre TODOS los boards (`tick_once`, un `dispatch_once` por board); duerme en rodajas de 1 s. El tick corre en un hilo con contexto limpio (`_to_thread_process_service`).
3. **Lock de tick.** `dispatch_once` toma el lock no bloqueante por board `<db>.dispatch.lock`. El perdedor devuelve `DispatchResult(skipped_locked=True)` sin escribir nada: el ganador ya avanza. Bajo el lock, checkpoint WAL PASSIVE si toca. El hook de observación se dispara FUERA del lock para que un suscriptor lento no frene a otro dispatcher.
4. **Fase de recuperación** (`_run_reclaim_phase`), en este orden:
   a. `reap_terminal_workers`: workers vivos con run ya cerrado > 120 s se terminan (pid + fingerprint) y se emite `terminal_worker_reaped`.
   b. `release_stale_claims`: claims con `claim_expires` vencido. Si el worker local sigue vivo y el heartbeat no supera 1 h, se EXTIENDE el claim (`claim_extended`); si no, se intenta terminar, se pasa el run a `reclaimed` y se cuesta como fallo (`_record_task_failure`, salvo que otro worker registrara su pid entretanto).
   c. `reconcile_orphaned_running`: tarjetas `running` con bookkeeping roto (claim nulo y worker muerto) vuelven a `ready`.
   d. `detect_stale_running`: sin heartbeat en `dispatch_stale_timeout_seconds` (4 h por defecto) → reclaim.
   e. `detect_crashed_workers`: pid muerto (o fingerprint distinto) → clasifica el exit: `75` (rate limit/quota) → `rate_limited` a `ready` SIN contar fallo; `78` (credencial/modelo terminal) → `crashed` + bloqueo sticky en el primer intento; violación de protocolo (exit 0 sin llamada terminal al board) → reintento acotado (`_PROTOCOL_VIOLATION_FAILURE_LIMIT=3`).
   f. `enforce_max_runtime`: mata workers que exceden `max_runtime_seconds`.
   g. `recompute_ready`: despierta `scheduled` vencidos y promueve `todo`/`blocked` cuyos padres están todos `done|archived`, restaurando la fase de reanudación leída de eventos (`ready` o `review`), salvo bloqueo sticky o breaker agotado.
5. **Presupuesto de spawn** (`_tick_spawn_budget`): `max_spawn` es un tope de concurrencia por board (running + spawns de este tick, no un presupuesto por tick); `max_in_progress` es tope del HOST sumando todos los boards; `max_in_progress_per_profile` limita por assignee; con presión de memoria `critical` no se lanza nada y con `elevated` como máximo uno. El default de `max_in_progress` se deriva de RAM (`MemTotal/512 MiB`, acotado 2..8; sin dato, sin tope).
6. **Cola de prioridad.** `_lane_rows`: `WHERE status='ready' AND claim_lock IS NULL ORDER BY priority DESC, created_at ASC` (FIFO dentro de igual prioridad). El lane `review` se enumera aparte si `review_dispatch`; se reserva UN slot para review cuando hay review spawnable, para que el backlog de `ready` no la inanición.
7. **Claim y spawn por fila** (`_dispatch_lane_task`): descarta assignees que no son perfiles existentes (lane de control-plane); respeta cap por perfil y `check_respawn_guard`; rellena `default_assignee` si falta; `claim_task`/`claim_review_task` hacen CAS `ready|review → running` (con `expect_assignee`, TTL de claim 15 min por defecto, apertura de `task_runs` y evento `claimed`); resuelve workspace (`scratch` en `<home>/kanban/workspaces/<id>`, `dir:<abs>` o git worktree) y lo persiste; lanza el worker (`Popen` detached, `start_new_session`) con env limpiado y pineado; registra `worker_pid` + fingerprint y emite hook `worker_spawned`.
8. **Worker.** `_default_spawn` ejecuta `hermes -p <assignee> … -m hermes_cli.kanban_worker_client` con `HERMES_KANBAN_TASK`, `_BOARD`, `_DB`, `_WORKSPACES_ROOT`, `_WORKSPACE`, `_RUN_ID`, `_CLAIM_LOCK`, `HERMES_PROFILE`, `TERMINAL_CWD=<workspace>` y el `HERMES_HOME` del assignee; hereda solo plumbing del host y los secretos del perfil destino; nunca el `.env` del perfil de lanzamiento. El worker lee la tarjeta (`kanban_show`), trabaja en el workspace y cierra con una llamada terminal al board (`kanban_complete|request_review|block`); el heartbeat extiende el claim.
9. **Transiciones basadas en evidencia.** `complete_task` exige: padres satisfechos (re-check dentro de la txn); `created_cards` verificadas contra la DB (id fantasma → evento `completion_blocked_hallucination` + `HallucinatedCardsError`); evidencia no vacía (`result` o `summary`; si no, evento + `EmptyCompletionError`, salvo aprobación desde `review`); prueba de ownership si hay claim vivo (`expected_run_id` o `force`), si no `LiveClaimError`; artefactos declarados copiados a adjuntos antes de borrar el scratch. Después: `done`, cierre del run con summary/metadata, evento `completed`, reset del breaker, `recompute_ready` de hijos, limpieza de workspace y hook.
10. **Reintentos y backoff.** `_record_task_failure` es el embudo único: incrementa `consecutive_failures` y fija `last_failure_error`. Umbral: `max_retries` de la tarea > `kanban.failure_limit` (2) > `DEFAULT_FAILURE_LIMIT`. Al alcanzarlo: `blocked` + run `gave_up` (sticky si el caller aplica su política). Excepciones que NO cuentan: rate-limit (`75`) e infraestructura (host no pudo colocar el worker). El respawn guard espacia: cooldown de 5 min tras rate-limit o fallo de infraestructura, `blocker_auth` mientras el último error case quota/auth/429 y no se limpie el sello, `recent_success` (run completado <1 h salvo re-queue posterior) y `active_pr` (URL de PR en comentario reciente salvo handoff posterior).
11. **Bloqueo.** `block_task(kind=...)` con `dependency` espera en `todo` (se auto-reanuda cuando el padre termine; sin padre abierto se re-tipa a `needs_input`), y `needs_input|capability|transient` van a `blocked`. Re-bloqueo del mismo tipo incrementa `block_recurrences` y al segundo se enruta a `triage` (`BLOCK_RECURRENCE_LIMIT=2`) para que un cron no gire sin fin.
12. **Pausa/reanudación y cancelación.** Pausa global = estop (`hermes pause`), aplicada al siguiente tick; los workers en vuelo no se tocan. `max_spawn: 0` también pausa (y una lectura de config no fiable conserva los caps previos). `scheduled` + `scheduled_until` aparca con despertar por vencimiento; `unblock_task` restaura la fase previa (con re-gate de padres); `archive_task` termina el worker y saca la tarjeta; `reclaim` del operador la devuelve a la cola reseteando el contador de fallos.
13. **Notificaciones.** `kanban_notify_subs` guarda un cursor por suscriptor. El notifier del gateway lee `task_events` terminales posteriores al cursor, entrega por el adapter del perfil dueño de la tarjeta y avanza el cursor; las subs sobreviven a `done` (es reversible) y se borran al archivar o por GC de retención (30 días). Modos: `notify`, `notify+wake`, `wake`.
14. **Logs y retención.** Log por tarea en `kanban/logs/<task>.log` (o por board), rotación 2 MiB + 1 backup, trailer `[kanban-worker-exit] rc=<código>` para que un dispatcher de un solo tick también clasifique la muerte. `gc` purga eventos y logs viejos; los runs históricos se conservan.

### APIs

- **CLI** `hermes kanban …`: `init`; `boards list|create|rm|switch|show|rename|set-default-workdir|export|import`; `create, list (ls), show, assign, link, unlink, comment, attach, attachments, attach-rm, complete, request-review, request-changes, reopen-review, block, unblock, archive, tail, watch, stats, runs, log, assignees, heartbeat, notify-*, dispatch, daemon, gc`.
- **Tools del modelo** (`kanban_*`): `show, list, complete, block, schedule, request_review, request_changes, heartbeat, comment, create, attach, attach_url, attachments, link, unblock`. `list`/`unblock` son de orquestador, ocultas al worker de una tarjeta.
- **Dashboard** (`plugins/kanban/dashboard/plugin_api.py`, prefijo del plugin): `GET /board`, `GET|POST /tasks`, `PATCH|DELETE /tasks/{id}`, comentarios, `/links`, `/tasks/bulk`, `/dispatch`, `/workers/active`, `/runs/{id}` (+`/inspect`, `/terminate`), `/tasks/{id}/reclaim|specify|reassign|decompose|estimate|log|attachments`, `/boards` (CRUD, export/import/switch), `/profiles`, `/workflow`, `/orchestration`, `/stats`, `/assignees`, `/diagnostics`, `/config`.
- **Slash/RPC**: `/kanban` en el gateway y TUI; RPC `kanban.run` (`tui_gateway/contracts/canonical.py`).

### Decisiones de diseño que vale la pena conservar

- **SQLite durable como única fuente + event log append-only + un run por intento**: el tablero es auditable y recuperable, y "qué pasó" no depende de logs de proceso.
- **Claim atómico por CAS con TTL, heartbeat y fingerprint (pid + start time)**: la liveness nunca es "el pid existe"; un pid reciclado no se mata.
- **Dos niveles de lock**: singleton de máquina para el dispatcher y lock no bloqueante por board para cada tick. Perder el lock no es error; es "otro está avanzando".
- **Presupuesto con cap por board, cap de host y cap por perfil + presión de memoria**: evita el fan-out que funde la RAM o la cuota de un solo perfil.
- **Clases de fallo separadas**: fallo real (cuenta), rate-limit (no cuenta, cooldown), infraestructura (no cuenta, cooldown), proveedor terminal (bloquea al primer intento, sticky), violación de protocolo (reintento acotado). Un solo embudo `_record_task_failure` mantiene el contador coherente.
- **Sticky vs auto-recuperable explícito**: un bloqueo por breaker puede auto-promoverse; un `kanban_block` humano no. La recurrencia por mismo tipo escala a `triage`.
- **Evidencia obligatoria para cerrar**: padres hechos, tarjetas creadas verificadas, resumen no vacío, ownership del claim. El estado "done" no se puede fingir.
- **Worker como proceso aislado con board y perfil pineados y env limpiado**: no hereda el `.env` del gateway ni ve otros boards.
- **Reclaim antes de spawn, siempre**: cada tick cura antes de lanzar.
- **Config de caps releída por tick con lectura "trusted or keep previous"**: editar `max_in_progress` aplica en caliente sin que una escritura truncada de config levante un `max_spawn: 0` de pausa.
- **Grace para workers terminales** (120 s): el worker termina su turno final y persiste antes de que el reaper lo mate.

### Trampas a evitar

- Asumir vivo un worker por `pid` sin fingerprint: tras reboot el pid se recicla y se mata un proceso ajeno.
- Resetear `consecutive_failures` al lanzar (no al completar): una tarea que siempre timeoutea gira para siempre.
- Contar rate-limit o fallo de infraestructura como fallo de la tarjeta: quema el breaker por una ventana de cuota o una caída del host.
- Contar el cap global por board en vez de por host: N boards multiplican el fan-out por N.
- Correr dos dispatchers contra la misma DB (gateway embebido + daemon standalone, o gateway huérfano fuera del cgroup): carreras de claim y corrupción WAL.
- Dejar que un worker herede el perfil de lanzamiento (secretos incluidos) en vez del assignee.
- Clasificar procesos por substring de argv (p. ej. `--preserve-cache` contiene "serve").
- Matar al worker antes de que termine su turno final o reclamar un claim vivo sin terminarlo.
- Tratar `blocked` como un solo estado: dependency debe esperar en `todo` para reanudarse solo; los demás necesitan humano.
- Promover un hijo con padres abiertos (el claim lo demota igualmente): se reporta un éxito falso.
- Borrar runs/eventos históricos: son la evidencia del handoff y de los reintentos.
- Usar el exit 0 del worker como éxito: sin llamada terminal al board es violación de protocolo.
- Leer una config a medio guardar como verdad para caps destructivos: conservar los caps previos.
