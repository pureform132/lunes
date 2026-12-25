#!/usr/bin/env bun
/**
 * Runs the TUI inside a real PTY (Bun.Terminal) with a chosen size and feeds
 * the raw ANSI output through a tiny VT emulator (autowrap + wide chars) to
 * compare what a terminal actually shows with the frame the TUI intended.
 *
 * Uso: bun run script/pty-capture.ts [cols] [rows] [keysHex]
 */
import { cpSync, copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { stripAnsi } from "../packages/tui/src/theme"

const root = join(import.meta.dir, "..")
const cols = Number(process.argv[2] ?? 150)
const rows = Number(process.argv[3] ?? 34)
const keys = process.argv[4] ?? "09" // por defecto Tab (Sesiones)
const realHome = join(process.env.USERPROFILE ?? "", ".lunes")
const home = mkdtempSync(join(tmpdir(), "lunes-pty-"))
const dbPath = join(home, "lunes.db")
for (const suffix of ["", "-wal", "-shm"]) {
  const source = join(realHome, "lunes.db" + suffix)
  if (existsSync(source)) copyFileSync(source, dbPath + suffix)
}
const realConfig = JSON.parse(readFileSync(join(realHome, "config.json"), "utf8"))
const testConfig = { ...realConfig, mcp: { servers: {} } }
writeFileSync(join(home, "config.json"), JSON.stringify(testConfig, null, 2))
if (existsSync(join(realHome, "secrets.json"))) copyFileSync(join(realHome, "secrets.json"), join(home, "secrets.json"))

// ── Mini emulador VT ───────────────────────────────────────────────────────
const WIDE_RANGES: Array<[number, number]> = [
  [0x1100, 0x115f], [0x2e80, 0x303e], [0x3041, 0x33ff], [0x3400, 0x4dbf], [0x4e00, 0x9fff],
  [0xa000, 0xa4cf], [0xac00, 0xd7a3], [0xf900, 0xfaff], [0xfe30, 0xfe4f], [0xff00, 0xff60],
  [0xffe0, 0xffe6], [0x1f300, 0x1f64f], [0x1f680, 0x1f6ff], [0x1f900, 0x1f9ff], [0x1fa70, 0x1faff],
  [0x2600, 0x27bf],
]
function charWidth(ch: string, wideEmoji: boolean): number {
  const cp = ch.codePointAt(0) ?? 0
  if (cp === 0x26a1) return wideEmoji ? 2 : 1 // ⚡
  for (const [a, b] of WIDE_RANGES) if (cp >= a && cp <= b) return 2
  return 1
}
class Vt {
  grid: string[][]
  row = 0
  col = 0
  wrap = false
  constructor(private readonly w: number, private readonly h: number, private readonly wideEmoji = false) {
    this.grid = Array.from({ length: h }, () => Array.from({ length: w }, () => " "))
  }
  scroll(): void {
    this.grid.shift()
    this.grid.push(Array.from({ length: this.w }, () => " "))
  }
  newline(): void {
    this.wrap = false
    this.row++
    if (this.row >= this.h) {
      this.scroll()
      this.row = this.h - 1
    }
  }
  put(ch: string): void {
    const width = charWidth(ch, this.wideEmoji)
    if (this.wrap) {
      this.col = 0
      this.newline()
    }
    if (this.col + width > this.w) {
      this.col = 0
      this.newline()
    }
    if (this.row >= 0 && this.row < this.h) {
      this.grid[this.row]![this.col] = ch
      if (width === 2 && this.col + 1 < this.w) this.grid[this.row]![this.col + 1] = ""
    }
    this.col += width
    if (this.col >= this.w) {
      this.col = this.w
      this.wrap = true
    }
  }
  feed(input: string): void {
    let i = 0
    while (i < input.length) {
      const ch = input[i]!
      if (ch === "\x1b") {
        const next = input[i + 1]
        if (next === "[") {
          let j = i + 2
          while (j < input.length && !/[@-~]/.test(input[j]!)) j++
          const seq = input.slice(i, j + 1)
          const final = input[j]
          if (final === "H") {
            this.row = 0
            this.col = 0
            this.wrap = false
          } else if (final === "J") {
            this.grid = Array.from({ length: this.h }, () => Array.from({ length: this.w }, () => " "))
          } else if (final === "K") {
            for (let x = this.col; x < this.w; x++) this.grid[this.row]![x] = " "
          }
          // SGR (m) y modos (h/l) se ignoran
          void seq
          i = j + 1
          continue
        }
        if (next === "]" || next === "_" || next === "P") {
          let j = i + 2
          while (j < input.length) {
            if (input[j] === "\x07") {
              j++
              break
            }
            if (input[j] === "\x1b" && input[j + 1] === "\\") {
              j += 2
              break
            }
            j++
          }
          i = j
          continue
        }
        i += 2
        continue
      }
      if (ch === "\r") {
        this.col = 0
        this.wrap = false
      } else if (ch === "\n") {
        this.newline()
      } else if (ch >= " ") {
        this.put(ch)
      }
      i++
    }
  }
  text(): string {
    return this.grid.map((row) => row.join("")).join("\n")
  }
}

// ── Lanzar la TUI en un PTY real ──────────────────────────────────────────
let output = ""
const decoder = new TextDecoder()
const term = new Bun.Terminal({
  cols,
  rows,
  data(_term, data) {
    output += decoder.decode(data, { stream: true })
  },
})
const proc = Bun.spawn({
  cmd: ["bun", "run", "packages/cli/src/main.ts"],
  cwd: root,
  terminal: term,
  env: {
    ...process.env,
    LUNES_HOME: home,
    LUNES_DATABASE: dbPath,
    LUNES_THEME: "dark",
    LUNES_ANIMATION: "0",
    LUNES_MCP_AUTH_FILE: join(home, "mcp-auth.json"),
    LUNES_NO_BROWSER: "1",
  },
} as never)
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const started = Date.now()
while (Date.now() - started < 30_000 && !output.includes("L.U.N.E.S.")) await sleep(100)
await sleep(800)
// Enviar teclas (hex, p. ej. "09" = Tab, "1b5b42" = abajo)
const bytes = Buffer.from(keys, "hex")
term.write(bytes)
await sleep(1800)
proc.kill()
await sleep(300)
try {
  term.close()
} catch {
  // ignore
}

const emuNormal = new Vt(cols, rows, false)
emuNormal.feed(output)
const emuWide = new Vt(cols, rows, true)
emuWide.feed(output)
const lastFrameIdx = output.lastIndexOf("\x1b[H")
const rawLastFrame = lastFrameIdx >= 0 ? stripAnsi(output.slice(lastFrameIdx)) : "(sin frame)"
const firstDiff = (a: string, b: string): string => {
  const la = a.split("\n")
  const lb = b.split("\n")
  for (let i = 0; i < Math.max(la.length, lb.length); i++) {
    if ((la[i] ?? "") !== (lb[i] ?? "")) return `fila ${i}: emu=${JSON.stringify((la[i] ?? "").slice(0, 80))} vs frame=${JSON.stringify((lb[i] ?? "").slice(0, 80))}`
  }
  return "iguales"
}
console.log(`cols=${cols} rows=${rows} bytes=${output.length}`)
console.log("── frame crudo (último \\x1b[H, stripAnsi) ──")
console.log(rawLastFrame.split(/\r?\n/).map((line, i) => `${String(i).padStart(2)}|${line}`).join("\n"))
console.log("── emulado ⚡ ancho 1 ──")
console.log(emuNormal.text().split("\n").map((line, i) => `${String(i).padStart(2)}|${line}`).join("\n"))
console.log("── diff emu(⚡=1) vs frame:", firstDiff(emuNormal.text(), rawLastFrame.replace(/\r/g, "")))
console.log("── diff emu(⚡=2) vs frame:", firstDiff(emuWide.text(), rawLastFrame.replace(/\r/g, "")))
rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
process.exit(0)
