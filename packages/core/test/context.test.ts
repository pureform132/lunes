import { afterAll, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  AgentRuntime,
  DEFAULT_CONFIG,
  OpenAICompatibleProvider,
  PermissionManager,
  ScriptedProvider,
  SessionStore,
  ToolRegistry,
  TOOL_SCHEMA_BUDGET,
  allowAsker,
  apiKeyStatus,
  buildSystemPrompt,
  builtinTools,
  deepMerge,
  deleteApiKey,
  historyToChat,
  mapUsage,
  openDatabase,
  patchGlobalConfig,
  readSecrets,
  resolveApiKey,
  saveApiKey,
  schemaVersion,
  secretsPath,
  skillsPromptIndex,
  splitShellSegments,
  truncate,
  type ChatRequest,
  type Message,
  type PermissionRequest,
  type Provider,
  type Skill,
  type ToolResultPart,
} from "../src"

const cleanups: Array<() => void> = []
afterAll(() => {
  for (const cleanup of cleanups.reverse()) cleanup()
})

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "lunes-context-"))
  cleanups.push(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
  return dir
}

class RecordingProvider implements Provider {
  readonly id = "rec"
  readonly name = "Recording"
  readonly kind = "mock" as const
  readonly requests: ChatRequest[] = []
  constructor(private readonly inner: Provider) {}
  models() {
    return this.inner.models()
  }
  async *stream(request: ChatRequest) {
    const { signal: _signal, ...clonable } = request
    this.requests.push(structuredClone(clonable) as ChatRequest)
    yield* this.inner.stream(request)
  }
}

function makeSkill(overrides: Partial<Skill> & { name: string }): Skill {
  const timestamp = Date.now()
  const { name, ...rest } = overrides
  return {
    id: `skl_${name}`,
    name,
    description: "desc",
    content: "contenido",
    scope: "global",
    version: 1,
    status: "active",
    createdAt: timestamp,
    updatedAt: timestamp,
    usageCount: 0,
    ...rest,
  }
}

function createDemoRegistry(): ToolRegistry {
  const registry = new ToolRegistry().register(...builtinTools())
  for (let i = 0; i < 80; i++) {
    registry.register({
      id: `mcp_demo_${i}`,
      description: `Herramienta de demostración número ${i}. ${"Detalle técnico extenso de la herramienta de prueba. ".repeat(12)}`,
      parameters: {
        type: "object",
        properties: {
          input: { type: "string", description: "Texto de entrada para la herramienta de demostración." },
        },
        required: ["input"],
      },
      execute: async () => ({ output: `demo ${i}`, title: `mcp_demo_${i}` }),
    })
  }
  return registry
}

describe("modos de permisos", () => {
  test("ask permite solo lectura y pide el resto; full permite todo; intermediate usa las reglas por defecto", async () => {
    const asked: string[] = []
    const asker = async (request: PermissionRequest): Promise<boolean> => {
      asked.push(`${request.tool}:${request.pattern}`)
      return true
    }
    const manager = new PermissionManager(DEFAULT_CONFIG.permissions, asker, undefined, new Map(), "ask")
    expect(manager.getMode()).toBe("ask")
    expect(manager.evaluate("read", "a.txt")).toBe("allow")
    expect(manager.evaluate("write", "a.txt")).toBe("ask")
    expect(manager.evaluate("bash", "rm -rf /")).toBe("deny")
    await manager.check({ sessionID: "s", tool: "read", pattern: "a.txt", description: "leer" })
    expect(asked).toEqual([])
    await manager.check({ sessionID: "s", tool: "write", pattern: "a.txt", description: "escribir" })
    expect(asked).toEqual(["write:a.txt"])

    manager.setMode("full")
    expect(manager.getMode()).toBe("full")
    expect(manager.evaluate("write", "a.txt")).toBe("allow")
    expect(manager.evaluate("bash", "rm -rf /")).toBe("allow")
    expect(manager.evaluate("bash", "git push origin main")).toBe("allow")
    await manager.check({ sessionID: "s", tool: "bash", pattern: "rm -rf /", description: "borrar" })
    expect(asked).toEqual(["write:a.txt"])

    manager.setMode("intermediate")
    expect(manager.getMode()).toBe("intermediate")
    expect(manager.evaluate("write", "a.txt")).toBe("allow")
    expect(manager.evaluate("bash", "git push origin main")).toBe("ask")
    expect(manager.evaluate("bash", "rm -rf /")).toBe("deny")
    expect(manager.evaluate("bash", "echo hola")).toBe("allow")
    expect(manager.evaluate("mcp_grafito_get_page", "*")).toBe("allow")
    expect(manager.evaluate("mcp_grafito_delete_page", "*")).toBe("ask")
  })

  test("un asker que devuelve true no recuerda; uno que devuelve always sí recuerda en la sesión", async () => {
    let onceCalls = 0
    const once = new PermissionManager({ write: "ask" }, async () => {
      onceCalls++
      return true
    })
    await once.check({ sessionID: "s", tool: "write", pattern: "a.txt", description: "uno" })
    await once.check({ sessionID: "s", tool: "write", pattern: "a.txt", description: "dos" })
    expect(onceCalls).toBe(2)

    let alwaysCalls = 0
    const always = new PermissionManager({ write: "ask" }, async (): Promise<boolean | "always"> => {
      alwaysCalls++
      return "always"
    })
    await always.check({ sessionID: "s", tool: "write", pattern: "b.txt", description: "uno" })
    await always.check({ sessionID: "s", tool: "write", pattern: "b.txt", description: "dos" })
    expect(alwaysCalls).toBe(1)
    expect(always.evaluate("write", "b.txt")).toBe("allow")
    await always.check({ sessionID: "s", tool: "write", pattern: "c.txt", description: "tres" })
    expect(alwaysCalls).toBe(2)
  })
})

describe("mapUsage", () => {
  test("extrae cacheRead de las distintas variantes y cacheWrite solo si > 0", () => {
    expect(
      mapUsage({ prompt_tokens: 100, completion_tokens: 5, prompt_tokens_details: { cached_tokens: 80 } }),
    ).toEqual({
      input: 100,
      output: 5,
      reasoning: undefined,
      cacheRead: 80,
    })
    expect(mapUsage({ prompt_tokens: 10, completion_tokens: 2, prompt_cache_hit_tokens: 7 }).cacheRead).toBe(7)
    expect(mapUsage({ prompt_tokens: 10, completion_tokens: 2, cache_read_input_tokens: 6 }).cacheRead).toBe(6)
    expect(mapUsage({ prompt_tokens: 10, completion_tokens: 2 })).toEqual({
      input: 10,
      output: 2,
      reasoning: undefined,
      cacheRead: undefined,
    })
    expect(mapUsage({ prompt_tokens: 10, completion_tokens: 2, cache_creation_input_tokens: 4 }).cacheWrite).toBe(4)
    expect("cacheWrite" in mapUsage({ prompt_tokens: 10, completion_tokens: 2 })).toBe(false)
  })

  test("el stream SSE emite cacheRead y cacheWrite en el chunk usage", async () => {
    const server = Bun.serve({
      port: 0,
      fetch() {
        const chunks = [
          `data: {"choices":[{"delta":{"content":"hola"}}]}\n\n`,
          `data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":50,"completion_tokens":5,"prompt_tokens_details":{"cached_tokens":40},"cache_creation_input_tokens":10}}\n\n`,
          "data: [DONE]\n\n",
        ]
        return new Response(chunks.join(""), { headers: { "content-type": "text/event-stream" } })
      },
    })
    cleanups.push(() => server.stop())
    const previous = process.env.LUNES_TEST_CACHE_KEY
    process.env.LUNES_TEST_CACHE_KEY = "test-key"
    cleanups.push(() => {
      if (previous === undefined) delete process.env.LUNES_TEST_CACHE_KEY
      else process.env.LUNES_TEST_CACHE_KEY = previous
    })
    const provider = new OpenAICompatibleProvider({
      id: "cache",
      name: "Cache",
      kind: "openai-compatible",
      baseURL: `http://127.0.0.1:${server.port}`,
      apiKeyEnv: "LUNES_TEST_CACHE_KEY",
    })
    const chunks = []
    for await (const chunk of provider.stream({ model: "m", messages: [{ role: "user", content: "hola" }] })) {
      chunks.push(chunk)
    }
    const usageChunk = chunks.find((chunk) => chunk.type === "usage")
    expect(usageChunk).toBeDefined()
    if (usageChunk?.type === "usage") {
      expect(usageChunk.usage.cacheRead).toBe(40)
      expect(usageChunk.usage.cacheWrite).toBe(10)
    }
  })
})

describe("carga diferida de herramientas", () => {
  test("tool_search descubre una herramienta MCP y el system prompt lista las diferidas", async () => {
    const dir = tempDir()
    const db = openDatabase({ path: ":memory:" })
    cleanups.push(() => db.close())
    const store = new SessionStore(db)
    const session = store.create({ title: "Diferidas", providerID: "mock", modelID: "mock-1", directory: dir })
    const registry = createDemoRegistry()
    const fullChars = JSON.stringify(
      registry.list().map((tool) => ({ name: tool.id, description: tool.description, parameters: tool.parameters })),
    ).length

    const recording = new RecordingProvider(
      new ScriptedProvider("mock", [
        [
          { type: "tool_call", index: 0, id: "call_search", name: "tool_search", arguments: '{"query":"mcp_demo_42"}' },
          { type: "usage", usage: { input: 10, output: 5 } },
          { type: "finish", reason: "tool_calls" },
        ],
        [
          { type: "tool_call", index: 0, id: "call_demo", name: "mcp_demo_42", arguments: '{"input":"hola"}' },
          { type: "usage", usage: { input: 10, output: 5 } },
          { type: "finish", reason: "tool_calls" },
        ],
        [
          { type: "text", text: "Listo con la demo." },
          { type: "usage", usage: { input: 10, output: 5 } },
          { type: "finish", reason: "stop" },
        ],
      ]),
    )
    const model = (await recording.models())[0]!
    const runtime = new AgentRuntime({
      db,
      config: deepMerge(DEFAULT_CONFIG, {
        agent: { maxSteps: 10, temperature: 0, compactionThreshold: 0.99, retries: 0 },
      }),
      store,
      provider: recording,
      model,
      tools: registry,
      permissions: new PermissionManager({}, allowAsker),
    })

    const result = await runtime.run({ sessionID: session.id, prompt: "usa la herramienta demo 42" })
    expect(result.error).toBeUndefined()
    expect(result.text).toBe("Listo con la demo.")
    expect(recording.requests).toHaveLength(3)

    const first = recording.requests[0]!
    const firstNames = (first.tools ?? []).map((tool) => tool.name)
    expect(firstNames).toContain("tool_search")
    expect(firstNames).not.toContain("mcp_demo_42")
    const firstChars = JSON.stringify(first.tools ?? []).length
    expect(firstChars).toBeLessThan(TOOL_SCHEMA_BUDGET + 2000)
    expect(firstChars).toBeLessThan(fullChars / 2)
    expect(firstNames).toEqual([...firstNames].sort((a, b) => a.localeCompare(b)))

    const firstSystem = String(first.messages[0]!.content)
    expect(firstSystem).toContain("<deferred-tools>")
    expect(firstSystem).toContain("- mcp_demo: 80 herramientas")
    expect(firstSystem).not.toContain("mcp_demo_42")

    const searchResult = store
      .messages(session.id)
      .flatMap((message) => message.parts)
      .find((part) => part.type === "tool_result" && part.name === "tool_search")
    expect(searchResult).toBeDefined()
    if (searchResult?.type === "tool_result") {
      expect(searchResult.output).toContain("Estas herramientas quedan disponibles en tu siguiente paso.")
      expect(searchResult.output).toContain("mcp_demo_42:")
      expect(searchResult.output).toContain("parámetros:")
    }

    const second = recording.requests[1]!
    const secondNames = (second.tools ?? []).map((tool) => tool.name)
    expect(secondNames).toContain("mcp_demo_42")
    expect(secondNames).toEqual([...secondNames].sort((a, b) => a.localeCompare(b)))
    const demoResult = store
      .messages(session.id)
      .flatMap((message) => message.parts)
      .find((part) => part.type === "tool_result" && part.name === "mcp_demo_42")
    expect(demoResult?.type === "tool_result" ? demoResult.output : "").toBe("demo 42")
    const secondSystem = String(second.messages[0]!.content)
    expect(secondSystem).not.toContain("mcp_demo_42")
  })
})

describe("estabilidad del prefijo", () => {
  test("skillsPromptIndex ordena alfabéticamente aunque cambie usageCount", () => {
    const skills = [
      makeSkill({ name: "zeta", usageCount: 100 }),
      makeSkill({ name: "alfa", usageCount: 0 }),
      makeSkill({ name: "beta", usageCount: 5 }),
      makeSkill({ name: "borrador", status: "draft", usageCount: 999 }),
    ]
    expect(skillsPromptIndex(skills).map((skill) => skill.name)).toEqual(["alfa", "beta", "zeta"])
    skills[0]!.usageCount = 1
    skills[2]!.usageCount = 5000
    expect(skillsPromptIndex(skills).map((skill) => skill.name)).toEqual(["alfa", "beta", "zeta"])
    expect(skillsPromptIndex(skills, 2).map((skill) => skill.name)).toEqual(["alfa", "beta"])
    const many = Array.from({ length: 101 }, (_, index) => makeSkill({ name: `skill-${String(index).padStart(3, "0")}` }))
    expect(skillsPromptIndex(many)).toHaveLength(100)
  })

  test("buildSystemPrompt es determinista y trunca las descripciones de skills", async () => {
    const dir = tempDir()
    const long = "x".repeat(400)
    const skills = [
      makeSkill({ name: "beta", description: long }),
      makeSkill({ name: "alfa", description: "corta" }),
    ]
    const ctx = {
      directory: dir,
      skills: skillsPromptIndex(skills),
      activeSkills: [],
      memoryBlock: "preferencia estable",
      providerID: "mock",
      modelID: "mock-1",
      deferredTools: [
        { name: "mcp_rea_list_x", description: "d" },
        { name: "mcp_grafito_get_page", description: "d" },
        { name: "plugin_tool", description: "d" },
      ],
    }
    const first = await buildSystemPrompt(ctx)
    const second = await buildSystemPrompt(ctx)
    expect(first).toBe(second)
    expect(first).toContain(
      "Skills disponibles (carga el contenido completo con /skill <nombre>, @<nombre> o la herramienta skill_load):",
    )
    expect(first).not.toContain(long)
    expect(first).toContain(truncate(long, 160))
    expect(first).toContain("<deferred-tools>")
    expect(first).toContain("- mcp_grafito: 1 herramienta")
    expect(first).toContain("- mcp_rea: 1 herramienta")
    expect(first).toContain("- otras: 1 herramienta")
    expect(first).not.toContain("mcp_grafito_get_page")
  })
})

describe("almacén local de API keys", () => {
  test("saveApiKey, readSecrets, apiKeyStatus, resolveApiKey y deleteApiKey", () => {
    const dir = tempDir()
    const previousHome = process.env.LUNES_HOME
    const previousEnv = process.env.SUBQ1_API_KEY
    process.env.LUNES_HOME = join(dir, "home")
    delete process.env.SUBQ1_API_KEY
    cleanups.push(() => {
      if (previousHome === undefined) delete process.env.LUNES_HOME
      else process.env.LUNES_HOME = previousHome
      if (previousEnv === undefined) delete process.env.SUBQ1_API_KEY
      else process.env.SUBQ1_API_KEY = previousEnv
    })
    const provider = DEFAULT_CONFIG.providers.subq!
    expect(apiKeyStatus(provider)).toMatchObject({
      providerID: "subq",
      providerName: "SubQ",
      envVar: "SUBQ1_API_KEY",
      configured: false,
      source: "none",
    })
    expect(secretsPath()).toBe(join(dir, "home", "secrets.json"))
    expect(readSecrets()).toEqual({})

    saveApiKey("subq", "  sk-abc  ")
    expect(readSecrets().subq).toBe("sk-abc")
    expect(JSON.parse(readFileSync(secretsPath(), "utf8"))).toEqual({ subq: "sk-abc" })
    expect(apiKeyStatus(provider)).toMatchObject({ configured: true, source: "file" })

    process.env.SUBQ1_API_KEY = "sk-env"
    expect(resolveApiKey(provider)).toBe("sk-abc")
    expect(apiKeyStatus(provider).source).toBe("file")

    expect(deleteApiKey("subq")).toBe(true)
    expect(readSecrets().subq).toBeUndefined()
    expect(resolveApiKey(provider)).toBe("sk-env")
    expect(apiKeyStatus(provider)).toMatchObject({ configured: true, source: "env" })
    delete process.env.SUBQ1_API_KEY
    expect(apiKeyStatus(provider)).toMatchObject({ configured: false, source: "none" })
    expect(deleteApiKey("subq")).toBe(false)
    expect(() => saveApiKey("subq", "   ")).toThrow("API key vacía")

    writeFileSync(secretsPath(), "{ no es json", "utf8")
    expect(readSecrets()).toEqual({})
  })
})

describe("persistencia de tokens de caché", () => {
  test("addUsage y updateMessage guardan cacheRead/cacheWrite", () => {
    const db = openDatabase({ path: ":memory:" })
    cleanups.push(() => db.close())
    expect(schemaVersion(db)).toBeGreaterThanOrEqual(7)
    const store = new SessionStore(db)
    const session = store.create({ title: "Caché", providerID: "mock", modelID: "mock-1", directory: tempDir() })
    expect(session.tokens).toEqual({ input: 0, output: 0 })

    store.addUsage(session.id, { input: 100, output: 5, cacheRead: 80 }, 0)
    expect(store.get(session.id)!.tokens).toEqual({ input: 100, output: 5, cacheRead: 80 })
    store.addUsage(session.id, { input: 20, output: 2, cacheRead: 10, cacheWrite: 7 }, 0)
    expect(store.get(session.id)!.tokens).toEqual({ input: 120, output: 7, cacheRead: 90, cacheWrite: 7 })

    const message = store.addMessage(session.id, "assistant", [{ id: "p1", type: "text", text: "hola" }])
    store.updateMessage(message.id, { tokens: { input: 50, output: 10, cacheRead: 30, cacheWrite: 4 } })
    expect(store.getMessage(message.id)!.tokens).toEqual({ input: 50, output: 10, cacheRead: 30, cacheWrite: 4 })

    const plain = store.addMessage(session.id, "assistant", [{ id: "p2", type: "text", text: "mundo" }])
    store.updateMessage(plain.id, { tokens: { input: 1, output: 2 } })
    expect(store.getMessage(plain.id)!.tokens).toEqual({ input: 1, output: 2 })
    expect(Object.keys(store.getMessage(plain.id)!.tokens!)).toEqual(["input", "output"])
  })
})

describe("diccionario de personalidad", () => {
  test("buildSystemPrompt incluye el diccionario completo (~35k tokens) y respeta la guía personalizada", async () => {
    const { DEFAULT_PERSONA_GUIDE, PERSONA_TOKEN_TARGET, loadPersonaGuide, personaGuideStats, personaPath } = await import("../src/persona")
    const dir = tempDir()
    const previousHome = process.env.LUNES_HOME
    process.env.LUNES_HOME = join(dir, "home")
    cleanups.push(() => {
      if (previousHome === undefined) delete process.env.LUNES_HOME
      else process.env.LUNES_HOME = previousHome
    })
    expect(PERSONA_TOKEN_TARGET).toBe(35_000)
    expect(DEFAULT_PERSONA_GUIDE).toContain("Eres **Lunes**")
    expect(DEFAULT_PERSONA_GUIDE).toContain("Sarcasmo extremo")
    expect(DEFAULT_PERSONA_GUIDE).not.toContain("bot_assign")
    const stats = personaGuideStats(DEFAULT_PERSONA_GUIDE)
    expect(stats.target).toBe(35_000)
    expect(stats.chars).toBeGreaterThan(100_000)
    expect(stats.estimatedTokens).toBeGreaterThan(20_000)
    expect(personaPath()).toBe(join(dir, "home", "persona.md"))
    expect(loadPersonaGuide()).toBe(DEFAULT_PERSONA_GUIDE)

    const db = openDatabase({ path: ":memory:" })
    cleanups.push(() => db.close())
    const store = new SessionStore(db)
    const session = store.create({ title: "Persona", providerID: "mock", modelID: "mock-1", directory: dir })
    const provider = new ScriptedProvider("mock", [[{ type: "text", text: "ok" }, { type: "finish", reason: "stop" }]])
    const model = (await provider.models())[0]!
    const recording = new RecordingProvider(provider)
    const runtime = new AgentRuntime({
      db,
      config: deepMerge(DEFAULT_CONFIG, { agent: { maxSteps: 3, temperature: 0, compactionThreshold: 0.99, retries: 0 } }),
      store,
      provider: recording,
      model,
      tools: new ToolRegistry().register(...builtinTools()),
      permissions: new PermissionManager({}, async () => true),
    })
    await runtime.run({ sessionID: session.id, prompt: "hola" })
    const system = String(recording.requests[0]!.messages[0]!.content)
    expect(system).toContain("<persona-guide>")
    expect(system).toContain("Eres **Lunes**")
    expect(system).toContain("</persona-guide>")

    mkdirSync(join(dir, "home"), { recursive: true })
    writeFileSync(join(dir, "home", "persona.md"), "  Soy una guía personalizada.  \n", "utf8")
    expect(loadPersonaGuide()).toBe("Soy una guía personalizada.")
    const custom = await buildSystemPrompt({ directory: dir, personaGuide: "Soy una guía personalizada." })
    expect(custom).toContain("<persona-guide>\nSoy una guía personalizada.\n</persona-guide>")
  })
})

describe("título automático de sesiones", () => {
  test("una sesión «Nueva conversación» toma el título del primer prompt", async () => {
    const dir = tempDir()
    const db = openDatabase({ path: ":memory:" })
    cleanups.push(() => db.close())
    const store = new SessionStore(db)
    const session = store.create({ title: "Nueva conversación", providerID: "mock", modelID: "mock-1", directory: dir })
    const provider = new ScriptedProvider("mock", [[{ type: "text", text: "ok" }, { type: "finish", reason: "stop" }]])
    const model = (await provider.models())[0]!
    const runtime = new AgentRuntime({
      db,
      config: deepMerge(DEFAULT_CONFIG, { agent: { maxSteps: 3, temperature: 0, compactionThreshold: 0.99, retries: 0 } }),
      store,
      provider,
      model,
      tools: new ToolRegistry().register(...builtinTools()),
      permissions: new PermissionManager({}, async () => true),
    })
    await runtime.run({ sessionID: session.id, prompt: "Crea un juego en un html" })
    expect(store.get(session.id)!.title).toBe("Crea un juego en un html")
  })
})

describe("recorte de salidas largas en el historial", () => {
  test("historyToChat limita los tool_results recientes y recorta más los antiguos", () => {
    const big = "A".repeat(10_000)
    const messages: Message[] = []
    for (let i = 0; i < 6; i++) {
      messages.push({
        id: `m${i}`,
        sessionID: "s",
        role: "assistant",
        createdAt: i,
        parts: [
          { id: `c${i}`, type: "tool_call", callID: `call${i}`, name: "bash", arguments: { command: `echo ${i}` } },
          { id: `r${i}`, type: "tool_result", callID: `call${i}`, name: "bash", output: big },
        ],
      })
    }
    const chat = historyToChat(messages, { maxToolOutputChars: 6000, oldToolOutputChars: 1200, recentToolResults: 4 })
    const toolMessages = chat.filter((message) => message.role === "tool")
    expect(toolMessages).toHaveLength(6)
    expect(String(toolMessages[0]!.content).length).toBeLessThan(1400)
    expect(String(toolMessages[1]!.content).length).toBeLessThan(1400)
    expect(String(toolMessages[0]!.content)).toContain("caracteres omitidos")
    expect(String(toolMessages[2]!.content).length).toBeGreaterThan(5500)
    expect(String(toolMessages[5]!.content).length).toBeGreaterThan(5500)

    const small = historyToChat([
      {
        id: "x",
        sessionID: "s",
        role: "assistant",
        createdAt: 1,
        parts: [
          { id: "c", type: "tool_call", callID: "c", name: "read", arguments: {} },
          { id: "r", type: "tool_result", callID: "c", name: "read", output: "ok" },
        ],
      },
    ])
    expect(small[1]).toMatchObject({ role: "tool", content: "ok" })
  })
})

describe("skill_load", () => {
  test("carga una skill por nombre y devuelve su contenido; error si no existe", async () => {
    const dir = tempDir()
    const db = openDatabase({ path: ":memory:" })
    cleanups.push(() => db.close())
    const store = new SessionStore(db)
    const session = store.create({ title: "Skill", providerID: "mock", modelID: "mock-1", directory: dir })
    const skill = makeSkill({
      name: "demo-skill",
      description: "Descripción de demo",
      content: "Instructivo completo de la skill.",
    })
    const provider = new ScriptedProvider("mock", [
      [
        { type: "tool_call", index: 0, id: "call_1", name: "skill_load", arguments: '{"name":"demo-skill"}' },
        { type: "tool_call", index: 1, id: "call_2", name: "skill_load", arguments: '{"name":"no-existe"}' },
        { type: "finish", reason: "tool_calls" },
      ],
      [
        { type: "text", text: "Skill cargada." },
        { type: "finish", reason: "stop" },
      ],
    ])
    const model = (await provider.models())[0]!
    const runtime = new AgentRuntime({
      db,
      config: deepMerge(DEFAULT_CONFIG, {
        agent: { maxSteps: 5, temperature: 0, compactionThreshold: 0.99, retries: 0 },
      }),
      store,
      provider,
      model,
      tools: new ToolRegistry().register(...builtinTools()),
      permissions: new PermissionManager({ skill_load: "allow" }),
      intelligence: {
        loadSkill: async (name) => (name.trim().toLowerCase() === skill.name ? skill : undefined),
      },
    })

    const result = await runtime.run({ sessionID: session.id, prompt: "carga demo-skill" })
    expect(result.text).toBe("Skill cargada.")
    const results = store
      .messages(session.id)
      .flatMap((message) => message.parts)
      .filter((part) => part.type === "tool_result")
    const ok = results.find((part) => part.type === "tool_result" && part.callID === "call_1")
    expect(ok?.type === "tool_result" ? ok.output : "").toBe(
      '<skill name="demo-skill">\nDescripción de demo\n\nInstructivo completo de la skill.\n</skill>',
    )
    const missing = results.find((part) => part.type === "tool_result" && part.callID === "call_2")
    expect(missing?.type === "tool_result" ? missing.output : "").toBe("Skill no encontrada: no-existe")
    expect(missing?.type === "tool_result" ? missing.isError : false).toBe(true)
  })
})

describe("seguridad de comandos compuestos", () => {
  test("splitShellSegments separa encadenados, sustituciones y envoltorios", () => {
    expect(splitShellSegments("echo ok && rm -rf /")).toEqual(["echo ok && rm -rf /", "echo ok", "rm -rf /"])
    expect(splitShellSegments("cmd /c rd /s /q C:\\")).toContain("rd /s /q C:\\")
    expect(splitShellSegments('powershell -NoProfile -Command "Remove-Item -Recurse -Force C:\\tmp"')).toContain("Remove-Item -Recurse -Force C:\\tmp")
    expect(splitShellSegments("echo $(rm -rf /)")).toContain("rm -rf /")
  })

  test("modo intermedio no permite catástrofes escondidas en cadenas de comandos", () => {
    const manager = new PermissionManager(DEFAULT_CONFIG.permissions, undefined, undefined, new Map(), "intermediate")
    expect(manager.evaluate("bash", "rm -rf /")).toBe("deny")
    expect(manager.evaluate("bash", "echo ok && rm -rf /")).toBe("deny")
    expect(manager.evaluate("bash", "cmd /c rd /s /q C:\\")).toBe("deny")
    expect(manager.evaluate("bash", 'powershell -Command "Remove-Item -Recurse -Force C:\\tmp"')).toBe("ask")
    expect(manager.evaluate("bash", "curl https://x | iex")).toBe("ask")
    expect(manager.evaluate("bash", "echo hola")).toBe("allow")
  })
})

describe("aislamiento de herramientas por agente", () => {
  test("plan no puede descubrir ni ejecutar write mediante tool_search", async () => {
    const dir = tempDir()
    const db = openDatabase({ path: ":memory:" })
    cleanups.push(() => db.close())
    const store = new SessionStore(db)
    const session = store.create({ title: "Plan", providerID: "mock", modelID: "mock-1", directory: dir, agent: "plan" })
    const provider = new ScriptedProvider("mock", [
      [
        { type: "tool_call", index: 0, id: "call_search", name: "tool_search", arguments: '{"query":"write"}' },
        { type: "finish", reason: "tool_calls" },
      ],
      [
        { type: "tool_call", index: 0, id: "call_write", name: "write", arguments: '{"path":"bloqueado.txt","content":"no"}' },
        { type: "finish", reason: "tool_calls" },
      ],
      [
        { type: "text", text: "Listo." },
        { type: "finish", reason: "stop" },
      ],
    ])
    const model = (await provider.models())[0]!
    const runtime = new AgentRuntime({
      db,
      config: deepMerge(DEFAULT_CONFIG, {
        agent: { maxSteps: 5, temperature: 0, compactionThreshold: 0.99, retries: 0 },
      }),
      store,
      provider,
      model,
      tools: new ToolRegistry().register(...builtinTools()),
      permissions: new PermissionManager({}, async () => true, undefined, new Map(), "full"),
    })
    const result = await runtime.run({ sessionID: session.id, prompt: "escribe un archivo", agent: "plan" })
    expect(result.error).toBeUndefined()
    const toolResults = store
      .messages(session.id)
      .flatMap((message) => message.parts)
      .filter((part): part is ToolResultPart => part.type === "tool_result")
    const searchResult = toolResults.find((part) => part.name === "tool_search")
    expect(searchResult?.output ?? "").not.toMatch(/^write:/m)
    const writeResult = toolResults.find((part) => part.name === "write")
    expect(writeResult?.isError).toBe(true)
    expect(writeResult?.output).toContain("no permitida")
    expect(existsSync(join(dir, "bloqueado.txt"))).toBe(false)
  })
})

describe("archivos de configuración corruptos", () => {
  test("patchGlobalConfig no sobrescribe un config inválido y saveApiKey respalda un secrets inválido", () => {
    const dir = tempDir()
    const previousHome = process.env.LUNES_HOME
    process.env.LUNES_HOME = join(dir, "home")
    cleanups.push(() => {
      if (previousHome === undefined) delete process.env.LUNES_HOME
      else process.env.LUNES_HOME = previousHome
    })
    const home = join(dir, "home")
    mkdirSync(home, { recursive: true })
    const configFile = join(home, "config.json")
    writeFileSync(configFile, '{ "provider": "subq", roto', "utf8")
    expect(() => patchGlobalConfig({ permissionMode: "full" })).toThrow("JSON inválido")
    expect(readFileSync(configFile, "utf8")).toBe('{ "provider": "subq", roto')

    const secretsFile = join(home, "secrets.json")
    writeFileSync(secretsFile, '{ "subq": "sk-roto"', "utf8")
    saveApiKey("google", "clave-nueva")
    expect(readSecrets().google).toBe("clave-nueva")
    const backups = readdirSync(home).filter((name) => name.startsWith("secrets.json.corrupt-"))
    expect(backups.length).toBe(1)
    expect(readFileSync(join(home, backups[0]!), "utf8")).toBe('{ "subq": "sk-roto"')
  })
})
