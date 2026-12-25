#!/usr/bin/env bun
/**
 * Secret gate: scans every file that would be committed (tracked + untracked
 * non-ignored) for API keys, tokens and private keys. Prints file:line and the
 * pattern name; never prints the secret itself.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"

const root = join(import.meta.dir, "..")

const patterns: Array<{ name: string; regex: RegExp }> = [
  { name: "openai-style key", regex: /sk-[A-Za-z0-9_\-]{20,}/ },
  { name: "google api key", regex: /AIza[0-9A-Za-z_\-]{30,}/ },
  { name: "github token", regex: /(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}/ },
  { name: "nvidia key", regex: /nvapi-[A-Za-z0-9_\-]{20,}/ },
  { name: "anthropic key", regex: /sk-ant-[A-Za-z0-9_\-]{20,}/ },
  { name: "private key", regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { name: "aws key", exec: undefined as never, regex: /AKIA[0-9A-Z]{16}/ },
]

const list = Bun.spawnSync({ cmd: ["git", "ls-files", "--cached", "--others", "--exclude-standard"], cwd: root, stdout: "pipe" })
const files = list.stdout.toString().split(/\r?\n/).filter(Boolean)
let findings = 0
for (const file of files) {
  let text: string
  try {
    const stat = Bun.file(join(root, file))
    if (stat.size > 3_000_000) continue
    text = readFileSync(join(root, file), "utf8")
  } catch {
    continue
  }
  const lines = text.split(/\r?\n/)
  lines.forEach((line, index) => {
    for (const pattern of patterns) {
      if (pattern.regex.test(line)) {
        findings++
        console.log(`${file}:${index + 1}: ${pattern.name}`)
      }
    }
  })
}
console.log(`secret-scan: ${files.length} archivos escaneados, ${findings} hallazgos`)
process.exit(findings > 0 ? 1 : 0)
