/** Kanban board persistence: cards, checklists, artifacts and event history. */
import type { Database } from "bun:sqlite"
import type { KanbanCard, KanbanChecklistItem, KanbanEvent, KanbanStatus } from "@lunes/core"
import { KANBAN_COLUMNS, defaultBoardID, id, now, queryAll, queryOne, run } from "@lunes/core"

interface CardRow {
  id: string
  board_id: string
  title: string
  description: string
  prompt: string
  status: KanbanStatus
  priority: number
  labels: string
  assignee: string | null
  checklist: string
  artifacts: string
  session_id: string | null
  attempts: number
  max_attempts: number
  next_retry_at: number | null
  locked_by: string | null
  locked_at: number | null
  position: number
  created_at: number
  updated_at: number
}

interface EventRow {
  id: number
  card_id: string
  type: string
  from_status: string | null
  to_status: string | null
  data: string
  created_at: number
}

export function mapCard(row: CardRow): KanbanCard {
  return {
    id: row.id,
    boardID: row.board_id,
    title: row.title,
    description: row.description,
    prompt: row.prompt,
    status: row.status,
    priority: row.priority,
    labels: JSON.parse(row.labels || "[]"),
    assignee: row.assignee ?? undefined,
    checklist: JSON.parse(row.checklist || "[]"),
    artifacts: JSON.parse(row.artifacts || "[]"),
    sessionID: row.session_id ?? undefined,
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
    nextRetryAt: row.next_retry_at ?? undefined,
    lockedBy: row.locked_by ?? undefined,
    lockedAt: row.locked_at ?? undefined,
    position: row.position,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function mapEvent(row: EventRow): KanbanEvent {
  return {
    id: row.id,
    cardID: row.card_id,
    type: row.type,
    from: row.from_status ?? undefined,
    to: row.to_status ?? undefined,
    data: JSON.parse(row.data || "{}"),
    createdAt: row.created_at,
  }
}

export interface CreateCardInput {
  title: string
  description?: string
  prompt?: string
  status?: KanbanStatus
  priority?: number
  labels?: string[]
  assignee?: string
  maxAttempts?: number
  checklist?: Array<string | KanbanChecklistItem>
  boardID?: string
}

export interface CardFilter {
  status?: KanbanStatus | KanbanStatus[]
  label?: string
  search?: string
  limit?: number
}

export class KanbanBoard {
  constructor(
    private readonly db: Database,
    private readonly boardID?: string,
  ) {}

  private board(): string {
    return this.boardID ?? defaultBoardID(this.db)
  }

  createBoard(name: string): string {
    const boardID = id("brd")
    run(this.db, "INSERT INTO kanban_boards(id, name, created_at) VALUES(?,?,?)", boardID, name, now())
    return boardID
  }

  createCard(input: CreateCardInput): KanbanCard {
    if (!input.title?.trim()) throw new Error("la tarjeta necesita título")
    const timestamp = now()
    const cardID = id("kbn")
    const maxPosition = queryOne<{ max: number | null }>(
      this.db,
      "SELECT MAX(position) AS max FROM kanban_cards WHERE board_id = ?",
      input.boardID ?? this.board(),
    )
    const checklist: KanbanChecklistItem[] = (input.checklist ?? []).map((item) =>
      typeof item === "string" ? { id: id("chk"), text: item, done: false } : item,
    )
    run(
      this.db,
      `INSERT INTO kanban_cards(id, board_id, title, description, prompt, status, priority, labels, assignee,
        checklist, artifacts, attempts, max_attempts, position, created_at, updated_at)
       VALUES(?,?,?,?,?,?,?,?,?,?, '[]', 0, ?, ?, ?, ?)`,
      cardID,
      input.boardID ?? this.board(),
      input.title.trim(),
      input.description ?? "",
      input.prompt ?? input.description ?? input.title,
      input.status ?? "backlog",
      input.priority ?? 0,
      JSON.stringify(input.labels ?? []),
      input.assignee ?? null,
      JSON.stringify(checklist),
      input.maxAttempts ?? 3,
      (maxPosition?.max ?? -1) + 1,
      timestamp,
      timestamp,
    )
    this.addEvent(cardID, "card.created", undefined, input.status ?? "backlog", { title: input.title })
    return this.getCard(cardID)!
  }

  getCard(cardID: string): KanbanCard | undefined {
    const row = queryOne<CardRow>(this.db, "SELECT * FROM kanban_cards WHERE id = ?", cardID)
    return row ? mapCard(row) : undefined
  }

  listCards(filter: CardFilter = {}): KanbanCard[] {
    const clauses = ["board_id = ?"]
    const params: unknown[] = [this.board()]
    if (filter.status) {
      const statuses = Array.isArray(filter.status) ? filter.status : [filter.status]
      clauses.push(`status IN (${statuses.map(() => "?").join(",")})`)
      params.push(...statuses)
    }
    if (filter.label) {
      clauses.push("labels LIKE ?")
      params.push(`%${filter.label}%`)
    }
    if (filter.search) {
      clauses.push("(title LIKE ? OR description LIKE ? OR prompt LIKE ?)")
      const like = `%${filter.search}%`
      params.push(like, like, like)
    }
    const rows = queryAll<CardRow>(
      this.db,
      `SELECT * FROM kanban_cards WHERE ${clauses.join(" AND ")} ORDER BY priority DESC, position ASC LIMIT ?`,
      ...params,
      filter.limit ?? 200,
    )
    return rows.map(mapCard)
  }

  updateCard(
    cardID: string,
    patch: Partial<Pick<KanbanCard, "title" | "description" | "prompt" | "priority" | "labels" | "assignee" | "checklist" | "artifacts" | "maxAttempts">>,
  ): KanbanCard {
    const sets: string[] = ["updated_at = ?"]
    const params: unknown[] = [now()]
    const fields: Array<[keyof typeof patch, string, (value: unknown) => unknown]> = [
      ["title", "title", (value) => String(value).trim()],
      ["description", "description", String],
      ["prompt", "prompt", String],
      ["priority", "priority", Number],
      ["labels", "labels", (value) => JSON.stringify(value)],
      ["assignee", "assignee", (value) => (value ? String(value) : null)],
      ["checklist", "checklist", (value) => JSON.stringify(value)],
      ["artifacts", "artifacts", (value) => JSON.stringify(value)],
      ["maxAttempts", "max_attempts", Number],
    ]
    for (const [key, column, transform] of fields) {
      if (patch[key] === undefined) continue
      sets.push(`${column} = ?`)
      params.push(transform(patch[key]))
    }
    params.push(cardID)
    run(this.db, `UPDATE kanban_cards SET ${sets.join(", ")} WHERE id = ?`, ...params)
    this.addEvent(cardID, "card.updated", undefined, undefined, { fields: Object.keys(patch) })
    return this.getCard(cardID)!
  }

  moveCard(cardID: string, status: KanbanStatus, reason?: string): KanbanCard {
    if (!KANBAN_COLUMNS.includes(status)) throw new Error(`columna inválida: ${status}`)
    const card = this.getCard(cardID)
    if (!card) throw new Error(`tarjeta inexistente: ${cardID}`)
    const timestamp = now()
    run(
      this.db,
      `UPDATE kanban_cards SET status = ?, updated_at = ?, next_retry_at = NULL, locked_by = NULL, locked_at = NULL
       WHERE id = ?`,
      status,
      timestamp,
      cardID,
    )
    this.addEvent(cardID, "card.moved", card.status, status, { reason: reason ?? null })
    return this.getCard(cardID)!
  }

  setPriority(cardID: string, priority: number): void {
    run(this.db, "UPDATE kanban_cards SET priority = ?, updated_at = ? WHERE id = ?", priority, now(), cardID)
    this.addEvent(cardID, "card.priority", undefined, undefined, { priority })
  }

  /** Link a card to the agent session that executed it (audit trail). */
  setSession(cardID: string, sessionID: string): void {
    run(this.db, "UPDATE kanban_cards SET session_id = ?, updated_at = ? WHERE id = ?", sessionID, now(), cardID)
    this.addEvent(cardID, "card.session", undefined, undefined, { sessionID })
  }

  toggleChecklistItem(cardID: string, itemID: string): KanbanCard {
    const card = this.getCard(cardID)
    if (!card) throw new Error(`tarjeta inexistente: ${cardID}`)
    const checklist = card.checklist.map((item) => (item.id === itemID ? { ...item, done: !item.done } : item))
    return this.updateCard(cardID, { checklist })
  }

  addArtifact(cardID: string, artifact: { name: string; path: string }): void {
    const card = this.getCard(cardID)
    if (!card) return
    const artifacts = [...card.artifacts, { ...artifact, createdAt: now() }]
    run(this.db, "UPDATE kanban_cards SET artifacts = ?, updated_at = ? WHERE id = ?", JSON.stringify(artifacts), now(), cardID)
  }

  deleteCard(cardID: string): void {
    run(this.db, "DELETE FROM kanban_cards WHERE id = ?", cardID)
  }

  addEvent(cardID: string, type: string, from?: string, to?: string, data: Record<string, unknown> = {}): KanbanEvent {
    const result = run(
      this.db,
      "INSERT INTO kanban_events(card_id, type, from_status, to_status, data, created_at) VALUES(?,?,?,?,?,?)",
      cardID,
      type,
      from ?? null,
      to ?? null,
      JSON.stringify(data),
      now(),
    )
    return {
      id: result.lastInsertRowid,
      cardID,
      type,
      from,
      to,
      data,
      createdAt: now(),
    }
  }

  events(cardID: string, limit = 200): KanbanEvent[] {
    return queryAll<EventRow>(
      this.db,
      "SELECT * FROM kanban_events WHERE card_id = ? ORDER BY id DESC LIMIT ?",
      cardID,
      limit,
    ).map(mapEvent)
  }

  stats(): Record<KanbanStatus | "total", number> {
    const rows = queryAll<{ status: KanbanStatus; n: number }>(
      this.db,
      "SELECT status, COUNT(*) AS n FROM kanban_cards WHERE board_id = ? GROUP BY status",
      this.board(),
    )
    const out: Record<string, number> = { total: 0 }
    for (const column of KANBAN_COLUMNS) out[column] = 0
    for (const row of rows) {
      out[row.status] = row.n
      out.total! += row.n
    }
    return out as Record<KanbanStatus | "total", number>
  }
}
