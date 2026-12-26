/** The complete L.U.N.E.S. HTTP API. */
import type { LunesApp } from "@lunes/app"
import type { KanbanStatus } from "@lunes/core"
import { KANBAN_COLUMNS, MAX_SWARM_CONCURRENCY, MAX_SWARM_SUBAGENTS, discoverSkills, listTodos, replaceTodos } from "@lunes/core"
import {
  isValidBranchName,
  vcsBranches,
  vcsCheckout,
  vcsCreateBranch,
  vcsDiff,
  vcsLog,
  vcsStatus,
  vcsWorktreeAdd,
  vcsWorktreeRemove,
  vcsWorktrees,
} from "@lunes/core"
import { AIDA_OPERATIONS } from "@lunes/adia"
import { parseMcpServerInput } from "@lunes/app"
import { HttpError, json, type RouteDefinition } from "./router"
import type { ApprovalBroker, QuestionBroker, RunManager } from "./state"

export interface RouteDeps {
  runs: RunManager
  approvals: ApprovalBroker
  questions: QuestionBroker
  startedAt: number
  version: string
}

function redactedConfig(app: LunesApp): unknown {
  return {
    ...app.config,
    server: { ...app.config.server, password: app.config.server.password ? "***" : undefined },
    adia: { ...app.config.adia },
  }
}

function sessionOr404(app: LunesApp, sessionID: string) {
  const session = app.store.get(sessionID)
  if (!session) throw new HttpError(`Sesión no encontrada: ${sessionID}`, 404)
  return session
}

export function createRoutes(deps: RouteDeps): RouteDefinition[] {
  const { runs, approvals, questions, startedAt, version } = deps
  return [
    // ── Info ───────────────────────────────────────────────────────────────
    {
      method: "GET",
      path: "/api/health",
      summary: "Liveness del servidor L.U.N.E.S.",
      tags: ["info"],
      handler: () => json({ ok: true, name: "L.U.N.E.S.", version, uptimeMs: Date.now() - startedAt }),
    },
    {
      method: "GET",
      path: "/api/info",
      summary: "Información de la instancia, modelo y capacidades.",
      tags: ["info"],
      handler: ({ app }) =>
        json({
          name: "L.U.N.E.S.",
          version,
          platform: process.platform,
          arch: process.arch,
          directory: app.directory,
          provider: app.provider.id,
          model: app.model,
          models: app.models.length,
          sessions: app.store.list().length,
          skills: app.skills.list().length,
          memoryEntries: app.memory.list().length,
          agents: app.runtime.listAgents().map((agent) => agent.name),
          permissionMode: app.permissionMode(),
          effort: app.getEffort() ?? null,
          efforts: app.listEfforts(),
          maxSubagents: MAX_SWARM_SUBAGENTS,
          maxSwarmConcurrency: MAX_SWARM_CONCURRENCY,
          apiKeysConfigured: app.listApiKeyStatuses().filter((entry) => entry.configured).length,
          mcpServers: app.mcp?.states().length ?? 0,
          uptimeMs: Date.now() - startedAt,
        }),
    },
    {
      method: "GET",
      path: "/api/effort",
      summary: "Esfuerzo de razonamiento actual y niveles disponibles.",
      tags: ["models"],
      handler: ({ app }) => json({ effort: app.getEffort() ?? null, levels: app.listEfforts() }),
    },
    {
      method: "POST",
      path: "/api/effort",
      summary: "Cambia el esfuerzo de razonamiento (minimal | low | medium | high | max | default).",
      tags: ["models"],
      handler: async ({ app, body }) => {
        const input = await body<{ effort?: string | null }>()
        try {
          const effort = app.setEffort((input.effort ?? null) as import("@lunes/core").ReasoningEffort | null)
          return json({ ok: true, effort: effort ?? null })
        } catch (error) {
          throw new HttpError(error instanceof Error ? error.message : String(error), 400)
        }
      },
    },
    {
      method: "GET",
      path: "/api/workdir",
      summary: "Directorio de trabajo preferido para sesiones nuevas (persistido en config).",
      tags: ["info"],
      handler: ({ app }) => json({ directory: app.directory, configured: app.config.workdir ?? null }),
    },
    {
      method: "POST",
      path: "/api/workdir",
      summary: "Cambia el directorio de trabajo preferido (absoluto o relativo) y lo persiste.",
      tags: ["info"],
      handler: async ({ app, body }) => {
        const input = await body<{ directory?: string }>()
        if (typeof input.directory !== "string" || !input.directory.trim()) throw new HttpError("directory requerido", 400)
        try {
          return json({ ok: true, directory: app.setWorkdir(input.directory) })
        } catch (error) {
          throw new HttpError(error instanceof Error ? error.message : String(error), 400)
        }
      },
    },
    {
      method: "POST",
      path: "/api/commands/run",
      summary: "Ejecuta un comando slash interno (/effort, /plan, /undo, /status, /help…).",
      tags: ["commands"],
      handler: async ({ app, body }) => {
        const input = await body<{ sessionID?: string; text?: string }>()
        if (typeof input.text !== "string" || !input.text.trim()) throw new HttpError("text requerido")
        if (input.sessionID) sessionOr404(app, input.sessionID)
        return json(await app.executeCommand({ sessionID: input.sessionID, text: input.text }))
      },
    },
    {
      method: "POST",
      path: "/api/reload",
      summary: "Recarga configuración, skills, plugins, catálogo y MCP desde disco.",
      tags: ["info"],
      handler: async ({ app }) => {
        try {
          return json({ ok: true, ...(await app.reloadRuntime()) })
        } catch (error) {
          throw new HttpError(error instanceof Error ? error.message : String(error), 400)
        }
      },
    },
    { method: "GET", path: "/api/config", summary: "Configuración efectiva (sin secretos).", tags: ["info"], handler: ({ app }) => json(redactedConfig(app)) },
    {
      method: "GET",
      path: "/api/providers",
      summary: "Proveedores configurados con su catálogo de modelos.",
      tags: ["models"],
      handler: async ({ app }) => {
        await app.refreshCatalog()
        return json(
          Object.values(app.config.providers).map((provider) => ({
            id: provider.id,
            name: provider.name,
            kind: provider.kind,
            baseURL: provider.baseURL,
            apiKeyEnv: provider.apiKeyEnv,
            enabled: provider.enabled,
            models: app.catalogModels(provider.id).map((model) => model.id),
          })),
        )
      },
    },
    { method: "GET", path: "/api/models", summary: "Modelos disponibles.", tags: ["models"], handler: ({ app }) => json(app.models.map((model) => ({ ...model, active: model.id === app.model.id && model.providerID === app.provider.id }))) },
    { method: "GET", path: "/api/agents", summary: "Agentes y subagentes.", tags: ["agents"], handler: ({ app }) => json(app.runtime.listAgents()) },
    {
      method: "GET",
      path: "/api/models/all",
      summary: "Catálogo completo de proveedores y modelos configurados.",
      tags: ["models"],
      handler: async ({ app }) => {
        await app.refreshCatalog()
        return json(app.listAllModels())
      },
    },
    {
      method: "POST",
      path: "/api/model/set",
      summary: "Cambia proveedor y modelo en caliente.",
      tags: ["models"],
      handler: async ({ app, body }) => {
        const input = await body<{ providerID?: string; modelID?: string; sessionID?: string }>()
        if (!input.providerID || !input.modelID) throw new HttpError("providerID y modelID requeridos")
        try {
          return json({ ok: true, model: await app.setModel(input.providerID, input.modelID, input.sessionID) })
        } catch (error) {
          throw new HttpError(error instanceof Error ? error.message : String(error), 400)
        }
      },
    },
    {
      method: "GET",
      path: "/api/keys",
      summary: "Estado de claves API por proveedor (enmascarado; nunca devuelve la clave).",
      tags: ["models"],
      handler: ({ app }) => json(app.listApiKeyStatuses()),
    },
    {
      method: "PUT",
      path: "/api/keys/:provider",
      summary: "Guarda la clave API de un proveedor en ~/.lunes/secrets.json.",
      tags: ["models"],
      handler: async ({ app, params, body }) => {
        const input = await body<{ apiKey?: string }>()
        if (typeof input.apiKey !== "string" || !input.apiKey.trim()) throw new HttpError("apiKey requerido")
        try {
          app.setApiKey(params.provider!, input.apiKey)
          return json({ ok: true, status: app.listApiKeyStatuses().find((entry) => entry.providerID === params.provider) })
        } catch (error) {
          throw new HttpError(error instanceof Error ? error.message : String(error), 400)
        }
      },
    },
    {
      method: "DELETE",
      path: "/api/keys/:provider",
      summary: "Borra la clave API guardada de un proveedor.",
      tags: ["models"],
      handler: ({ app, params }) => json({ ok: true, removed: app.deleteApiKey(params.provider!) }),
    },
    { method: "GET", path: "/api/tools", summary: "Herramientas registradas.", tags: ["tools"], handler: ({ app }) => json(app.tools.list().map((tool) => ({ id: tool.id, description: tool.description }))) },
    { method: "GET", path: "/api/commands", summary: "Comandos slash y skills para el menú desplegable.", tags: ["commands"], handler: async ({ app }) => json(await app.listCommands()) },

    // ── Sessions ──────────────────────────────────────────────────────────
    {
      method: "GET",
      path: "/api/sessions",
      summary: "Lista sesiones.",
      tags: ["sessions"],
      handler: ({ app, url }) =>
        json(
          app.store.list({
            directory: url.searchParams.get("directory") ?? undefined,
            includeArchived: url.searchParams.get("archived") === "1",
            excludeSubagents: url.searchParams.get("excludeSubagents") === "1" || url.searchParams.get("subagents") === "0",
            limit: Number(url.searchParams.get("limit") ?? 100),
          }),
        ),
    },
    {
      method: "POST",
      path: "/api/sessions",
      summary: "Crea una sesión.",
      tags: ["sessions"],
      handler: async ({ app, body }) => {
        const input = await body<{ title?: string; agent?: string; directory?: string }>()
        return json(app.createSession(input), 201)
      },
    },
    { method: "GET", path: "/api/sessions/search", summary: "Busca sesiones por título o contenido de mensajes.", tags: ["sessions"], handler: ({ app, url }) => json(app.store.search(url.searchParams.get("q") ?? "", Number(url.searchParams.get("limit") ?? 50))) },
    {
      method: "GET",
      path: "/api/sessions/:id",
      summary: "Detalle de una sesión.",
      tags: ["sessions"],
      handler: ({ app, params }) => json(sessionOr404(app, params.id!)),
    },
    {
      method: "PATCH",
      path: "/api/sessions/:id",
      summary: "Actualiza título, agente o archivo.",
      tags: ["sessions"],
      handler: async ({ app, params, body }) => {
        sessionOr404(app, params.id!)
        const input = await body<{ title?: string; agent?: string; directory?: string; metadata?: Record<string, unknown> }>()
        if (input.agent !== undefined) {
          try {
            app.setSessionAgent(params.id!, input.agent)
          } catch (error) {
            throw new HttpError(error instanceof Error ? error.message : String(error), 400)
          }
        }
        if (input.directory !== undefined) {
          try {
            app.setSessionDirectory(params.id!, input.directory)
          } catch (error) {
            throw new HttpError(error instanceof Error ? error.message : String(error), 400)
          }
        }
        const rest: { title?: string; metadata?: Record<string, unknown> } = {}
        if (input.title !== undefined) rest.title = input.title
        if (input.metadata !== undefined) rest.metadata = input.metadata
        if (Object.keys(rest).length > 0) app.store.update(params.id!, rest)
        return json(app.store.get(params.id!))
      },
    },
    { method: "DELETE", path: "/api/sessions/:id", summary: "Borra una sesión.", tags: ["sessions"], handler: ({ app, params }) => { sessionOr404(app, params.id!); app.store.delete(params.id!); return json({ deleted: true }) } },
    { method: "GET", path: "/api/sessions/:id/messages", summary: "Mensajes de la sesión.", tags: ["sessions"], handler: ({ app, params }) => { sessionOr404(app, params.id!); return json(app.store.messages(params.id!)) } },
    { method: "GET", path: "/api/sessions/:id/todos", summary: "Lista de tareas (todos) de la sesión.", tags: ["sessions"], handler: ({ app, params }) => { sessionOr404(app, params.id!); return json(listTodos(app.db, params.id!)) } },
    {
      method: "PUT",
      path: "/api/sessions/:id/todos",
      summary: "Reemplaza la lista de tareas (todos) de la sesión.",
      tags: ["sessions"],
      handler: async ({ app, params, body }) => {
        sessionOr404(app, params.id!);
        const input = await body<{ todos?: Array<{ content: string; status?: "pending" | "in_progress" | "completed"; priority?: "low" | "medium" | "high" }> }>();
        return json(replaceTodos(app.db, params.id!, Array.isArray(input.todos) ? input.todos : []));
      },
    },
    { method: "GET", path: "/api/sessions/:id/snapshots", summary: "Snapshots de archivos de la sesión.", tags: ["sessions"], handler: ({ app, params }) => { sessionOr404(app, params.id!); return json(app.snapshots.list(params.id!)) } },
    {
      method: "POST",
      path: "/api/sessions/:id/revert",
      summary: "Revierte los cambios de archivos (de un mensaje o de toda la sesión).",
      tags: ["sessions"],
      handler: async ({ app, params, body }) => {
        const session = sessionOr404(app, params.id!)
        const input = await body<{ messageID?: string }>()
        const summary = app.snapshots.revert(session.id, session.directory, input.messageID)
        app.bus.emit("session.reverted", { sessionID: session.id, ...summary })
        return json(summary)
      },
    },
    { method: "GET", path: "/api/plugins", summary: "Plugins cargados desde .lunes/plugins y ~/.lunes/plugins.", tags: ["plugins"], handler: ({ app }) => json(app.plugins.list()) },
    { method: "POST", path: "/api/plugins/reload", summary: "Recarga los plugins desde disco.", tags: ["plugins"], handler: async ({ app }) => json(await app.reloadPlugins()) },
    { method: "GET", path: "/api/automations", summary: "Automatizaciones programadas.", tags: ["automations"], handler: ({ app }) => json(app.automations.list()) },
    {
      method: "POST",
      path: "/api/automations",
      summary: "Crea una automatización programada.",
      tags: ["automations"],
      handler: async ({ app, body }) => {
        try {
          return json(app.automations.create(await body()), 201)
        } catch (error) {
          throw new HttpError(error instanceof Error ? error.message : String(error), 400)
        }
      },
    },
    {
      method: "PATCH",
      path: "/api/automations/:id",
      summary: "Actualiza una automatización.",
      tags: ["automations"],
      handler: async ({ app, params, body }) => {
        const updated = app.automations.update(params.id!, await body())
        if (!updated) throw new HttpError("automatización no encontrada", 404)
        return json(updated)
      },
    },
    { method: "DELETE", path: "/api/automations/:id", summary: "Borra una automatización.", tags: ["automations"], handler: ({ app, params }) => json({ deleted: app.automations.delete(params.id!) }) },
    {
      method: "POST",
      path: "/api/automations/:id/run",
      summary: "Ejecuta una automatización ahora mismo.",
      tags: ["automations"],
      handler: ({ app, params }) => {
        const item = app.automations.get(params.id!)
        if (!item) throw new HttpError("automatización no encontrada", 404)
        void app.executeAutomation(item)
        return json({ started: true, id: item.id }, 202)
      },
    },
    {
      method: "POST",
      path: "/api/sessions/:id/prompt",
      summary: "Lanza un turno del agente en la sesión (si está ocupada, se encola en la inbox).",
      tags: ["chat"],
      handler: async ({ app, params, body }) => {
        sessionOr404(app, params.id!)
        const input = await body<{ prompt?: string; agent?: string; mode?: "queue" | "steer"; files?: Array<string | { path: string; mime?: string }> }>()
        if (!input.prompt?.trim()) throw new HttpError("prompt requerido")
        const mode = input.mode === "steer" ? "steer" : "queue"
        const files = (input.files ?? []).map((file) => (typeof file === "string" ? { path: file } : { path: file.path, mime: file.mime }))
        const runID = runs.start(params.id!, (signal) => app.runPrompt({ sessionID: params.id!, prompt: input.prompt!, agent: input.agent, mode, files, signal }))
        return json({ runID, sessionID: params.id, mode }, 202)
      },
    },
    { method: "GET", path: "/api/sessions/:id/inbox", summary: "Cola de prompts de la sesión (pendientes, en curso y recientes).", tags: ["chat"], handler: ({ app, params, url }) => { sessionOr404(app, params.id!); return json(app.listInbox(params.id!, { pendingOnly: url.searchParams.get("pending") === "1" })) } },
    { method: "DELETE", path: "/api/sessions/:id/inbox/:itemID", summary: "Cancela un prompt pendiente de la inbox.", tags: ["chat"], handler: ({ app, params }) => { sessionOr404(app, params.id!); return json({ cancelled: app.cancelInboxItem(params.id!, params.itemID!) }) } },
    { method: "POST", path: "/api/sessions/:id/abort", summary: "Cancela las ejecuciones de la sesión.", tags: ["chat"], handler: ({ params }) => json({ aborted: runs.abortSession(params.id!) }) },
    { method: "POST", path: "/api/sessions/:id/compact", summary: "Compacta el contexto de la sesión.", tags: ["sessions"], handler: async ({ app, params }) => { sessionOr404(app, params.id!); return json(await app.runtime.compact(params.id!)) } },
    {
      method: "POST",
      path: "/api/sessions/:id/undo",
      summary: "Deshace el último mensaje del usuario y lo que vino después (con snapshots de archivos).",
      tags: ["chat"],
      handler: async ({ app, params }) => {
        sessionOr404(app, params.id!)
        try {
          return json(await app.undoSession(params.id!))
        } catch (error) {
          throw new HttpError(error instanceof Error ? error.message : String(error), 400)
        }
      },
    },
    {
      method: "POST",
      path: "/api/sessions/:id/redo",
      summary: "Rehace lo deshecho con /undo.",
      tags: ["chat"],
      handler: async ({ app, params }) => {
        sessionOr404(app, params.id!)
        try {
          return json(await app.redoSession(params.id!))
        } catch (error) {
          throw new HttpError(error instanceof Error ? error.message : String(error), 400)
        }
      },
    },
    {
      method: "POST",
      path: "/api/sessions/:id/btw",
      summary: "Pregunta aparte (/btw): responde con el contexto sin guardar nada en la conversación.",
      tags: ["chat"],
      handler: async ({ app, params, body }) => {
        sessionOr404(app, params.id!)
        const input = await body<{ question?: string }>()
        if (!input.question?.trim()) throw new HttpError("question requerido")
        try {
          return json(await app.askAside(params.id!, input.question))
        } catch (error) {
          throw new HttpError(error instanceof Error ? error.message : String(error), 400)
        }
      },
    },
    {
      method: "POST",
      path: "/api/sessions/:id/init",
      summary: "Crea o actualiza AGENTS.md en el directorio de la sesión.",
      tags: ["sessions"],
      handler: async ({ app, params }) => {
        sessionOr404(app, params.id!)
        try {
          return json(await app.initProject(params.id!))
        } catch (error) {
          throw new HttpError(error instanceof Error ? error.message : String(error), 400)
        }
      },
    },
    {
      method: "POST",
      path: "/api/sessions/:id/share",
      summary: "Genera una copia local para compartir (JSON + Markdown en ~/.lunes/shares).",
      tags: ["sessions"],
      handler: ({ app, params }) => {
        sessionOr404(app, params.id!)
        try {
          return json(app.shareSession(params.id!))
        } catch (error) {
          throw new HttpError(error instanceof Error ? error.message : String(error), 400)
        }
      },
    },
    {
      method: "DELETE",
      path: "/api/sessions/:id/share",
      summary: "Deja de compartir la sesión y borra la copia local.",
      tags: ["sessions"],
      handler: ({ app, params }) => {
        sessionOr404(app, params.id!)
        try {
          return json(app.unshareSession(params.id!))
        } catch (error) {
          throw new HttpError(error instanceof Error ? error.message : String(error), 400)
        }
      },
    },
    {
      method: "POST",
      path: "/api/terminal",
      summary: "Ejecuta un comando de shell en el directorio del proyecto (60 s máx).",
      tags: ["tools"],
      handler: async ({ app, body }) => {
        const input = await body<{ command?: string; sessionID?: string }>()
        if (!input.command?.trim()) throw new HttpError("command requerido")
        if (input.sessionID) sessionOr404(app, input.sessionID)
        try {
          return json(await app.runTerminal(input.sessionID, input.command))
        } catch (error) {
          throw new HttpError(error instanceof Error ? error.message : String(error), 400)
        }
      },
    },
    { method: "GET", path: "/api/sessions/:id/export", summary: "Exporta la sesión completa.", tags: ["sessions"], handler: ({ app, params }) => { sessionOr404(app, params.id!); return json(app.store.exportSession(params.id!)) } },
    {
      method: "POST",
      path: "/api/sessions/:id/fork",
      summary: "Ramifica la sesión (opcionalmente hasta un mensaje).",
      tags: ["sessions"],
      handler: async ({ app, params, body }) => {
        sessionOr404(app, params.id!)
        const input = await body<{ messageID?: string }>()
        return json(app.store.fork(params.id!, input.messageID), 201)
      },
    },
    {
      method: "POST",
      path: "/api/sessions/import",
      summary: "Importa una sesión exportada.",
      tags: ["sessions"],
      handler: async ({ app, body }) => {
        const payload = await body<{ session: never; messages: never[] }>()
        if (!payload?.session) throw new HttpError("payload inválido")
        return json(app.store.importSession(payload), 201)
      },
    },

    // ── Permissions ───────────────────────────────────────────────────────
    {
      method: "GET",
      path: "/api/permissions/mode",
      summary: "Modo de permisos actual y modos disponibles.",
      tags: ["permissions"],
      handler: ({ app }) => json({ mode: app.permissionMode(), modes: app.listPermissionModes() }),
    },
    {
      method: "POST",
      path: "/api/permissions/mode",
      summary: "Cambia el modo de permisos (ask | intermediate | full).",
      tags: ["permissions"],
      handler: async ({ app, body }) => {
        const input = await body<{ mode?: string }>()
        try {
          const mode = app.setPermissionMode(input.mode as never)
          return json({ ok: true, mode })
        } catch (error) {
          throw new HttpError(error instanceof Error ? error.message : String(error), 400)
        }
      },
    },
    { method: "GET", path: "/api/permissions", summary: "Reglas y aprobaciones pendientes.", tags: ["permissions"], handler: ({ app }) => json({ rules: app.config.permissions, pending: approvals.list() }) },
    {
      method: "POST",
      path: "/api/permissions/:id",
      summary: "Aprueba o deniega una petición pendiente.",
      tags: ["permissions"],
      handler: async ({ params, body }) => {
        const input = await body<{ approved?: boolean }>()
        const decided = approvals.decide(params.id!, Boolean(input.approved))
        if (!decided) throw new HttpError("petición no encontrada o expirada", 404)
        return json({ decided: true, approved: Boolean(input.approved) })
      },
    },
    { method: "GET", path: "/api/questions", summary: "Preguntas pendientes del agente al usuario.", tags: ["permissions"], handler: () => json(questions.list()) },
    {
      method: "POST",
      path: "/api/questions/:id",
      summary: "Responde una pregunta pendiente del agente.",
      tags: ["permissions"],
      handler: async ({ params, body }) => {
        const input = await body<{ answer?: string }>()
        if (typeof input.answer !== "string") throw new HttpError("answer requerido")
        const answered = questions.answer(params.id!, input.answer)
        if (!answered) throw new HttpError("pregunta no encontrada o expirada", 404)
        return json({ answered: true })
      },
    },

    // ── Events (SSE) ──────────────────────────────────────────────────────
    {
      method: "GET",
      path: "/api/events",
      summary: "Stream SSE de todos los eventos (filtrable con ?type=).",
      tags: ["events"],
      handler: ({ req, url, app }) => {
        const filter = url.searchParams.get("type")
        const encoder = new TextEncoder()
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            // Flush headers immediately so clients can finish the fetch.
            controller.enqueue(encoder.encode(": connected\n\n"))
            const send = (event: { type: string; properties: unknown; timestamp: number }) => {
              if (filter && event.type !== filter) return
              try {
                controller.enqueue(encoder.encode(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`))
              } catch {
                // client gone
              }
            }
            const unsubscribe = app.bus.onAny(send)
            const heartbeat = setInterval(() => {
              try {
                controller.enqueue(encoder.encode(`: ping ${Date.now()}\n\n`))
              } catch {
                // client gone
              }
            }, 15_000)
            const close = () => {
              unsubscribe()
              clearInterval(heartbeat)
              try {
                controller.close()
              } catch {
                // already closed
              }
            }
            req.signal.addEventListener("abort", close, { once: true })
          },
        })
        return new Response(stream, {
          headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" },
        })
      },
    },

    // ── Skills ────────────────────────────────────────────────────────────
    { method: "GET", path: "/api/skills", summary: "Lista skills registradas.", tags: ["skills"], handler: ({ app }) => json(app.skills.list()) },
    {
      method: "GET",
      path: "/api/skills/:name",
      summary: "Detalle de una skill.",
      tags: ["skills"],
      handler: ({ app, params }) => {
        const skill = app.skills.byName(params.name!)
        if (!skill) throw new HttpError("skill no encontrada", 404)
        return json({ ...skill, versions: app.skills.versions(skill.id) })
      },
    },
    {
      method: "POST",
      path: "/api/skills/discover",
      summary: "Re-escanea SKILL.md en disco.",
      tags: ["skills"],
      handler: async ({ app }) => json(await discoverSkills({ directory: app.directory, store: app.skills, extraPaths: app.config.skills.paths })),
    },
    { method: "GET", path: "/api/skills/proposals", summary: "Propuestas de skills auto-generadas.", tags: ["skills"], handler: ({ app, url }) => json(app.curator.listProposals((url.searchParams.get("status") as never) ?? undefined)) },
    { method: "POST", path: "/api/skills/proposals/:id/approve", summary: "Aprueba una propuesta y registra la skill.", tags: ["skills"], handler: ({ app, params }) => json(app.curator.approve(params.id!)) },
    { method: "POST", path: "/api/skills/proposals/:id/reject", summary: "Rechaza una propuesta.", tags: ["skills"], handler: ({ app, params }) => { app.curator.reject(params.id!); return json({ rejected: true }) } },

    // ── Memory ────────────────────────────────────────────────────────────
    { method: "GET", path: "/api/memory", summary: "Lista entradas de memoria.", tags: ["memory"], handler: ({ app, url }) => json(app.memory.list({ kind: (url.searchParams.get("kind") as never) ?? undefined })) },
    {
      method: "POST",
      path: "/api/memory",
      summary: "Guarda una entrada de memoria.",
      tags: ["memory"],
      handler: async ({ app, body }) => {
        const input = await body<{ content?: string; section?: string; kind?: "soul" | "memory"; importance?: number }>()
        if (!input.content?.trim()) throw new HttpError("content requerido")
        return json(app.memory.save({ kind: input.kind ?? "memory", content: input.content, section: input.section, importance: input.importance }), 201)
      },
    },
    { method: "DELETE", path: "/api/memory/:id", summary: "Olvida una entrada por id.", tags: ["memory"], handler: ({ app, params }) => json({ removed: app.memory.forget({ id: params.id }) }) },
    { method: "POST", path: "/api/memory/consolidate", summary: "Limpieza de memoria: poda basura (tareas/preguntas) y fusiona casi-duplicados.", tags: ["memory"], handler: ({ app }) => { const removed = app.consolidateMemory(); return json({ removed: removed.length, ids: removed }) } },
    { method: "GET", path: "/api/memory/export", summary: "Exporta toda la memoria.", tags: ["memory"], handler: ({ app }) => json(app.memory.export()) },
    {
      method: "POST",
      path: "/api/memory/import",
      summary: "Importa memoria exportada.",
      tags: ["memory"],
      handler: async ({ app, body }) => json({ imported: app.memory.import(await body()) }),
    },

    // ── Kanban ────────────────────────────────────────────────────────────
    {
      method: "GET",
      path: "/api/kanban",
      summary: "Tablero completo, estadísticas y estado del dispatcher.",
      tags: ["kanban"],
      handler: ({ app }) => json({ columns: KANBAN_COLUMNS, cards: app.kanban.listCards(), stats: app.kanban.stats(), dispatcher: app.kanbanDispatcher()?.status() }),
    },
    { method: "POST", path: "/api/kanban/cards", summary: "Crea una tarjeta.", tags: ["kanban"], handler: async ({ app, body }) => json(app.kanban.createCard(await body()), 201) },
    { method: "PATCH", path: "/api/kanban/cards/:id", summary: "Edita una tarjeta.", tags: ["kanban"], handler: async ({ app, params, body }) => json(app.kanban.updateCard(params.id!, await body())) },
    { method: "DELETE", path: "/api/kanban/cards/:id", summary: "Borra una tarjeta.", tags: ["kanban"], handler: ({ app, params }) => { app.kanban.deleteCard(params.id!); return json({ deleted: true }) } },
    {
      method: "POST",
      path: "/api/kanban/cards/:id/move",
      summary: "Mueve una tarjeta de columna.",
      tags: ["kanban"],
      handler: async ({ app, params, body }) => {
        const input = await body<{ status?: string; reason?: string }>()
        if (!input.status) throw new HttpError("status requerido")
        return json(app.kanban.moveCard(params.id!, input.status as KanbanStatus, input.reason))
      },
    },
    { method: "GET", path: "/api/kanban/cards/:id/events", summary: "Historial de una tarjeta.", tags: ["kanban"], handler: ({ app, params }) => json(app.kanban.events(params.id!)) },
    { method: "POST", path: "/api/kanban/cards/:id/cancel", summary: "Cancela la ejecución en curso.", tags: ["kanban"], handler: ({ app, params }) => json({ cancelled: app.kanbanDispatcher()?.cancel(params.id!) ?? false }) },
    {
      method: "POST",
      path: "/api/kanban/dispatcher",
      summary: "Controla el dispatcher: start, stop, pause, resume o tick.",
      tags: ["kanban"],
      handler: async ({ app, body }) => {
        const input = await body<{ action?: string; intervalMs?: number }>()
        switch (input.action) {
          case "start":
            return json(app.startKanban(input.intervalMs).status())
          case "stop":
            app.stopKanban()
            return json({ stopped: true })
          case "pause":
            app.kanbanDispatcher()?.pause()
            return json(app.kanbanDispatcher()?.status() ?? { paused: true })
          case "resume":
            app.kanbanDispatcher()?.resume()
            return json(app.kanbanDispatcher()?.status() ?? { resumed: true })
          case "tick":
            return json({ claimed: (await app.kanbanDispatcher()?.tick()) ?? 0 })
          default:
            throw new HttpError("action inválida (start|stop|pause|resume|tick)")
        }
      },
    },
    { method: "GET", path: "/api/kanban/dispatcher", summary: "Estado del dispatcher.", tags: ["kanban"], handler: ({ app }) => json(app.kanbanDispatcher()?.status() ?? { running: false }) },

    // ── adia bridge ───────────────────────────────────────────────────────
    { method: "GET", path: "/api/adia/operations", summary: "Catálogo de operaciones adia integradas.", tags: ["adia"], handler: () => json(AIDA_OPERATIONS.map(({ id, family, description, kind, transport }) => ({ id, family, description, kind, transport }))) },
    { method: "GET", path: "/api/adia/status", summary: "Estado de conexión con adia.", tags: ["adia"], handler: async ({ app }) => json(await app.adia.status()) },
    {
      method: "POST",
      path: "/api/adia/invoke",
      summary: "Invoca una operación adia (REST o RPC).",
      tags: ["adia"],
      handler: async ({ app, body }) => {
        const input = await body<{ operation?: string; params?: Record<string, unknown> }>()
        if (!input.operation) throw new HttpError("operation requerida")
        return json(await app.adia.invoke(input.operation, input.params ?? {}))
      },
    },

    // ── VCS (git) ─────────────────────────────────────────────────────────
    { method: "GET", path: "/api/vcs", summary: "Estado de git del directorio de trabajo.", tags: ["vcs"], handler: ({ app, url }) => json(vcsStatus(url.searchParams.get("directory") ?? app.directory)) },
    { method: "GET", path: "/api/vcs/diff", summary: "Diff de git.", tags: ["vcs"], handler: ({ app, url }) => json({ diff: vcsDiff(url.searchParams.get("directory") ?? app.directory, { path: url.searchParams.get("path") ?? undefined, staged: url.searchParams.get("staged") === "1" }) }) },
    { method: "GET", path: "/api/vcs/log", summary: "Últimos commits.", tags: ["vcs"], handler: ({ app, url }) => json(vcsLog(url.searchParams.get("directory") ?? app.directory, Number(url.searchParams.get("limit") ?? 10))) },
    { method: "GET", path: "/api/vcs/branches", summary: "Ramas de git.", tags: ["vcs"], handler: ({ app, url }) => json(vcsBranches(url.searchParams.get("directory") ?? app.directory)) },
    {
      method: "POST",
      path: "/api/vcs/branch",
      summary: "Crea o cambia de rama git.",
      tags: ["vcs"],
      handler: async ({ app, body }) => {
        const input = await body<{ action?: "create" | "checkout"; name?: string; checkout?: boolean; directory?: string }>()
        const name = String(input.name ?? "")
        if (!isValidBranchName(name)) throw new HttpError(`Nombre de rama inválido: ${name}`)
        const directory = input.directory ?? app.directory
        const result = input.action === "create" ? vcsCreateBranch(directory, name, input.checkout !== false) : vcsCheckout(directory, name)
        if (!result.ok) throw new HttpError(result.output || "git falló", 400)
        return json({ ok: true, branch: name, output: result.output })
      },
    },
    { method: "GET", path: "/api/vcs/worktrees", summary: "Worktrees de git.", tags: ["vcs"], handler: ({ app, url }) => json(vcsWorktrees(url.searchParams.get("directory") ?? app.directory)) },
    {
      method: "POST",
      path: "/api/vcs/worktrees",
      summary: "Crea un worktree de git.",
      tags: ["vcs"],
      handler: async ({ app, body }) => {
        const input = await body<{ path?: string; branch?: string; createBranch?: boolean; directory?: string }>()
        const result = vcsWorktreeAdd(input.directory ?? app.directory, String(input.path ?? ""), { branch: input.branch, createBranch: input.createBranch === true })
        if (!result.ok) throw new HttpError(result.output || "git worktree add falló", 400)
        return json({ ok: true, output: result.output, worktrees: vcsWorktrees(input.directory ?? app.directory) })
      },
    },
    {
      method: "DELETE",
      path: "/api/vcs/worktrees",
      summary: "Elimina un worktree de git (?path=…&force=1).",
      tags: ["vcs"],
      handler: ({ app, url }) => {
        const target = url.searchParams.get("path") ?? ""
        const result = vcsWorktreeRemove(url.searchParams.get("directory") ?? app.directory, target, url.searchParams.get("force") === "1")
        if (!result.ok) throw new HttpError(result.output || "git worktree remove falló", 400)
        return json({ ok: true, output: result.output })
      },
    },

    // ── MCP ───────────────────────────────────────────────────────────────
    { method: "GET", path: "/api/mcp", summary: "Estado de servidores MCP.", tags: ["mcp"], handler: ({ app }) => json(app.mcp?.states() ?? []) },
    {
      method: "POST",
      path: "/api/mcp/servers",
      summary: "Añade o actualiza un servidor MCP (remoto por URL o local por comando).",
      tags: ["mcp"],
      handler: async ({ app, body }) => {
        const input = await body<{ name?: string; url?: string; command?: string[]; enabled?: boolean; input?: string }>()
        try {
          let name = input.name
          let config: import("@lunes/core").McpServerConfig | undefined
          if (input.input) {
            const parsed = parseMcpServerInput(input.input)
            name = parsed.name
            config = parsed.config
          } else if (name && input.url) {
            config = { type: "remote", url: input.url, enabled: input.enabled }
          } else if (name && Array.isArray(input.command) && input.command.length) {
            config = { type: "local", command: input.command, enabled: input.enabled }
          }
          if (!name || !config) throw new HttpError("Indica name + url o name + command, o input=\"nombre url|comando\"")
          const states = await app.setMcpServer(name, config)
          return json(states, 201)
        } catch (error) {
          throw new HttpError(error instanceof Error ? error.message : String(error), 400)
        }
      },
    },
    {
      method: "DELETE",
      path: "/api/mcp/servers/:name",
      summary: "Elimina un servidor MCP.",
      tags: ["mcp"],
      handler: async ({ app, params }) => json({ ok: true, removed: await app.removeMcpServer(params.name!) }),
    },
    {
      method: "POST",
      path: "/api/mcp/servers/:name/toggle",
      summary: "Activa o desactiva un servidor MCP.",
      tags: ["mcp"],
      handler: async ({ app, params }) => json({ ok: true, config: await app.toggleMcpServer(params.name!) }),
    },
    {
      method: "POST",
      path: "/api/mcp/reload",
      summary: "Recarga todos los servidores MCP desde la configuración.",
      tags: ["mcp"],
      handler: async ({ app }) => json({ ok: true, servers: await app.reloadMcp() }),
    },
    { method: "POST", path: "/api/mcp/:name/reconnect", summary: "Reconecta un servidor MCP.", tags: ["mcp"], handler: async ({ app, params }) => json((await app.mcp?.reconnect(params.name!)) ?? { error: "servidor desconocido" }) },
    {
      method: "POST",
      path: "/api/mcp/:name/login",
      summary: "Inicia el flujo OAuth de un servidor MCP remoto y devuelve la URL de autorización.",
      tags: ["mcp"],
      handler: async ({ app, params }) => {
        try {
          return json(await app.startMcpLogin(params.name!))
        } catch (error) {
          throw new HttpError(error instanceof Error ? error.message : String(error), 400)
        }
      },
    },
    { method: "POST", path: "/api/mcp/:name/logout", summary: "Borra los tokens OAuth de un servidor MCP.", tags: ["mcp"], handler: ({ app, params }) => json({ removed: app.logoutMcp(params.name!) }) },
  ]
}
