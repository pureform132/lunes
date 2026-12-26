/**
 * Regenera `packages/core/src/persona-guide.ts` desde `persona-guide.md`
 * (la fuente canónica editable del diccionario). Uso: bun run script/gen-persona-guide.ts
 */
import { join } from "node:path"

const root = join(import.meta.dir, "..")
const mdPath = join(root, "packages", "core", "src", "persona-guide.md")
const outPath = join(root, "packages", "core", "src", "persona-guide.ts")
const md = (await Bun.file(mdPath).text()).trim()
const body = `/**
 * GENERATED from persona-guide.md by script/gen-persona-guide.ts — do not edit by hand.
 * Edit persona-guide.md and re-run: bun run script/gen-persona-guide.ts
 */
export const PERSONA_GUIDE_BUNDLED = ${JSON.stringify(md)}
`
await Bun.write(outPath, body)
console.log(`persona-guide.ts regenerado (${body.length} bytes, ${md.length} chars de guía)`)
