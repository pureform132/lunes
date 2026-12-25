#!/usr/bin/env bun
/**
 * E2E of live streaming in the desktop app: starts a temporary L.U.N.E.S.
 * server whose provider streams reasoning, text chunks and a tool call with
 * delays, then verifies that the Electron UI shows the response and the tool
 * while the turn is still running (not only when it finishes).
 */
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { LunesApp } from "../packages/app/src"
import { createLunesServer } from "../packages/server/src"
import { DEFAULT_CONFIG, deepMerge, events, type ChatRequest, type LunesConfig, type ModelInfo, type Provider } from "../packages/core/src"

const root = join(import.meta.dir, "..")
const home = mkdtempSync(join(tmpdir(), "lunes-desktop-stream-"))
process.env.LUNES_HOME = home
process.env.LUNES_DATABASE = join(home, "lunes.db")
process.env.LUNES_MCP_AUTH_FILE = join(home, "mcp-auth.json")

const config: LunesConfig = deepMerge(DEFAULT_CONFIG, {
  provider: "mock",
  model: "mock-1",
  providers: { mock: { id: "mock", name: "Mock", kind: "mock", enabled: true, models: { "mock-1": { name: "Mock 1", contextWindow: 100_000 } } } },
  permissions: { read: "allow", write: "allow", bash: "allow" },
  mcp: { servers: {} },
  skills: { autoCreate: false, paths: [], minOccurrences: 2, curatorIntervalHours: 6, approval: "manual" },
  kanban: { enabled: false, intervalMs: 70_000, concurrency: 1, maxAttempts: 3, dispatcherAgent: "build" },
  agent: { maxSteps: 4, temperature: 0, compactionThreshold: 0.99, retries: 0 },
})

const model: ModelInfo = {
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

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
let calls = 0
const provider: Provider = {
  id: "mock",
  name: "Mock",
  kind: "mock",
  models: async () => [model],
  async *stream(_request: ChatRequest) {
    calls++
    if (calls === 1) {
      yield { type: "reasoning", text: "Pensando cómo crear el archivo…" }
      await sleep(700)
      yield { type: "text", text: "Voy a " }
      await sleep(700)
      yield { type: "text", text: "crear el archivo." }
      await sleep(700)
      yield {
        type: "tool_call",
        index: 0,
        id: "call_1",
        name: "write",
        arguments: JSON.stringify({ path: "vivo.txt", content: "hola desde el stream" }),
      }
      yield { type: "usage", usage: { input: 100, output: 20 } }
      yield { type: "finish", reason: "tool_calls" }
      return
    }
    yield { type: "reasoning", text: "Verificando el resultado…" }
    await sleep(700)
    yield { type: "text", text: "Listo: archivo creado." }
    yield { type: "usage", usage: { input: 120, output: 10 } }
    yield { type: "finish", reason: "stop" }
  },
}

const app = await LunesApp.create({ directory: home, config, bus: events, provider, model, startMcp: false, startKanban: false })
const server = createLunesServer(app, { port: 0, hostname: "127.0.0.1" })
console.log(`servidor temporal: ${server.url}`)
const electron = join(root, "apps", "desktop", "node_modules", "electron", "dist", "electron.exe")
const child = Bun.spawn({
  cmd: [electron, "apps/desktop/scripts/stream-check.cjs"],
  cwd: root,
  env: { ...process.env, LUNES_TEST_SERVER_URL: server.url },
  stdout: "pipe",
  stderr: "pipe",
})
let out = ""
let err = ""
const outPump = (async () => {
  for await (const chunk of child.stdout as ReadableStream<Uint8Array>) out += new TextDecoder().decode(chunk)
})()
const errPump = (async () => {
  for await (const chunk of child.stderr as ReadableStream<Uint8Array>) err += new TextDecoder().decode(chunk)
})()
const code = await child.exited
await Promise.all([outPump, errPump])
console.log(out.trimEnd())
if (err.trim()) console.error(err.trimEnd())
server.stop()
await app.close()
rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
console.log(`exit electron: ${code}`)
if (code !== 0) {
  console.error("desktop-stream: FAIL")
  process.exit(1)
}
console.log("desktop-stream: OK")
