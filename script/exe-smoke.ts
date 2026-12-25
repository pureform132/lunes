#!/usr/bin/env bun
/** Smoke of the compiled standalone lunes.exe: new TUI strings + clean exit. */
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const root = join(import.meta.dir, "..")
const home = mkdtempSync(join(tmpdir(), "lunes-exe-"))
const proc = Bun.spawn({
  cmd: [join(root, "dist", "lunes.exe")],
  cwd: root,
  stdin: "pipe",
  stdout: "pipe",
  stderr: "pipe",
  env: { ...process.env, LUNES_HOME: home, LUNES_DATABASE: join(home, "smoke.db"), LUNES_ANIMATION: "0" },
})
const chunks: Uint8Array[] = []
const reader = proc.stdout.getReader()
let ready: () => void = () => {}
const first = new Promise<void>((resolve) => {
  ready = resolve
})
const pump = (async () => {
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    if (value) {
      chunks.push(value)
      ready()
    }
  }
})()
await Promise.race([first, new Promise((resolve) => setTimeout(resolve, 8000))])
await new Promise((resolve) => setTimeout(resolve, 300))
for (const key of ["\t", "\t", "\x03"]) {
  await proc.stdin.write(key)
  await proc.stdin.flush()
  await new Promise((resolve) => setTimeout(resolve, 300))
}
const exitCode = await proc.exited
await pump
const out = Buffer.concat(chunks).toString("utf8")
rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
const checks = {
  brand: out.includes("L.U.N.E.S."),
  logo: out.includes("Local Unified Neural Execution System"),
  tree: out.includes("❀") && out.includes("█"),
  statusLine: out.includes("Describe una tarea para L.U.N.E.S.") && out.includes("Esfuerzo"),
  views: out.includes("Kanban") && out.includes("Permisos"),
  exit: exitCode === 0,
}
console.log(JSON.stringify({ exitCode, bytes: out.length, checks }))
if (Object.values(checks).some((value) => !value)) process.exit(1)
