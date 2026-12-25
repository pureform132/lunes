#!/usr/bin/env bun
/** Typecheck every L.U.N.E.S. package independently (no project references). */
import { join } from "node:path"

const root = join(import.meta.dir, "..")
const packages = ["core", "memory", "autoskills", "kanban", "adia", "app", "server", "cli", "tui"]
let failed = 0

for (const name of packages) {
  const proc = Bun.spawnSync(["bunx", "tsc", "--noEmit", "-p", `packages/${name}/tsconfig.json`], {
    cwd: root,
    stdout: "pipe",
    stderr: "pipe",
  })
  if (proc.exitCode !== 0) {
    failed++
    console.error(`✗ ${name}\n${proc.stdout.toString()}${proc.stderr.toString()}`)
  } else {
    console.log(`✓ ${name}`)
  }
}
console.log(failed === 0 ? "typecheck: todos los paquetes OK" : `typecheck: ${failed} paquete(s) con errores`)
process.exit(failed === 0 ? 0 : 1)
