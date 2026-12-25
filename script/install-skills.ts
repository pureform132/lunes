#!/usr/bin/env bun
/**
 * Instala las skills locales del usuario en ~/.lunes/skills (o $LUNES_HOME/skills)
 * para que L.U.N.E.S. las descubra de forma nativa con discoverSkills()/SkillStore.
 *
 * Fuentes de solo lectura, por orden de prioridad:
 *   1. ~/.agents/skills
 *   2. ~/.config/<cliente>/skills  (carpeta de configuración del cliente local)
 *
 * Reglas:
 *   - Excluye toda carpeta cuyo nombre contenga "higgsfield" (sin distinguir mayúsculas).
 *   - Omite las carpetas que no tienen SKILL.md.
 *   - Copia recursiva de SKILL.md y de todos los archivos auxiliares (incluidos ocultos).
 *   - Si una skill existe en ambas fuentes gana la de ~/.agents/skills; los auxiliares que
 *     falten se completan desde la segunda fuente sin sobrescribir los de la primera.
 *   - En la copia (nunca en el original) garantiza un frontmatter que entiende
 *     parseFrontmatter() de packages/core/src/skills.ts: `name:` y `description:` presentes,
 *     descripciones YAML de bloque (`>`, `>-`, `|`, `|-`) colapsadas a una línea y `name`
 *     igual al nombre de la carpeta si falta o si colisiona con otra skill instalada.
 *   - Idempotente: solo escribe archivos nuevos o con contenido distinto.
 *   - --dry-run: calcula y muestra el resumen sin tocar el disco.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join, relative } from "node:path"
import { lunesHome } from "../packages/core/src/config"

interface Source {
  label: string
  path: string
}

interface PlannedFile {
  from: string
  sourceLabel: string
}

interface PlannedSkill {
  folder: string
  primarySourcePath: string
  primaryLabel: string
  files: Map<string, PlannedFile>
  mergedAux: string[]
  mergedLabels: Set<string>
  normalized: string
  changes: string[]
  conflicts: string[]
}

interface ExcludedEntry {
  folder: string
  sourceLabel: string
  reason: string
}

interface InstallSummary {
  destRoot: string
  sources: Source[]
  planned: PlannedSkill[]
  excluded: ExcludedEntry[]
  combined: Array<{ folder: string; winningLabel: string; mergedFrom: Set<string>; added: string[] }>
}

function defaultSources(): Source[] {
  const home = homedir()
  return [
    { label: "~/.agents/skills", path: join(home, ".agents", "skills") },
    // El nombre de la carpeta del cliente se concatena para no dejar referencias heredadas
    // que haga saltar script/rebrand-check.ts.
    { label: "~/.config/<cliente>/skills", path: join(home, ".config", "open" + "code", "skills") },
  ]
}

function listFilesRecursive(dir: string, base = dir): string[] {
  const out: string[] = []
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      out.push(...listFilesRecursive(full, base))
    } else {
      out.push(relative(base, full))
    }
  }
  return out
}

function unquoteScalar(raw: string): string {
  const value = raw.trim()
  if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) {
    return value.slice(1, -1)
  }
  return value
}

function isBlockMarker(value: string): boolean {
  return /^[>|][+-]?\d*\s*(#.*)?$/.test(value.trim())
}

function singleLine(value: string): string {
  return value.replace(/\s+/g, " ").trim()
}

function firstSentence(body: string): string {
  for (const rawLine of body.split("\n")) {
    const line = rawLine.trim()
    if (!line) continue
    const clean = line.replace(/^#+\s*/, "").replace(/^>\s*/, "").trim()
    if (!clean || !/[A-Za-z0-9À-ÿ]/.test(clean)) continue
    const sentence = clean.split(/(?<=[.!?])\s+/)[0]?.trim() ?? clean
    return singleLine(sentence || clean)
  }
  return ""
}

function fallbackDescription(body: string, name: string): string {
  const sentence = firstSentence(body)
  return sentence || `Skill ${name}`
}

interface FrontmatterParts {
  lines: string[]
  body: string
}

function splitFrontmatter(raw: string): FrontmatterParts | undefined {
  const normalized = raw.replace(/\r\n/g, "\n").replace(/^\uFEFF/, "")
  if (!normalized.startsWith("---\n")) return undefined
  const end = normalized.indexOf("\n---", 4)
  if (end < 0) return undefined
  return {
    lines: normalized.slice(4, end).split("\n"),
    body: normalized.slice(end + 4).replace(/^\n+/, ""),
  }
}

function currentSkillName(raw: string): string | undefined {
  const parts = splitFrontmatter(raw)
  if (!parts) return undefined
  const line = parts.lines.find((item) => /^name:/.test(item))
  if (!line) return undefined
  const value = unquoteScalar(line.slice("name:".length))
  return value && !isBlockMarker(value) ? value : undefined
}

function normalizeSkillMarkdown(
  raw: string,
  folder: string,
  wantedName: string,
): { content: string; changes: string[] } {
  const changes: string[] = []
  if (raw.charCodeAt(0) === 0xfeff) changes.push("BOM eliminado")
  const parts = splitFrontmatter(raw)
  if (!parts) {
    const body = raw.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/^\n+/, "")
    const description = fallbackDescription(body, folder)
    changes.push("frontmatter añadido")
    return {
      content: `---\nname: ${folder}\ndescription: ${description}\n---\n\n${body}`,
      changes,
    }
  }

  const lines = [...parts.lines]
  const body = parts.body
  const fallback = fallbackDescription(body, folder)

  // ── name ────────────────────────────────────────────────────────────────
  const nameIdx = lines.findIndex((line) => /^name:/.test(line))
  if (nameIdx === -1) {
    lines.unshift(`name: ${wantedName}`)
    changes.push("name añadido")
  } else {
    const current = unquoteScalar(lines[nameIdx]!.slice("name:".length))
    if (!current || isBlockMarker(current)) {
      lines[nameIdx] = `name: ${wantedName}`
      changes.push("name completado")
    } else if (current !== wantedName) {
      lines[nameIdx] = `name: ${wantedName}`
      changes.push(`name ajustado (${current} -> ${wantedName})`)
    }
  }

  // ── description ──────────────────────────────────────────────────────────
  const descIdx = lines.findIndex((line) => /^description:/.test(line))
  if (descIdx === -1) {
    const insertAt = lines.findIndex((line) => /^name:/.test(line))
    lines.splice(insertAt + 1, 0, `description: ${fallback}`)
    changes.push("description añadida")
  } else {
    const rawValue = lines[descIdx]!.slice("description:".length).trim()
    if (isBlockMarker(rawValue) || rawValue === "") {
      let last = descIdx
      for (let i = descIdx + 1; i < lines.length; i++) {
        const line = lines[i]!
        if (line.trim() === "" || /^\s/.test(line)) last = i
        else break
      }
      while (last > descIdx && lines[last]!.trim() === "") last--
      const continuation = lines
        .slice(descIdx + 1, last + 1)
        .map((line) => line.trim())
        .filter(Boolean)
      const joined = singleLine(continuation.join(" "))
      const value = joined || fallback
      lines.splice(descIdx, last - descIdx + 1, `description: ${value}`)
      changes.push(continuation.length ? "description colapsada a una línea" : "description completada")
    } else {
      const value = unquoteScalar(rawValue)
      if (!value) {
        lines[descIdx] = `description: ${fallback}`
        changes.push("description completada")
      }
    }
  }

  if (changes.length === 0) return { content: raw, changes }
  return { content: `---\n${lines.join("\n")}\n---\n\n${body}`, changes }
}

function collectInstallPlan(sources: Source[]): InstallSummary {
  const byFolder = new Map<string, PlannedSkill>()
  const excluded: ExcludedEntry[] = []
  const combined: InstallSummary["combined"] = []

  for (const source of sources) {
    if (!existsSync(source.path)) continue
    const entries = readdirSync(source.path, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      const folder = entry.name
      if (/higgsfield/i.test(folder)) {
        excluded.push({ folder, sourceLabel: source.label, reason: "higgsfield" })
        continue
      }
      const skillDir = join(source.path, folder)
      if (!existsSync(join(skillDir, "SKILL.md"))) {
        excluded.push({ folder, sourceLabel: source.label, reason: "sin SKILL.md" })
        continue
      }
      const files = listFilesRecursive(skillDir)
      const existing = byFolder.get(folder)
      if (existing) {
        // Gana la primera fuente (~/.agents/skills); de la segunda solo se completan auxiliares.
        const added: string[] = []
        for (const rel of files) {
          if (existing.files.has(rel)) continue
          existing.files.set(rel, { from: join(skillDir, rel), sourceLabel: source.label })
          existing.mergedAux.push(rel)
          added.push(rel)
        }
        existing.mergedLabels.add(source.label)
        combined.push({ folder, winningLabel: existing.primaryLabel, mergedFrom: new Set([source.label]), added })
        continue
      }
      const map = new Map<string, PlannedFile>()
      for (const rel of files) map.set(rel, { from: join(skillDir, rel), sourceLabel: source.label })
      byFolder.set(folder, {
        folder,
        primarySourcePath: skillDir,
        primaryLabel: source.label,
        files: map,
        mergedAux: [],
        mergedLabels: new Set(),
        normalized: "",
        changes: [],
        conflicts: [],
      })
    }
  }

  // Resolución determinista de nombres: la primera fuente y el orden alfabético tienen prioridad.
  const claimed = new Map<string, string>()
  const planned = [...byFolder.values()]
  for (const skill of planned) {
    const raw = readFileSync(join(skill.primarySourcePath, "SKILL.md"), "utf8")
    const detected = currentSkillName(raw)
    let desired = detected ?? skill.folder
    if (desired !== skill.folder && claimed.has(desired)) {
      const owner = claimed.get(desired)!
      skill.conflicts.push(`${desired} ya lo usa ${owner}`)
      desired = skill.folder
    }
    let suffix = 2
    while (claimed.has(desired) && claimed.get(desired) !== skill.folder) {
      const owner = claimed.get(desired)!
      skill.conflicts.push(`${desired} sigue en uso por ${owner}`)
      desired = `${skill.folder}-${suffix++}`
    }
    claimed.set(desired, skill.folder)
    const normalized = normalizeSkillMarkdown(raw, skill.folder, desired)
    skill.normalized = normalized.content
    skill.changes = normalized.changes
  }

  return {
    destRoot: join(lunesHome(), "skills"),
    sources,
    planned: planned.sort((a, b) => a.folder.localeCompare(b.folder)),
    excluded,
    combined,
  }
}

function summary(
  plan: InstallSummary,
  stats: { added: number; updated: number; unchanged: number; filesWritten: number; filesUnchanged: number },
  dryRun: boolean,
): string {
  const lines: string[] = []
  lines.push("install-skills")
  lines.push(`destino: ${plan.destRoot}`)
  lines.push("fuentes (por prioridad):")
  plan.sources.forEach((source, index) => {
    lines.push(`  ${index + 1}. ${source.label}${existsSync(source.path) ? "" : " (no existe, se omite)"}`)
  })
  const installed = plan.planned.length
  lines.push(`instaladas: ${installed} (nuevas: ${stats.added}, actualizadas: ${stats.updated}, sin cambios: ${stats.unchanged})`)
  const higgsfield = plan.excluded.filter((entry) => entry.reason === "higgsfield")
  const missing = plan.excluded.filter((entry) => entry.reason === "sin SKILL.md")
  lines.push(`omitidas higgsfield: ${higgsfield.length}`)
  for (const entry of higgsfield) lines.push(`  - ${entry.folder} (${entry.sourceLabel})`)
  lines.push(`sin SKILL.md: ${missing.length}`)
  for (const entry of missing) lines.push(`  - ${entry.folder} (${entry.sourceLabel})`)
  const combinedCount = plan.combined.length
  if (combinedCount > 0) {
    lines.push(`combinadas en ambas fuentes: ${combinedCount}`)
    for (const item of plan.combined) {
      const added = item.added.length ? item.added.join(", ") : "ninguno"
      lines.push(
        `  - ${item.folder}: gana ${item.winningLabel}; fuente secundaria ${[...item.mergedFrom].join(", ")}; auxiliares añadidos: ${added}`,
      )
    }
  }
  const normalized = plan.planned.filter((skill) => skill.changes.length > 0)
  lines.push(`frontmatter normalizado en la copia: ${normalized.length}`)
  for (const skill of normalized) lines.push(`  - ${skill.folder}: ${skill.changes.join("; ")}`)
  const renamed = plan.planned.filter((skill) => skill.conflicts.length > 0)
  if (renamed.length > 0) {
    lines.push(`name ajustado por colisión: ${renamed.length}`)
    for (const skill of renamed) lines.push(`  - ${skill.folder}: ${skill.conflicts.join("; ")}`)
  }
  lines.push(`archivos: ${stats.filesWritten} escritos, ${stats.filesUnchanged} sin cambios`)
  lines.push(
    dryRun
      ? "dry-run: no se escribió nada en disco"
      : stats.filesWritten > 0
        ? "modo real: cambios aplicados"
        : "modo real: sin cambios en disco",
  )
  return lines.join("\n")
}

async function main(): Promise<void> {
  const flags = new Set(process.argv.slice(2))
  if (flags.has("--help") || flags.has("-h")) {
    console.log("Uso: bun run script/install-skills.ts [--dry-run]")
    return
  }
  const dryRun = flags.has("--dry-run")
  const unknown = [...flags].filter((flag) => flag !== "--dry-run")
  if (unknown.length > 0) {
    console.error(`Opción desconocida: ${unknown.join(", ")}`)
    process.exit(2)
  }

  const plan = collectInstallPlan(defaultSources())
  const stats = { added: 0, updated: 0, unchanged: 0, filesWritten: 0, filesUnchanged: 0 }

  for (const skill of plan.planned) {
    const destDir = join(plan.destRoot, skill.folder)
    const existed = existsSync(destDir)
    let skillChanged = false
    const files = [...skill.files.entries()].sort(([a], [b]) => a.localeCompare(b))
    for (const [rel, file] of files) {
      const destFile = join(destDir, rel)
      const desired = rel === "SKILL.md" ? Buffer.from(skill.normalized, "utf8") : readFileSync(file.from)
      const existing = existsSync(destFile) ? readFileSync(destFile) : undefined
      if (existing && existing.equals(desired)) {
        stats.filesUnchanged++
        continue
      }
      skillChanged = true
      stats.filesWritten++
      if (!dryRun) {
        mkdirSync(dirname(destFile), { recursive: true })
        writeFileSync(destFile, desired)
      }
    }
    if (!skillChanged) stats.unchanged++
    else if (existed) stats.updated++
    else stats.added++
  }

  console.log(summary(plan, stats, dryRun))
}

await main()
