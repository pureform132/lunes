/**
 * Skills: SKILL.md discovery from global/project folders, a versioned registry
 * in SQLite, and prompt-friendly indexes. The auto-creation pipeline writes
 * here too, so manual and learned skills share one lifecycle.
 */
import type { Database } from "bun:sqlite"
import { readdir, readFile } from "node:fs/promises"
import { join } from "node:path"
import type { Skill, SkillFrontmatter } from "./types"
import { queryAll, queryOne, run } from "./db"
import { lunesHome, skillsDir } from "./config"
import { contentHash, id, now } from "./util"

export interface ParsedSkillFile {
  frontmatter: Partial<SkillFrontmatter>
  body: string
}

export function parseFrontmatter(content: string): ParsedSkillFile {
  const normalized = content.replace(/\r\n/g, "\n")
  if (!normalized.startsWith("---\n")) return { frontmatter: {}, body: normalized }
  const end = normalized.indexOf("\n---", 4)
  if (end < 0) return { frontmatter: {}, body: normalized }
  const raw = normalized.slice(4, end)
  const body = normalized.slice(end + 4).replace(/^\n+/, "")
  const frontmatter: Record<string, unknown> = {}
  let currentKey: string | undefined
  for (const line of raw.split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) continue
    const listItem = /^\s*-\s+(.*)$/.exec(line)
    if (listItem && currentKey) {
      const existing = frontmatter[currentKey]
      const value = parseScalar(listItem[1]!)
      frontmatter[currentKey] = Array.isArray(existing) ? [...existing, value] : [value]
      continue
    }
    const match = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line)
    if (!match) continue
    const [, key, value] = match
    currentKey = key
    frontmatter[key!] = value ? parseScalar(value) : undefined
  }
  if (frontmatter.metadata && typeof frontmatter.metadata === "object") {
    // nested metadata is ignored; flat keys are what SKILL.md uses
  }
  return { frontmatter: frontmatter as Partial<SkillFrontmatter>, body }
}

function parseScalar(raw: string): unknown {
  const value = raw.trim()
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    return value.slice(1, -1)
  }
  if (value.startsWith("[") && value.endsWith("]")) {
    return value
      .slice(1, -1)
      .split(",")
      .map((item) => item.trim().replace(/^["']|["']$/g, ""))
      .filter(Boolean)
  }
  if (value === "true") return true
  if (value === "false") return false
  return value
}

interface SkillRow {
  id: string
  name: string
  description: string
  content: string
  scope: Skill["scope"]
  path: string | null
  version: number
  status: Skill["status"]
  created_at: number
  updated_at: number
  usage_count: number
  last_used_at: number | null
}

function mapSkill(row: SkillRow): Skill {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    content: row.content,
    scope: row.scope,
    path: row.path ?? undefined,
    version: row.version,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    usageCount: row.usage_count,
    lastUsedAt: row.last_used_at ?? undefined,
  }
}

export class SkillStore {
  constructor(private readonly db: Database) {}

  list(options: { status?: Skill["status"]; limit?: number } = {}): Skill[] {
    const rows = queryAll<SkillRow>(
      this.db,
      `SELECT * FROM skills ${options.status ? "WHERE status = ?" : ""} ORDER BY updated_at DESC LIMIT ?`,
      ...(options.status ? [options.status] : []),
      options.limit ?? 200,
    )
    return rows.map(mapSkill)
  }

  byName(name: string): Skill | undefined {
    const row = queryOne<SkillRow>(this.db, "SELECT * FROM skills WHERE name = ?", name)
    return row ? mapSkill(row) : undefined
  }

  upsert(input: {
    name: string
    description: string
    content: string
    scope: Skill["scope"]
    path?: string
    status?: Skill["status"]
  }): Skill {
    const existing = this.byName(input.name)
    const timestamp = now()
    if (existing) {
      const changed = existing.content !== input.content
      const version = changed ? existing.version + 1 : existing.version
      run(
        this.db,
        `UPDATE skills SET description = ?, content = ?, scope = ?, path = ?, version = ?, status = ?, updated_at = ?
         WHERE id = ?`,
        input.description,
        input.content,
        input.scope,
        input.path ?? null,
        version,
        input.status ?? existing.status,
        timestamp,
        existing.id,
      )
      if (changed) {
        run(
          this.db,
          "INSERT INTO skill_versions(id, skill_id, version, content, approved, created_at) VALUES(?,?,?,?,?,?)",
          id("skv"),
          existing.id,
          version,
          input.content,
          1,
          timestamp,
        )
      }
      return this.byName(input.name)!
    }
    const skillID = id("skl")
    run(
      this.db,
      `INSERT INTO skills(id, name, description, content, scope, path, version, status, created_at, updated_at)
       VALUES(?,?,?,?,?,?,1,?,?,?)`,
      skillID,
      input.name,
      input.description,
      input.content,
      input.scope,
      input.path ?? null,
      input.status ?? "active",
      timestamp,
      timestamp,
    )
    run(
      this.db,
      "INSERT INTO skill_versions(id, skill_id, version, content, approved, created_at) VALUES(?,?,?,?,?,?)",
      id("skv"),
      skillID,
      1,
      input.content,
      1,
      timestamp,
    )
    return this.byName(input.name)!
  }

  recordUsage(name: string): void {
    run(this.db, "UPDATE skills SET usage_count = usage_count + 1, last_used_at = ? WHERE name = ?", now(), name)
  }

  setStatus(name: string, status: Skill["status"]): void {
    run(this.db, "UPDATE skills SET status = ?, updated_at = ? WHERE name = ?", status, now(), name)
  }

  versions(skillID: string): Array<{ version: number; content: string; approved: boolean; createdAt: number }> {
    return queryAll<{ version: number; content: string; approved: number; created_at: number }>(
      this.db,
      "SELECT version, content, approved, created_at FROM skill_versions WHERE skill_id = ? ORDER BY version DESC",
      skillID,
    ).map((row) => ({ version: row.version, content: row.content, approved: row.approved === 1, createdAt: row.created_at }))
  }

  delete(name: string): void {
    run(this.db, "DELETE FROM skills WHERE name = ?", name)
  }
}

export interface DiscoverSkillsOptions {
  directory: string
  store: SkillStore
  extraPaths?: string[]
}

const SKILL_DIRS = (home: string, directory: string, extra: string[]) => [
  ...extra,
  join(home, "skills"),
  join(directory, ".lunes", "skills"),
]

/** Sync SKILL.md files on disk into the registry. Project skills win. */
export async function discoverSkills(options: DiscoverSkillsOptions): Promise<Skill[]> {
  const extra = options.extraPaths ?? []
  const dirs = SKILL_DIRS(lunesHome(), options.directory, extra)
  const found: Skill[] = []
  for (const [index, dir] of dirs.entries()) {
    // Rutas extra y el directorio global (~/.lunes/skills) son "global"; solo la última
    // entrada (<proyecto>/.lunes/skills) es "project". No vale dir.includes(".lunes"):
    // el home por defecto (C:\Users\<usuario>\.lunes) también contiene ".lunes".
    const scope: Skill["scope"] = index <= extra.length ? "global" : "project"
    let entries: string[]
    try {
      entries = await readdir(dir)
    } catch {
      continue
    }
    for (const entry of entries) {
      const filePath = entry.endsWith(".md") ? join(dir, entry) : join(dir, entry, "SKILL.md")
      let content: string
      try {
        content = await readFile(filePath, "utf8")
      } catch {
        continue
      }
      const parsed = parseFrontmatter(content)
      const fallbackName = entry.replace(/\.md$/, "")
      const name = String(parsed.frontmatter.name ?? fallbackName).trim()
      const description = String(parsed.frontmatter.description ?? "").trim() || `Skill ${name}`
      const skill = options.store.upsert({ name, description, content: parsed.body || content, scope, path: filePath })
      found.push(skill)
    }
  }
  return found
}

export interface CommandDefinition {
  name: string
  description: string
  template: string
  path?: string
}

/** Custom slash commands: `.lunes/commands/*.md` and `~/.lunes/commands/*.md`. */
export async function loadCommands(directory: string): Promise<CommandDefinition[]> {
  const commands: CommandDefinition[] = []
  for (const dir of [join(directory, ".lunes", "commands"), join(lunesHome(), "commands")]) {
    let entries: string[]
    try {
      entries = await readdir(dir)
    } catch {
      continue
    }
    for (const entry of entries) {
      if (!entry.endsWith(".md")) continue
      const path = join(dir, entry)
      const raw = await readFile(path, "utf8")
      const parsed = parseFrontmatter(raw)
      commands.push({
        name: entry.replace(/\.md$/, ""),
        description: String(parsed.frontmatter.description ?? ""),
        template: parsed.body,
        path,
      })
    }
  }
  return commands
}

/** Expand a command template's $ARGUMENTS / $1..$9 placeholders. */
export function expandCommand(template: string, args: string): string {
  const tokens = args.trim().split(/\s+/).filter(Boolean)
  let out = template.replaceAll("$ARGUMENTS", args)
  tokens.forEach((token, index) => {
    out = out.replaceAll(`$${index + 1}`, token)
  })
  return out.trim()
}

export function skillsPromptIndex(skills: Skill[], limit = 100): Skill[] {
  return [...skills]
    .filter((skill) => skill.status === "active")
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, limit)
}

export function skillHash(skill: Skill): string {
  return contentHash(skill.content)
}

export { skillsDir }
