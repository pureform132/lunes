import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
setDefaultTimeout(30_000)
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  BUILTIN_COMMANDS,
  DEFAULT_CONFIG,
  deepMerge,
  openDatabase,
  type ChatRequest,
  type LunesConfig,
  type ModelInfo,
  type Provider,
} from "@lunes/core"
import { LunesApp } from "../src"

const cleanups: Array<() => void> = []
afterAll(() => {
  for (const cleanup of cleanups.reverse()) cleanup()
})

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function setup(options: { provider?: Provider; model?: ModelInfo } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "lunes-app-cmd-"))
  const previousHome = process.env.LUNES_HOME
  process.env.LUNES_HOME = join(dir, "home")
  cleanups.push(() => {
    if (previousHome === undefined) delete process.env.LUNES_HOME
    else process.env.LUNES_HOME = previousHome
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  })
  const base = deepMerge(DEFAULT_CONFIG, {
    provider: "mock",
    model: "mock-1",
    providers: {
      mock: {
        id: "mock",
        name: "Mock",
        kind: "mock",
        enabled: true,
        models: {
          "mock-1": { name: "Mock 1", contextWindow: 100_000 },
          "mock-2": { name: "Mock 2", contextWindow: 100_000 },
        },
      },
      alt: {
        id: "alt",
        name: "Alt",
        kind: "mock",
        enabled: true,
        models: { "alt-1": { name: "Alt 1", contextWindow: 50_000 } },
      },
    },
    permissions: { read: "allow", write: "allow", bash: "allow" },
    mcp: { servers: {} },
    skills: { autoCreate: false, approval: "manual", paths: [], minOccurrences: 2, curatorIntervalHours: 6 },
    kanban: { enabled: false, intervalMs: 50, concurrency: 1, maxAttempts: 2, dispatcherAgent: "build" },
    agent: { maxSteps: 4, temperature: 0, compactionThreshold: 0.99, retries: 0, swarmConcurrency: 5 },
  }) as LunesConfig
  const db = openDatabase({ path: join(dir, "app.db") })
  cleanups.push(() => db.close())
  const appPromise = LunesApp.create({
    directory: dir,
    config: base,
    database: db,
    startMcp: false,
    startKanban: false,
    provider: options.provider,
    model: options.model,
  })
  return { dir, appPromise }
}

const mockModel: ModelInfo = {
  id: "mock-1",
  providerID: "mock",
  name: "Mock 1",
  contextWindow: 100_000,
  outputLimit: 4096,
  supportsTools: true,
  supportsReasoning: true,
  inputPrice: 0,
  outputPrice: 0,
}

describe("LunesApp · comandos slash", () => {
  test("listCommands incluye los comandos internos, alias y skills", async () => {
    const { appPromise } = setup()
    const app = await appPromise
    cleanups.push(() => app.close())
    const commands = await app.listCommands()
    const names = commands.map((command) => command.name)
    expect(commands.filter((command) => command.builtin).length).toBe(BUILTIN_COMMANDS.length)
    for (const expected of ["help", "new", "sessions", "models", "agents", "effort", "plan", "build", "undo", "redo", "compact", "export", "copy", "find", "timeline", "btw", "editor", "mcps", "themes", "settings", "status", "reload", "restart", "debug", "plugins", "diff", "cd", "worktrees", "terminal", "share", "unshare", "init", "pair", "update", "highlights", "exit", "swarm", "permissions", "context", "details", "abort"]) {
      expect(names).toContain(expected)
    }
    const effort = commands.find((command) => command.name === "effort")
    expect(effort?.aliases).toEqual(["variants", "thinking"])
    expect(effort?.usage).toContain("minimal|low|medium|high|max|default")
  })

  test("effort: cambia, persiste y se resetea; valores inválidos fallan sin romper", async () => {
    const { appPromise } = setup()
    const app = await appPromise
    cleanups.push(() => app.close())
    expect(app.getEffort()).toBeUndefined()
    const set = await app.executeCommand({ text: "/effort high" })
    expect(set.handled).toBe(true)
    expect(set.ok).toBe(true)
    expect(set.message).toContain("Alto")
    expect(app.getEffort()).toBe("high")
    expect(app.runtime.getEffort()).toBe("high")
    expect(JSON.parse(readFileSync(join(process.env.LUNES_HOME!, "config.json"), "utf8")).effort).toBe("high")

    const open = await app.executeCommand({ text: "/effort" })
    expect(open.action).toBe("open-effort")
    expect(open.message).toContain("Alto")

    const alias = await app.executeCommand({ text: "/variants low" })
    expect(alias.ok).toBe(true)
    expect(app.getEffort()).toBe("low")

    const bad = await app.executeCommand({ text: "/effort ultra" })
    expect(bad.ok).toBe(false)
    expect(bad.message).toContain("inválido")
    expect(app.getEffort()).toBe("low")

    const reset = await app.executeCommand({ text: "/effort default" })
    expect(reset.ok).toBe(true)
    expect(app.getEffort()).toBeUndefined()
    expect(JSON.parse(readFileSync(join(process.env.LUNES_HOME!, "config.json"), "utf8")).effort).toBeUndefined()
  })

  test("modo build/plan y agentes por sesión", async () => {
    const { appPromise } = setup()
    const app = await appPromise
    cleanups.push(() => app.close())
    const session = app.createSession({ title: "Modos" })
    expect(session.agent).toBe("build")
    const plan = await app.executeCommand({ sessionID: session.id, text: "/plan" })
    expect(plan.ok).toBe(true)
    expect(app.store.get(session.id)!.agent).toBe("plan")
    const build = await app.executeCommand({ sessionID: session.id, text: "/build" })
    expect(build.ok).toBe(true)
    expect(app.store.get(session.id)!.agent).toBe("build")
    const agent = await app.executeCommand({ sessionID: session.id, text: "/agent explore" })
    expect(agent.ok).toBe(true)
    expect(app.store.get(session.id)!.agent).toBe("explore")
    const bad = await app.executeCommand({ sessionID: session.id, text: "/agent noexiste" })
    expect(bad.ok).toBe(false)
    expect(bad.message).toContain("Agente desconocido")
    const agents = await app.executeCommand({ text: "/agents" })
    expect(agents.ok).toBe(true)
    expect(agents.lines!.join("\n")).toContain("explore")
    // /plan sin sesión falla con mensaje claro
    const noSession = await app.executeCommand({ text: "/plan" })
    expect(noSession.ok).toBe(false)
    expect(noSession.message).toContain("necesita una conversación")
  })

  test("modelo: /model con argumento, /models abre selector y /model #effort", async () => {
    const { appPromise } = setup()
    const app = await appPromise
    cleanups.push(() => app.close())
    const session = app.createSession({ title: "Modelos" })
    const open = await app.executeCommand({ text: "/models" })
    expect(open.action).toBe("open-models")
    const set = await app.executeCommand({ sessionID: session.id, text: "/model mock/mock-2#high" })
    expect(set.ok).toBe(true)
    expect(app.provider.id).toBe("mock")
    expect(app.model.id).toBe("mock-2")
    expect(app.getEffort()).toBe("high")
    expect(app.store.get(session.id)!.modelID).toBe("mock-2")
    const byName = await app.executeCommand({ text: "/model Alt 1" })
    expect(byName.ok).toBe(true)
    expect(app.provider.id).toBe("alt")
    expect(app.model.id).toBe("alt-1")
    const missing = await app.executeCommand({ text: "/model no/existe" })
    expect(missing.ok).toBe(false)
    expect(missing.message).toContain("Modelo no encontrado")
  })

  test("permisos, renombrar, cd, status, context, help y desconocidos", async () => {
    const { appPromise, dir } = setup()
    const app = await appPromise
    cleanups.push(() => app.close())
    const session = app.createSession({ title: "Original" })
    const perm = await app.executeCommand({ text: "/permissions ask" })
    expect(perm.ok).toBe(true)
    expect(app.permissionMode()).toBe("ask")
    const permBad = await app.executeCommand({ text: "/permissions raro" })
    expect(permBad.ok).toBe(false)
    const permOpen = await app.executeCommand({ text: "/permissions" })
    expect(permOpen.action).toBe("open-view")
    expect(permOpen.view).toBe("permissions")

    const rename = await app.executeCommand({ sessionID: session.id, text: "/rename Nueva charla" })
    expect(rename.ok).toBe(true)
    expect(app.store.get(session.id)!.title).toBe("Nueva charla")

    const sub = join(dir, "sub")
    await Bun.write(join(sub, ".keep"), "")
    const cd = await app.executeCommand({ sessionID: session.id, text: `/cd ${sub}` })
    expect(cd.ok).toBe(true)
    expect(app.store.get(session.id)!.directory).toBe(sub)
    const cdBad = await app.executeCommand({ sessionID: session.id, text: "/cd C:/ruta/que/no/existe/xyz" })
    expect(cdBad.ok).toBe(false)

    const status = await app.executeCommand({ sessionID: session.id, text: "/status" })
    expect(status.ok).toBe(true)
    expect(status.action).toBe("detail")
    expect(status.lines!.join("\n")).toContain("Esfuerzo (effort): por defecto")
    expect(status.lines!.join("\n")).toContain("Modo: build")

    const help = await app.executeCommand({ text: "/help" })
    expect(help.action).toBe("detail")
    expect(help.lines!.join("\n")).toContain("/swarm")
    const helpOne = await app.executeCommand({ text: "/help swarm" })
    expect(helpOne.lines!.join("\n")).toContain("15 subagentes")

    const unknown = await app.executeCommand({ text: "/inventado hola" })
    expect(unknown.handled).toBe(false)
    const swarm = await app.executeCommand({ text: "/swarm haz algo" })
    expect(swarm.handled).toBe(false)
    const plain = await app.executeCommand({ text: "hola" })
    expect(plain.handled).toBe(false)
  })

  test("undo/redo a través de la app", async () => {
    const { appPromise } = setup()
    const app = await appPromise
    cleanups.push(() => app.close())
    const session = app.createSession({ title: "Undo app" })
    const result = await app.runPrompt({ sessionID: session.id, prompt: "hola" })
    expect(result.text).toBe("ok")
    expect(app.store.messages(session.id)).toHaveLength(2)
    const undo = await app.executeCommand({ sessionID: session.id, text: "/undo" })
    expect(undo.ok).toBe(true)
    expect(app.store.messages(session.id)).toHaveLength(0)
    const redo = await app.executeCommand({ sessionID: session.id, text: "/redo" })
    expect(redo.ok).toBe(true)
    expect(app.store.messages(session.id)).toHaveLength(2)
    const nothing = await app.executeCommand({ sessionID: session.id, text: "/undo" })
    expect(nothing.ok).toBe(true)
    const nothing2 = await app.executeCommand({ sessionID: session.id, text: "/undo" })
    expect(nothing2.ok).toBe(false)
    expect(nothing2.message).toContain("nada que deshacer")
  })

  test("compactación, exportar, buscar, timeline, copiar y uso", async () => {
    const { appPromise } = setup()
    const app = await appPromise
    cleanups.push(() => app.close())
    const session = app.createSession({ title: "Utilidades" })
    await app.runPrompt({ sessionID: session.id, prompt: "primer mensaje sobre sakura" })
    const find = await app.executeCommand({ sessionID: session.id, text: "/find sakura" })
    expect(find.ok).toBe(true)
    expect(find.lines!.join("\n")).toContain("primer mensaje sobre sakura")
    const findNone = await app.executeCommand({ sessionID: session.id, text: "/find inexistente-xyz" })
    expect(findNone.lines!.join("\n")).toContain("Sin coincidencias")
    const timeline = await app.executeCommand({ sessionID: session.id, text: "/timeline" })
    expect(timeline.lines!.join("\n")).toContain("primer mensaje sobre sakura")

    const copy = await app.executeCommand({ sessionID: session.id, text: "/copy" })
    expect(copy.action).toBe("copy")
    expect(copy.data!.text).toBe("ok")

    const exported = await app.executeCommand({ sessionID: session.id, text: "/export" })
    expect(exported.ok).toBe(true)
    const exportPath = String(exported.data!.path)
    expect(existsSync(exportPath)).toBe(true)
    expect(JSON.parse(readFileSync(exportPath, "utf8")).messages.length).toBe(2)

    const usage = await app.executeCommand({ sessionID: session.id, text: "/usage" })
    expect(usage.ok).toBe(true)
    expect(usage.lines!.join("\n")).toContain("Tokens acumulados")
    const stats = await app.executeCommand({ text: "/stats" })
    expect(stats.ok).toBe(true)
    expect(stats.lines!.join("\n")).toContain("Conversaciones: 1")
    const context = await app.executeCommand({ sessionID: session.id, text: "/context" })
    expect(context.ok).toBe(true)
    expect(context.lines!.join("\n")).toContain("Ventana de contexto")

    const compact = await app.executeCommand({ sessionID: session.id, text: "/compact" })
    expect(compact.ok).toBe(true)
    expect(compact.message).toContain("compactado")
  })

  test("btw responde con el proveedor sin guardar nada en la conversación", async () => {
    const requests: ChatRequest[] = []
    const provider: Provider = {
      id: "mock",
      name: "Mock",
      kind: "mock",
      models: async () => [mockModel],
      async *stream(request: ChatRequest) {
        requests.push(request)
        yield { type: "text", text: "Respuesta aparte" }
        yield { type: "usage", usage: { input: 12, output: 4 } }
        yield { type: "finish", reason: "stop" }
      },
    }
    const { appPromise } = setup({ provider, model: mockModel })
    const app = await appPromise
    cleanups.push(() => app.close())
    const session = app.createSession({ title: "Btw" })
    const before = app.store.messages(session.id).length
    const btw = await app.executeCommand({ sessionID: session.id, text: "/btw ¿qué es esto?" })
    expect(btw.ok).toBe(true)
    expect(btw.lines).toEqual(["Respuesta aparte"])
    expect(app.store.messages(session.id).length).toBe(before)
    expect(requests).toHaveLength(1)
    expect(String(requests[0]!.messages.at(-1)?.content)).toContain("¿qué es esto?")
    const noArg = await app.executeCommand({ sessionID: session.id, text: "/btw" })
    expect(noArg.ok).toBe(false)
  })

  test("init crea/actualiza AGENTS.md, share/unshare y terminal", async () => {
    const { appPromise, dir } = setup()
    const app = await appPromise
    cleanups.push(() => app.close())
    const session = app.createSession({ title: "Init" })
    const init = await app.executeCommand({ sessionID: session.id, text: "/init" })
    expect(init.ok).toBe(true)
    const agentsPath = join(dir, "AGENTS.md")
    expect(existsSync(agentsPath)).toBe(true)
    const content = readFileSync(agentsPath, "utf8")
    expect(content).toContain("# AGENTS.md")
    expect(content).toContain("<!-- lunes:init -->")
    // segunda vez: no duplica
    const again = await app.executeCommand({ sessionID: session.id, text: "/init" })
    expect(again.ok).toBe(true)
    expect(again.message).toContain("ya estaba listo")
    expect(readFileSync(agentsPath, "utf8")).toBe(content)

    const share = await app.executeCommand({ sessionID: session.id, text: "/share" })
    expect(share.ok).toBe(true)
    expect(existsSync(String(share.data?.path))).toBe(true)
    expect(existsSync(String(share.data?.markdownPath))).toBe(true)
    expect(app.store.get(session.id)!.metadata.shared).toBeTruthy()
    const unshare = await app.executeCommand({ sessionID: session.id, text: "/unshare" })
    expect(unshare.ok).toBe(true)
    expect(app.store.get(session.id)!.metadata.shared).toBeUndefined()
    expect(existsSync(String(share.data?.path))).toBe(false)

    const terminal = await app.executeCommand({ sessionID: session.id, text: "/terminal echo hola-lunes" })
    expect(terminal.ok).toBe(true)
    expect(terminal.lines!.join("\n")).toContain("hola-lunes")
    expect(terminal.message).toContain("código 0")
    const noCmd = await app.executeCommand({ sessionID: session.id, text: "/terminal" })
    expect(noCmd.ok).toBe(false)
  })

  test("reload recarga la configuración desde disco", async () => {
    const { appPromise } = setup()
    const app = await appPromise
    cleanups.push(() => app.close())
    await Bun.write(
      join(process.env.LUNES_HOME!, "config.json"),
      JSON.stringify(
        {
          effort: "max",
          permissionMode: "ask",
          provider: "mock",
          model: "mock-2",
          providers: {
            mock: {
              id: "mock",
              name: "Mock",
              kind: "mock",
              enabled: true,
              models: {
                "mock-1": { name: "Mock 1", contextWindow: 100000 },
                "mock-2": { name: "Mock 2", contextWindow: 100000 },
              },
            },
          },
        },
        null,
        2,
      ),
    )
    const reload = await app.executeCommand({ text: "/reload" })
    expect(reload.ok).toBe(true)
    expect(reload.message).toContain("effort Máximo")
    expect(app.getEffort()).toBe("max")
    expect(app.permissionMode()).toBe("ask")
    expect(app.model.id).toBe("mock-2")
    expect(app.runtime.getEffort()).toBe("max")
  })

  test("swarm desde runPrompt crea subagentes y responde en la sesión principal", async () => {
    const provider: Provider = {
      id: "mock",
      name: "Mock",
      kind: "mock",
      models: async () => [mockModel],
      async *stream(request: ChatRequest) {
        const system = String(request.messages[0]?.content ?? "")
        if (system.includes("Planificas enjambres")) {
          yield {
            type: "text",
            text: JSON.stringify({
              subtasks: [
                { title: "Parte A", role: "backend", agent: "general", prompt: "Haz A" },
                { title: "Parte B", role: "tests", agent: "general", prompt: "Haz B" },
              ],
            }),
          }
          yield { type: "usage", usage: { input: 20, output: 10 } }
          yield { type: "finish", reason: "stop" }
          return
        }
        if (system.includes("respondes al usuario tras coordinar un enjambre")) {
          yield { type: "text", text: "Hecho por el enjambre" }
          yield { type: "usage", usage: { input: 30, output: 8 } }
          yield { type: "finish", reason: "stop" }
          return
        }
        await sleep(5)
        yield { type: "text", text: "parte hecha" }
        yield { type: "usage", usage: { input: 5, output: 2 } }
        yield { type: "finish", reason: "stop" }
      },
    }
    const { appPromise } = setup({ provider, model: mockModel })
    const app = await appPromise
    cleanups.push(() => app.close())
    const session = app.createSession({ title: "Enjambre app" })
    const events: string[] = []
    app.bus.onAny((event) => events.push(event.type))
    const result = await app.runPrompt({ sessionID: session.id, prompt: "/swarm reparte el trabajo" })
    expect(result.text).toBe("Hecho por el enjambre")
    expect(events).toContain("session.swarm.plan")
    expect(events).toContain("session.swarm.subtask.start")
    expect(events).toContain("session.swarm.subtask.end")
    expect(events).toContain("session.swarm.done")
    expect(events).toContain("session.done")
    const children = app.store.list({ includeArchived: true }).filter((entry) => entry.parentID === session.id)
    expect(children).toHaveLength(2)
    expect(app.store.messages(session.id).at(-1)?.parts.some((part) => part.type === "text" && part.text === "Hecho por el enjambre")).toBe(true)
  })

  test("todos los comandos del registro responden sin lanzar", async () => {
    const provider: Provider = {
      id: "mock",
      name: "Mock",
      kind: "mock",
      models: async () => [mockModel],
      async *stream(request: ChatRequest) {
        const system = String(request.messages[0]?.content ?? "")
        const last = String(request.messages[request.messages.length - 1]?.content ?? "")
        if (system.includes("compactador") || last.includes("compactador")) {
          yield { type: "text", text: "Resumen de prueba" }
        } else {
          yield { type: "text", text: "respuesta de prueba" }
        }
        yield { type: "usage", usage: { input: 10, output: 3 } }
        yield { type: "finish", reason: "stop" }
      },
    }
    const { appPromise, dir } = setup({ provider, model: mockModel })
    const app = await appPromise
    cleanups.push(() => app.close())
    // Repo git temporal para /diff y /worktrees
    for (const argv of [["git", "init", "-q"], ["git", "add", "-A"], ["git", "-c", "user.name=QA", "-c", "user.email=qa@local", "commit", "-q", "-m", "init"]]) {
      Bun.spawnSync({ cmd: argv, cwd: dir, stdout: "ignore", stderr: "ignore" })
    }
    await Bun.write(
      join(process.env.LUNES_HOME!, "config.json"),
      JSON.stringify(
        {
          provider: "mock",
          model: "mock-1",
          providers: {
            mock: {
              id: "mock",
              name: "Mock",
              kind: "mock",
              enabled: true,
              models: {
                "mock-1": { name: "Mock 1", contextWindow: 100000 },
                "mock-2": { name: "Mock 2", contextWindow: 100000 },
              },
            },
            alt: { id: "alt", name: "Alt", kind: "mock", enabled: true, models: { "alt-1": { name: "Alt 1", contextWindow: 50000 } } },
          },
          mcp: { servers: {} },
          skills: { autoCreate: false, approval: "manual", paths: [], minOccurrences: 2, curatorIntervalHours: 6 },
          kanban: { enabled: false, intervalMs: 50, concurrency: 1, maxAttempts: 2, dispatcherAgent: "build" },
          agent: { maxSteps: 4, temperature: 0, compactionThreshold: 0.99, retries: 0, swarmConcurrency: 5 },
        },
        null,
        2,
      ),
    )
    const session = app.createSession({ title: "Todos los comandos" })
    const firstTurn = await app.runPrompt({ sessionID: session.id, prompt: "hola mundo" })
    expect(firstTurn.text).toBe("respuesta de prueba")

    const argsByName: Record<string, string> = {
      rename: "Conversación de prueba",
      find: "hola",
      btw: "¿qué hay?",
      agent: "plan",
      effort: "high",
      model: "mock/mock-2",
      permissions: "intermediate",
      diff: "",
      cd: dir,
      terminal: "echo hola-comando",
    }
    const outcomes = new Map<string, { handled: boolean; ok: boolean; action?: string; message: string; lines?: string[] }>()
    for (const command of BUILTIN_COMMANDS) {
      if (command.name === "swarm") continue
      const args = argsByName[command.name] ?? ""
      const outcome = await app.executeCommand({ sessionID: session.id, text: `/${command.name}${args ? ` ${args}` : ""}` })
      outcomes.set(command.name, outcome)
      expect(outcome.handled).toBe(true)
      expect(typeof outcome.message).toBe("string")
      // Todos los comandos deben completarse con ok (o explicar por qué no)
      expect(outcome.ok || outcome.message.length > 0).toBe(true)
    }
    expect(outcomes.size).toBe(BUILTIN_COMMANDS.length - 1)
    expect(outcomes.get("help")?.action).toBe("detail")
    expect(outcomes.get("models")?.action).toBe("open-models")
    expect(outcomes.get("plan")?.ok).toBe(true)
    expect(outcomes.get("build")?.ok).toBe(true)
    expect(outcomes.get("undo")?.ok).toBe(true)
    expect(outcomes.get("redo")?.ok).toBe(true)
    expect(outcomes.get("copy")?.action).toBe("copy")
    expect(outcomes.get("themes")?.action).toBe("toggle-theme")
    expect(outcomes.get("exit")?.action).toBe("exit")
    expect(outcomes.get("diff")?.ok).toBe(true)
    expect(outcomes.get("worktrees")?.ok).toBe(true)
    expect(outcomes.get("terminal")?.lines?.join("\n")).toContain("hola-comando")
    expect(outcomes.get("plugins")?.ok).toBe(true)
    expect(outcomes.get("reload")?.ok).toBe(true)
    expect(outcomes.get("restart")?.ok).toBe(true)

    const swarm = await app.executeCommand({ sessionID: session.id, text: "/swarm hacer algo" })
    expect(swarm.handled).toBe(false)

    for (const text of ["/effort", "/permissions", "/help effort", "/models"]) {
      const outcome = await app.executeCommand({ sessionID: session.id, text })
      expect(outcome.handled).toBe(true)
      expect(outcome.ok).toBe(true)
    }
  })

  test("dos sesiones pueden ejecutarse a la vez sin bloquearse", async () => {
    const started: string[] = []
    const provider: Provider = {
      id: "mock",
      name: "Mock",
      kind: "mock",
      models: async () => [mockModel],
      async *stream(request: ChatRequest) {
        const prompt = String(request.messages[request.messages.length - 1]?.content ?? "")
        started.push(prompt)
        await sleep(prompt.includes("A") ? 120 : 40)
        yield { type: "text", text: `respuesta ${prompt}` }
        yield { type: "usage", usage: { input: 5, output: 2 } }
        yield { type: "finish", reason: "stop" }
      },
    }
    const { appPromise } = setup({ provider, model: mockModel })
    const app = await appPromise
    cleanups.push(() => app.close())
    const a = app.createSession({ title: "A" })
    const b = app.createSession({ title: "B" })
    const runA = app.runPrompt({ sessionID: a.id, prompt: "tarea A" })
    // Espera determinista a que A haya entrado en el proveedor (sigue durmiendo 120 ms):
    // el orden de arranque entre sesiones no está garantizado porque ambos pasan por
    // la expansión asíncrona del prompt.
    const deadline = Date.now() + 5000
    while (!started.includes("tarea A") && Date.now() < deadline) await sleep(5)
    expect(started).toContain("tarea A")
    const runB = app.runPrompt({ sessionID: b.id, prompt: "tarea B" })
    const [ra, rb] = await Promise.all([runA, runB])
    expect(ra.text).toBe("respuesta tarea A")
    expect(rb.text).toBe("respuesta tarea B")
    expect([...started].sort()).toEqual(["tarea A", "tarea B"])
    // La B terminó antes que la A y ambas quedaron guardadas en su sesión
    expect(app.store.messages(a.id).at(-1)?.parts.some((part) => part.type === "text" && part.text === "respuesta tarea A")).toBe(true)
    expect(app.store.messages(b.id).at(-1)?.parts.some((part) => part.type === "text" && part.text === "respuesta tarea B")).toBe(true)
    expect(app.isSessionActive(a.id)).toBe(false)
    expect(app.isSessionActive(b.id)).toBe(false)
  })
})
