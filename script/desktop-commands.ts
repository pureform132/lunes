#!/usr/bin/env bun
/**
 * E2E of the desktop app's new command/agent features against a temporary
 * L.U.N.E.S. server backed by a slow local OpenAI-compatible provider:
 *   - model selector grouped by provider + search + real switch
 *   - effort selector + /effort command
 *   - Build/Plan button (/plan, /build)
 *   - slash commands through the server (/help, /status, /btw, /compact, /undo, /redo, /models, /agents)
 *   - chat tabs with ✕ (close tab without deleting)
 *   - two conversations running at the same time (create/switch/send while one is busy)
 *   - delete a conversation from the rail with the ✕ button
 */
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { LunesApp } from "../packages/app/src"
import { createLunesServer } from "../packages/server/src"
import { DEFAULT_CONFIG, deepMerge, events, type LunesConfig } from "../packages/core/src"

const root = join(import.meta.dir, "..")
const home = mkdtempSync(join(tmpdir(), "lunes-desktop-cmds-"))
process.env.LUNES_HOME = home
process.env.LUNES_DATABASE = join(home, "lunes.db")
process.env.LUNES_MCP_AUTH_FILE = join(home, "mcp-auth.json")

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const providerServer = Bun.serve({
  port: 0,
  async fetch(request) {
    const url = new URL(request.url)
    if (url.pathname.endsWith("/models")) return Response.json({ data: [] })
    if (url.pathname.endsWith("/chat/completions")) {
      const body = (await request.json()) as { model: string; messages: Array<{ role: string; content: unknown }> }
      const system = String(body.messages[0]?.content ?? "")
      const last = String(body.messages[body.messages.length - 1]?.content ?? "")
      let text = `RESPUESTA(${body.model}): ${last.slice(0, 60)}`
      if (/Planificas enjambres/i.test(system)) {
        text = JSON.stringify({
          strategy: "reparto de prueba",
          subtasks: [
            { title: "Uno", role: "diseño", agent: "general", prompt: "Haz la parte 1" },
            { title: "Dos", role: "código", agent: "general", prompt: "Haz la parte 2" },
            { title: "Tres", role: "pruebas", agent: "explore", prompt: "Haz la parte 3" },
          ],
        })
      } else if (/coordinar un enjambre/i.test(system)) {
        await sleep(500)
        text = "SÍNTESIS-SWARM"
      } else if (last.includes("Tu parte (subagente")) {
        const index = /Tu parte \(subagente (\d+)\//.exec(last)?.[1] ?? "?"
        await sleep(600)
        text = `INFORME-SUBAGENTE-${index}`
      } else if (/compactador/i.test(system) || /resume la conversaci.n/i.test(system)) {
        text = "Resumen compacto de prueba."
      } else if (last.includes("/btw")) {
        text = "Respuesta aparte de prueba"
      } else if (last.includes("LENTA")) {
        await sleep(4000)
        text = "RESPUESTA-LENTA"
      } else if (last.includes("RAPIDA")) {
        await sleep(60)
        text = "RESPUESTA-RAPIDA"
      } else {
        await sleep(60)
      }
      const stream = [
        `data: ${JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: "stop" }] })}`,
        `data: ${JSON.stringify({ usage: { prompt_tokens: 30, completion_tokens: 6 } })}`,
        "data: [DONE]",
        "",
        "",
      ].join("\n")
      return new Response(stream, { headers: { "content-type": "text/event-stream" } })
    }
    return new Response("no", { status: 404 })
  },
})

const providerBase = `http://127.0.0.1:${providerServer.port}/v1`
process.env.LUNES_CMD_KEY = "clave-local-de-prueba"

const config: LunesConfig = deepMerge(DEFAULT_CONFIG, {
  provider: "mock",
  model: "mock-1",
  providers: {
    mock: {
      id: "mock",
      name: "Mock Uno",
      kind: "openai-compatible",
      baseURL: providerBase,
      apiKeyEnv: "LUNES_CMD_KEY",
      enabled: true,
      temperature: 0,
      models: { "mock-1": { name: "Mock 1", contextWindow: 100_000 } },
    },
    alt: {
      id: "alt",
      name: "Alternativa",
      kind: "openai-compatible",
      baseURL: providerBase,
      apiKeyEnv: "LUNES_CMD_KEY",
      enabled: true,
      temperature: 0,
      models: { "alt-1": { name: "Alt 1", contextWindow: 50_000 } },
    },
    nvidia: { ...DEFAULT_CONFIG.providers.nvidia, enabled: false },
    subq: { ...DEFAULT_CONFIG.providers.subq, enabled: false },
    google: { ...DEFAULT_CONFIG.providers.google, enabled: false },
  },
  permissions: { read: "allow", write: "allow", bash: "allow" },
  mcp: { servers: {} },
  skills: { autoCreate: false, paths: [], minOccurrences: 2, curatorIntervalHours: 6, approval: "manual" },
  kanban: { enabled: false, intervalMs: 70_000, concurrency: 1, maxAttempts: 3, dispatcherAgent: "build" },
  agent: { maxSteps: 4, temperature: 0, compactionThreshold: 0.99, retries: 0, swarmConcurrency: 5 },
})

const app = await LunesApp.create({ directory: home, config, bus: events, startMcp: false, startKanban: false })
const server = createLunesServer(app, { port: 0, hostname: "127.0.0.1" })
console.log(`servidor temporal: ${server.url}`)
const electron = join(root, "apps", "desktop", "node_modules", "electron", "dist", "electron.exe")
const child = Bun.spawn({
  cmd: [electron, "apps/desktop/scripts/commands-check.cjs"],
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
providerServer.stop()
rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
console.log(`exit electron: ${code}`)
if (code !== 0) {
  console.error("desktop-commands: FAIL")
  process.exit(1)
}
console.log("desktop-commands: OK")
