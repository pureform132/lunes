#!/usr/bin/env bun
/**
 * Verifies that the real Electron main process auto-starts the L.U.N.E.S.
 * backend when nothing is listening, waits for /api/health, and stops the
 * backend again when the app quits.
 */
import { spawn, spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { join } from "node:path"

const root = join(import.meta.dir, "..")
const electron = join(root, "apps", "desktop", "node_modules", "electron", "dist", "electron.exe")
if (!existsSync(electron)) throw new Error(`electron.exe no encontrado en ${electron}`)

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const health = async (): Promise<{ ok: boolean; body?: unknown; error?: string }> => {
  try {
    const res = await fetch("http://127.0.0.1:4096/api/health", { signal: AbortSignal.timeout(1500) })
    return { ok: res.ok, body: await res.json() }
  } catch (error) {
    return { ok: false, error: String(error) }
  }
}

const before = await health()
if (before.ok) {
  console.error("El puerto 4096 ya tiene un servidor; detenlo antes de esta prueba.")
  process.exit(1)
}
console.log(`antes: puerto 4096 libre = ${!before.ok}`)

const proc = spawn(electron, ["apps/desktop"], { cwd: root, stdio: "ignore" })
const started = Date.now()
let up = false
while (Date.now() - started < 45_000) {
  await delay(700)
  const status = await health()
  if (status.ok) {
    up = true
    console.log(`auto-arranque OK en ${((Date.now() - started) / 1000).toFixed(1)}s: ${JSON.stringify(status.body)}`)
    break
  }
}
if (up) {
  const commands = await fetch("http://127.0.0.1:4096/api/commands", { signal: AbortSignal.timeout(5000) })
  console.log(`/api/commands → HTTP ${commands.status} (${(await commands.text()).slice(0, 80)}…)`)
  const mcp = (await (await fetch("http://127.0.0.1:4096/api/mcp", { signal: AbortSignal.timeout(10000) })).json()) as Array<{ name: string; status: string }>
  console.log(`/api/mcp → ${mcp.map((server) => `${server.name}:${server.status}`).join(", ")}`)
}
console.log(`cierre: taskkill /PID ${proc.pid} /T /F`)
spawnSync("taskkill", ["/PID", String(proc.pid), "/T", "/F"], { stdio: "ignore" })
await delay(2500)
const after = await health()
console.log(`después: puerto 4096 libre = ${!after.ok}`)
process.exit(up ? 0 : 1)
