import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
setDefaultTimeout(30_000)
import { existsSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  DEFAULT_CONFIG,
  ScriptedProvider,
  deepMerge,
  openDatabase,
  type ChatRequest,
  type LunesConfig,
  type Provider,
} from "@lunes/core"
import { LunesApp } from "../src"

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

function makeWorkspace(overrides: Partial<LunesConfig> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "lunes-app-mem-"))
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
    permissions: { read: "allow", write: "allow", bash: "allow" },
    skills: { autoCreate: false, approval: "manual", paths: [], minOccurrences: 2, curatorIntervalHours: 6 },
    kanban: { enabled: false, intervalMs: 50, concurrency: 1, maxAttempts: 2, dispatcherAgent: "build" },
    agent: { maxSteps: 6, temperature: 0, compactionThreshold: 0.99, retries: 0 },
    ...overrides,
  })
  return { dir, config }
}

const assistantTurn = (toolName: string, args: Record<string, unknown>): Array<Array<import("@lunes/core").ProviderChunk>> => [
  [
    { type: "tool_call", index: 0, id: `call_${toolName}`, name: toolName, arguments: JSON.stringify(args) },
    { type: "usage", usage: { input: 100, output: 10 } },
    { type: "finish", reason: "tool_calls" },
  ],
  [
    { type: "text", text: "Listo." },
    { type: "usage", usage: { input: 120, output: 5 } },
    { type: "finish", reason: "stop" },
  ],
]

describe("memoria entre sesiones y auto-creación de skills", () => {
  test("un hecho guardado en una conversación se inyecta en la siguiente sesión", async () => {
    const { dir, config } = makeWorkspace()
    const scripted = new ScriptedProvider("mock", [
      [{ type: "text", text: "Lo recordaré." }, { type: "finish", reason: "stop" }],
      [{ type: "text", text: "Tu color favorito es el verde." }, { type: "finish", reason: "stop" }],
    ])
    const recording = new RecordingProvider(scripted)
    const db = openDatabase({ path: join(dir, "app.db") })
    cleanups.push(() => db.close())
    const app = await LunesApp.create({ directory: dir, config, database: db, provider: recording, startMcp: false, startKanban: false })
    cleanups.push(() => app.close())

    const first = app.createSession({ title: "Sesión A" })
    const firstRun = await app.runPrompt({ sessionID: first.id, prompt: "Recuerda que mi color favorito es el verde." })
    expect(firstRun.text).toBe("Lo recordaré.")

    const stored = app.memory.list({ kind: "memory" })
    expect(stored.map((entry) => entry.content).join("\n")).toContain("mi color favorito es el verde")
    expect(await Bun.file(join(dir, "home", "memory", "memory.md")).text()).toContain("mi color favorito es el verde")

    const second = app.createSession({ title: "Sesión B" })
    const secondRun = await app.runPrompt({ sessionID: second.id, prompt: "¿Cuál es mi color favorito?" })
    expect(secondRun.text).toBe("Tu color favorito es el verde.")
    const systemB = String(recording.requests[1]!.messages[0]!.content)
    expect(systemB).toContain("<memory>")
    expect(systemB).toContain("mi color favorito es el verde")
  })

  test("tras dos tareas similares en sesiones distintas se crea una skill nueva sin aprobación manual", async () => {
    const { dir, config } = makeWorkspace({
      skills: { autoCreate: true, approval: "auto", paths: [], minOccurrences: 2, curatorIntervalHours: 6 },
    })
    await Bun.write(join(dir, "hola.txt"), "contenido de prueba")
    const scripted = new ScriptedProvider("mock", [
      ...assistantTurn("read", { path: "hola.txt" }),
      ...assistantTurn("read", { path: "hola.txt" }),
    ])
    const db = openDatabase({ path: join(dir, "app.db") })
    cleanups.push(() => db.close())
    const app = await LunesApp.create({ directory: dir, config, database: db, provider: scripted, startMcp: false, startKanban: false })
    cleanups.push(() => app.close())

    const prompA = app.createSession({ title: "A" })
    const resultA = await app.runPrompt({ sessionID: prompA.id, prompt: "Revisa el archivo hola.txt y resume su contenido" })
    expect(resultA.text).toBe("Listo.")
    expect(app.curator.stats().signals).toBe(1)
    expect(app.skills.list({ status: "active" }).filter((skill) => skill.scope === "auto")).toHaveLength(0)

    const prompB = app.createSession({ title: "B" })
    const resultB = await app.runPrompt({ sessionID: prompB.id, prompt: "Revisa el archivo hola.txt y resume su contenido" })
    expect(resultB.text).toBe("Listo.")
    expect(app.curator.stats().signals).toBe(2)
    expect(app.curator.stats().approved).toBeGreaterThanOrEqual(1)
    const created = app.skills.list({ status: "active" }).find((skill) => skill.scope === "auto")
    expect(created).toBeTruthy()
    expect(created!.name.length).toBeGreaterThan(1)
    expect(existsSync(join(dir, "home", "skills", created!.name, "SKILL.md"))).toBe(true)
    // La skill recién creada ya está anunciada a la siguiente sesión.
    expect(app.skills.list({ status: "active" }).map((skill) => skill.name)).toContain(created!.name)
  })
})
