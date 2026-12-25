#!/usr/bin/env bun
/**
 * TUI palette smoke: boots the real TUI, waits for the first frame, opens the
 * Ctrl+P palette, filters "skill", executes the skill item, walks to Models
 * and exits with ctrl-c. Saves cleaned frames to docs/evidence.
 */
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { stripAnsi } from "../packages/tui/src/theme"

const root = join(import.meta.dir, "..")
const home = mkdtempSync(join(tmpdir(), "lunes-tui-palette-"))
await Bun.write(
  join(home, "skills", "demo-skill", "SKILL.md"),
  "---\nname: demo-skill\ndescription: Skill de demostración para revisar código\n---\n# Demo\n\n1. Lee el archivo\n2. Propón el cambio\n",
)
const proc = Bun.spawn({
  cmd: ["bun", "run", "packages/cli/src/main.ts"],
  cwd: root,
  stdin: "pipe",
  stdout: "pipe",
  stderr: "pipe",
  env: { ...process.env, LUNES_HOME: home, LUNES_DATABASE: join(home, "smoke.db"), LUNES_THEME: "dark", LUNES_ANIMATION: "0" },
})

const chunks: Uint8Array[] = []
const reader = proc.stdout.getReader()
let firstFrame: () => void = () => {}
const ready = new Promise<void>((resolve) => {
  firstFrame = resolve
})
const pump = (async () => {
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    if (value) {
      chunks.push(value)
      firstFrame()
    }
  }
})()
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
await Promise.race([ready, sleep(8000)])
await sleep(400)

const keys: Array<{ key: string; wait: number }> = [
  { key: "\x10", wait: 500 },
  ..."skill".split("").map((char) => ({ key: char, wait: 260 })),
  { key: "\x1b[B", wait: 300 },
  { key: "\r", wait: 600 },
  ...Array.from({ length: " /skill demo-skill ".length }, () => ({ key: "\x7f", wait: 30 })),
  ...Array.from({ length: 5 }, () => ({ key: "\t", wait: 350 })),
  { key: "\x03", wait: 500 },
]
for (const entry of keys) {
  await proc.stdin.write(entry.key)
  await proc.stdin.flush()
  await sleep(entry.wait)
}
const exitCode = await proc.exited
await pump

const stdout = Buffer.concat(chunks).toString("utf8")
const stderr = await new Response(proc.stderr).text()
rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
const clean = stripAnsi(stdout)
await Bun.write(join(root, "docs", "evidence", "tui-palette.txt"), `${clean}\n\n[stderr]\n${stripAnsi(stderr)}`)

const checks = {
  home: clean.includes("Local Unified Neural Execution System") && clean.includes("Describe una tarea para L.U.N.E.S."),
  tree: (clean.includes("▀") || clean.includes("█")) && clean.includes("❀"),
  palette: clean.includes("Comandos") && clean.includes("Ir a Chat") && clean.includes("Acciones"),
  filter: clean.includes("Skill · demo-skill"),
  skillsView: clean.includes("demo-skill") && clean.includes("usos 0"),
  modelsView: clean.includes("Modelos") && clean.includes("ctx") && clean.includes("1.0M"),
  statusLine: clean.includes("Comandos") && clean.includes("@ skills") && clean.includes("Permisos"),
  exit: exitCode === 0,
}
console.log(JSON.stringify({ exitCode, bytes: stdout.length, checks }))
if (Object.values(checks).some((value) => !value)) process.exit(1)
