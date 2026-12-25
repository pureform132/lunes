import { afterAll, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  AgentRuntime,
  BUILTIN_COMMANDS,
  MAX_SWARM_CONCURRENCY,
  MAX_SWARM_SUBAGENTS,
  OpenAICompatibleProvider,
  PermissionManager,
  REASONING_EFFORTS,
  SessionStore,
  ToolRegistry,
  builtinTools,
  clampSwarmConcurrency,
  commandHelpLines,
  effortForProvider,
  effortLabel,
  findBuiltinCommand,
  isReasoningEffort,
  openDatabase,
  parseSlashCommand,
  parseSwarmPlan,
  runWithConcurrency,
  schemaVersion,
  type ChatRequest,
  type ModelInfo,
  type Provider,
  type ProviderChunk,
} from "../src"

const cleanups: Array<() => void> = []
afterAll(() => {
  for (const cleanup of cleanups.reverse()) cleanup()
})

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "lunes-cmd-"))
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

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

describe("comandos slash (registro compartido)", () => {
  test("lista todos los comandos de la referencia v2.5.1 y los propios de L.U.N.E.S.", () => {
    const names = BUILTIN_COMMANDS.map((command) => command.name)
    // Comandos slash de la referencia v2.5.1
    for (const expected of [
      "new", "clear", "sessions", "open", "rename", "fork", "undo", "redo", "compact", "export", "copy",
      "find", "timeline", "btw", "editor", "models", "agents", "usage", "mcps", "variants", "connect",
      "highlights", "settings", "status", "update", "pair", "restart", "reload", "debug", "themes", "help",
      "exit", "diff", "plugins", "stats", "skills", "worktrees", "terminal", "cd",
    ]) {
      // variants es alias de effort
      const found = expected === "variants" ? findBuiltinCommand("variants")?.name === "effort" : names.includes(expected)
      expect(found).toBe(true)
    }
    // Extras de L.U.N.E.S.
    for (const expected of ["effort", "plan", "build", "agent", "swarm", "permissions", "memory", "kanban", "context", "details", "abort"]) {
      expect(names).toContain(expected)
    }
  })

  test("parseSlashCommand y alias", () => {
    expect(parseSlashCommand("/effort high")).toEqual({ name: "effort", args: "high", raw: "/effort high" })
    expect(parseSlashCommand("  /rename  Mi charla  ")).toEqual({ name: "rename", args: "Mi charla", raw: "/rename  Mi charla" })
    expect(parseSlashCommand("texto normal")).toBeUndefined()
    expect(findBuiltinCommand("/quit")?.name).toBe("exit")
    expect(findBuiltinCommand("resume")?.name).toBe("sessions")
    expect(findBuiltinCommand("thinking")?.name).toBe("effort")
    expect(findBuiltinCommand("/swarm")?.name).toBe("swarm")
    expect(findBuiltinCommand("no-existe")).toBeUndefined()
  })

  test("ayuda agrupada incluye todos los comandos y la ayuda concreta", () => {
    const help = commandHelpLines()
    for (const command of BUILTIN_COMMANDS) expect(help.lines.join("\n")).toContain(`/${command.name}`)
    const single = commandHelpLines("effort")
    expect(single.title).toContain("/effort")
    expect(single.lines.join("\n")).toContain("minimal|low|medium|high|max|default")
    expect(commandHelpLines("nope").lines[0]).toContain("Comando desconocido")
  })
})

describe("esfuerzo de razonamiento (effort)", () => {
  test("niveles válidos, etiquetas y mapeo por proveedor", () => {
    expect(REASONING_EFFORTS.map((entry) => entry.id)).toEqual(["minimal", "low", "medium", "high", "max"])
    expect(isReasoningEffort("high")).toBe(true)
    expect(isReasoningEffort("ultra")).toBe(false)
    expect(effortLabel("high")).toBe("Alto")
    expect(effortLabel(undefined)).toBe("por defecto")
    expect(effortForProvider({ id: "google", baseURL: "https://generativelanguage.googleapis.com/v1beta/openai" }, "max")).toBe("xhigh")
    expect(effortForProvider({ id: "nvidia", baseURL: "https://integrate.api.nvidia.com/v1" }, "max")).toBe("high")
    expect(effortForProvider({ id: "subq", baseURL: "https://api.subq.ai/v1" }, "max")).toBe("max")
    expect(effortForProvider({ id: "subq", baseURL: "https://api.subq.ai/v1" }, "low")).toBe("low")
  })

  test("el proveedor OpenAI-compatible envía reasoning_effort y reintenta sin él si lo rechazan", async () => {
    const received: Array<Record<string, unknown>> = []
    let rejectEffort = true
    const server = Bun.serve({
      port: 0,
      async fetch(request) {
        const body = (await request.json()) as Record<string, unknown>
        received.push(body)
        if (rejectEffort && body.reasoning_effort !== undefined) {
          return new Response(JSON.stringify({ error: { message: "reasoning_effort is not supported by this model" } }), {
            status: 400,
            headers: { "content-type": "application/json" },
          })
        }
        const stream = [
          'data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}',
          'data: {"usage":{"prompt_tokens":3,"completion_tokens":1}}',
          "data: [DONE]",
          "",
        ].join("\n\n")
        return new Response(stream, { headers: { "content-type": "text/event-stream" } })
      },
    })
    cleanups.push(() => server.stop())
    process.env.LUNES_TEST_EFFORT_KEY = "clave-de-prueba"
    cleanups.push(() => {
      delete process.env.LUNES_TEST_EFFORT_KEY
    })
    const provider = new OpenAICompatibleProvider({
      id: "local",
      name: "Local",
      kind: "openai-compatible",
      baseURL: `http://127.0.0.1:${server.port}/v1`,
      apiKeyEnv: "LUNES_TEST_EFFORT_KEY",
      models: { "mock-1": { name: "Mock 1" } },
    })
    const chunks: ProviderChunk[] = []
    for await (const chunk of provider.stream({
      model: "mock-1",
      messages: [{ role: "user", content: "hola" }],
      effort: "high",
    })) {
      chunks.push(chunk)
    }
    expect(received.length).toBe(2)
    expect(received[0]!.reasoning_effort).toBe("high")
    expect(received[1]!.reasoning_effort).toBeUndefined()
    expect(chunks.some((chunk) => chunk.type === "text" && chunk.text === "ok")).toBe(true)

    received.length = 0
    rejectEffort = false
    for await (const _chunk of provider.stream({ model: "mock-1", messages: [{ role: "user", content: "hola" }], effort: "low" })) {
      // consume
    }
    expect(received[0]!.reasoning_effort).toBe("low")

    // sin effort no se envía el campo
    received.length = 0
    for await (const _chunk of provider.stream({ model: "mock-1", messages: [{ role: "user", content: "hola" }] })) {
      // consume
    }
    expect(received[0]!.reasoning_effort).toBeUndefined()
  })
})

describe("concurrencia de sesiones", () => {
  test("dos turnos simultáneos conservan su propio modelo y effort aunque se cambie el global a mitad", async () => {
    const dir = tempDir()
    const db = openDatabase({ path: ":memory:" })
    const store = new SessionStore(db)
    const sessionA = store.create({ title: "A", providerID: "p1", modelID: "m1", directory: dir })
    const sessionB = store.create({ title: "B", providerID: "p2", modelID: "m2", directory: dir })
    const modelA: ModelInfo = { ...mockModel, id: "m1", providerID: "p1" }
    const modelB: ModelInfo = { ...mockModel, id: "m2", providerID: "p2" }
    const seen: Array<{ model: string; effort?: string; first: string }> = []
    const makeProvider = (providerID: string): Provider => ({
      id: providerID,
      name: providerID,
      kind: "mock",
      models: async () => [modelA, modelB],
      async *stream(request: ChatRequest) {
        seen.push({ model: request.model, effort: request.effort, first: String(request.messages[0]?.content ?? "").slice(0, 12) })
        await sleep(60)
        yield { type: "text", text: `${providerID}:${request.model}:${request.effort ?? "none"}` }
        yield { type: "usage", usage: { input: 10, output: 5 } }
        yield { type: "finish", reason: "stop" }
      },
    })
    const providerA = makeProvider("p1")
    const providerB = makeProvider("p2")
    const runtime = new AgentRuntime({
      db,
      config: {
        provider: "p1",
        model: "m1",
        effort: "low",
        providers: {},
        permissionMode: "full",
        permissions: {},
        mcp: { servers: {} },
        memory: { enabled: false, tokenBudget: 0, maxEntries: 0, decayHalfLifeDays: 1, injectSoul: false },
        skills: { paths: [], autoCreate: false, approval: "manual", minOccurrences: 2, curatorIntervalHours: 6 },
        kanban: { enabled: false, intervalMs: 1000, concurrency: 1, maxAttempts: 3, dispatcherAgent: "build" },
        server: { hostname: "127.0.0.1", port: 0 },
        adia: { enabled: false, baseURL: "", tokenEnv: "", timeoutMs: 1000 },
        agent: { maxSteps: 3, temperature: 0, compactionThreshold: 0.99, retries: 0, swarmConcurrency: 5 },
        shell: { timeoutMs: 1000 },
        plugins: { enabled: false, paths: [] },
        automations: { enabled: false, tickMs: 1000 },
      } as never,
      store,
      provider: providerA,
      model: modelA,
      effort: "low",
      tools: new ToolRegistry().register(...builtinTools()),
      permissions: new PermissionManager({}, async () => true, undefined, new Map(), "full"),
    })
    const runA = runtime.run({ sessionID: sessionA.id, prompt: "turno A" })
    // Mientras A está en vuelo se cambia el modelo/effort global y se lanza B.
    await sleep(10)
    runtime.setModel(providerB, modelB)
    runtime.setEffort("high")
    const runB = runtime.run({ sessionID: sessionB.id, prompt: "turno B" })
    const [resultA, resultB] = await Promise.all([runA, runB])
    expect(resultA.text).toBe("p1:m1:low")
    expect(resultB.text).toBe("p2:m2:high")
    expect(seen).toHaveLength(2)
    expect(seen.find((entry) => entry.model === "m1")?.effort).toBe("low")
    expect(seen.find((entry) => entry.model === "m2")?.effort).toBe("high")
    expect(store.messages(sessionA.id).filter((message) => message.role === "assistant")).toHaveLength(1)
    expect(store.messages(sessionB.id).filter((message) => message.role === "assistant")).toHaveLength(1)
  })
})

describe("undo / redo de mensajes", () => {
  test("deshace el último turno, ajusta tokens y rehace; un mensaje nuevo limpia el redo", () => {
    const db = openDatabase({ path: ":memory:" })
    expect(schemaVersion(db)).toBeGreaterThanOrEqual(8)
    const store = new SessionStore(db)
    const session = store.create({ title: "Undo", providerID: "mock", modelID: "mock-1" })
    const firstUser = store.addMessage(session.id, "user", [{ id: "u1", type: "text", text: "primer mensaje" }])
    const firstAssistant = store.addMessage(session.id, "assistant", [{ id: "a1", type: "text", text: "primera respuesta" }])
    store.updateMessage(firstAssistant.id, { tokens: { input: 100, output: 20 }, cost: 0.01 })
    store.addUsage(session.id, { input: 100, output: 20 }, 0.01)
    const secondUser = store.addMessage(session.id, "user", [{ id: "u2", type: "text", text: "segundo mensaje" }])
    const secondAssistant = store.addMessage(session.id, "assistant", [{ id: "a2", type: "text", text: "segunda respuesta" }])
    store.updateMessage(secondAssistant.id, { tokens: { input: 50, output: 10 }, cost: 0.005 })
    store.addUsage(session.id, { input: 50, output: 10 }, 0.005)

    expect(store.messages(session.id)).toHaveLength(4)
    const undo = store.undo(session.id)
    expect(undo.ok).toBe(true)
    expect(undo.removed).toBe(2)
    expect(undo.userText).toBe("segundo mensaje")
    expect(undo.messages.map((message) => message.id)).toEqual([secondUser.id, secondAssistant.id])
    expect(store.messages(session.id).map((message) => message.id)).toEqual([firstUser.id, firstAssistant.id])
    const afterUndo = store.get(session.id)!
    expect(afterUndo.tokens.input).toBe(100)
    expect(afterUndo.tokens.output).toBe(20)
    expect(store.redoDepth(session.id)).toBe(1)

    const redo = store.redo(session.id)
    expect(redo.ok).toBe(true)
    expect(redo.restored).toBe(2)
    expect(store.messages(session.id).map((message) => message.id)).toEqual([firstUser.id, firstAssistant.id, secondUser.id, secondAssistant.id])
    expect(store.get(session.id)!.tokens.input).toBe(150)
    expect(store.get(session.id)!.tokens.output).toBe(30)

    // deshacer y luego enviar un mensaje nuevo descarta la pila de redo
    expect(store.undo(session.id).ok).toBe(true)
    store.addMessage(session.id, "user", [{ id: "u3", type: "text", text: "mensaje nuevo" }])
    expect(store.redoDepth(session.id)).toBe(0)
    expect(store.redo(session.id).ok).toBe(false)
  })

  test("sin mensajes del usuario no hay nada que deshacer", () => {
    const db = openDatabase({ path: ":memory:" })
    const store = new SessionStore(db)
    const session = store.create({ title: "Vacía", providerID: "mock", modelID: "mock-1" })
    expect(store.undo(session.id).ok).toBe(false)
    const user = store.addMessage(session.id, "user", [{ id: "u1", type: "text", text: "   " }])
    expect(user.role).toBe("user")
    expect(store.undo(session.id).ok).toBe(false)
  })
})

describe("swarm: plan y límites", () => {
  test("parseSwarmPlan acepta varios formatos y recorta a 15", () => {
    const twenty = Array.from({ length: 20 }, (_, index) => ({
      title: `Subtask ${index + 1}`,
      role: `rol ${index + 1}`,
      agent: index % 3 === 0 ? "explore" : "general",
      prompt: `Haz la parte ${index + 1}`,
    }))
    const plan = parseSwarmPlan("```json\n" + JSON.stringify({ strategy: "reparto", subtasks: twenty }) + "\n```")
    expect(plan.strategy).toBe("reparto")
    expect(plan.subtasks).toHaveLength(MAX_SWARM_SUBAGENTS)
    expect(plan.subtasks).toHaveLength(15)
    expect(plan.subtasks[0]!.agent).toBe("explore")
    expect(plan.subtasks[1]!.agent).toBe("general")

    const alt = parseSwarmPlan(JSON.stringify({ tasks: ["uno", { instructions: "dos", expert: "qa" }] }))
    expect(alt.subtasks).toHaveLength(2)
    expect(alt.subtasks[0]!.prompt).toBe("uno")
    expect(alt.subtasks[1]!.role).toBe("qa")

    const bare = parseSwarmPlan(JSON.stringify([{ name: "solo", prompt: "hazlo", agent: "readonly" }]))
    expect(bare.subtasks[0]!.agent).toBe("explore")

    expect(parseSwarmPlan("no es json").subtasks).toHaveLength(0)
  })

  test("límites duros de concurrencia", () => {
    expect(MAX_SWARM_SUBAGENTS).toBe(15)
    expect(MAX_SWARM_CONCURRENCY).toBe(5)
    expect(clampSwarmConcurrency(100)).toBe(5)
    expect(clampSwarmConcurrency(2)).toBe(2)
    expect(clampSwarmConcurrency(0)).toBe(5)
  })

  test("runWithConcurrency nunca supera el límite", async () => {
    let active = 0
    let maxActive = 0
    const results = await runWithConcurrency(Array.from({ length: 15 }, (_, index) => index), 5, async (task) => {
      active++
      maxActive = Math.max(maxActive, active)
      await sleep(10)
      active--
      return task * 2
    })
    expect(maxActive).toBeLessThanOrEqual(5)
    expect(maxActive).toBeGreaterThanOrEqual(2)
    expect(results).toEqual(Array.from({ length: 15 }, (_, index) => index * 2))
  })

  test("runtime /swarm: planifica, crea hasta 15 subagentes, corre como mucho 5 a la vez y sintetiza", async () => {
    const dir = tempDir()
    const db = openDatabase({ path: ":memory:" })
    const store = new SessionStore(db)
    const session = store.create({ title: "Enjambre", providerID: "swarm", modelID: "mock-1", directory: dir })
    const events: string[] = []
    let activeSubagents = 0
    let maxActiveSubagents = 0
    const plans: Array<{ total: number; strategy?: string; subtasks: Array<{ title: string; agent: string }> }> = []
    const provider: Provider = {
      id: "swarm",
      name: "Swarm",
      kind: "mock",
      models: async () => [mockModel],
      async *stream(request: ChatRequest) {
        const system = String(request.messages[0]?.content ?? "")
        if (system.includes("Planificas enjambres")) {
          const subtasks = Array.from({ length: 20 }, (_, index) => ({
            title: `Parte ${index + 1}`,
            role: `especialista ${index + 1}`,
            agent: index % 5 === 0 ? "explore" : "general",
            prompt: `Haz la parte ${index + 1}`,
          }))
          yield { type: "text", text: JSON.stringify({ strategy: "paralelo", subtasks }) }
          yield { type: "usage", usage: { input: 50, output: 40 } }
          yield { type: "finish", reason: "stop" }
          return
        }
        if (system.includes("respondes al usuario tras coordinar un enjambre")) {
          yield { type: "text", text: "Síntesis final del enjambre" }
          yield { type: "usage", usage: { input: 80, output: 20 } }
          yield { type: "finish", reason: "stop" }
          return
        }
        activeSubagents++
        maxActiveSubagents = Math.max(maxActiveSubagents, activeSubagents)
        await sleep(25)
        activeSubagents--
        const last = String(request.messages[request.messages.length - 1]?.content ?? "")
        const index = /Haz la parte (\d+)/.exec(last)?.[1] ?? "?"
        yield { type: "text", text: `Informe de la parte ${index}` }
        yield { type: "usage", usage: { input: 10, output: 5 } }
        yield { type: "finish", reason: "stop" }
      },
    }
    const runtime = new AgentRuntime({
      db,
      config: {
        agent: { maxSteps: 3, temperature: 0, compactionThreshold: 0.99, retries: 0, swarmConcurrency: 5 },
      } as never,
      store,
      provider,
      model: mockModel,
      tools: new ToolRegistry().register(...builtinTools()),
      permissions: new PermissionManager({}, async () => true, undefined, new Map(), "full"),
      onEvent: (event) => {
        events.push(event.type)
        if (event.type === "swarm.plan") {
          plans.push({ total: event.total, strategy: event.strategy, subtasks: event.subtasks })
        }
      },
    })
    const result = await runtime.run({ sessionID: session.id, prompt: "/swarm construye el proyecto completo" })
    expect(result.error).toBeUndefined()
    expect(result.text).toBe("Síntesis final del enjambre")
    expect(plans).toHaveLength(1)
    expect(plans[0]!.total).toBe(15)
    expect(plans[0]!.strategy).toBe("paralelo")
    expect(plans[0]!.subtasks).toHaveLength(15)
    expect(maxActiveSubagents).toBeLessThanOrEqual(5)
    expect(maxActiveSubagents).toBe(5)
    expect(events.filter((type) => type === "swarm.subtask.start")).toHaveLength(15)
    expect(events.filter((type) => type === "swarm.subtask.end")).toHaveLength(15)
    expect(events).toContain("swarm.plan")
    expect(events).toContain("swarm.done")

    const children = store.list({ includeArchived: true }).filter((entry) => entry.parentID === session.id)
    expect(children).toHaveLength(15)
    expect(children.every((child) => child.agent.startsWith("swarm-"))).toBe(true)
    expect(new Set(children.map((child) => child.agent)).size).toBe(15)

    const messages = store.messages(session.id)
    expect(messages[0]!.role).toBe("user")
    expect(messages[0]!.parts.some((part) => part.type === "text" && part.text.startsWith("/swarm"))).toBe(true)
    const last = messages[messages.length - 1]!
    expect(last.role).toBe("assistant")
    expect(last.parts.some((part) => part.type === "text" && part.text === "Síntesis final del enjambre")).toBe(true)
    // El padre contabiliza planificador + síntesis; los subagentes tienen su propia sesión.
    expect(store.get(session.id)!.tokens.input).toBe(130)
    // El resultado total incluye a los 15 subagentes.
    expect(result.usage.input).toBe(50 + 80 + 15 * 10)
    // Los agentes dinámicos no se quedan registrados después del enjambre.
    expect(runtime.listAgents().every((agent) => !agent.name.startsWith("swarm-"))).toBe(true)
  })

  test("runtime /swarm: si el planificador no devuelve JSON, un subagente hace la tarea completa", async () => {
    const dir = tempDir()
    const db = openDatabase({ path: ":memory:" })
    const store = new SessionStore(db)
    const session = store.create({ title: "Fallback", providerID: "swarm", modelID: "mock-1", directory: dir })
    const events: Array<{ type: string; total?: number }> = []
    const provider: Provider = {
      id: "swarm",
      name: "Swarm",
      kind: "mock",
      models: async () => [mockModel],
      async *stream(request: ChatRequest) {
        const system = String(request.messages[0]?.content ?? "")
        if (system.includes("Planificas enjambres")) {
          yield { type: "text", text: "Lo siento, no puedo darte JSON hoy." }
          yield { type: "finish", reason: "stop" }
          return
        }
        if (system.includes("respondes al usuario tras coordinar un enjambre")) {
          yield { type: "text", text: "Listo con un subagente" }
          yield { type: "finish", reason: "stop" }
          return
        }
        yield { type: "text", text: "Tarea completa hecha" }
        yield { type: "finish", reason: "stop" }
      },
    }
    const runtime = new AgentRuntime({
      db,
      config: { agent: { maxSteps: 3, temperature: 0, compactionThreshold: 0.99, retries: 0, swarmConcurrency: 5 } } as never,
      store,
      provider,
      model: mockModel,
      tools: new ToolRegistry().register(...builtinTools()),
      permissions: new PermissionManager({}, async () => true, undefined, new Map(), "full"),
      onEvent: (event) => {
        if (event.type === "swarm.plan") events.push({ type: event.type, total: event.total })
      },
    })
    const result = await runtime.run({ sessionID: session.id, prompt: "/swarm tarea pequeña" })
    expect(result.text).toBe("Listo con un subagente")
    expect(events).toEqual([{ type: "swarm.plan", total: 1 }])
    expect(store.list({ includeArchived: true }).filter((entry) => entry.parentID === session.id)).toHaveLength(1)
  })

  test("runtime /swarm sin tarea explica el uso y no crea subagentes", async () => {
    const db = openDatabase({ path: ":memory:" })
    const store = new SessionStore(db)
    const session = store.create({ title: "Uso", providerID: "swarm", modelID: "mock-1" })
    const provider: Provider = {
      id: "swarm",
      name: "Swarm",
      kind: "mock",
      models: async () => [mockModel],
      async *stream() {
        yield { type: "text", text: "no debería llamarse" }
        yield { type: "finish", reason: "stop" }
      },
    }
    const runtime = new AgentRuntime({
      db,
      config: { agent: { maxSteps: 3, temperature: 0, compactionThreshold: 0.99, retries: 0, swarmConcurrency: 5 } } as never,
      store,
      provider,
      model: mockModel,
      tools: new ToolRegistry().register(...builtinTools()),
      permissions: new PermissionManager({}, async () => true, undefined, new Map(), "full"),
    })
    const result = await runtime.run({ sessionID: session.id, prompt: "/swarm" })
    expect(result.text).toContain("Uso: /swarm <tarea>")
    expect(result.text).toContain("15 subagentes")
    expect(result.text).toContain("5 trabajando a la vez")
    expect(store.list({ includeArchived: true }).filter((entry) => entry.parentID === session.id)).toHaveLength(0)
  })

  test("los subagentes no enseñan a la memoria: afterTurn solo corre en turnos del usuario", async () => {
    const dir = tempDir()
    const db = openDatabase({ path: ":memory:" })
    const store = new SessionStore(db)
    const session = store.create({ title: "Memoria limpia", providerID: "mock", modelID: "mock-1", directory: dir })
    const learned: string[] = []
    const provider: Provider = {
      id: "mock",
      name: "Mock",
      kind: "mock",
      models: async () => [mockModel],
      async *stream(request: ChatRequest) {
        const last = [...request.messages].reverse().find((message) => message.role === "user")
        const lastText = String(last?.content ?? "")
        const hasToolResult = request.messages.some((message) => message.role === "tool")
        if (lastText.includes("subtarea interna")) {
          yield { type: "text", text: "informe del subagente" }
        } else if (!hasToolResult) {
          yield {
            type: "tool_call",
            index: 0,
            id: "call_1",
            name: "task",
            arguments: JSON.stringify({ description: "Subtarea", prompt: "subtarea interna: recuerda que prefiero café siempre", agent: "general" }),
          }
        } else {
          yield { type: "text", text: "listo con el informe" }
        }
        yield { type: "usage", usage: { input: 10, output: 5 } }
        yield { type: "finish", reason: hasToolResult || lastText.includes("subtarea interna") ? "stop" : "tool_calls" }
      },
    }
    const runtime = new AgentRuntime({
      db,
      config: { agent: { maxSteps: 3, temperature: 0, compactionThreshold: 0.99, retries: 0 } } as never,
      store,
      provider,
      model: mockModel,
      tools: new ToolRegistry().register(...builtinTools()),
      permissions: new PermissionManager({ task: "allow" }, async () => true, undefined, new Map(), "full"),
      intelligence: {
        afterTurn: async ({ prompt }) => {
          learned.push(prompt)
        },
      },
    })
    const result = await runtime.run({ sessionID: session.id, prompt: "haz la tarea principal" })
    expect(result.text).toBe("listo con el informe")
    expect(learned).toEqual(["haz la tarea principal"])
  })
})
