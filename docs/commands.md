# Comandos de L.U.N.E.S. (paridad con la referencia v2.5.1 + extras)

Esta es la lista completa de comandos que entienden la **TUI** (`lunes`), la **app de escritorio** y la **API HTTP**.
El registro vive en `packages/core/src/commands.ts` (`BUILTIN_COMMANDS`, `parseSlashCommand`, `findBuiltinCommand`,
`commandHelpLines`) y la ejecución en `LunesApp.executeCommand()` (`packages/app/src/index.ts`).

- En la **TUI**: escribe `/` en el chat para abrir la paleta de comandos (filtro, `Enter` ejecuta los que no llevan
  argumentos y completa `/nombre ` los que sí), o escribe el comando completo en el campo de texto.
- En el **escritorio**: escribe `/` en el composer; el popover lista todos los comandos. `Enter` con el nombre exacto
  ejecuta; `Tab` completa `/nombre ` para añadir argumentos.
- En la **API**: `GET /api/commands` devuelve el catálogo + comandos Markdown + skills; `POST /api/commands/run`
  con `{ "sessionID": "ses_…", "text": "/effort high" }` ejecuta cualquier comando y devuelve un `CommandOutcome`
  (`handled`, `ok`, `message`, `action`, `view`, `title`, `lines`, `data`).
- Los comandos que no son internos (comandos Markdown de `.lunes/commands/*.md`, `/skill <nombre>`, `@skill` y
  `/swarm <tarea>`) se envían al agente como turno normal.

## Tabla de paridad con la referencia (v2.5.1)

Los 39 comandos slash de la referencia v2.5.1 están cubiertos (con alias extra donde aplica).

| Referencia v2.5.1 | L.U.N.E.S. | Qué hace |
|---|---|---|
| `/cd <dir>` | `/cd <dir>` | Cambia el directorio de trabajo de la conversación (validado, debe existir). |
| `/editor` | `/editor` | TUI: abre `$VISUAL`/`$EDITOR` (o `notepad.exe`) con el mensaje. Escritorio: modal editor del mensaje. |
| `/skills` | `/skills` | TUI: vista Skills. Escritorio: navega a Skills. |
| `/worktrees` | `/worktrees` | Lista los worktrees de git del directorio de la conversación. |
| `/rename <título>` | `/rename <título>` | Renombra la conversación actual. |
| `/timeline` | `/timeline` | Lista los mensajes del usuario con hora. |
| `/find <texto>` | `/find <texto>` | Busca texto en los mensajes y muestra coincidencias con contexto. |
| `/fork` | `/fork` | Ramifica la conversación en una sesión nueva y la abre. |
| `/compact` | `/compact` | Compacta el contexto (resumen del modelo + marcador de compactación). |
| `/undo` | `/undo` | Deshace tu último mensaje, su respuesta y los archivos tocados (snapshots). |
| `/redo` | `/redo` | Restaura lo deshecho por `/undo`. |
| `/copy` | `/copy` | Copia la última respuesta de L.U.N.E.S. al portapapeles (TUI: `clip.exe`). |
| `/export` | `/export` | Exporta la conversación a JSON en `~/.lunes/exports/`. |
| `/terminal <cmd>` | `/terminal <cmd>` | Ejecuta un comando de shell en el directorio de la conversación (60 s máx.) y muestra la salida. |
| `/sessions` (alias `resume`, `continue`) | `/sessions` | Abre el selector/lista de conversaciones. |
| `/new` | `/new` | Crea una nueva conversación sin detener las que trabajan. |
| `/clear` | `/clear` | Cierra la pestaña actual y abre una conversación nueva. |
| `/open` (alias `projects`, `project`) | `/open` | Abre la lista de conversaciones. |
| `/models` | `/models` | Abre el selector de modelos (agrupado por proveedor). |
| `/agents` | `/agents` | Lista los agentes disponibles y el activo. |
| `/usage` | `/usage` (alias `cost`) | Uso de tokens, caché y coste de la conversación. |
| `/mcps` | `/mcps` (alias `mcp`) | Abre la gestión de servidores MCP. |
| `/variants` (alias `thinking`, `effort`) | `/effort [minimal\|low\|medium\|high\|max\|default]` | Muestra o cambia el esfuerzo de razonamiento (`reasoning_effort`). También botón/selector en TUI y escritorio. |
| `/connect` (alias `login`, `auth`) | `/connect` | TUI: vista Claves API. Escritorio: Ajustes. |
| `/highlights` | `/highlights` | Novedades de la versión. |
| `/settings` | `/settings` | Muestra los ajustes actuales y sus rutas. |
| `/status` | `/status` | Estado: modelo, effort, modo, permisos, contexto, MCP, skills. |
| `/update` | `/update` | Refresca el catálogo de modelos y muestra versión/repositorio. |
| `/pair` (alias `web`) | `/pair` | Muestra URL, OpenAPI y comando `lunes serve` para conectar clientes. |
| `/restart` | `/restart` | Recarga en caliente configuración, skills, plugins, catálogo y MCP. |
| `/reload` | `/reload` | Recarga la configuración desde `~/.lunes/config.json` y la aplica en caliente. |
| `/debug` | `/debug` | Rutas, versiones, esquema SQLite, contadores, tools/agentes/MCP. |
| `/themes` | `/themes` (alias `theme`) | Cambia el tema (TUI día/noche; escritorio claro/oscuro). |
| `/help` | `/help [comando]` | Ayuda agrupada por categorías o de un comando concreto. |
| `/exit` (alias `quit`, `q`) | `/exit` | Sale de la TUI o cierra la ventana del escritorio. |
| `/btw <pregunta>` | `/btw <pregunta>` | Pregunta aparte usando el contexto de la conversación; **no** se guarda en el historial ni en SQLite. |
| `/diff` | `/diff [ruta]` | Muestra estado y diff de git del proyecto. |
| `/plugins` | `/plugins` | Lista los plugins cargados y sus hooks/tools. |
| `/stats` | `/stats` | Estadísticas globales de sesiones, tokens, coste, skills, memoria y MCP. |

## Extras propios de L.U.N.E.S.

| Comando | Qué hace |
|---|---|
| `/plan` | Cambia la conversación a modo Plan (agente `plan`: solo lectura, investiga y planifica). También chip `✎ Build/Plan` en la TUI y selector Build/Plan en el escritorio. |
| `/build` | Vuelve al modo Build (acceso completo a herramientas). |
| `/agent <build\|plan\|general\|explore>` | Cambia el agente de la conversación. |
| `/model [proveedor/modelo[#effort]]` | Cambia el modelo activo sin argumentos abre el selector; con argumentos cambia modelo (y effort si se añade `#high`, `#low`…). |
| `/swarm <tarea>` | Despliega el enjambre: el modelo planifica entre 1 y **15** subtareas, crea un subagente especializado por subtarea (sesión hija con agente propio) y ejecuta como máximo **5** a la vez; al final sintetiza los resultados en la conversación principal. |
| `/permissions [ask\|intermediate\|full]` | Cambia el modo de permisos o abre la vista de Permisos. |
| `/memory` | Abre la memoria a largo plazo. |
| `/kanban` | Abre el tablero Kanban. |
| `/context` | Contexto y caché de la última petición. |
| `/details` | Expande/contrae todas las tarjetas de herramientas y razonamiento. |
| `/abort` (alias `stop`, `cancel`) | Interrumpe el turno en curso de esta conversación (no afecta a otras). |

## Botones y controles equivalentes

| Control | TUI | Escritorio |
|---|---|---|
| Cambiar modelo | Chip `✦ Modelo`, cabecera derecha `✦ proveedor · modelo`, `Ctrl+K`, vista 6 Modelos, `/models` | Botón `✦ proveedor · modelo` en la barra del chat (selector agrupado por proveedor con buscador), vista Modelos → Activar, `/models` |
| Cambiar effort | Chip `✧ Esfuerzo: …`, `/effort [nivel]` | Botón `✧ ESFUERZO …` en la barra del chat, `/effort [nivel]` |
| Modo Build / Plan | Chip `✎ Build` / `✎ Plan`, `/plan`, `/build`, `/agents`, `/agent <nombre>` | Segmentado `Build / Plan`, `/plan`, `/build`, `/agents`, `/agent <nombre>` |
| Cerrar conversación | `✕` en cada pestaña de la cabecera (cierra la pestaña; la sesión sigue en la vista Sesiones) y `d` en Sesiones (borra) | `✕` en cada pestaña de la barra superior y `✕` en cada fila de la barra lateral (borra con confirmación) |
| Varias conversaciones a la vez | Cada chat tiene su propio turno en vivo (`RunState`); se puede crear/cambiar y enviar mientras otro trabaja | Estado de stream y `running` por sesión (`streams[sessionID]`, `runningIds[sessionID]`); se puede crear/cambiar y enviar mientras otra trabaja |
| Enviar swarm | Escribe `/swarm <tarea>` o elige `/swarm` en la paleta `/` | Escribe `/swarm <tarea>` |

## Niveles de effort

`packages/core/src/effort.ts` define `REASONING_EFFORTS`:

| id | Etiqueta | Descripción |
|---|---|---|
| `minimal` | Mínimo | Razonamiento mínimo: respuestas rápidas para tareas simples. |
| `low` | Bajo | Poco razonamiento: rápido, con algo de análisis. |
| `medium` | Medio | Equilibrio entre velocidad y profundidad. |
| `high` | Alto | Razonamiento profundo para tareas complejas. |
| `max` | Máximo | El máximo esfuerzo de razonamiento que admita el modelo. |
| (ninguno / `default`) | Por defecto | No se envía `reasoning_effort`: decide el proveedor. |

Se envía al proveedor OpenAI-compatible como `reasoning_effort` en `POST /chat/completions`. Mapeo por proveedor
(`effortForProvider`): Google `max` → `xhigh`; NVIDIA `max` → `high`; SubQ se envía tal cual
(SubQ acepta `minimal`, `low`, `medium`, `high`, `max`, `xhigh` y rechaza `none`). Si un proveedor responde
HTTP 400 quejándose de `reasoning_effort`, el proveedor reintenta una vez sin ese campo en lugar de tumbar el turno.

El effort activo es global para los turnos nuevos y queda persistido en `~/.lunes/config.json` (`"effort": "high"`);
cada turno en marcha conserva el effort/modelo/proveedor con el que empezó.

## `/swarm` en detalle

Implementación: `AgentRuntime.run()` detecta `/swarm` en el turno de nivel superior y llama a `runSwarm()`
(`packages/core/src/agent.ts`), usando `packages/core/src/swarm.ts`:

1. **Plan**: petición al modelo planificador que debe devolver JSON
   `{"strategy":"…","subtasks":[{"title","role","agent":"general|explore","prompt"}]}`.
   `parseSwarmPlan()` tolera bloques ```` ```json ````, `{subtasks}`, `{tasks}`, `{plan:{tasks}}` o un array.
   Si el primer intento no da JSON válido (p. ej. el modelo agota el presupuesto de salida razonando)
   se reintenta una vez con un recordatorio corto y `SWARM_MAX_OUTPUT_TOKENS = 32_768`; si tampoco,
   un único subagente ejecuta la tarea completa.
2. **Límites duros**: `MAX_SWARM_SUBAGENTS = 15` (se recorta cualquier plan con más) y
   `MAX_SWARM_CONCURRENCY = 5` (`clampSwarmConcurrency`, configurable a menos con `agent.swarmConcurrency` o
   `LUNES_SWARM_CONCURRENCY`, nunca más de 5).
3. **Subagentes creados al momento**: por cada subtarea se registra una definición dinámica de agente
   (`swarm-<n>-<rol>`, modo `subagent`, con prompt de especialidad; `explore` usa herramientas de solo lectura) y se
   crea una sesión hija (`parentID` = sesión principal, título `⚡ i/N · título`, metadata `swarm*`).
4. **Ejecución en paralelo**: `runWithConcurrency(children, concurrency, worker)` mantiene como mucho 5 en vuelo.
   Cada subagente hereda el modelo, proveedor y effort del turno, y tiene profundidad 1 (no puede lanzar otro
   swarm ni anidar `task`).
5. **Eventos en vivo**: `session.swarm.plan`, `session.swarm.subtask.start`, `session.swarm.subtask.end` y
   `session.swarm.done`, que la TUI muestra en las líneas del turno y el escritorio como tarjetas `⚡ Enjambre i/N`.
6. **Síntesis**: el modelo principal recibe todos los informes de los subagentes y produce la respuesta final,
   que se guarda como mensaje del asistente en la conversación principal. Si la síntesis falla, se muestra un
   resumen determinista con los resultados.

Límites de configuración: `agent.swarmConcurrency` (por defecto 5, máximo efectivo 5) y
`LUNES_SWARM_CONCURRENCY`. El catálogo de comandos muestra `Uso: /swarm <tarea>` si se invoca sin tarea.

## Añadir comandos propios

Un archivo Markdown por comando en `.lunes/commands/<nombre>.md` (del proyecto) o en el directorio
`.lunes/commands` del proyecto. El cuerpo es la plantilla del prompt:

```md
---
description: Revisa un archivo
---
Revisa $1 fijándote en $2.

Contexto del diff:
!`git diff --stat`
```

Uso: `/revisar src/app.ts "errores de tipos"`. La expansión la hace `app.expandPrompt()` dentro de `runPrompt()`.
