#!/usr/bin/env bun
/**
 * Measures time-to-first-frame of the real TUI with the real ~/.lunes config,
 * draining stdout continuously (a terminal always consumes frames).
 */
import { join } from "node:path"

const proc = Bun.spawn({
  cmd: ["bun", "run", "packages/cli/src/main.ts"],
  cwd: join(import.meta.dir, ".."),
  stdin: "pipe",
  stdout: "pipe",
  stderr: "pipe",
})

const started = Date.now()
const reader = proc.stdout.getReader()
let total = 0
let firstFrameMs = 0
const pump = (async () => {
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    total += value?.byteLength ?? 0
    if (!firstFrameMs && total > 200) firstFrameMs = Date.now() - started
  }
})()
while (!firstFrameMs && Date.now() - started < 20_000) await new Promise((resolve) => setTimeout(resolve, 20))
console.log(`primer frame en ${firstFrameMs}ms (${total} bytes recibidos)`)
await proc.stdin.write("\x03")
await proc.stdin.flush()
const exited = await Promise.race([proc.exited, new Promise((resolve) => setTimeout(() => resolve("timeout"), 8000))])
if (exited === "timeout") {
  console.log("la TUI no salió en 8s tras ctrl-c")
  proc.kill()
}
const exitCode = await proc.exited
await pump
const stderr = await new Response(proc.stderr).text()
console.log(`exit=${exitCode} bytes=${total} stderr=${JSON.stringify(stderr.trim().slice(0, 300))}`)
process.exit(firstFrameMs > 0 && exited !== "timeout" ? 0 : 1)
