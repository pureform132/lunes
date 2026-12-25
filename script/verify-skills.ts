#!/usr/bin/env bun
/**
 * Verificación de que L.U.N.E.S. descubre las skills locales instaladas en
 * ~/.lunes/skills (o $LUNES_HOME/skills) usando el código real de packages/core/src:
 * openDatabase(":memory:") + SkillStore + discoverSkills().
 *
 * Sale con código 1 si:
 *   - no se carga ninguna skill,
 *   - hay nombres duplicados o descripciones vacías/invalidas,
 *   - alguna skill se llama higgsfield*,
 *   - alguna skill instalada no queda con scope "global".
 */
import { readdirSync } from "node:fs"
import { join } from "node:path"
import { lunesHome } from "../packages/core/src/config"
import { openDatabase } from "../packages/core/src/db"
import { SkillStore, discoverSkills } from "../packages/core/src/skills"

const directory = process.cwd()
const db = openDatabase({ path: ":memory:" })
const store = new SkillStore(db)
const found = await discoverSkills({ directory, store })

const globalSkills = found.filter((skill) => skill.scope === "global")
const projectSkills = found.filter((skill) => skill.scope === "project")
const otherSkills = found.filter((skill) => skill.scope !== "global" && skill.scope !== "project")
const higgsfield = found.filter((skill) => /higgsfield/i.test(skill.name))
const names = found.map((skill) => skill.name)
const duplicates = [...new Set(names.filter((name, index) => names.indexOf(name) !== index))]
const invalidDescriptions = found.filter(
  (skill) => !skill.description.trim() || /^[>|][+-]?\d*$/.test(skill.description.trim()),
)
const registered = store.list()

let folders = 0
try {
  folders = readdirSync(join(lunesHome(), "skills"), { withFileTypes: true }).filter((entry) => entry.isDirectory()).length
} catch {
  folders = 0
}

console.log("verify-skills")
console.log(`directorio: ${directory}`)
console.log(`home de L.U.N.E.S.: ${lunesHome()}`)
console.log(`carpetas en ${join(lunesHome(), "skills")}: ${folders}`)
console.log(`skills cargadas: ${found.length}`)
console.log(`registradas en SkillStore: ${registered.length}`)
console.log(`scope global: ${globalSkills.length}`)
console.log(`scope project: ${projectSkills.length}`)
console.log(`scope auto/otras: ${otherSkills.length}`)
console.log(`nombres duplicados: ${duplicates.length}${duplicates.length ? ` (${duplicates.join(", ")})` : ""}`)
console.log(`descripciones inválidas: ${invalidDescriptions.length}`)
console.log(`skills higgsfield*: ${higgsfield.length}${higgsfield.length ? ` (${higgsfield.map((skill) => skill.name).join(", ")})` : ""}`)
console.log(`nombres (${found.length}):`)
found.forEach((skill, index) => {
  console.log(`  ${String(index + 1).padStart(2, " ")}. ${skill.name} [${skill.scope}]`)
})

db.close()

const ok =
  found.length > 0 &&
  globalSkills.length === found.length &&
  duplicates.length === 0 &&
  invalidDescriptions.length === 0 &&
  higgsfield.length === 0 &&
  found.length === folders
console.log(ok ? "RESULTADO: OK" : "RESULTADO: FALLO")
if (!ok) process.exit(1)
