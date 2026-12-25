/** Session and message persistence. All reads return plain typed contracts. */
import type { Database } from "bun:sqlite"
import type { Message, Part, Session, SessionCreateInput, TokenUsage } from "./types"
import { queryAll, queryOne, run, transaction } from "./db"
import { id, now, slugify } from "./util"

interface SessionRow {
  id: string
  slug: string
  title: string
  directory: string
  parent_id: string | null
  agent: string
  provider_id: string
  model_id: string
  created_at: number
  updated_at: number
  compacted_at: number | null
  archived: number
  tokens_input: number
  tokens_output: number
  tokens_cache_read: number
  tokens_cache_write: number
  cost: number
  metadata: string
}

interface MessageRow {
  id: string
  session_id: string
  role: Message["role"]
  parent_id: string | null
  provider_id: string | null
  model_id: string | null
  tokens_input: number
  tokens_output: number
  tokens_cache_read: number
  tokens_cache_write: number
  cost: number
  error: string | null
  metadata: string
  created_at: number
}

interface PartRow {
  id: string
  message_id: string
  session_id: string
  type: string
  ordinal: number
  data: string
  created_at: number
}

function mapSession(row: SessionRow): Session {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    directory: row.directory,
    parentID: row.parent_id ?? undefined,
    agent: row.agent,
    providerID: row.provider_id,
    modelID: row.model_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    compactedAt: row.compacted_at ?? undefined,
    archived: row.archived === 1,
    tokens: mapTokens(row.tokens_input, row.tokens_output, row.tokens_cache_read, row.tokens_cache_write),
    cost: row.cost,
    metadata: parseJson(row.metadata, {}),
  }
}

function mapMessage(row: MessageRow, parts: Part[]): Message {
  return {
    id: row.id,
    sessionID: row.session_id,
    role: row.role,
    parts,
    createdAt: row.created_at,
    parentID: row.parent_id ?? undefined,
    providerID: row.provider_id ?? undefined,
    modelID: row.model_id ?? undefined,
    tokens: mapTokens(row.tokens_input, row.tokens_output, row.tokens_cache_read, row.tokens_cache_write),
    cost: row.cost,
    error: row.error ?? undefined,
    metadata: parseJson(row.metadata, {}),
  }
}

function mapTokens(input: number, output: number, cacheRead: number, cacheWrite: number): TokenUsage {
  const tokens: TokenUsage = { input, output }
  if (cacheRead > 0) tokens.cacheRead = cacheRead
  if (cacheWrite > 0) tokens.cacheWrite = cacheWrite
  return tokens
}

function mapPart(row: PartRow): Part {
  return parseJson<Part>(row.data, { id: row.id, type: "text", text: "" } as Part)
}

function parseJson<T>(value: string | null, fallback: T): T {
  if (!value) return fallback
  try {
    return JSON.parse(value) as T
  } catch {
    return fallback
  }
}

export interface UndoOutcome {
  ok: boolean
  removed: number
  /** Present on redo (number of messages restored). */
  restored?: number
  messages: Message[]
  userText: string
  messageID?: string
}

function tokenTotals(messages: Message[]): { input: number; output: number; cacheRead: number; cacheWrite: number; cost: number } {
  let input = 0
  let output = 0
  let cacheRead = 0
  let cacheWrite = 0
  let cost = 0
  for (const message of messages) {
    if (message.role !== "assistant") continue
    input += message.tokens?.input ?? 0
    output += message.tokens?.output ?? 0
    cacheRead += message.tokens?.cacheRead ?? 0
    cacheWrite += message.tokens?.cacheWrite ?? 0
    cost += message.cost ?? 0
  }
  return { input, output, cacheRead, cacheWrite, cost }
}

export class SessionStore {
  constructor(private readonly db: Database) {}

  create(input: SessionCreateInput & { providerID: string; modelID: string }): Session {
    const timestamp = now()
    const title = input.title ?? "Nueva sesión"
    const session: Session = {
      id: id("ses"),
      slug: slugify(title),
      title,
      directory: input.directory ?? process.cwd(),
      parentID: input.parentID,
      agent: input.agent ?? "build",
      providerID: input.providerID,
      modelID: input.modelID,
      createdAt: timestamp,
      updatedAt: timestamp,
      archived: false,
      tokens: { input: 0, output: 0 },
      cost: 0,
      metadata: input.metadata ?? {},
    }
    run(
      this.db,
      `INSERT INTO sessions(id, slug, title, directory, parent_id, agent, provider_id, model_id,
        created_at, updated_at, tokens_input, tokens_output, cost, metadata)
       VALUES(?,?,?,?,?,?,?,?,?,?,0,0,0,?)`,
      session.id,
      session.slug,
      session.title,
      session.directory,
      session.parentID ?? null,
      session.agent,
      session.providerID,
      session.modelID,
      session.createdAt,
      session.updatedAt,
      JSON.stringify(session.metadata),
    )
    return session
  }

  get(sessionID: string): Session | undefined {
    const row = queryOne<SessionRow>(this.db, "SELECT * FROM sessions WHERE id = ?", sessionID)
    return row ? mapSession(row) : undefined
  }

  list(options: { directory?: string; includeArchived?: boolean; limit?: number; parentID?: string; excludeSubagents?: boolean } = {}): Session[] {
    const clauses: string[] = []
    const params: unknown[] = []
    if (!options.includeArchived) clauses.push("archived = 0")
    if (options.directory) {
      clauses.push("directory = ?")
      params.push(options.directory)
    }
    if (options.parentID !== undefined) {
      clauses.push("parent_id IS ?")
      params.push(options.parentID || null)
    }
    // Los subagentes creados por /swarm (agente dinámico `swarm-…`) no ensucian la lista principal.
    if (options.excludeSubagents) clauses.push("agent NOT LIKE 'swarm-%'")
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : ""
    const rows = queryAll<SessionRow>(
      this.db,
      `SELECT * FROM sessions ${where} ORDER BY updated_at DESC LIMIT ?`,
      ...params,
      options.limit ?? 100,
    )
    return rows.map(mapSession)
  }

  update(sessionID: string, patch: Partial<Pick<Session, "title" | "agent" | "providerID" | "modelID" | "archived" | "metadata" | "directory">>): void {
    const sets: string[] = ["updated_at = ?"]
    const params: unknown[] = [now()]
    if (patch.title !== undefined) {
      sets.push("title = ?", "slug = ?")
      params.push(patch.title, slugify(patch.title))
    }
    if (patch.directory !== undefined) {
      sets.push("directory = ?")
      params.push(patch.directory)
    }
    if (patch.agent !== undefined) {
      sets.push("agent = ?")
      params.push(patch.agent)
    }
    if (patch.providerID !== undefined) {
      sets.push("provider_id = ?")
      params.push(patch.providerID)
    }
    if (patch.modelID !== undefined) {
      sets.push("model_id = ?")
      params.push(patch.modelID)
    }
    if (patch.archived !== undefined) {
      sets.push("archived = ?")
      params.push(patch.archived ? 1 : 0)
    }
    if (patch.metadata !== undefined) {
      sets.push("metadata = ?")
      params.push(JSON.stringify(patch.metadata))
    }
    params.push(sessionID)
    run(this.db, `UPDATE sessions SET ${sets.join(", ")} WHERE id = ?`, ...params)
  }

  /** Full-text-ish search across session titles and message parts. */
  search(query: string, limit = 50): Array<Session & { matches: number }> {
    const needle = `%${query.trim().toLowerCase()}%`
    if (!query.trim()) return []
    const rows = queryAll<SessionRow & { matches: number }>(
      this.db,
      `SELECT s.*, COUNT(p.id) AS matches
       FROM sessions s
       LEFT JOIN messages m ON m.session_id = s.id
       LEFT JOIN parts p ON p.message_id = m.id AND lower(p.data) LIKE ?
       WHERE lower(s.title) LIKE ? OR p.id IS NOT NULL
       GROUP BY s.id
       ORDER BY s.updated_at DESC
       LIMIT ?`,
      needle,
      needle,
      limit,
    )
    return rows.map((row) => ({ ...mapSession(row), matches: Number(row.matches ?? 0) }))
  }

  delete(sessionID: string): void {
    run(this.db, "DELETE FROM sessions WHERE id = ?", sessionID)
  }

  touch(sessionID: string): void {
    run(this.db, "UPDATE sessions SET updated_at = ? WHERE id = ?", now(), sessionID)
  }

  addUsage(sessionID: string, tokens: TokenUsage, cost: number): void {
    run(
      this.db,
      `UPDATE sessions SET tokens_input = tokens_input + ?, tokens_output = tokens_output + ?,
        tokens_cache_read = tokens_cache_read + ?, tokens_cache_write = tokens_cache_write + ?,
        cost = cost + ?, updated_at = ? WHERE id = ?`,
      tokens.input,
      tokens.output,
      tokens.cacheRead ?? 0,
      tokens.cacheWrite ?? 0,
      cost,
      now(),
      sessionID,
    )
  }

  // ── Messages ────────────────────────────────────────────────────────────

  addMessage(
    sessionID: string,
    role: Message["role"],
    parts: Part[],
    meta: { providerID?: string; modelID?: string; parentID?: string; metadata?: Record<string, unknown> } = {},
  ): Message {
    const messageID = id("msg")
    const timestamp = now()
    transaction(this.db, () => {
      // Un mensaje nuevo del usuario acepta el último /undo y descarta la pila de /redo.
      if (role === "user" && !meta.metadata?.compaction) {
        run(this.db, "DELETE FROM session_reverts WHERE session_id = ?", sessionID)
      }
      run(
        this.db,
        `INSERT INTO messages(id, session_id, role, parent_id, provider_id, model_id, metadata, created_at)
         VALUES(?,?,?,?,?,?,?,?)`,
        messageID,
        sessionID,
        role,
        meta.parentID ?? null,
        meta.providerID ?? null,
        meta.modelID ?? null,
        JSON.stringify(meta.metadata ?? {}),
        timestamp,
      )
      parts.forEach((part, ordinal) => this.insertPart(messageID, sessionID, part, ordinal))
    })
    return {
      id: messageID,
      sessionID,
      role,
      parts,
      createdAt: timestamp,
      parentID: meta.parentID,
      providerID: meta.providerID,
      modelID: meta.modelID,
    }
  }

  private insertPart(messageID: string, sessionID: string, part: Part, ordinal: number): void {
    const stored = { ...part, id: part.id || id("prt") }
    run(
      this.db,
      "INSERT INTO parts(id, message_id, session_id, type, ordinal, data, created_at) VALUES(?,?,?,?,?,?,?)",
      stored.id,
      messageID,
      sessionID,
      stored.type,
      ordinal,
      JSON.stringify(stored),
      now(),
    )
  }

  appendPart(messageID: string, part: Part): Part {
    const message = queryOne<MessageRow>(this.db, "SELECT * FROM messages WHERE id = ?", messageID)
    if (!message) throw new Error(`Mensaje inexistente: ${messageID}`)
    const max = queryOne<{ max: number | null }>(
      this.db,
      "SELECT MAX(ordinal) AS max FROM parts WHERE message_id = ?",
      messageID,
    )
    const ordinal = (max?.max ?? -1) + 1
    const stored = { ...part, id: part.id || id("prt") } as Part
    this.insertPart(messageID, message.session_id, stored, ordinal)
    return stored
  }

  updatePart(partID: string, part: Part): void {
    run(this.db, "UPDATE parts SET data = ? WHERE id = ?", JSON.stringify(part), partID)
  }

  updateMessage(
    messageID: string,
    patch: { tokens?: TokenUsage; cost?: number; error?: string },
  ): void {
    const sets: string[] = []
    const params: unknown[] = []
    if (patch.tokens) {
      sets.push(
        "tokens_input = ?",
        "tokens_output = ?",
        "tokens_cache_read = ?",
        "tokens_cache_write = ?",
      )
      params.push(
        patch.tokens.input,
        patch.tokens.output,
        patch.tokens.cacheRead ?? 0,
        patch.tokens.cacheWrite ?? 0,
      )
    }
    if (patch.cost !== undefined) {
      sets.push("cost = ?")
      params.push(patch.cost)
    }
    if (patch.error !== undefined) {
      sets.push("error = ?")
      params.push(patch.error)
    }
    if (!sets.length) return
    params.push(messageID)
    run(this.db, `UPDATE messages SET ${sets.join(", ")} WHERE id = ?`, ...params)
  }

  getMessage(messageID: string): Message | undefined {
    const row = queryOne<MessageRow>(this.db, "SELECT * FROM messages WHERE id = ?", messageID)
    if (!row) return undefined
    return mapMessage(row, this.partsOf(messageID))
  }

  private partsOf(messageID: string): Part[] {
    return queryAll<PartRow>(this.db, "SELECT * FROM parts WHERE message_id = ? ORDER BY ordinal", messageID).map(mapPart)
  }

  messages(sessionID: string, options: { limit?: number } = {}): Message[] {
    const rows = queryAll<MessageRow>(
      this.db,
      "SELECT * FROM messages WHERE session_id = ? ORDER BY created_at, rowid LIMIT ?",
      sessionID,
      options.limit ?? 1000,
    )
    const parts = queryAll<PartRow>(this.db, "SELECT * FROM parts WHERE session_id = ? ORDER BY ordinal", sessionID)
    const byMessage = new Map<string, Part[]>()
    for (const part of parts) {
      const list = byMessage.get(part.message_id) ?? []
      list.push(mapPart(part))
      byMessage.set(part.message_id, list)
    }
    return rows.map((row) => mapMessage(row, byMessage.get(row.id) ?? []))
  }

  /** Messages visible to the agent: after the last compaction marker. */
  history(sessionID: string): Message[] {
    const all = this.messages(sessionID)
    let start = 0
    all.forEach((message, index) => {
      if (message.metadata?.compaction) start = index
    })
    // A compaction marker itself is the summary; include it.
    return all.slice(start)
  }

  compact(sessionID: string, summary: string, providerID: string, modelID: string): Message {
    const session = this.get(sessionID)
    if (!session) throw new Error(`Sesión inexistente: ${sessionID}`)
    const message = this.addMessage(sessionID, "user", [
      { id: id("prt"), type: "text", text: `[Resumen de contexto anterior]\n${summary}` },
    ], { providerID, modelID, metadata: { compaction: true } })
    run(this.db, "UPDATE sessions SET compacted_at = ?, updated_at = ? WHERE id = ?", now(), now(), sessionID)
    return message
  }

  // ── Undo / redo (message-level) ─────────────────────────────────────────

  /**
   * Removes the last non-compaction user message and everything after it,
   * storing the removed messages in `session_reverts` for `redo()`. Session
   * token/cost counters are adjusted. Returns the removed messages.
   */
  undo(sessionID: string): UndoOutcome {
    const session = this.get(sessionID)
    if (!session) throw new Error(`Sesión inexistente: ${sessionID}`)
    const messages = this.messages(sessionID)
    let index = -1
    for (let i = messages.length - 1; i >= 0; i--) {
      const message = messages[i]!
      if (message.role !== "user" || message.metadata?.compaction) continue
      if (message.parts.some((part) => part.type === "text" && part.text.trim())) {
        index = i
        break
      }
    }
    if (index < 0) return { ok: false, removed: 0, messages: [], userText: "" }
    const removed = messages.slice(index)
    const userText = removed[0]!.parts
      .filter((part): part is Extract<Part, { type: "text" }> => part.type === "text")
      .map((part) => part.text)
      .join("\n")
    const totals = tokenTotals(removed)
    transaction(this.db, () => {
      for (const message of removed) run(this.db, "DELETE FROM messages WHERE id = ?", message.id)
      run(
        this.db,
        "INSERT INTO session_reverts(id, session_id, payload, created_at) VALUES(?,?,?,?)",
        id("rev"),
        sessionID,
        JSON.stringify({ version: 1, messages: removed }),
        now(),
      )
      run(
        this.db,
        `UPDATE sessions SET tokens_input = MAX(0, tokens_input - ?), tokens_output = MAX(0, tokens_output - ?),
           tokens_cache_read = MAX(0, tokens_cache_read - ?), tokens_cache_write = MAX(0, tokens_cache_write - ?),
           cost = MAX(0, cost - ?), updated_at = ? WHERE id = ?`,
        totals.input,
        totals.output,
        totals.cacheRead,
        totals.cacheWrite,
        totals.cost,
        now(),
        sessionID,
      )
    })
    return { ok: true, removed: removed.length, messages: removed, userText, messageID: removed[0]!.id }
  }

  /** Restores the most recent `undo()` of the session (messages and token counters). */
  redo(sessionID: string): UndoOutcome {
    const session = this.get(sessionID)
    if (!session) throw new Error(`Sesión inexistente: ${sessionID}`)
    const row = queryOne<{ id: string; payload: string }>(
      this.db,
      "SELECT id, payload FROM session_reverts WHERE session_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1",
      sessionID,
    )
    if (!row) return { ok: false, removed: 0, restored: 0, messages: [], userText: "" }
    let payload: { messages?: Message[] } = {}
    try {
      payload = JSON.parse(row.payload) as { messages?: Message[] }
    } catch {
      payload = {}
    }
    const restored = Array.isArray(payload.messages) ? payload.messages : []
    if (restored.length === 0) {
      run(this.db, "DELETE FROM session_reverts WHERE id = ?", row.id)
      return { ok: false, removed: 0, restored: 0, messages: [], userText: "" }
    }
    const totals = tokenTotals(restored)
    transaction(this.db, () => {
      for (const message of restored) {
        run(
          this.db,
          `INSERT INTO messages(id, session_id, role, parent_id, provider_id, model_id, tokens_input, tokens_output,
             tokens_cache_read, tokens_cache_write, cost, error, metadata, created_at)
           VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          message.id,
          sessionID,
          message.role,
          message.parentID ?? null,
          message.providerID ?? null,
          message.modelID ?? null,
          message.tokens?.input ?? 0,
          message.tokens?.output ?? 0,
          message.tokens?.cacheRead ?? 0,
          message.tokens?.cacheWrite ?? 0,
          message.cost ?? 0,
          message.error ?? null,
          JSON.stringify(message.metadata ?? {}),
          message.createdAt,
        )
        message.parts.forEach((part, ordinal) => {
          const stored = { ...part, id: part.id || id("prt") }
          run(
            this.db,
            "INSERT INTO parts(id, message_id, session_id, type, ordinal, data, created_at) VALUES(?,?,?,?,?,?,?)",
            stored.id,
            message.id,
            sessionID,
            stored.type,
            ordinal,
            JSON.stringify(stored),
            message.createdAt,
          )
        })
      }
      run(this.db, "DELETE FROM session_reverts WHERE id = ?", row.id)
      run(
        this.db,
        `UPDATE sessions SET tokens_input = tokens_input + ?, tokens_output = tokens_output + ?,
           tokens_cache_read = tokens_cache_read + ?, tokens_cache_write = tokens_cache_write + ?,
           cost = cost + ?, updated_at = ? WHERE id = ?`,
        totals.input,
        totals.output,
        totals.cacheRead,
        totals.cacheWrite,
        totals.cost,
        now(),
        sessionID,
      )
    })
    const userText = restored[0]?.parts
      .filter((part): part is Extract<Part, { type: "text" }> => part.type === "text")
      .map((part) => part.text)
      .join("\n") ?? ""
    return { ok: true, removed: 0, restored: restored.length, messages: restored, userText, messageID: restored[0]?.id }
  }

  /** Number of undo steps available for /redo. */
  redoDepth(sessionID: string): number {
    const row = queryOne<{ n: number }>(this.db, "SELECT COUNT(*) AS n FROM session_reverts WHERE session_id = ?", sessionID)
    return Number(row?.n ?? 0)
  }

  // ── Fork / export / import ───────────────────────────────────────────────

  fork(sessionID: string, upToMessageID?: string): Session {
    const source = this.get(sessionID)
    if (!source) throw new Error(`Sesión inexistente: ${sessionID}`)
    const messages = this.messages(sessionID)
    const cutoff = upToMessageID ? messages.findIndex((message) => message.id === upToMessageID) : messages.length - 1
    const selected = messages.slice(0, cutoff < 0 ? messages.length : cutoff + 1)
    const target = this.create({
      title: `${source.title} (rama)`,
      directory: source.directory,
      parentID: source.id,
      agent: source.agent,
      providerID: source.providerID,
      modelID: source.modelID,
      metadata: { forkedFrom: source.id },
    })
    for (const message of selected) {
      this.addMessage(target.id, message.role, message.parts.map((part) => ({ ...part, id: id("prt") })), {
        providerID: message.providerID,
        modelID: message.modelID,
      })
    }
    return target
  }

  exportSession(sessionID: string): { version: 1; exportedAt: number; session: Session; messages: Message[] } {
    const session = this.get(sessionID)
    if (!session) throw new Error(`Sesión inexistente: ${sessionID}`)
    return { version: 1, exportedAt: now(), session, messages: this.messages(sessionID) }
  }

  importSession(payload: { session: Session; messages: Message[] }): Session {
    const target = this.create({
      title: `${payload.session.title} (importada)`,
      directory: payload.session.directory,
      agent: payload.session.agent,
      providerID: payload.session.providerID,
      modelID: payload.session.modelID,
      metadata: { ...payload.session.metadata, importedFrom: payload.session.id },
    })
    for (const message of payload.messages) {
      this.addMessage(target.id, message.role, message.parts.map((part) => ({ ...part, id: id("prt") })), {
        providerID: message.providerID,
        modelID: message.modelID,
      })
    }
    return target
  }
}
