#!/usr/bin/env bun
/**
 * E2E of interactive questions in the desktop app: starts a temporary
 * L.U.N.E.S. server with a QuestionBroker, launches Electron, waits for the
 * "READY" line, raises a question and verifies the answer travels back.
 */
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { LunesApp } from "../packages/app/src"
import { createLunesServer, QuestionBroker } from "../packages/server/src"
import { DEFAULT_CONFIG, deepMerge, events, type LunesConfig } from "../packages/core/src"

const root = join(import.meta.dir, "..")
const home = mkdtempSync(join(tmpdir(), "lunes-desktop-question-"))
process.env.LUNES_HOME = home
process.env.LUNES_DATABASE = join(home, "lunes.db")
process.env.LUNES_MCP_AUTH_FILE = join(home, "mcp-auth.json")
const config: LunesConfig = deepMerge(DEFAULT_CONFIG, {
  provider: "mock",
  model: "mock-1",
  providers: { mock: { id: "mock", name: "Mock", kind: "mock", enabled: true } },
  mcp: { servers: {} },
  skills: { autoCreate: false, paths: [], minOccurrences: 2, curatorIntervalHours: 6, approval: "manual" },
  kanban: { enabled: false, intervalMs: 70_000, concurrency: 1, maxAttempts: 3, dispatcherAgent: "build" },
  agent: { maxSteps: 4, temperature: 0, compactionThreshold: 0.99, retries: 0 },
})
const questions = new QuestionBroker(events)
const app = await LunesApp.create({ directory: home, config, bus: events, askQuestion: questions.ask, startMcp: false, startKanban: false })
const server = createLunesServer(app, { port: 0, hostname: "127.0.0.1", questions })
console.log(`servidor temporal: ${server.url}`)

const electron = join(root, "apps", "desktop", "node_modules", "electron", "dist", "electron.exe")
const child = Bun.spawn({
  cmd: [electron, "apps/desktop/scripts/question-check.cjs"],
  cwd: root,
  env: { ...process.env, LUNES_TEST_SERVER_URL: server.url },
  stdout: "pipe",
  stderr: "pipe",
})

let output = ""
const decoder = new TextDecoder()
let pendingQuestion: Promise<string | undefined> | undefined
const pumpOut = (async () => {
  for await (const chunk of child.stdout as unknown as AsyncIterable<Uint8Array>) {
    const text = decoder.decode(chunk, { stream: true })
    output += text
    if (text.includes("READY") && !pendingQuestion) {
      pendingQuestion = questions.ask({ question: "¿Qué rama usamos?", options: ["main", "dev"], sessionID: "test", messageID: "m" })
    }
  }
})()
const pumpErr = (async () => {
  for await (const chunk of child.stderr as unknown as AsyncIterable<Uint8Array>) {
    output += decoder.decode(chunk, { stream: true })
  }
})()
const timer = setTimeout(() => {
  try {
    child.kill()
  } catch {
    // already exited
  }
}, 90_000)
const exitCode = await child.exited
clearTimeout(timer)
await Promise.all([pumpOut, pumpErr])
const answer = pendingQuestion ? await Promise.race([pendingQuestion, new Promise<string | undefined>((resolve) => setTimeout(() => resolve("<timeout>"), 8000))]) : undefined
console.log(output.trim())
console.log(`respuesta recibida por el QuestionBroker: ${JSON.stringify(answer)}`)
const ok = exitCode === 0 && answer === "dev"
console.log(ok ? "desktop-question: OK" : "desktop-question: FALLÓ")
await Bun.write(
  join(root, "docs", "evidence", "desktop-question.log"),
  `server=${server.url}\nanswer=${JSON.stringify(answer)}\nexit=${exitCode}\n\n${output}\n`,
)
server.stop()
await app.close()
rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
process.exit(ok ? 0 : 1)
