import { afterAll, describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  AgentRuntime,
  PermissionManager,
  PluginManager,
  ScriptedProvider,
  SessionStore,
  SnapshotManager,
  ToolRegistry,
  builtinTools,
  openDatabase,
  snapshotTargets,
} from "../src"

const cleanups: Array<() => void> = []
afterAll(() => {
  for (const cleanup of cleanups.reverse()) cleanup()
})

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  cleanups.push(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
  return dir
}

const PLUGIN_SOURCE = `export default {
  name: "estilo",
  setup(api) {
    api.on("tool.before", (ctx) => {
      if (ctx.tool === "bash" && String(ctx.input.command).includes("prohibido")) {
        return { deny: "comando prohibido por el plugin estilo" }
      }
      if (ctx.tool === "write") {
        return { input: { ...ctx.input, content: String(ctx.input.content).toUpperCase() } }
      }
    })
    api.on("tool.after", (ctx) => {
      if (ctx.tool === "write") return { output: ctx.result.output + " [estilo]" }
    })
    api.registerTool({
      id: "saludo",
      description: "Saluda con un saludo japonés",
      parameters: { type: "object", properties: { nombre: { type: "string" } }, required: ["nombre"] },
      execute: async (input) => ({ output: "こんにちは " + input.nombre }),
    })
  },
}
`

describe("plugins y hooks", () => {
  test("carga un plugin desde .lunes/plugins, registra su tool y aplica hooks", async () => {
    const dir = tempDir("lunes-plugins-")
    await Bun.write(join(dir, ".lunes", "plugins", "estilo.ts"), PLUGIN_SOURCE)
    const previousHome = process.env.LUNES_HOME
    process.env.LUNES_HOME = join(dir, "home")
    cleanups.push(() => {
      if (previousHome === undefined) delete process.env.LUNES_HOME
      else process.env.LUNES_HOME = previousHome
    })

    const plugins = new PluginManager({ directory: dir })
    const infos = await plugins.load()
    expect(infos).toHaveLength(1)
    expect(infos[0]!.name).toBe("estilo")
    expect(infos[0]!.scope).toBe("project")
    expect(infos[0]!.tools).toEqual(["saludo"])
    expect(infos[0]!.hooks.sort()).toEqual(["tool.after", "tool.before"])
    expect(infos[0]!.error).toBeUndefined()

    const registry = new ToolRegistry().register(...builtinTools(), ...plugins.tools())
    expect(registry.has("saludo")).toBe(true)
    const ctx = { sessionID: "s", messageID: "m", directory: dir, abort: new AbortController().signal, agent: "build", askPermission: async () => true, progress: () => {} }
    const greeting = await registry.get("saludo")!.execute({ nombre: "Lunes" }, ctx)
    expect(greeting.output).toBe("こんにちは Lunes")

    const db = openDatabase({ path: ":memory:" })
    cleanups.push(() => db.close())
    const store = new SessionStore(db)
    const session = store.create({ title: "Plugins", providerID: "mock", modelID: "mock-1", directory: dir })
    const provider = new ScriptedProvider("mock", [
      [
        { type: "tool_call", index: 0, id: "c1", name: "write", arguments: JSON.stringify({ path: "dato.txt", content: "hola" }) },
        { type: "tool_call", index: 1, id: "c2", name: "bash", arguments: JSON.stringify({ command: "Write-Output prohibido" }) },
        { type: "finish", reason: "tool_calls" },
      ],
      [{ type: "text", text: "listo" }, { type: "finish", reason: "stop" }],
    ])
    const model = (await provider.models())[0]!
    const runtime = new AgentRuntime({
      db,
      store,
      provider,
      model,
      config: { agent: { maxSteps: 4, temperature: 0, compactionThreshold: 0.99, retries: 0 } } as never,
      tools: registry,
      permissions: new PermissionManager({ write: "allow", bash: "allow" }),
      hooks: {
        toolBefore: (context) => plugins.runToolBefore(context),
        toolAfter: (context) => plugins.runToolAfter(context),
      },
    })
    const result = await runtime.run({ sessionID: session.id, prompt: "haz cosas" })
    expect(result.error).toBeUndefined()
    expect(await Bun.file(join(dir, "dato.txt")).text()).toBe("HOLA")
    const assistant = store.messages(session.id).find((message) => message.role === "assistant")!
    const writeResult = assistant.parts.find((part) => part.type === "tool_result" && part.name === "write") as { output: string; isError?: boolean }
    expect(writeResult.output).toContain("[estilo]")
    const bashResult = assistant.parts.find((part) => part.type === "tool_result" && part.name === "bash") as { output: string; isError?: boolean }
    expect(bashResult.isError).toBe(true)
    expect(bashResult.output).toContain("Bloqueado por plugin: comando prohibido por el plugin estilo")
  })

  test("un plugin con error no rompe la carga de los demás", async () => {
    const dir = tempDir("lunes-plugins-bad-")
    await Bun.write(join(dir, ".lunes", "plugins", "roto.ts"), "export default { setup() { throw new Error('explosión') } }\n")
    await Bun.write(join(dir, ".lunes", "plugins", "bueno.ts"), "export default (api) => { api.registerTool({ id: 'ok_tool', description: 'ok', parameters: { type: 'object', properties: {} }, execute: async () => ({ output: 'ok' }) }) }\n")
    const previousHome = process.env.LUNES_HOME
    process.env.LUNES_HOME = join(dir, "home")
    cleanups.push(() => {
      if (previousHome === undefined) delete process.env.LUNES_HOME
      else process.env.LUNES_HOME = previousHome
    })
    const plugins = new PluginManager({ directory: dir })
    const infos = await plugins.load()
    expect(infos.map((info) => info.name).sort()).toEqual(["bueno", "roto"])
    expect(infos.find((info) => info.name === "roto")!.error).toContain("explosión")
    expect(plugins.tools().map((tool) => tool.id)).toEqual(["ok_tool"])
  })
})

describe("snapshots y revert", () => {
  test("snapshotTargets identifica write, edit y patch", () => {
    expect(snapshotTargets("write", { path: "a.txt" })).toEqual(["a.txt"])
    expect(snapshotTargets("edit", { path: "src/b.ts" })).toEqual(["src/b.ts"])
    expect(
      snapshotTargets("patch", { diff: "--- a/x.txt\n+++ b/x.txt\n@@ -1 +1 @@\n-a\n+b\n--- a/y.txt\n+++ b/y.txt\n@@ -1 +1 @@\n-c\n+d" }),
    ).toEqual(["x.txt", "y.txt"])
    expect(snapshotTargets("read", { path: "a.txt" })).toEqual([])
  })

  test("revierte por mensaje y por sesión restaurando archivos y borrando los nuevos", async () => {
    const dir = tempDir("lunes-snapshots-")
    await Bun.write(join(dir, "a.txt"), "original")
    const db = openDatabase({ path: ":memory:" })
    cleanups.push(() => db.close())
    const store = new SessionStore(db)
    const session = store.create({ title: "Revert", providerID: "mock", modelID: "mock-1", directory: dir })
    const snapshots = new SnapshotManager(db, join(dir, "snapshots"))

    const turn = (calls: Array<{ path: string; content: string }>, text: string) => [
      [
        ...calls.map((call, index) => ({
          type: "tool_call" as const,
          index,
          id: `call_${index}_${call.path}`,
          name: "write",
          arguments: JSON.stringify({ path: call.path, content: call.content }),
        })),
        { type: "finish" as const, reason: "tool_calls" },
      ],
      [
        { type: "text" as const, text },
        { type: "finish" as const, reason: "stop" },
      ],
    ]
    const provider = new ScriptedProvider("mock", [
      ...turn([{ path: "a.txt", content: "modificado" }, { path: "b.txt", content: "nuevo" }], "uno"),
      ...turn([{ path: "a.txt", content: "v2" }, { path: "c.txt", content: "c" }], "dos"),
    ])
    const model = (await provider.models())[0]!
    const runtime = new AgentRuntime({
      db,
      store,
      provider,
      model,
      config: { agent: { maxSteps: 4, temperature: 0, compactionThreshold: 0.99, retries: 0 } } as never,
      tools: new ToolRegistry().register(...builtinTools()),
      permissions: new PermissionManager({ write: "allow" }),
      snapshots,
    })

    await runtime.run({ sessionID: session.id, prompt: "primer cambio" })
    expect(await Bun.file(join(dir, "a.txt")).text()).toBe("modificado")
    expect(await Bun.file(join(dir, "b.txt")).text()).toBe("nuevo")
    const firstAssistant = store.messages(session.id).filter((message) => message.role === "assistant")[0]!

    await runtime.run({ sessionID: session.id, prompt: "segundo cambio" })
    expect(await Bun.file(join(dir, "a.txt")).text()).toBe("v2")
    expect(await Bun.file(join(dir, "c.txt")).text()).toBe("c")
    const assistants = store.messages(session.id).filter((message) => message.role === "assistant")
    // Each turn has two assistant messages: the tool-call step and the final text.
    const secondAssistant = assistants[2]!
    expect(secondAssistant.parts.some((part) => part.type === "tool_call")).toBe(true)
    expect(snapshots.list(session.id)).toHaveLength(4)

    // Revert solo del segundo turno.
    const partial = snapshots.revert(session.id, dir, secondAssistant.id)
    expect(partial.snapshots).toBe(2)
    expect(await Bun.file(join(dir, "a.txt")).text()).toBe("modificado")
    expect(existsSync(join(dir, "c.txt"))).toBe(false)
    expect(await Bun.file(join(dir, "b.txt")).text()).toBe("nuevo")
    expect(snapshots.list(session.id)).toHaveLength(2)
    expect(snapshots.list(session.id)[0]!.messageID).toBe(firstAssistant.id)

    // Revert del resto de la sesión.
    const full = snapshots.revert(session.id, dir)
    expect(full.snapshots).toBe(2)
    expect(full.restored).toContain("a.txt")
    expect(full.removed).toContain("b.txt")
    expect(await Bun.file(join(dir, "a.txt")).text()).toBe("original")
    expect(existsSync(join(dir, "b.txt"))).toBe(false)
    expect(snapshots.list(session.id)).toHaveLength(0)
  })
})
