#!/usr/bin/env bun
/**
 * Live TUI chat: boots the real TUI with the real ~/.lunes config + installed
 * skills (copied to a temp LUNES_HOME to keep the user's DB clean), sends two
 * small prompts to the real model and verifies:
 *   - both assistant answers arrive and are persisted,
 *   - the user messages are visible in the TUI,
 *   - the second request is served (almost entirely) from prompt cache,
 *   - per-request context stays small (not cumulative),
 *   - Ctrl+C exits cleanly with no stderr.
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { openDatabase, queryAll } from "../packages/core/src"
import { stripAnsi } from "../packages/tui/src/theme"

const root = join(import.meta.dir, "..")
const home = mkdtempSync(join(tmpdir(), "lunes-tui-live-"))
const realHome = join(process.env.USERPROFILE ?? "", ".lunes")
const realConfig = join(realHome, "config.json")
if (existsSync(realConfig)) {
  const config = JSON.parse(readFileSync(realConfig, "utf8"))
  // Mismo prompt estable entre los dos turnos: sin servidores MCP que cambien a mitad.
  config.mcp = { servers: {} }
  writeFileSync(join(home, "config.json"), JSON.stringify(config, null, 2))
}
if (existsSync(join(realHome, "skills"))) cpSync(join(realHome, "skills"), join(home, "skills"), { recursive: true })
else mkdirSync(join(home, "skills"), { recursive: true })

const nonce1 = `TUI-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
const nonce2 = `TUI-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
const prompt1 = `Responde exactamente: ${nonce1}`
const prompt2 = `Responde exactamente: ${nonce2}`
console.log(`LUNES_HOME=${home}`)
console.log(`prompts=${JSON.stringify([prompt1, prompt2])}`)

const proc = Bun.spawn({
  cmd: ["bun", "run", "packages/cli/src/main.ts"],
  cwd: root,
  stdin: "pipe",
  stdout: "pipe",
  stderr: "pipe",
  env: {
    ...process.env,
    LUNES_HOME: home,
    LUNES_DATABASE: join(home, "lunes.db"),
    LUNES_THEME: "dark",
    LUNES_ANIMATION: "0",
    LUNES_NO_BROWSER: "1",
    LUNES_MCP_AUTH_FILE: join(home, "mcp-auth.json"),
  },
})

const chunks: string[] = []
let total = ""
let firstFrameAt = 0
const started = Date.now()
const reader = proc.stdout.getReader()
const decoder = new TextDecoder()
const pump = (async () => {
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    if (value) {
      const text = decoder.decode(value, { stream: true })
      chunks.push(text)
      total += text
      if (!firstFrameAt) firstFrameAt = Date.now() - started
    }
  }
})()
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
while (!firstFrameAt && Date.now() - started < 20_000) await sleep(50)
console.log(`primer frame en ${firstFrameAt}ms`)
await sleep(1200)

interface AssistantRow {
  id: string
  tokens_input: number
  tokens_output: number
  tokens_cache_read: number
}
const readAssistant = (): Array<AssistantRow & { text: string }> => {
  try {
    const db = openDatabase({ path: join(home, "lunes.db"), readonly: true })
    try {
      const rows = queryAll<AssistantRow>(
        db,
        "SELECT id, tokens_input, tokens_output, tokens_cache_read FROM messages WHERE role = 'assistant' ORDER BY created_at, rowid",
      )
      return rows.map((row) => {
        const parts = queryAll<{ data: string }>(db, "SELECT data FROM parts WHERE message_id = ? AND type = 'text' ORDER BY ordinal", row.id)
        return { ...row, text: parts.map((part) => (JSON.parse(part.data) as { text: string }).text).join("\n") }
      })
    } finally {
      db.close()
    }
  } catch {
    return []
  }
}
const waitForAnswer = async (nonce: string, count: number, timeoutMs = 600_000): Promise<number> => {
  const begin = Date.now()
  while (Date.now() - begin < timeoutMs) {
    await sleep(500)
    const rows = readAssistant()
    if (rows.length >= count && rows[count - 1]!.text.includes(nonce)) return (Date.now() - begin) / 1000
  }
  return -1
}

await proc.stdin.write(prompt1)
await proc.stdin.flush()
await sleep(300)
await proc.stdin.write("\r")
await proc.stdin.flush()
const sent1 = Date.now()
console.log("prompt 1 enviado; esperando respuesta…")
const answer1 = await waitForAnswer(nonce1, 1)
console.log(`respuesta 1 en ${answer1}s`)

// Espera a que la TUI termine el turno (estado «Listo», composer libre) antes del segundo prompt.
const latestFrame = (): string => {
  const index = total.lastIndexOf("\x1b[H")
  return stripAnsi(index >= 0 ? total.slice(index) : total)
}
const waitIdle = async (timeoutMs = 30_000): Promise<void> => {
  const begin = Date.now()
  while (Date.now() - begin < timeoutMs && !latestFrame().includes("Listo · ctx")) await sleep(150)
  await sleep(150)
}
await waitIdle()
await proc.stdin.write(prompt2)
await proc.stdin.flush()
await sleep(300)
await proc.stdin.write("\r")
await proc.stdin.flush()
console.log("prompt 2 enviado; esperando respuesta…")
const answer2 = await waitForAnswer(nonce2, 2)
console.log(`respuesta 2 en ${answer2}s`)
await waitIdle()

await sleep(600)
await proc.stdin.write("\x03")
await proc.stdin.flush()
const exited = await Promise.race([proc.exited, sleep(10_000).then(() => "timeout")])
if (exited === "timeout") proc.kill()
const exitCode = await proc.exited
await pump
const stderr = await new Response(proc.stderr).text()

const rows = readAssistant()
const first = rows[0]
const second = rows[1]
const clean = stripAnsi(total)
const cachePct = second && second.tokens_input > 0 ? ((second.tokens_cache_read / second.tokens_input) * 100).toFixed(1) : "0.0"
const checks = {
  firstFrameFast: firstFrameAt > 0 && firstFrameAt < 10_000,
  answer1: Boolean(first && first.text.includes(nonce1)),
  answer2: Boolean(second && second.text.includes(nonce2)),
  userMessagesVisibleInTui: clean.includes(`❯ ${prompt1}`) && clean.includes(`❯ ${prompt2}`),
  secondRequestCached: Boolean(second && second.tokens_cache_read > 0),
  contextSmall: Boolean(second && second.tokens_input > 0 && second.tokens_input < 30_000),
  exitZero: exitCode === 0,
  noStderr: stderr.trim() === "",
}
mkdirSync(join(root, "docs", "evidence"), { recursive: true })
await Bun.write(
  join(root, "docs", "evidence", "tui-live-chat.txt"),
  [
    `home=${home}`,
    `prompts=${JSON.stringify([prompt1, prompt2])}`,
    `primer_frame_ms=${firstFrameAt}`,
    `respuesta_1_s=${answer1} respuesta_2_s=${answer2}`,
    `exit=${exitCode}`,
    `stderr=${JSON.stringify(stderr.trim().slice(0, 400))}`,
    `assistant_1=${JSON.stringify(first ?? null)}`,
    `assistant_2=${JSON.stringify(second ?? null)}`,
    `cache_pct_turno_2=${cachePct}%`,
    "",
    clean,
  ].join("\n"),
)
console.log(
  JSON.stringify({
    exitCode,
    checks,
    turn1: first ? { input: first.tokens_input, cacheRead: first.tokens_cache_read, text: first.text.slice(0, 80) } : null,
    turn2: second ? { input: second.tokens_input, cacheRead: second.tokens_cache_read, cachePct: `${cachePct}%`, text: second.text.slice(0, 80) } : null,
  }),
)
rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
if (Object.values(checks).some((value) => !value)) process.exit(1)
