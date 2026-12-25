import { afterAll, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  AgentRuntime,
  PermissionManager,
  ScriptedProvider,
  SessionStore,
  ToolRegistry,
  builtinTools,
  openDatabase,
  runCodeMode,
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

const ctx = (dir = ".") => ({
  sessionID: "s",
  messageID: "m",
  directory: dir,
  abort: new AbortController().signal,
  agent: "build",
  askPermission: async () => true,
  progress: () => {},
})

describe("runCodeMode", () => {
  test("captura console.log y el valor de retorno", async () => {
    const outcome = await runCodeMode(`console.log("hola", 42); const x = 2 + 3; return { x, toolNames }`, {
      callTool: async () => ({ output: "" }),
      toolNames: () => ["read", "write"],
    })
    expect(outcome.isError).toBe(false)
    expect(outcome.output).toContain("hola 42")
    expect(outcome.output).toContain('"x": 5')
    expect(outcome.output).toContain("read")
  })

  test("llama herramientas por nombre y devuelve su resultado", async () => {
    const calls: Array<{ name: string; args: Record<string, unknown> }> = []
    const outcome = await runCodeMode(
      `const r = await read({ path: "a.txt" }); console.log(r.output); return r.output.length`,
      {
        callTool: async (name, args) => {
          calls.push({ name, args })
          return { output: "contenido" }
        },
        toolNames: () => ["read"],
      },
    )
    expect(calls).toEqual([{ name: "read", args: { path: "a.txt" } }])
    expect(outcome.output).toBe("contenido\n9")
  })

  test("errores de sintaxis y de ejecución se capturan", async () => {
    const deps = { callTool: async () => ({ output: "" }), toolNames: () => [] }
    const syntax = await runCodeMode("const = ;", deps)
    expect(syntax.isError).toBe(true)
    expect(syntax.output).toContain("SyntaxError")
    const runtime = await runCodeMode(`console.log("antes"); throw new RangeError("fuera de rango")`, deps)
    expect(runtime.isError).toBe(true)
    expect(runtime.output).toContain("antes")
    expect(runtime.output).toContain("RangeError: fuera de rango")
  })

  test("timeout de código síncrono infinito", async () => {
    const outcome = await runCodeMode("while (true) {}", {
      callTool: async () => ({ output: "" }),
      toolNames: () => [],
      timeoutMs: 100,
    })
    expect(outcome.isError).toBe(true)
    expect(outcome.output.toLowerCase()).toMatch(/timed out|timeout/)
  })

  test("no expone require, process ni fetch", async () => {
    const outcome = await runCodeMode(
      `const leaks = [typeof require, typeof process, typeof fetch].filter((t) => t !== "undefined"); return leaks`,
      { callTool: async () => ({ output: "" }), toolNames: () => [] },
    )
    expect(outcome.isError).toBe(false)
    expect(outcome.output).toContain("[]")
  })
})

describe("herramienta execute en el runtime", () => {
  test("ejecuta código que llama a write y read pasando por permisos", async () => {
    const dir = tempDir("lunes-codemode-")
    const db = openDatabase({ path: ":memory:" })
    cleanups.push(() => db.close())
    const store = new SessionStore(db)
    const session = store.create({ title: "Code mode", providerID: "mock", modelID: "mock-1", directory: dir })
    const code = `const w = await write({ path: "codemode.txt", content: "hola codemode" }); console.log(w.output); const r = await read({ path: "codemode.txt" }); return r.output`
    const provider = new ScriptedProvider("mock", [
      [
        { type: "tool_call", index: 0, id: "c1", name: "execute", arguments: JSON.stringify({ code }) },
        { type: "finish", reason: "tool_calls" },
      ],
      [{ type: "text", text: "hecho" }, { type: "finish", reason: "stop" }],
    ])
    const model = (await provider.models())[0]!
    const runtime = new AgentRuntime({
      db,
      store,
      provider,
      model,
      config: { agent: { maxSteps: 4, temperature: 0, compactionThreshold: 0.99, retries: 0 } } as never,
      tools: new ToolRegistry().register(...builtinTools()),
      permissions: new PermissionManager({ write: "allow", read: "allow", execute: "allow" }),
    })
    const result = await runtime.run({ sessionID: session.id, prompt: "usa code mode" })
    expect(result.error).toBeUndefined()
    expect(await Bun.file(join(dir, "codemode.txt")).text()).toBe("hola codemode")
    const assistant = store.messages(session.id).find((message) => message.role === "assistant")!
    const toolResult = assistant.parts.find((part) => part.type === "tool_result" && part.name === "execute") as { output: string; isError?: boolean }
    expect(toolResult.isError).toBe(false)
    expect(toolResult.output).toContain("hola codemode")
    expect(toolResult.output).toContain("1| hola codemode")
  })

  test("permisos denegados dentro de execute bloquean la escritura", async () => {
    const dir = tempDir("lunes-codemode-deny-")
    const db = openDatabase({ path: ":memory:" })
    cleanups.push(() => db.close())
    const store = new SessionStore(db)
    const session = store.create({ title: "Code mode deny", providerID: "mock", modelID: "mock-1", directory: dir })
    const code = `const r = await write({ path: "no.txt", content: "x" }); console.log(JSON.stringify(r)); return r.isError`
    const provider = new ScriptedProvider("mock", [
      [
        { type: "tool_call", index: 0, id: "c1", name: "execute", arguments: JSON.stringify({ code }) },
        { type: "finish", reason: "tool_calls" },
      ],
      [{ type: "text", text: "hecho" }, { type: "finish", reason: "stop" }],
    ])
    const model = (await provider.models())[0]!
    const runtime = new AgentRuntime({
      db,
      store,
      provider,
      model,
      config: { agent: { maxSteps: 4, temperature: 0, compactionThreshold: 0.99, retries: 0 } } as never,
      tools: new ToolRegistry().register(...builtinTools()),
      permissions: new PermissionManager({ write: "deny", read: "allow", execute: "allow" }),
    })
    await runtime.run({ sessionID: session.id, prompt: "intenta escribir" })
    expect(await Bun.file(join(dir, "no.txt")).exists()).toBe(false)
    const assistant = store.messages(session.id).find((message) => message.role === "assistant")!
    const toolResult = assistant.parts.find((part) => part.type === "tool_result" && part.name === "execute") as { output: string }
    expect(toolResult.output).toContain("Permiso denegado")
  })
})

describe("herramienta question", () => {
  async function runWithQuestion(answer: string | undefined, provide: boolean) {
    const dir = tempDir("lunes-question-")
    const db = openDatabase({ path: ":memory:" })
    cleanups.push(() => db.close())
    const store = new SessionStore(db)
    const session = store.create({ title: "Question", providerID: "mock", modelID: "mock-1", directory: dir })
    const provider = new ScriptedProvider("mock", [
      [
        { type: "tool_call", index: 0, id: "c1", name: "question", arguments: JSON.stringify({ question: "¿Qué color prefieres?", options: ["azul", "verde"] }) },
        { type: "finish", reason: "tool_calls" },
      ],
      [{ type: "text", text: "gracias" }, { type: "finish", reason: "stop" }],
    ])
    const model = (await provider.models())[0]!
    const runtime = new AgentRuntime({
      db,
      store,
      provider,
      model,
      config: { agent: { maxSteps: 4, temperature: 0, compactionThreshold: 0.99, retries: 0 } } as never,
      tools: new ToolRegistry().register(...builtinTools()),
      permissions: new PermissionManager({ question: "allow" }),
      askQuestion: provide
        ? async (info) => (info.options?.includes(answer ?? "") ? answer : `${answer} (libre)`)
        : undefined,
    })
    await runtime.run({ sessionID: session.id, prompt: "pregunta" })
    const assistant = store.messages(session.id).find((message) => message.role === "assistant")!
    return assistant.parts.find((part) => part.type === "tool_result" && part.name === "question") as { output: string; isError?: boolean }
  }

  test("devuelve la opción elegida por el usuario", async () => {
    const result = await runWithQuestion("verde", true)
    expect(result.isError ?? false).toBe(false)
    expect(result.output).toBe("verde")
  })

  test("texto libre se marca como respuesta libre", async () => {
    const result = await runWithQuestion("rojo", true)
    expect(result.output).toBe("rojo (libre)")
  })

  test("sin usuario disponible devuelve error legible", async () => {
    const result = await runWithQuestion("azul", false)
    expect(result.isError).toBe(true)
    expect(result.output).toContain("No hay un usuario disponible")
  })
})
