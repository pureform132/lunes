#!/usr/bin/env bun
/**
 * Orchestrates the desktop MCP login E2E: starts the OAuth MCP fixture and a
 * temporary L.U.N.E.S. server, then runs the Electron harness that clicks the
 * real "Iniciar sesión" button in SettingsView.
 */
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { LunesApp } from "../packages/app/src"
import { createLunesServer } from "../packages/server/src"
import { DEFAULT_CONFIG, deepMerge, type LunesConfig } from "../packages/core/src"

const root = join(import.meta.dir, "..")
const logging = (line: string) => console.log(line)

// 1. OAuth MCP fixture
const fixture = Bun.spawn({
  cmd: ["bun", "run", join(root, "packages", "core", "test", "fixtures", "oauth-mcp-server.ts")],
  cwd: root,
  stdout: "pipe",
  stderr: "pipe",
})
const reader = fixture.stdout.getReader()
const decoder = new TextDecoder()
let buffer = ""
let fixtureURL = ""
while (!fixtureURL) {
  const { value, done } = await reader.read()
  if (done) break
  buffer += decoder.decode(value, { stream: true })
  const match = /(http:\/\/127\.0\.0\.1:\d+)/.exec(buffer)
  if (match) fixtureURL = match[1]!
}
logging(`fixture OAuth: ${fixtureURL}`)

// 2. Temporary L.U.N.E.S. server with the remote MCP configured
const home = mkdtempSync(join(tmpdir(), "lunes-desktop-mcp-login-"))
process.env.LUNES_HOME = home
process.env.LUNES_DATABASE = join(home, "lunes.db")
process.env.LUNES_MCP_AUTH_FILE = join(home, "mcp-auth.json")
const config: LunesConfig = deepMerge(DEFAULT_CONFIG, {
  provider: "mock",
  model: "mock-1",
  providers: { mock: { id: "mock", name: "Mock", kind: "mock", enabled: true } },
  mcp: { servers: { remoto: { type: "remote", url: `${fixtureURL}/mcp`, oauth: { port: 18994 } } } },
  skills: { autoCreate: false, paths: [], minOccurrences: 2, curatorIntervalHours: 6, approval: "manual" },
  kanban: { enabled: false, intervalMs: 70_000, concurrency: 1, maxAttempts: 3, dispatcherAgent: "build" },
  agent: { maxSteps: 4, temperature: 0, compactionThreshold: 0.99, retries: 0 },
})
const app = await LunesApp.create({ directory: home, config, startMcp: false, startKanban: false })
await app.connectMcp()
logging(`MCP inicial: ${app.mcp?.states().map((s) => `${s.name}=${s.status}`).join(", ")}`)
const server = createLunesServer(app, { port: 0, hostname: "127.0.0.1" })
logging(`servidor temporal: ${server.url}`)

// 3. Electron harness
const electron = join(root, "apps", "desktop", "node_modules", "electron", "dist", "electron.exe")
const child = Bun.spawn({
  cmd: [electron, "apps/desktop/scripts/mcp-login-check.cjs"],
  cwd: root,
  env: { ...process.env, LUNES_TEST_SERVER_URL: server.url },
  stdout: "pipe",
  stderr: "pipe",
})
const timer = setTimeout(() => {
  try {
    child.kill()
  } catch {
    // already exited
  }
}, 120_000)
const [stdout, stderr, exitCode] = await Promise.all([
  new Response(child.stdout).text(),
  new Response(child.stderr).text(),
  child.exited,
])
clearTimeout(timer)
const output = `${stdout}${stderr}`
console.log(output.trim())
logging(`exit electron: ${exitCode}`)

await Bun.write(join(root, "docs", "evidence", "desktop-mcp-login.log"), `fixture=${fixtureURL}\nserver=${server.url}\n\n${output}\n`)
server.stop()
await app.close()
fixture.kill()
rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
process.exit(exitCode === 0 ? 0 : 1)
