import { afterAll, describe, expect, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DEFAULT_CONFIG, ScriptedProvider, deepMerge, openDatabase, type ChatRequest, type LunesConfig, type Provider } from "@lunes/core"
import { LunesApp, activateMatchingSkills, parseMcpServerInput } from "../src"

const cleanups: Array<() => void> = []
afterAll(() => {
  for (const cleanup of cleanups.reverse()) cleanup()
})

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

async function makeApp() {
  const dir = mkdtempSync(join(tmpdir(), "lunes-app-"))
  const previousHome = process.env.LUNES_HOME
  process.env.LUNES_HOME = join(dir, "home")
  cleanups.push(() => {
    if (previousHome === undefined) delete process.env.LUNES_HOME
    else process.env.LUNES_HOME = previousHome
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  })
  const config: LunesConfig = deepMerge(DEFAULT_CONFIG, {
    provider: "mock",
    model: "mock-1",
    providers: { mock: { id: "mock", name: "Mock", kind: "mock", enabled: true } },
    permissions: { write: "allow", read: "allow" },
    skills: { autoCreate: false, approval: "manual", paths: [], minOccurrences: 2, curatorIntervalHours: 6 },
    kanban: { enabled: false, intervalMs: 50, concurrency: 1, maxAttempts: 2, dispatcherAgent: "build" },
    agent: { maxSteps: 4, temperature: 0, compactionThreshold: 0.99, retries: 0 },
  })
  const recording = new RecordingProvider(new ScriptedProvider("mock", [[{ type: "text", text: "listo" }, { type: "finish", reason: "stop" }]]))
  const db = openDatabase({ path: join(dir, "app.db") })
  cleanups.push(() => db.close())
  const app = await LunesApp.create({ directory: dir, config, database: db, provider: recording, startMcp: false, startKanban: false })
  cleanups.push(() => app.close())
  return { app, recording, dir }
}

describe("composición", () => {
  test("el system prompt incluye identidad, memoria y skills activas", async () => {
    const { app, recording, dir } = await makeApp()
    await Bun.write(join(dir, "home", "skills", "demo-skill", "SKILL.md"), "---\nname: demo-skill\ndescription: Skill de demostración para revisar código\n---\n# Demo\n\n1. Lee el archivo\n2. Propón el cambio\n")
    const { discoverSkills } = await import("@lunes/core")
    await discoverSkills({ directory: dir, store: app.skills })
    app.memory.save({ kind: "memory", content: "El usuario prefiere TypeScript estricto.", section: "preferencias" })
    app.memory.save({ kind: "soul", content: "Soy L.U.N.E.S., directa y precisa.", section: "identidad" })

    const session = app.createSession({ title: "Prompt" })
    const result = await app.runPrompt({ sessionID: session.id, prompt: "Usa demo-skill para revisar el código TypeScript" })
    expect(result.text).toBe("listo")
    const system = recording.requests[0]!.messages[0]!
    expect(system.role).toBe("system")
    expect(system.content).toContain("Eres L.U.N.E.S.")
    expect(system.content).toContain("demo-skill")
    expect(system.content).toContain("TypeScript estricto")
    expect(system.content).toContain("Soy L.U.N.E.S.")
    expect(app.skills.byName("demo-skill")!.usageCount).toBe(1)
  })

  test("activateMatchingSkills respeta /skill y el nombre mencionado", async () => {
    const { app } = await makeApp()
    app.skills.upsert({ name: "revisar", description: "Revisa", content: "pasos", scope: "auto" })
    app.skills.upsert({ name: "publicar", description: "Publica", content: "pasos", scope: "auto" })
    expect(activateMatchingSkills(app.skills, "por favor revisa esto").map((skill) => skill.name)).toEqual(["revisar"])
    expect(activateMatchingSkills(app.skills, "/skill publicar ahora").map((skill) => skill.name)).toEqual(["publicar"])
    expect(activateMatchingSkills(app.skills, "nada que ver")).toEqual([])
  })

  test("activateMatchingSkills entiende menciones @nombre", async () => {
    const { app } = await makeApp()
    app.skills.upsert({ name: "revisar", description: "Revisa", content: "pasos", scope: "auto" })
    app.skills.upsert({ name: "publicar", description: "Publica", content: "pasos", scope: "auto" })
    expect(activateMatchingSkills(app.skills, "usa @publicar").map((skill) => skill.name)).toEqual(["publicar"])
    expect(
      activateMatchingSkills(app.skills, "usa @revisar y @publicar")
        .map((skill) => skill.name)
        .sort(),
    ).toEqual(["publicar", "revisar"])
  })
})

describe("permisos, claves y MCP", () => {
  test("setPermissionMode cambia el modo, emite permission.mode y persiste en config.json", async () => {
    const { app, dir } = await makeApp()
    const emitted: unknown[] = []
    const off = app.bus.on("permission.mode", (event) => emitted.push(event.properties.mode))
    expect(app.permissionMode()).toBe("intermediate")
    expect(app.listPermissionModes().map((entry) => entry.id)).toEqual(["ask", "intermediate", "full"])
    expect(app.setPermissionMode("full")).toBe("full")
    expect(app.permissionMode()).toBe("full")
    expect(app.permissions.getMode()).toBe("full")
    expect(emitted).toEqual(["full"])
    const saved = JSON.parse(readFileSync(join(dir, "home", "config.json"), "utf8")) as { permissionMode?: string }
    expect(saved.permissionMode).toBe("full")
    expect(() => app.setPermissionMode("otro" as never)).toThrow()
    off()
  })

  test("listApiKeyStatuses, setApiKey y deleteApiKey sin filtrar la clave en eventos", async () => {
    const { app } = await makeApp()
    const previous = process.env.SUBQ1_API_KEY
    delete process.env.SUBQ1_API_KEY
    try {
      const before = app.listApiKeyStatuses().find((entry) => entry.providerID === "subq")!
      expect(before).toMatchObject({
        providerID: "subq",
        providerName: "SubQ",
        envVar: "SUBQ1_API_KEY",
        configured: false,
        source: "none",
      })
      const events: Array<Record<string, unknown>> = []
      const off = app.bus.on("apikey.updated", (event) => events.push(event.properties))
      app.setApiKey("subq", "sk-secreta-123")
      expect(app.listApiKeyStatuses().find((entry) => entry.providerID === "subq")).toMatchObject({
        configured: true,
        source: "file",
      })
      expect(events[0]).toEqual({ providerID: "subq", configured: true })
      expect(JSON.stringify(events)).not.toContain("sk-secreta-123")
      expect(app.deleteApiKey("subq")).toBe(true)
      expect(app.listApiKeyStatuses().find((entry) => entry.providerID === "subq")).toMatchObject({
        configured: false,
        source: "none",
      })
      expect(events[1]).toEqual({ providerID: "subq", configured: false, removed: true })
      expect(app.deleteApiKey("subq")).toBe(false)
      expect(() => app.setApiKey("desconocido", "x")).toThrow("Proveedor desconocido: desconocido")
      off()
    } finally {
      if (previous === undefined) delete process.env.SUBQ1_API_KEY
      else process.env.SUBQ1_API_KEY = previous
    }
  })

  test("parseMcpServerInput entiende URL remota y comando local con comillas", () => {
    expect(parseMcpServerInput("docs https://mcp.ejemplo.com/mcp")).toEqual({
      name: "docs",
      config: { type: "remote", url: "https://mcp.ejemplo.com/mcp" },
    })
    expect(parseMcpServerInput('local node "mi server.js"')).toEqual({
      name: "local",
      config: { type: "local", command: ["node", "mi server.js"] },
    })
    expect(parseMcpServerInput("local node 'mi server.js' --flag")).toEqual({
      name: "local",
      config: { type: "local", command: ["node", "mi server.js", "--flag"] },
    })
    expect(() => parseMcpServerInput("solo-nombre")).toThrow()
    expect(() => parseMcpServerInput("")).toThrow()
  })
})
