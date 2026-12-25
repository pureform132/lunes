#!/usr/bin/env bun
/**
 * TUI smoke test: boots the real TUI with piped stdin/stdout, walks every view
 * with keystrokes, then exits with ctrl-c. Saves a cleaned transcript and
 * fails when any view never rendered.
 */
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { stripAnsi } from "../packages/tui/src/theme"

const root = join(import.meta.dir, "..")
const home = mkdtempSync(join(tmpdir(), "lunes-tui-smoke-"))
const proc = Bun.spawn({
  cmd: ["bun", "run", "packages/cli/src/main.ts"],
  cwd: root,
  stdin: "pipe",
  stdout: "pipe",
  stderr: "pipe",
  env: { ...process.env, LUNES_HOME: home, LUNES_DATABASE: join(home, "smoke.db"), LUNES_ANIMATION: "0" },
})

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const keys = ["\t", "\t", "\t", "\t", "\t", "\t", "\t", "\t", "\t", "\x1b[Z", "\x03"]
for (const key of keys) {
  await proc.stdin.write(key)
  await proc.stdin.flush()
  await sleep(350)
}
const exitCode = await proc.exited
const stdout = await new Response(proc.stdout).text()
const stderr = await new Response(proc.stderr).text()
rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })

const clean = stripAnsi(stdout)
await Bun.write(join(root, "docs", "evidence", "tui-smoke.txt"), `exit=${exitCode}\n\n${clean}\n\n[stderr]\n${stripAnsi(stderr)}`)
const views = ["Chat", "Sesiones", "Kanban", "Memoria", "Skills", "Modelos", "MCP", "Permisos", "Claves", "Ayuda"]
const missing = views.filter((view) => !clean.includes(view))
console.log(`TUI exit=${exitCode} bytes=${stdout.length} vistas_faltantes=${missing.length ? missing.join(",") : "ninguna"}`)
if (stderr.trim()) console.log("stderr:", stripAnsi(stderr).slice(0, 500))
if (exitCode !== 0 || missing.length) process.exit(1)
