import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test"
setDefaultTimeout(30_000);
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DEFAULT_CONFIG, ScriptedProvider, deepMerge, events, openDatabase, type LunesConfig } from "@lunes/core"
import { LunesApp } from "@lunes/app"
import { ApprovalBroker, RunManager, createLunesServer, type LunesServer } from "../src"

let app: LunesApp
let instance: LunesServer
let base: string
let dir: string
const cleanups: Array<() => void> = []

async function api(method: string, path: string, body?: unknown, token?: string): Promise<{ status: number; data: any }> {
  const response = await fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { "X-Lunes-Token": token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await response.text()
  let data: any = text
  try {
    data = JSON.parse(text)
  } catch {
    // keep raw text
  }
  return { status: response.status, data }
}

async function waitFor(check: () => Promise<boolean> | boolean, timeoutMs = 5000, label = "condición"): Promise<void> {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (await check()) return
    await new Promise((resolve) => setTimeout(resolve, 30))
  }
  throw new Error(`timeout esperando ${label}`)
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "lunes-server-"))
  const previousHome = process.env.LUNES_HOME
  process.env.LUNES_HOME = join(dir, "home")
  cleanups.push(() => {
    if (previousHome === undefined) delete process.env.LUNES_HOME
    else process.env.LUNES_HOME = previousHome
  })
  const config: LunesConfig = deepMerge(DEFAULT_CONFIG, {
    provider: "mock",
    model: "mock-1",
    providers: { mock: { id: "mock", name: "Mock", kind: "mock", enabled: true } },
    permissions: { read: "allow", write: "ask", bash: "allow", kanban_create: "allow" },
    skills: { autoCreate: false, approval: "manual", paths: [], minOccurrences: 2, curatorIntervalHours: 6 },
    kanban: { enabled: false, intervalMs: 30, concurrency: 1, maxAttempts: 3, dispatcherAgent: "build" },
    agent: { maxSteps: 6, temperature: 0, compactionThreshold: 0.99, retries: 0 },
  })
  const approvals = new ApprovalBroker(events)
  app = await LunesApp.create({
    directory: dir,
    config,
    asker: approvals.ask,
    database: openDatabase({ path: ":memory:" }),
    startMcp: false,
    startKanban: false,
    provider: new ScriptedProvider("mock", [
      [
        { type: "tool_call", index: 0, id: "call_1", name: "write", arguments: JSON.stringify({ path: "api.txt", content: "escrito por la API" }) },
        { type: "finish", reason: "tool_calls" },
      ],
      [
        { type: "text", text: "Archivo creado desde la API." },
        { type: "finish", reason: "stop" },
      ],
    ]),
  })
  const runs = new RunManager(app.bus)
  instance = createLunesServer(app, { port: 0, hostname: "127.0.0.1", runs, approvals })
  base = instance.url
  cleanups.push(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
})

afterAll(async () => {
  instance?.stop()
  await app?.close()
  for (const cleanup of cleanups) cleanup()
})

describe("API HTTP", () => {
  test("health, info, modelos, herramientas y OpenAPI", async () => {
    expect((await api("GET", "/api/health")).data.ok).toBe(true)
    const info = await api("GET", "/api/info")
    expect(info.data.name).toBe("L.U.N.E.S.")
    expect(info.data.model.id).toBe("mock-1")
    const models = await api("GET", "/api/models")
    expect(models.data[0].id).toBe("mock-1")
    const tools = await api("GET", "/api/tools")
    expect(tools.data.map((tool: any) => tool.id)).toContain("write")
    expect(tools.data.map((tool: any) => tool.id)).toContain("adia_read")
    const spec = await api("GET", "/openapi.json")
    expect(Object.keys(spec.data.paths)).toContain("/api/kanban/cards/{id}/move")
    expect((await api("GET", "/api/nope")).status).toBe(404)
  })

  test("commands: lista skills y expande comandos markdown", async () => {
    await Bun.write(join(dir, ".lunes", "commands", "saludo.md"), "---\ndescription: Saluda a alguien\n---\nDi hola a $ARGUMENTS con tono $1.\n")
    app.skills.upsert({ name: "mi-skill", description: "Skill de prueba", content: "pasos", scope: "auto" })
    const commands = await api("GET", "/api/commands")
    const names = commands.data.map((entry: any) => entry.name)
    expect(names).toContain("saludo")
    expect(names).toContain("skill mi-skill")
    const entry = commands.data.find((item: any) => item.name === "saludo")
    expect(entry.kind).toBe("command")
    expect(entry.template).toContain("$ARGUMENTS")
    expect(await app.expandPrompt("/saludo César")).toBe("Di hola a César con tono César.")
    expect(await app.expandPrompt("/skill mi-skill ahora")).toBe("/skill mi-skill ahora")
    expect(await app.expandPrompt("texto normal")).toBe("texto normal")
  })

  test("ciclo de vida de una sesión", async () => {
    const created = await api("POST", "/api/sessions", { title: "Sesión API" })
    expect(created.status).toBe(201)
    const sessionID = created.data.id
    expect((await api("GET", "/api/sessions")).data.length).toBe(1)
    await api("PATCH", `/api/sessions/${sessionID}`, { title: "Renombrada" })
    expect((await api("GET", `/api/sessions/${sessionID}`)).data.title).toBe("Renombrada")
    const exported = await api("GET", `/api/sessions/${sessionID}/export`)
    expect(exported.data.version).toBe(1)
    expect((await api("POST", "/api/sessions/import", { session: exported.data.session, messages: [] })).status).toBe(201)
    expect((await api("GET", "/api/sessions/does-not-exist")).status).toBe(404)
  })

  test("prompt con aprobación de permiso y tool call real", async () => {
    const session = (await api("POST", "/api/sessions", { title: "Chat" })).data
    const prompt = await api("POST", `/api/sessions/${session.id}/prompt`, { prompt: "crea api.txt" })
    expect(prompt.status).toBe(202)
    expect(prompt.data.runID).toBeTruthy()

    await waitFor(async () => (await api("GET", "/api/permissions")).data.pending.length > 0, 5000, "permiso pendiente")
    const pending = (await api("GET", "/api/permissions")).data.pending[0]
    const decision = await api("POST", `/api/permissions/${pending.id}`, { approved: true })
    expect(decision.data.decided).toBe(true)

    await waitFor(async () => {
      const messages = (await api("GET", `/api/sessions/${session.id}/messages`)).data
      return messages.some((message: any) => message.parts.some((part: any) => part.type === "text" && part.text.includes("creado desde la API")))
    }, 5000, "respuesta final")
    expect(await Bun.file(join(dir, "api.txt")).text()).toBe("escrito por la API")
  })

  test("eventos SSE en vivo", async () => {
    const controller = new AbortController()
    const response = await fetch(`${base}/api/events`, { signal: controller.signal })
    expect(response.headers.get("content-type")).toContain("text/event-stream")
    const reader = response.body!.getReader()
    const decoder = new TextDecoder()
    let buffer = ""
    const reading = (async () => {
      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          buffer += decoder.decode(value)
        }
      } catch {
        // aborted
      }
    })()
    const session = (await api("POST", "/api/sessions", { title: "SSE" })).data
    await api("POST", `/api/sessions/${session.id}/prompt`, { prompt: "hola" })
    await waitFor(() => buffer.includes("run.started") || buffer.includes("message.start"), 5000, "evento SSE")
    controller.abort()
    await Promise.race([reading, new Promise((resolve) => setTimeout(resolve, 500))])
    expect(buffer).toContain("event: ")
  })

  test("memoria y kanban por API", async () => {
    const saved = await api("POST", "/api/memory", { content: "El usuario prueba la API de LUNES.", section: "proyectos" })
    expect(saved.status).toBe(201)
    expect((await api("GET", "/api/memory")).data.length).toBeGreaterThan(0)
    expect((await api("DELETE", `/api/memory/${saved.data.id}`)).data.removed).toBe(1)

    // Consolidación: la basura con forma de tarea de subagente se poda.
    const junk = await api("POST", "/api/memory", { content: "Tarea completa del usuario: haz algo efímero", section: "preferencias" })
    expect(junk.status).toBe(201)
    const consolidated = await api("POST", "/api/memory/consolidate")
    expect(consolidated.status).toBe(200)
    expect(consolidated.data.removed).toBeGreaterThanOrEqual(1)
    expect((await api("GET", "/api/memory")).data.some((entry: any) => entry.id === junk.data.id)).toBe(false)

    const card = (await api("POST", "/api/kanban/cards", { title: "Tarjeta API", status: "backlog", prompt: "di ok" })).data
    await api("POST", `/api/kanban/cards/${card.id}/move`, { status: "ready" })
    expect((await api("GET", "/api/kanban")).data.stats.ready).toBe(1)
    expect((await api("GET", `/api/kanban/cards/${card.id}/events`)).data.length).toBeGreaterThan(0)

    await api("POST", "/api/kanban/dispatcher", { action: "start", intervalMs: 30 })
    await waitFor(async () => (await api("GET", "/api/kanban")).data.cards.find((entry: any) => entry.id === card.id)?.status === "done", 6000, "tarjeta done")
    const finished = (await api("GET", "/api/kanban")).data.cards.find((entry: any) => entry.id === card.id)
    expect(finished.sessionID).toBeTruthy()
    await api("POST", "/api/kanban/dispatcher", { action: "stop" })
  })

  test("todos y búsqueda de sesiones por API", async () => {
    const session = (await api("POST", "/api/sessions", { title: "Búsqueda fresas" })).data
    const another = (await api("POST", "/api/sessions", { title: "Otra sesión" })).data
    await api("POST", `/api/sessions/${another.id}/prompt`, { prompt: "Háblame de cerezos en flor" })
    await waitFor(async () => {
      const messages = (await api("GET", `/api/sessions/${another.id}/messages`)).data
      return messages.length >= 2
    }, 5000, "turno completado")

    const put = await api("PUT", `/api/sessions/${session.id}/todos`, {
      todos: [
        { content: "Diseñar", status: "completed" },
        { content: "Probar", status: "in_progress", priority: "high" },
      ],
    })
    expect(put.status).toBe(200)
    expect(put.data).toHaveLength(2)
    expect((await api("GET", `/api/sessions/${session.id}/todos`)).data[1].content).toBe("Probar")

    const byTitle = await api("GET", "/api/sessions/search?q=fresas")
    expect(byTitle.data.map((entry: any) => entry.id)).toContain(session.id)
    const byBody = await api("GET", "/api/sessions/search?q=cerezos")
    expect(byBody.data.map((entry: any) => entry.id)).toContain(another.id)
    expect(byBody.data.find((entry: any) => entry.id === another.id).matches).toBeGreaterThan(0)
    expect((await api("GET", "/api/sessions/search?q=zzzz-no-existe")).data).toEqual([])
  })

  test("plugins y revert por API", async () => {
    // Plugin escrito en el proyecto temporal: se carga con reload y registra una herramienta.
    await Bun.write(
      join(dir, ".lunes", "plugins", "api-plugin.ts"),
      `export default (api) => {
        api.on("tool.after", (ctx) => {
          if (ctx.tool === "read") return { output: ctx.result.output + " [api-plugin]" }
        })
        api.registerTool({
          id: "api_tool",
          description: "Herramienta registrada por un plugin",
          parameters: { type: "object", properties: {} },
          execute: async () => ({ output: "hola desde plugin" }),
        })
      }
      `,
    )
    const reload = await api("POST", "/api/plugins/reload")
    expect(reload.status).toBe(200)
    expect(reload.data.map((plugin: any) => plugin.name)).toContain("api-plugin")
    expect(reload.data.find((plugin: any) => plugin.name === "api-plugin").tools).toEqual(["api_tool"])
    const tools = await api("GET", "/api/tools")
    expect(tools.data.map((tool: any) => tool.id)).toContain("api_tool")
    expect((await api("GET", "/api/plugins")).data.length).toBeGreaterThanOrEqual(1)

    // Snapshot + revert: restaura un archivo existente y borra uno nuevo.
    const session = (await api("POST", "/api/sessions", { title: "Snapshot API" })).data
    await Bun.write(join(dir, "snap-a.txt"), "antes")
    app.snapshots.capture(session.id, "msg_test", dir, ["snap-a.txt", "snap-b.txt"])
    await Bun.write(join(dir, "snap-a.txt"), "después")
    await Bun.write(join(dir, "snap-b.txt"), "nuevo")
    const listed = await api("GET", `/api/sessions/${session.id}/snapshots`)
    expect(listed.data).toHaveLength(2)
    const reverted = await api("POST", `/api/sessions/${session.id}/revert`, {})
    expect(reverted.status).toBe(200)
    expect(reverted.data.restored).toContain("snap-a.txt")
    expect(reverted.data.removed).toContain("snap-b.txt")
    expect(await Bun.file(join(dir, "snap-a.txt")).text()).toBe("antes")
    expect(await Bun.file(join(dir, "snap-b.txt")).exists()).toBe(false)
    expect((await api("GET", `/api/sessions/${session.id}/snapshots`)).data).toEqual([])
  })

  test("preguntas del agente: listar y responder por API", async () => {
    let received: string | undefined
    const pending = instance.questions.ask({ question: "¿Qué rama uso?", options: ["main", "dev"], sessionID: "s1", messageID: "m1" })
    const list = await api("GET", "/api/questions")
    const entry = list.data.find((item: any) => item.question === "¿Qué rama uso?")
    expect(entry).toBeTruthy()
    expect(entry.options).toEqual(["main", "dev"])
    const answered = await api("POST", `/api/questions/${entry.id}`, { answer: "dev" })
    expect(answered.status).toBe(200)
    expect(answered.data.answered).toBe(true)
    received = await pending
    expect(received).toBe("dev")
    expect((await api("POST", `/api/questions/${entry.id}`, { answer: "otra" })).status).toBe(404)
    expect((await api("POST", `/api/questions/${entry.id}`, {})).status).toBe(400)
    expect((await api("GET", "/api/questions")).data.find((item: any) => item.id === entry.id)).toBeUndefined()
  })

  test("automatizaciones e inbox por API", async () => {
    const session = (await api("POST", "/api/sessions", { title: "Inbox API" })).data
    expect((await api("GET", `/api/sessions/${session.id}/inbox`)).data).toEqual([])
    expect((await api("GET", `/api/sessions/${session.id}/inbox`)).status).toBe(200)

    const created = await api("POST", "/api/automations", { name: "Auto API", prompt: "Di ok", intervalMs: 60_000 })
    expect(created.status).toBe(201)
    expect((await api("GET", "/api/automations")).data.map((item: any) => item.id)).toContain(created.data.id)
    expect((await api("PATCH", `/api/automations/${created.data.id}`, { enabled: false })).data.enabled).toBe(false)
    expect((await api("POST", "/api/automations/inexistente/run")).status).toBe(404)
    const runNow = await api("POST", `/api/automations/${created.data.id}/run`)
    expect(runNow.status).toBe(202)
    await waitFor(() => app.automations.get(created.data.id)?.lastStatus === "ok", 5000, "automatización ejecutada")
    expect(app.automations.get(created.data.id)?.lastSessionID).toBeTruthy()
    expect((await api("DELETE", `/api/automations/${created.data.id}`)).data.deleted).toBe(true)
    expect((await api("PATCH", `/api/automations/${created.data.id}`, { enabled: true })).status).toBe(404)
  })

  test("modo de permisos y claves API por API", async () => {
    const initial = await api("GET", "/api/permissions/mode")
    expect(initial.data.mode).toBe("intermediate")
    expect(initial.data.modes.map((entry: any) => entry.id)).toEqual(["ask", "intermediate", "full"])

    const changed = await api("POST", "/api/permissions/mode", { mode: "full" })
    expect(changed.status).toBe(200)
    expect(changed.data.mode).toBe("full")
    expect(app.permissionMode()).toBe("full")
    expect((await api("GET", "/api/permissions/mode")).data.mode).toBe("full")
    expect((await api("POST", "/api/permissions/mode", { mode: "inventado" })).status).toBe(400)
    await api("POST", "/api/permissions/mode", { mode: "intermediate" })

    const keysBefore = await api("GET", "/api/keys")
    expect(keysBefore.data.find((entry: any) => entry.providerID === "mock")).toMatchObject({ configured: false, source: "none" })
    const saved = await api("PUT", "/api/keys/mock", { apiKey: "sk-secreto-de-prueba" })
    expect(saved.status).toBe(200)
    expect(saved.data.status).toMatchObject({ providerID: "mock", configured: true, source: "file" })
    expect(JSON.stringify(saved.data)).not.toContain("sk-secreto-de-prueba")
    const keysAfter = await api("GET", "/api/keys")
    expect(JSON.stringify(keysAfter.data)).not.toContain("sk-secreto-de-prueba")
    expect(keysAfter.data.find((entry: any) => entry.providerID === "mock")).toMatchObject({ configured: true, source: "file" })
    expect((await api("PUT", "/api/keys/mock", { apiKey: "   " })).status).toBe(400)
    const removed = await api("DELETE", "/api/keys/mock")
    expect(removed.data.removed).toBe(true)
    expect((await api("GET", "/api/keys")).data.find((entry: any) => entry.providerID === "mock")).toMatchObject({ configured: false })
  })

  test("herramientas meta (tool_search / skill_load) registradas por API", async () => {
    const tools = await api("GET", "/api/tools")
    const ids = tools.data.map((tool: any) => tool.id)
    expect(ids).toContain("tool_search")
    expect(ids).toContain("skill_load")
  })

  test("servidores MCP: añadir desactivado y eliminar por API", async () => {
    const added = await api("POST", "/api/mcp/servers", {
      name: "demo-api",
      command: ["node", "-v"],
      enabled: false,
    })
    expect(added.status).toBe(201)
    expect(added.data.find((entry: any) => entry.name === "demo-api")).toMatchObject({ status: "disabled" })
    expect((await api("GET", "/api/mcp")).data.map((entry: any) => entry.name)).toContain("demo-api")
    expect((await api("POST", "/api/mcp/servers", { name: "mal" })).status).toBe(400)
    const removed = await api("DELETE", "/api/mcp/servers/demo-api")
    expect(removed.data.removed).toBe(true)
    expect((await api("GET", "/api/mcp")).data.map((entry: any) => entry.name)).not.toContain("demo-api")
  })

  test("adia: operaciones y estado", async () => {
    const operations = await api("GET", "/api/adia/operations")
    expect(operations.data.length).toBeGreaterThan(40)
    const status = await api("GET", "/api/adia/status")
    expect(status.status).toBe(200)
    expect(status.data.gateway.connected).toBe(false)
  })

  test("effort y comandos slash por API", async () => {
    const initial = await api("GET", "/api/effort")
    expect(initial.data.effort).toBeNull()
    expect(initial.data.levels.map((level: any) => level.id)).toEqual(["minimal", "low", "medium", "high", "max"])
    const info = await api("GET", "/api/info")
    expect(info.data.effort).toBeNull()
    expect(info.data.maxSubagents).toBe(15)
    expect(info.data.maxSwarmConcurrency).toBe(5)
    const changed = await api("POST", "/api/effort", { effort: "high" })
    expect(changed.status).toBe(200)
    expect(changed.data.effort).toBe("high")
    expect((await api("GET", "/api/info")).data.effort).toBe("high")
    expect(app.getEffort()).toBe("high")
    expect((await api("POST", "/api/effort", { effort: "ultra" })).status).toBe(400)
    expect((await api("POST", "/api/effort", { effort: null })).data.effort).toBeNull()

    const commands = await api("GET", "/api/commands")
    expect(commands.data.map((command: any) => command.name)).toContain("effort")
    expect(commands.data.map((command: any) => command.name)).toContain("swarm")

    const session = (await api("POST", "/api/sessions", { title: "Comandos API" })).data
    const plan = await api("POST", "/api/commands/run", { sessionID: session.id, text: "/plan" })
    expect(plan.status).toBe(200)
    expect(plan.data.ok).toBe(true)
    expect((await api("GET", `/api/sessions/${session.id}`)).data.agent).toBe("plan")
    const build = await api("POST", "/api/commands/run", { sessionID: session.id, text: "/build" })
    expect(build.data.ok).toBe(true)
    expect((await api("GET", `/api/sessions/${session.id}`)).data.agent).toBe("build")
    const effort = await api("POST", "/api/commands/run", { text: "/effort medium" })
    expect(effort.data.ok).toBe(true)
    expect(app.getEffort()).toBe("medium")
    const help = await api("POST", "/api/commands/run", { text: "/help" })
    expect(help.data.lines.join("\n")).toContain("/effort")
    expect((await api("POST", "/api/commands/run", { text: "/models" })).data.action).toBe("open-models")
    expect((await api("POST", "/api/commands/run", { text: "hola" })).data.handled).toBe(false)
    expect((await api("POST", "/api/commands/run", { text: "/noexiste" })).data.handled).toBe(false)
    expect((await api("POST", "/api/commands/run", { text: "" })).status).toBe(400)
    expect((await api("POST", "/api/commands/run", { sessionID: "ses_nope", text: "/status" })).status).toBe(404)
    await api("POST", "/api/effort", { effort: null })
  })

  test("workdir por API: cambia, persiste y las sesiones nuevas lo heredan", async () => {
    const sub = join(dir, "workspace-x")
    mkdirSync(sub, { recursive: true })
    const before = await api("GET", "/api/workdir")
    expect(before.status).toBe(200)
    expect(before.data.directory).toBe(dir)
    const changed = await api("POST", "/api/workdir", { directory: sub })
    expect(changed.status).toBe(200)
    expect(changed.data.directory).toBe(sub)
    expect(app.directory).toBe(sub)
    expect((await api("GET", "/api/workdir")).data.directory).toBe(sub)
    expect((await api("POST", "/api/workdir", { directory: join(dir, "no-existe-xyz") })).status).toBe(400)
    expect((await api("POST", "/api/workdir", {})).status).toBe(400)
    const session = (await api("POST", "/api/sessions", { title: "WD" })).data
    expect(session.directory).toBe(sub)
    await api("POST", "/api/workdir", { directory: dir })
  })

  test("undo, redo, btw, share, init y terminal por API", async () => {
    const session = (await api("POST", "/api/sessions", { title: "Undo API" })).data
    await api("POST", `/api/sessions/${session.id}/prompt`, { prompt: "hola api" })
    await waitFor(async () => (await api("GET", `/api/sessions/${session.id}/messages`)).data.length >= 2, 5000, "turno")
    const undo = await api("POST", `/api/sessions/${session.id}/undo`)
    expect(undo.status).toBe(200)
    expect(undo.data.ok).toBe(true)
    expect((await api("GET", `/api/sessions/${session.id}/messages`)).data.length).toBe(0)
    const redo = await api("POST", `/api/sessions/${session.id}/redo`)
    expect(redo.data.ok).toBe(true)
    expect((await api("GET", `/api/sessions/${session.id}/messages`)).data.length).toBe(2)
    const btw = await api("POST", `/api/sessions/${session.id}/btw`, { question: "¿qué hay arriba?" })
    expect(btw.status).toBe(200)
    expect(typeof btw.data.answer).toBe("string")
    expect((await api("GET", `/api/sessions/${session.id}/messages`)).data.length).toBe(2)
    expect((await api("POST", `/api/sessions/${session.id}/btw`, {})).status).toBe(400)
    const init = await api("POST", `/api/sessions/${session.id}/init`)
    expect(init.status).toBe(200)
    expect(init.data.created).toBe(true)
    const share = await api("POST", `/api/sessions/${session.id}/share`)
    expect(share.status).toBe(200)
    const unshare = await api("DELETE", `/api/sessions/${session.id}/share`)
    expect(unshare.data.removed).toBe(true)
    const terminal = await api("POST", "/api/terminal", { sessionID: session.id, command: "echo api-terminal" })
    expect(terminal.data.output).toContain("api-terminal")
    expect(terminal.data.exitCode).toBe(0)
    expect((await api("POST", "/api/terminal", {})).status).toBe(400)
  })

  test("dos sesiones responden a la vez por API", async () => {
    const a = (await api("POST", "/api/sessions", { title: "Par A" })).data
    const b = (await api("POST", "/api/sessions", { title: "Par B" })).data
    const [pa, pb] = await Promise.all([
      api("POST", `/api/sessions/${a.id}/prompt`, { prompt: "hola A" }),
      api("POST", `/api/sessions/${b.id}/prompt`, { prompt: "hola B" }),
    ])
    expect(pa.status).toBe(202)
    expect(pb.status).toBe(202)
    await waitFor(async () => {
      const ma = (await api("GET", `/api/sessions/${a.id}/messages`)).data
      const mb = (await api("GET", `/api/sessions/${b.id}/messages`)).data
      return ma.length >= 2 && mb.length >= 2
    }, 5000, "ambas respuestas")
    expect(
      (await api("GET", `/api/sessions/${a.id}/messages`)).data.some((message: any) =>
        message.parts.some((part: any) => part.type === "text" && String(part.text).length > 0),
      ),
    ).toBe(true)
    expect(
      (await api("GET", `/api/sessions/${b.id}/messages`)).data.some((message: any) =>
        message.parts.some((part: any) => part.type === "text" && String(part.text).length > 0),
      ),
    ).toBe(true)
  })

  test("reload y patch de agente por API", async () => {
    const session = (await api("POST", "/api/sessions", { title: "Agente API" })).data
    const patched = await api("PATCH", `/api/sessions/${session.id}`, { agent: "plan" })
    expect(patched.status).toBe(200)
    expect(patched.data.agent).toBe("plan")
    expect((await api("PATCH", `/api/sessions/${session.id}`, { agent: "nope" })).status).toBe(400)
    await Bun.write(
      join(dir, "home", "config.json"),
      JSON.stringify({
        provider: "mock",
        model: "mock-1",
        effort: "low",
        providers: {
          mock: { id: "mock", name: "Mock", kind: "mock", enabled: true, models: { "mock-1": { name: "Mock 1", contextWindow: 100000 } } },
          subq: { ...DEFAULT_CONFIG.providers.subq, enabled: false },
          google: { ...DEFAULT_CONFIG.providers.google, enabled: false },
          nvidia: { ...DEFAULT_CONFIG.providers.nvidia, enabled: false },
        },
        skills: { autoCreate: false, approval: "manual", paths: [], minOccurrences: 2, curatorIntervalHours: 6 },
        kanban: { enabled: false, intervalMs: 50, concurrency: 1, maxAttempts: 2, dispatcherAgent: "build" },
        agent: { maxSteps: 4, temperature: 0, compactionThreshold: 0.99, retries: 0, swarmConcurrency: 5 },
        mcp: { servers: {} },
      }),
    )
    const reload = await api("POST", "/api/reload")
    expect(reload.status).toBe(200)
    expect(reload.data.ok).toBe(true)
    expect(reload.data.effort).toBe("low")
    expect(app.getEffort()).toBe("low")
    expect(app.provider.id).toBe("mock")
    expect(app.model.id).toBe("mock-1")
  })

  test("auth por token cuando hay password", async () => {
    const secured = createLunesServer(app, { port: 0, hostname: "127.0.0.1", password: "secreto-local" })
    try {
      const root = `http://127.0.0.1:${secured.server.port}`
      expect((await fetch(`${root}/api/info`)).status).toBe(401)
      expect((await fetch(`${root}/api/health`)).status).toBe(200)
      const ok = await fetch(`${root}/api/info`, { headers: { "X-Lunes-Token": "secreto-local" } })
      expect(ok.status).toBe(200)
    } finally {
      secured.stop()
    }
  })
})
