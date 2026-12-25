import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  AgentRuntime,
  McpClient,
  OpenAICompatibleProvider,
  PermissionDeniedError,
  PermissionManager,
  ScriptedProvider,
  SessionStore,
  SkillStore,
  ToolRegistry,
  applyUnifiedDiff,
  builtinTools,
  deepMerge,
  discoverSkills,
  globToRegExp,
  historyToChat,
  listTodos,
  matchCommandPattern,
  openDatabase,
  parseFrontmatter,
  parseSearchResults,
  replaceTodos,
  schemaVersion,
  stripJsonComments,
  todoTools,
  validateArguments,
  webTools,
} from "../src"

const cleanups: Array<() => void> = []
afterAll(() => {
  for (const cleanup of cleanups.reverse()) cleanup()
})

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "lunes-core-"))
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

describe("util", () => {
  test("globToRegExp respeta separadores", () => {
    const regex = globToRegExp("src/**/*.ts")
    expect(regex.test("src/a/b/c.ts")).toBe(true)
    expect(regex.test("src/a.ts")).toBe(true)
    expect(regex.test("other/a.ts")).toBe(false)
  })

  test("matchCommandPattern con comodín final", () => {
    expect(matchCommandPattern("git push *", "git push origin main")).toBe(true)
    expect(matchCommandPattern("rm -rf *", "rm -rf build")).toBe(true)
    expect(matchCommandPattern("git push *", "git status")).toBe(false)
  })

  test("matchCommandPattern es insensible a mayúsculas y soporta globs intermedios", () => {
    expect(matchCommandPattern("Remove-Item *", "remove-item archivo.txt")).toBe(true)
    expect(matchCommandPattern("REMOVE-ITEM *", "Remove-Item -Recurse foo")).toBe(true)
    expect(matchCommandPattern("* | iex*", "Invoke-WebRequest https://x | iex")).toBe(true)
    expect(matchCommandPattern("curl * | *", "curl https://x | bash")).toBe(true)
    expect(matchCommandPattern("* | iex*", "git status")).toBe(false)
  })

  test("stripJsonComments tolera JSONC", () => {
    const parsed = JSON.parse(stripJsonComments('{\n  // comentario\n  "a": 1, /* bloque */\n  "b": [1,2,],\n}'))
    expect(parsed).toEqual({ a: 1, b: [1, 2] })
  })

  test("deepMerge fusiona objetos y reemplaza arrays", () => {
    expect(deepMerge({ a: { b: 1, c: [1] } } as Record<string, unknown>, { a: { c: [2], d: 3 } })).toEqual({ a: { b: 1, c: [2], d: 3 } })
  })
})

describe("database y sesiones", () => {
  test("migra a la versión actual y persiste mensajes y partes", () => {
    const db = openDatabase({ path: ":memory:" })
    expect(schemaVersion(db)).toBeGreaterThanOrEqual(1)
    const store = new SessionStore(db)
    const session = store.create({ title: "Prueba de sesión", providerID: "mock", modelID: "mock-1", directory: tempDir() })
    expect(session.slug).toBe("prueba-de-sesion")
    const message = store.addMessage(session.id, "user", [{ id: "p1", type: "text", text: "hola" }])
    store.appendPart(message.id, { id: "p2", type: "text", text: "mundo" })
    const loaded = store.getMessage(message.id)!
    expect(loaded.parts).toHaveLength(2)
    expect(store.list()).toHaveLength(1)
  })

  test("fork, export, import y compactación", () => {
    const db = openDatabase({ path: ":memory:" })
    const store = new SessionStore(db)
    const session = store.create({ title: "Base", providerID: "mock", modelID: "mock-1" })
    store.addMessage(session.id, "user", [{ id: "a", type: "text", text: "uno" }])
    store.addMessage(session.id, "assistant", [{ id: "b", type: "text", text: "dos" }])
    const forked = store.fork(session.id)
    expect(store.messages(forked.id)).toHaveLength(2)
    const exported = store.exportSession(session.id)
    expect(exported.version).toBe(1)
    const imported = store.importSession(exported)
    expect(store.messages(imported.id)).toHaveLength(2)
    store.compact(session.id, "resumen", "mock", "mock-1")
    const history = store.history(session.id)
    expect(history).toHaveLength(1)
    expect(history[0]!.metadata?.compaction).toBe(true)
  })
})

describe("permisos", () => {
  test("allow, deny y ask con aprobación", async () => {
    const manager = new PermissionManager(
      {
        read: "allow",
        bash: [{ pattern: "rm -rf *", action: "deny" }, { pattern: "*", action: "ask" }],
      },
      async () => true,
    )
    await expect(manager.check({ sessionID: "s", tool: "read", pattern: "a.txt", description: "leer" })).resolves.toBeTruthy()
    await expect(manager.check({ sessionID: "s", tool: "bash", pattern: "rm -rf /", description: "borrar" })).rejects.toBeInstanceOf(PermissionDeniedError)
    await expect(manager.check({ sessionID: "s", tool: "bash", pattern: "git status", description: "git" })).resolves.toBeTruthy()
  })

  test("sin asker, ask se deniega", async () => {
    const manager = new PermissionManager({ write: "ask" })
    await expect(manager.check({ sessionID: "s", tool: "write", pattern: "x", description: "x" })).rejects.toBeInstanceOf(PermissionDeniedError)
  })
})

describe("herramientas de archivos", () => {
  let dir: string
  const ctx = () =>
    ({
      sessionID: "s",
      messageID: "m",
      directory: dir,
      abort: new AbortController().signal,
      agent: "build",
      askPermission: async () => true,
      progress: () => {},
    }) as const

  test("write, read, edit, grep, glob y patch", async () => {
    dir = tempDir()
    const registry = new ToolRegistry().register(...builtinTools())
    const write = registry.get("write")!
    const read = registry.get("read")!
    await write.execute({ path: "src/hola.txt", content: "línea uno\nlínea dos\n" }, ctx() as any)
    const readResult = await read.execute({ path: "src/hola.txt" }, ctx() as any)
    expect(readResult.output).toContain("1| línea uno")
    const edit = registry.get("edit")!
    const edited = await edit.execute({ path: "src/hola.txt", oldString: "dos", newString: "tres" }, ctx() as any)
    expect(edited.isError).toBeFalsy()
    const grep = registry.get("grep")!
    expect((await grep.execute({ pattern: "tres", path: "src" }, ctx() as any)).output).toContain("hola.txt:2")
    const glob = registry.get("glob")!
    expect((await glob.execute({ pattern: "**/*.txt" }, ctx() as any)).output).toContain("src/hola.txt")
    const patch = registry.get("patch")!
    const diff = ["--- a/src/hola.txt", "+++ b/src/hola.txt", "@@ -1,2 +1,2 @@", " línea uno", "-línea tres", "+línea cuatro"].join("\n")
    const patched = await patch.execute({ diff }, ctx() as any)
    expect(patched.isError).toBeFalsy()
    expect((await read.execute({ path: "src/hola.txt" }, ctx() as any)).output).toContain("cuatro")
  })

  test("bash devuelve salida y código", async () => {
    const registry = new ToolRegistry().register(...builtinTools())
    const bash = registry.get("bash")!
    const result = await bash.execute({ command: "Write-Output hola-desde-shell" }, ctx() as any)
    expect(result.output).toContain("hola-desde-shell")
  }, 90_000)

  test("validateArguments detecta faltantes", () => {
    const errors = validateArguments(
      { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
      { other: 1 },
    )
    expect(errors.join(" ")).toContain("path")
  })

  test("applyUnifiedDiff rechaza contexto inválido", () => {
    const dir = tempDir()
    Bun.write(join(dir, "x.txt"), "a\nb\n")
    expect(() => applyUnifiedDiff("--- a/x.txt\n+++ b/x.txt\n@@ -1,1 +1,1 @@\n-zzz\n+yyy", dir)).toThrow()
  })
})

describe("proveedor OpenAI-compatible", () => {
  test("parsea SSE con texto, razonamiento, tool calls y uso", async () => {
    const server = Bun.serve({
      port: 0,
      async fetch(request) {
        if (request.method === "GET") {
          return Response.json({ data: [{ id: "m1" }, { id: "remoto-2" }] })
        }
        const body = (await request.json()) as { stream?: boolean }
        if (!body.stream) return new Response("{}", { headers: { "content-type": "application/json" } })
        const chunks = [
          `data: {"choices":[{"delta":{"reasoning_content":"pienso "}}]}\n\n`,
          `data: {"choices":[{"delta":{"content":"hola "}}]}\n\n`,
          `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"read","arguments":"{\\"path\\":"}}]}}]}\n\n`,
          `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"a.txt\\"}"}}]}}]}\n\n`,
          `data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}],"usage":{"prompt_tokens":10,"completion_tokens":5}}\n\n`,
          "data: [DONE]\n\n",
        ]
        return new Response(chunks.join(""), { headers: { "content-type": "text/event-stream" } })
      },
    })
    cleanups.push(() => server.stop())
    process.env.LUNES_TEST_KEY = "test-key"
    const provider = new OpenAICompatibleProvider({
      id: "test",
      name: "Test",
      kind: "openai-compatible",
      baseURL: `http://127.0.0.1:${server.port}`,
      apiKeyEnv: "LUNES_TEST_KEY",
      models: { "m1": { name: "M1" } },
    })
    const chunks = []
    for await (const chunk of provider.stream({ model: "m1", messages: [{ role: "user", content: "hola" }] })) chunks.push(chunk)
    expect(chunks.filter((chunk) => chunk.type === "reasoning")).toHaveLength(1)
    expect(chunks.filter((chunk) => chunk.type === "text")).toHaveLength(1)
    const calls = chunks.filter((chunk) => chunk.type === "tool_call") as Array<{ name?: string; arguments?: string }>
    expect(calls.map((call) => call.name).filter(Boolean)).toEqual(["read"])
    expect(calls.map((call) => call.arguments).join("")).toBe('{"path":"a.txt"}')
    expect(chunks.find((chunk) => chunk.type === "usage")).toEqual({ type: "usage", usage: { input: 10, output: 5, reasoning: undefined, cacheRead: undefined } })
    const models = await provider.models()
    expect(models.map((model) => model.id)).toContain("m1")
  })

  test("historyToChat empareja tool calls con resultados", () => {
    const chat = historyToChat([
      {
        id: "m1",
        sessionID: "s",
        role: "assistant",
        createdAt: 1,
        parts: [
          { id: "p1", type: "text", text: "voy" },
          { id: "p2", type: "tool_call", callID: "c1", name: "read", arguments: { path: "a" } },
          { id: "p3", type: "tool_result", callID: "c1", name: "read", output: "contenido" },
        ],
      },
    ])
    expect(chat[0]!.toolCalls?.[0]!.name).toBe("read")
    expect(chat[1]).toMatchObject({ role: "tool", toolCallID: "c1", content: "contenido" })
  })

  test("timeout de petición al proveedor", async () => {
    const server = Bun.serve({
      port: 0,
      async fetch() {
        await new Promise((resolve) => setTimeout(resolve, 400))
        return new Response("data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } })
      },
    })
    cleanups.push(() => server.stop())
    process.env.LUNES_TIMEOUT_KEY = "test-key"
    const provider = new OpenAICompatibleProvider(
      { id: "t", name: "T", kind: "openai-compatible", baseURL: `http://127.0.0.1:${server.port}`, apiKeyEnv: "LUNES_TIMEOUT_KEY" },
      { timeoutMs: 80, retries: 0 },
    )
    const chunks = []
    for await (const chunk of provider.stream({ model: "m", messages: [{ role: "user", content: "hola" }] })) chunks.push(chunk)
    const error = chunks.find((chunk) => chunk.type === "error") as { error: string } | undefined
    expect(error?.error).toContain("Timeout")
  })
})

describe("agente", () => {
  test("ejecuta tool calling y persiste la conversación", async () => {
    const dir = tempDir()
    const db = openDatabase({ path: ":memory:" })
    const store = new SessionStore(db)
    const session = store.create({ title: "Agente", providerID: "mock", modelID: "mock-1", directory: dir })
    const provider = new ScriptedProvider("mock", [
      [
        { type: "tool_call", index: 0, id: "call_1", name: "write", arguments: '{"path":"salida.txt","content":"creado por LUNES"}' },
        { type: "usage", usage: { input: 100, output: 20 } },
        { type: "finish", reason: "tool_calls" },
      ],
      [
        { type: "text", text: "Archivo creado." },
        { type: "usage", usage: { input: 120, output: 10 } },
        { type: "finish", reason: "stop" },
      ],
    ])
    const model = (await provider.models())[0]!
    const runtime = new AgentRuntime({
      db,
      config: {
        agent: { maxSteps: 5, temperature: 0, compactionThreshold: 0.99, retries: 1 },
      } as any,
      store,
      provider,
      model,
      tools: new ToolRegistry().register(...builtinTools()),
      permissions: new PermissionManager({ write: "allow" }),
    })
    const result = await runtime.run({ sessionID: session.id, prompt: "crea el archivo" })
    expect(result.steps).toBe(2)
    expect(result.text).toBe("Archivo creado.")
    expect(await Bun.file(join(dir, "salida.txt")).text()).toBe("creado por LUNES")
    const messages = store.messages(session.id)
    expect(messages.filter((message) => message.role === "assistant")).toHaveLength(2)
    const toolResult = messages[1]!.parts.find((part) => part.type === "tool_result")!
    expect(toolResult.output).toContain("Archivo escrito")
  })
})

describe("websearch y todos", () => {
  test("parseSearchResults extrae título, URL y resumen", () => {
    const html = `<a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fdoc&rut=x">Ejemplo <b>Doc</b></a><a class="result__snippet" href="//duckduckgo.com/l/?uddg=x">Resumen uno</a>`
    expect(parseSearchResults(html)).toEqual([{ title: "Ejemplo Doc", url: "https://example.com/doc", snippet: "Resumen uno" }])
  })

  test("websearch consulta el buscador y formatea resultados", async () => {
    const server = Bun.serve({
      port: 0,
      fetch(request) {
        const url = new URL(request.url)
        if (url.pathname !== "/html/") return new Response("nope", { status: 404 })
        const target = encodeURIComponent("https://lunes.test/a")
        return new Response(
          `<a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=${target}">L.U.N.E.S.</a><a class="result__snippet">Agente personal</a>`,
          { headers: { "content-type": "text/html; charset=utf-8" } },
        )
      },
    })
    cleanups.push(() => server.stop())
    const search = webTools({ searchBaseURL: `http://127.0.0.1:${server.port}` }).find((tool) => tool.id === "websearch")!
    const ctx = { sessionID: "s", messageID: "m", directory: ".", abort: new AbortController().signal, agent: "build", askPermission: async () => true, progress: () => {} }
    const result = await search.execute({ query: "lunes agente", limit: 3 }, ctx)
    expect(result.isError).toBeFalsy()
    expect(result.output).toContain("https://lunes.test/a")
    expect(result.output).toContain("L.U.N.E.S.")
    expect(result.output).toContain("Agente personal")
  })

  test("todo_write y todo_read persisten por sesión", async () => {
    const db = openDatabase({ path: ":memory:" })
    const tools = todoTools(db)
    const write = tools.find((tool) => tool.id === "todo_write")!
    const read = tools.find((tool) => tool.id === "todo_read")!
    const ctx = { sessionID: "s1", messageID: "m", directory: ".", abort: new AbortController().signal, agent: "build", askPermission: async () => true, progress: () => {} }
    await write.execute({ todos: [{ content: "Leer el código", status: "completed" }, { content: "Escribir el fix", status: "in_progress", priority: "high" }] }, ctx)
    const result = await read.execute({}, ctx)
    expect(result.output).toContain("[x] (medium) Leer el código")
    expect(result.output).toContain("[~] (high) Escribir el fix")
    expect(listTodos(db, "s1")).toHaveLength(2)
    replaceTodos(db, "s1", [{ content: "Solo uno" }])
    expect(listTodos(db, "s1").map((item) => item.content)).toEqual(["Solo uno"])
    const other = await read.execute({}, { ...ctx, sessionID: "s2" })
    expect(other.output).toContain("no tiene tareas")
    db.close()
  })
})

describe("skills", () => {
  test("parsea frontmatter y listas", () => {
    const parsed = parseFrontmatter('---\nname: demo\ndescription: "Una skill"\nallowed-tools:\n  - read\n  - grep\n---\nPaso 1')
    expect(parsed.frontmatter.name).toBe("demo")
    expect(parsed.frontmatter.description).toBe("Una skill")
    expect(parsed.frontmatter["allowed-tools"]).toEqual(["read", "grep"])
    expect(parsed.body).toBe("Paso 1")
  })

  test("discoverSkills: ~/.lunes/skills y rutas extra son scope global; <proyecto>/.lunes/skills es project", async () => {
    const dir = tempDir()
    const previousHome = process.env.LUNES_HOME
    process.env.LUNES_HOME = join(dir, ".lunes")
    const writeSkill = (root: string, name: string, description: string) => {
      mkdirSync(join(root, name), { recursive: true })
      writeFileSync(join(root, name, "SKILL.md"), `---\nname: ${name}\ndescription: ${description}\n---\nHola`)
    }
    writeSkill(join(dir, ".lunes", "skills"), "global-demo", "Global")
    writeSkill(join(dir, "proyecto", ".lunes", "skills"), "project-demo", "Proyecto")
    writeSkill(join(dir, "extra"), "extra-demo", "Extra")
    const db = openDatabase({ path: ":memory:" })
    try {
      const store = new SkillStore(db)
      const found = await discoverSkills({ directory: join(dir, "proyecto"), store, extraPaths: [join(dir, "extra")] })
      const scopes = Object.fromEntries(found.map((skill) => [skill.name, skill.scope]))
      expect(scopes["global-demo"]).toBe("global")
      expect(scopes["extra-demo"]).toBe("global")
      expect(scopes["project-demo"]).toBe("project")
    } finally {
      db.close()
      if (previousHome === undefined) delete process.env.LUNES_HOME
      else process.env.LUNES_HOME = previousHome
    }
  })
})

describe("MCP stdio", () => {
  test("conecta, lista tools y ejecuta", async () => {
    const client = new McpClient("fixture", {
      type: "local",
      command: ["bun", join(import.meta.dir, "fixtures", "mcp-echo-server.ts")],
      timeout: 10_000,
    })
    await client.connect()
    expect(client.status.status).toBe("connected")
    expect(client.status.tools).toEqual(["echo", "add_tool"])
    const definitions = client.toToolDefinitions()
    expect(definitions[0]!.id).toBe("mcp_fixture_echo")
    const result = await definitions[0]!.execute({ text: "hola" }, {} as any)
    expect(result.output).toBe("echo: hola")
    expect(client.toPromptIndex()[0]!.name).toBe("saludo")
    await client.close()
  })

  test("notificación tools/list_changed refresca las herramientas y avisa", async () => {
    let changed = 0
    const client = new McpClient(
      "fixture",
      { type: "local", command: ["bun", join(import.meta.dir, "fixtures", "mcp-echo-server.ts")], timeout: 10_000 },
      undefined,
      () => changed++,
    )
    await client.connect()
    expect(client.status.tools).toEqual(["echo", "add_tool"])
    const addTool = client.toToolDefinitions().find((tool) => tool.id === "mcp_fixture_add_tool")!
    const result = await addTool.execute({}, {} as any)
    expect(result.output).toBe("herramienta extra añadida")
    const start = Date.now()
    while (!client.status.tools.includes("extra") && Date.now() - start < 3000) await new Promise((resolve) => setTimeout(resolve, 20))
    expect(client.status.tools).toContain("extra")
    expect(changed).toBeGreaterThanOrEqual(1)
    expect(client.toToolDefinitions().map((tool) => tool.id)).toContain("mcp_fixture_extra")
    await client.close()
  })
})
