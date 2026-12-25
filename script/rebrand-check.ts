#!/usr/bin/env bun
/**
 * Rebrand gate: fails when a legacy product name leaks into shipped source,
 * UI strings, package names or docs. `vendor/` (reference checkouts) is out of
 * scope because it is never shipped.
 */
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"

const ROOT = join(import.meta.dir, "..")
const FORBIDDEN = /\b(opencode|hermes[- ]?agent|anomaly|nous research)\b/i
const SKIP_DIRS = new Set(["node_modules", "vendor", ".git", "dist", "out", "release", "coverage", ".lunes"])
const SKIP_FILES = /^(discovery-.*\.md)$/
// The gate itself must contain the forbidden patterns; it is not shipped text.
const SKIP_PATHS = new Set([join("script", "rebrand-check.ts")])
const TEXT_EXT = /\.(ts|tsx|js|jsx|json|md|css|html|yml|yaml|toml|ps1|cmd|sh|txt)$/i

let violations = 0
let scanned = 0

function walk(dir: string) {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue
    const full = join(dir, entry)
    const st = statSync(full)
    if (st.isDirectory()) {
      walk(full)
      continue
    }
    if (!TEXT_EXT.test(entry)) continue
    if (SKIP_FILES.test(entry)) continue
    if (SKIP_PATHS.has(relative(ROOT, full))) continue
    scanned++
    const lines = readFileSync(full, "utf8").split(/\r?\n/)
    lines.forEach((line, i) => {
      if (FORBIDDEN.test(line)) {
        violations++
        console.error(`${relative(ROOT, full)}:${i + 1}: ${line.trim().slice(0, 140)}`)
      }
    })
  }
}

walk(ROOT)
console.log(`rebrand-check: ${scanned} archivos escaneados, ${violations} referencias heredadas`)
if (violations > 0) process.exit(1)
