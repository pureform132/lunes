#!/usr/bin/env bun
/**
 * E2E of image attachments in the desktop composer: temporary L.U.N.E.S.
 * server with a recording provider, Electron clicks "Adjuntar imagen", sends
 * a prompt and we verify the image reached the provider as image_url.
 */
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { LunesApp } from "../packages/app/src"
import { createLunesServer } from "../packages/server/src"
import { DEFAULT_CONFIG, deepMerge, type ChatRequest, type LunesConfig, type Provider } from "../packages/core/src"

const root = join(import.meta.dir, "..")
const home = mkdtempSync(join(tmpdir(), "lunes-desktop-attach-"))
process.env.LUNES_HOME = home
process.env.LUNES_DATABASE = join(home, "lunes.db")
process.env.LUNES_MCP_AUTH_FILE = join(home, "mcp-auth.json")

const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
const imagePath = join(home, "sakura.png")
await Bun.write(imagePath, Buffer.from(PNG_BASE64, "base64"))

const requests: ChatRequest[] = []
const provider: Provider = {
  id: "rec",
  name: "Recording",
  kind: "mock",
  async models() {
    return [
      {
        id: "rec-1",
        providerID: "rec",
        name: "Recording 1",
        contextWindow: 1_048_576,
        outputLimit: 8192,
        supportsTools: true,
        supportsReasoning: false,
        inputPrice: 0,
        outputPrice: 0,
      },
    ]
  },
  async *stream(request: ChatRequest) {
    requests.push(request)
    yield { type: "text" as const, text: "imagen recibida" }
    yield { type: "finish" as const, reason: "stop" }
  },
}

const config: LunesConfig = deepMerge(DEFAULT_CONFIG, {
  provider: "mock",
  model: "mock-1",
  providers: { mock: { id: "mock", name: "Mock", kind: "mock", enabled: true } },
  mcp: { servers: {} },
  permissions: { read: "allow", write: "allow" },
  skills: { autoCreate: false, paths: [], minOccurrences: 2, curatorIntervalHours: 6, approval: "manual" },
  kanban: { enabled: false, intervalMs: 70_000, concurrency: 1, maxAttempts: 3, dispatcherAgent: "build" },
  agent: { maxSteps: 4, temperature: 0, compactionThreshold: 0.99, retries: 0 },
  automations: { enabled: false, tickMs: 15_000 },
})
const app = await LunesApp.create({ directory: home, config, provider, startMcp: false, startKanban: false })
const server = createLunesServer(app, { port: 0, hostname: "127.0.0.1" })
console.log(`servidor temporal: ${server.url}`)

const sessionResponse = await fetch(`${server.url}/api/sessions`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ title: "Adjuntos E2E" }),
})
const session = (await sessionResponse.json()) as { id: string }
console.log(`sesión: ${session.id}`)

const electron = join(root, "apps", "desktop", "node_modules", "electron", "dist", "electron.exe")
const child = Bun.spawn({
  cmd: [electron, "apps/desktop/scripts/attach-check.cjs"],
  cwd: root,
  env: { ...process.env, LUNES_TEST_SERVER_URL: server.url, LUNES_TEST_IMAGE: imagePath, LUNES_TEST_SESSION: session.id },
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

const serialized = JSON.stringify(requests)
const imageReachedProvider = serialized.includes(`data:image/png;base64,${PNG_BASE64}`)
const userMessage = requests[0]?.messages.find((message) => message.role === "user")
const providerContent = userMessage && Array.isArray(userMessage.content) ? userMessage.content.map((part) => part.type).join(",") : typeof userMessage?.content
console.log(`${imageReachedProvider ? "PASS" : "FAIL"} la imagen llegó al proveedor como image_url · content=${providerContent}`)
console.log(`peticiones al proveedor: ${requests.length}`)

const ok = exitCode === 0 && imageReachedProvider
console.log(ok ? "desktop-attach: OK" : "desktop-attach: FALLÓ")
await Bun.write(
  join(root, "docs", "evidence", "desktop-attach.log"),
  `server=${server.url}\nsession=${session.id}\nimage=${imagePath}\nimageReachedProvider=${imageReachedProvider}\nproviderContent=${providerContent}\nexit=${exitCode}\n\n${output}\n`,
)
server.stop()
await app.close()
rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
process.exit(ok ? 0 : 1)
