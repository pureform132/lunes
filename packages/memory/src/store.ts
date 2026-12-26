/**
 * Persistent memory. SQLite is the structured source of truth; soul.md and
 * memory.md are human-readable mirrors that the user can edit, export or
 * delete. File edits are re-imported on the next start.
 */
import type { Database } from "bun:sqlite"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { MemoryEntry, MemoryKind } from "@lunes/core"
import { contentHash, estimateTokens, id, kvGet, kvSet, now, queryAll, queryOne, run } from "@lunes/core"

interface MemoryRow {
  id: string
  kind: MemoryKind
  section: string
  content: string
  source: string
  importance: number
  created_at: number
  updated_at: number
  last_accessed_at: number
  access_count: number
  hash: string
}

function mapEntry(row: MemoryRow): MemoryEntry {
  return {
    id: row.id,
    kind: row.kind,
    section: row.section,
    content: row.content,
    source: row.source,
    importance: row.importance,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastAccessedAt: row.last_accessed_at,
    accessCount: row.access_count,
    hash: row.hash,
  }
}

export interface MemoryStoreOptions {
  dir: string
  soulFile?: string
  memoryFile?: string
}

export class MemoryStore {
  private readonly dir: string
  readonly soulPath: string
  readonly memoryPath: string

  constructor(
    private readonly db: Database,
    options: MemoryStoreOptions,
  ) {
    this.dir = options.dir
    this.soulPath = options.soulFile ?? join(this.dir, "soul.md")
    this.memoryPath = options.memoryFile ?? join(this.dir, "memory.md")
    mkdirSync(this.dir, { recursive: true })
  }

  /** Load user-edited files into the DB, then normalize the files. */
  async init(): Promise<void> {
    await this.importSoul()
    await this.importMemoryFile()
    await this.renderFiles()
  }

  private async importSoul(): Promise<void> {
    let text: string
    try {
      text = readFileSync(this.soulPath, "utf8")
    } catch {
      return
    }
    const hash = contentHash(text)
    if (kvGet<string>(this.db, "memory.soul.hash") === hash) return
    if (text.trim()) {
      run(this.db, "DELETE FROM memory_entries WHERE kind = 'soul'")
      this.insert({ kind: "soul", section: "identidad", content: text.trim(), source: "soul.md", importance: 1 })
    }
  }

  private async importMemoryFile(): Promise<void> {
    let text: string
    try {
      text = readFileSync(this.memoryPath, "utf8")
    } catch {
      return
    }
    const hash = contentHash(text)
    if (kvGet<string>(this.db, "memory.file.hash") === hash) return
    let section = "general"
    for (const line of text.split(/\r?\n/)) {
      const header = /^##\s+(.+)$/.exec(line.trim())
      if (header) {
        section = header[1]!.trim().toLowerCase()
        continue
      }
      const bullet = /^[-*]\s+(.+)$/.exec(line.trim())
      if (bullet) this.saveEntry({ kind: "memory", section, content: bullet[1]!, source: "memory.md", importance: 0.6 })
    }
  }

  private renderFiles(): void {
    const soul = this.list({ kind: "soul" })
      .map((entry) => entry.content)
      .join("\n\n")
    const soulText = soul || "# Alma de L.U.N.E.S.\n\nIdentidad, tono y valores del agente. Edita este archivo libremente.\n"
    writeFileSync(this.soulPath, soulText.endsWith("\n") ? soulText : soulText + "\n", "utf8")
    kvSet(this.db, "memory.soul.hash", contentHash(soulText))

    const entries = this.list({ kind: "memory" })
    const sections = new Map<string, MemoryEntry[]>()
    for (const entry of entries) {
      const list = sections.get(entry.section) ?? []
      list.push(entry)
      sections.set(entry.section, list)
    }
    const lines = ["# Memoria de L.U.N.E.S.", "", "Hechos duraderos sobre el usuario. Edita o borra líneas libremente.", ""]
    for (const [section, list] of [...sections.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      lines.push(`## ${section}`)
      for (const entry of list.sort((a, b) => b.importance - a.importance)) lines.push(`- ${entry.content}`)
      lines.push("")
    }
    const memoryText = lines.join("\n")
    writeFileSync(this.memoryPath, memoryText, "utf8")
    kvSet(this.db, "memory.file.hash", contentHash(memoryText))
  }

  private insert(input: {
    kind: MemoryKind
    section: string
    content: string
    source: string
    importance: number
  }): MemoryEntry {
    const timestamp = now()
    const entryID = id("mem")
    run(
      this.db,
      `INSERT INTO memory_entries(id, kind, section, content, source, importance, created_at, updated_at, hash)
       VALUES(?,?,?,?,?,?,?,?,?)`,
      entryID,
      input.kind,
      input.section,
      input.content,
      input.source,
      input.importance,
      timestamp,
      timestamp,
      contentHash(input.content.trim().toLowerCase()),
    )
    return this.get(entryID)!
  }

  /** Save with exact and near deduplication; reinforces importance on repeat. */
  save(input: {
    kind: MemoryKind
    content: string
    section?: string
    source?: string
    importance?: number
  }): MemoryEntry {
    const entry = this.saveEntry(input)
    this.renderFiles()
    return entry
  }

  private saveEntry(input: {
    kind: MemoryKind
    content: string
    section?: string
    source?: string
    importance?: number
  }): MemoryEntry {
    const content = input.content.trim()
    if (!content) throw new Error("memoria vacía")
    const normalized = content.toLowerCase().replace(/\s+/g, " ")
    const exact = queryOne<MemoryRow>(
      this.db,
      "SELECT * FROM memory_entries WHERE hash = ? OR lower(replace(content, char(10), ' ')) = ?",
      contentHash(normalized),
      normalized,
    )
    if (exact) {
      run(
        this.db,
        "UPDATE memory_entries SET importance = MIN(1.0, importance + 0.05), updated_at = ? WHERE id = ?",
        now(),
        exact.id,
      )
      return this.get(exact.id)!
    }
    // Casi-duplicados («El usuario se llama X» del agente vs «me llamo X» de la
    // extracción automática): si las palabras coinciden en su mayoría, se refuerza
    // la entrada existente en vez de guardar la misma idea dos veces.
    const tokens = new Set(normalized.split(/[^a-záéíóúñ0-9]+/).filter((word) => word.length > 2))
    if (tokens.size >= 4) {
      for (const row of queryAll<MemoryRow>(this.db, "SELECT * FROM memory_entries WHERE kind = ?", input.kind)) {
        const other = row.content.toLowerCase().replace(/\s+/g, " ")
        const otherTokens = new Set(other.split(/[^a-záéíóúñ0-9]+/).filter((word) => word.length > 2))
        if (otherTokens.size < 4) continue
        let shared = 0
        for (const word of tokens) if (otherTokens.has(word)) shared++
        // Contención del conjunto menor: «me llamo Cesar David» ≈ «se llama Cesar David».
        const containment = shared / Math.min(tokens.size, otherTokens.size)
        if (shared >= 3 && containment >= 0.75) {
          run(
            this.db,
            "UPDATE memory_entries SET importance = MIN(1.0, importance + 0.05), updated_at = ? WHERE id = ?",
            now(),
            row.id,
          )
          return this.get(row.id)!
        }
      }
    }
    return this.insert({
      kind: input.kind,
      section: input.section ?? "general",
      content,
      source: input.source ?? "manual",
      importance: input.importance ?? 0.5,
    })
  }

  get(entryID: string): MemoryEntry | undefined {
    const row = queryOne<MemoryRow>(this.db, "SELECT * FROM memory_entries WHERE id = ?", entryID)
    return row ? mapEntry(row) : undefined
  }

  list(options: { kind?: MemoryKind; limit?: number } = {}): MemoryEntry[] {
    const rows = queryAll<MemoryRow>(
      this.db,
      `SELECT * FROM memory_entries ${options.kind ? "WHERE kind = ?" : ""} ORDER BY importance DESC, updated_at DESC LIMIT ?`,
      ...(options.kind ? [options.kind] : []),
      options.limit ?? 10_000,
    )
    return rows.map(mapEntry)
  }

  forget(selector: { id?: string; query?: string }): number {
    if (selector.id) {
      run(this.db, "DELETE FROM memory_entries WHERE id = ?", selector.id)
      this.renderFiles()
      return 1
    }
    if (selector.query) {
      const like = `%${selector.query.toLowerCase()}%`
      const result = run(this.db, "DELETE FROM memory_entries WHERE lower(content) LIKE ?", like)
      this.renderFiles()
      return result.changes
    }
    return 0
  }

  clear(kind?: MemoryKind): void {
    if (kind) run(this.db, "DELETE FROM memory_entries WHERE kind = ?", kind)
    else run(this.db, "DELETE FROM memory_entries")
    this.renderFiles()
  }

  markAccessed(entries: MemoryEntry[]): void {
    for (const entry of entries) {
      run(
        this.db,
        "UPDATE memory_entries SET last_accessed_at = ?, access_count = access_count + 1 WHERE id = ?",
        now(),
        entry.id,
      )
    }
  }

  /**
   * One-shot cleanup (Hermes-style memory review): delete entries the caller's
   * junk predicate rejects, then merge near-duplicates (token containment ≥0.75,
   * shared ≥3 — same rule as saveEntry) keeping the most important/recent copy.
   * Returns the removed entry ids.
   */
  consolidate(isJunk: (entry: MemoryEntry) => boolean): string[] {
    const removed: string[] = []
    const kept: MemoryEntry[] = []
    for (const entry of this.list({ kind: "memory", limit: 10_000 })) {
      if (isJunk(entry)) removed.push(entry.id)
      else kept.push(entry)
    }
    const tokenize = (content: string): Set<string> =>
      new Set(content.toLowerCase().replace(/\s+/g, " ").split(/[^a-záéíóúñ0-9]+/).filter((word) => word.length > 2))
    const drop = new Set<string>()
    for (let i = 0; i < kept.length; i++) {
      const a = kept[i]!
      if (drop.has(a.id)) continue
      const ta = tokenize(a.content)
      if (ta.size < 4) continue
      for (let j = i + 1; j < kept.length; j++) {
        const b = kept[j]!
        if (drop.has(b.id)) continue
        const tb = tokenize(b.content)
        if (tb.size < 4) continue
        let shared = 0
        for (const word of ta) if (tb.has(word)) shared++
        const containment = shared / Math.min(ta.size, tb.size)
        if (shared < 3 || containment < 0.75) continue
        const loser =
          a.importance !== b.importance ? (a.importance < b.importance ? a : b) : a.updatedAt <= b.updatedAt ? a : b
        drop.add(loser.id)
        removed.push(loser.id)
        if (loser.id === a.id) break
      }
    }
    for (const entryID of removed) run(this.db, "DELETE FROM memory_entries WHERE id = ?", entryID)
    if (removed.length) this.renderFiles()
    return removed
  }

  export(): { version: 1; exportedAt: number; entries: MemoryEntry[] } {
    return { version: 1, exportedAt: now(), entries: this.list() }
  }

  import(payload: { entries: MemoryEntry[] }): number {
    let imported = 0
    for (const entry of payload.entries ?? []) {
      const exists = queryOne<{ id: string }>(this.db, "SELECT id FROM memory_entries WHERE hash = ?", entry.hash)
      if (exists) continue
      this.insert({
        kind: entry.kind,
        section: entry.section,
        content: entry.content,
        source: "import",
        importance: entry.importance,
      })
      imported++
    }
    this.renderFiles()
    return imported
  }

  tokenEstimate(): number {
    return this.list().reduce((sum, entry) => sum + estimateTokens(entry.content), 0)
  }
}

export { mapEntry }
export type { MemoryRow }
