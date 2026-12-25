/**
 * Kanban dispatcher. Every `intervalMs` (70 s by default) it reclaims stale
 * locks, claims new "ready" cards atomically (priority queue, concurrency cap)
 * and executes them off the UI thread. Stage transitions are evidence-based.
 */
import type { Database } from "bun:sqlite"
import type { EventBus, KanbanCard, KanbanStatus } from "@lunes/core"
import { id, now, queryAll, run, transaction } from "@lunes/core"
import { KanbanBoard, mapCard } from "./board"

export interface KanbanExecOutcome {
  ok: boolean
  summary: string
  sessionID?: string
  testsPassed?: boolean
  artifacts?: Array<{ name: string; path: string }>
  error?: string
}

export type KanbanExecutor = (card: KanbanCard, signal: AbortSignal) => Promise<KanbanExecOutcome>

export interface DispatcherOptions {
  db: Database
  executor: KanbanExecutor
  boardID?: string
  intervalMs?: number
  concurrency?: number
  maxAttempts?: number
  /** A lock older than this is considered dead and reclaimed. */
  staleLockMs?: number
  /** Hard cap for one card execution (default 30 min). */
  executionTimeoutMs?: number
  backoffBaseMs?: number
  bus?: EventBus
  instanceID?: string
}

export interface DispatcherStatus {
  running: boolean
  paused: boolean
  intervalMs: number
  concurrency: number
  active: Array<{ cardID: string; startedAt: number }>
  lastTickAt?: number
  ticks: number
}

export class KanbanDispatcher {
  private timer?: ReturnType<typeof setInterval>
  private readonly active = new Map<string, { controller: AbortController; startedAt: number }>()
  private readonly board: KanbanBoard
  private readonly instanceID: string
  private paused = false
  private ticking = false
  private running = false
  private ticks = 0
  private lastTickAt?: number

  constructor(private readonly options: DispatcherOptions) {
    this.board = new KanbanBoard(options.db, options.boardID)
    this.instanceID = options.instanceID ?? id("dsp")
  }

  get intervalMs(): number {
    return this.options.intervalMs ?? 70_000
  }

  start(): void {
    if (this.running) return
    this.running = true
    this.timer = setInterval(() => void this.tick(), this.intervalMs)
    // Immediate first tick: queued/manual cards should start moving at boot,
    // not one interval (70 s by default) later.
    void this.tick()
    this.options.bus?.emit("kanban.dispatcher", { state: "started", intervalMs: this.intervalMs })
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = undefined
    this.running = false
    for (const controller of this.active.values()) controller.controller.abort()
    this.options.bus?.emit("kanban.dispatcher", { state: "stopped" })
  }

  pause(): void {
    this.paused = true
    this.options.bus?.emit("kanban.dispatcher", { state: "paused" })
  }

  resume(): void {
    this.paused = false
    this.options.bus?.emit("kanban.dispatcher", { state: "resumed" })
  }

  cancel(cardID: string): boolean {
    const entry = this.active.get(cardID)
    if (!entry) return false
    entry.controller.abort()
    return true
  }

  status(): DispatcherStatus {
    return {
      running: this.running,
      paused: this.paused,
      intervalMs: this.intervalMs,
      concurrency: this.options.concurrency ?? 1,
      active: [...this.active.entries()].map(([cardID, entry]) => ({ cardID, startedAt: entry.startedAt })),
      lastTickAt: this.lastTickAt,
      ticks: this.ticks,
    }
  }

  /** One dispatcher cycle. Safe to call manually; reentrancy guarded. */
  async tick(): Promise<number> {
    if (this.ticking || this.paused) return 0
    this.ticking = true
    this.ticks++
    this.lastTickAt = now()
    try {
      this.reclaimStale()
      const slots = Math.max(0, (this.options.concurrency ?? 1) - this.active.size)
      if (slots === 0) return 0
      const claimed = this.claim(slots)
      for (const card of claimed) this.launch(card)
      if (claimed.length) this.options.bus?.emit("kanban.tick", { claimed: claimed.map((card) => card.id) })
      return claimed.length
    } finally {
      this.ticking = false
    }
  }

  private reclaimStale(): void {
    const staleAfter = this.options.staleLockMs ?? 10 * 60_000
    const cutoff = now() - staleAfter
    const stale = queryAll<{ id: string; locked_by: string | null }>(
      this.options.db,
      `SELECT id, locked_by FROM kanban_cards
       WHERE status = 'in_progress'
         AND ((locked_at IS NOT NULL AND locked_at < ?) OR (locked_at IS NULL AND updated_at < ?))`,
      cutoff,
      cutoff,
    )
    for (const row of stale) {
      if (this.active.has(row.id)) continue
      run(
        this.options.db,
        "UPDATE kanban_cards SET status = 'ready', locked_by = NULL, locked_at = NULL, updated_at = ? WHERE id = ?",
        now(),
        row.id,
      )
      this.board.addEvent(row.id, "dispatch.stale-reclaimed", "in_progress", "ready", { previousLock: row.locked_by })
    }
  }

  private claim(slots: number): KanbanCard[] {
    const claimed: Array<{ card: KanbanCard; from: string }> = []
    const timestamp = now()
    transaction(this.options.db, () => {
      const rows = queryAll<Parameters<typeof mapCard>[0]>(
        this.options.db,
        `SELECT * FROM kanban_cards
         WHERE (status = 'ready' OR (status = 'in_progress' AND locked_at IS NULL))
           AND (next_retry_at IS NULL OR next_retry_at <= ?)
         ORDER BY priority DESC, position ASC, created_at ASC LIMIT ?`,
        timestamp,
        slots,
      )
      for (const row of rows) {
        const result = run(
          this.options.db,
          `UPDATE kanban_cards SET status = 'in_progress', locked_by = ?, locked_at = ?, attempts = attempts + 1, updated_at = ?
           WHERE id = ? AND locked_at IS NULL AND status IN ('ready', 'in_progress')`,
          this.instanceID,
          timestamp,
          timestamp,
          row.id,
        )
        if (result.changes === 1) {
          const card = this.board.getCard(row.id)
          if (card) claimed.push({ card, from: row.status })
        }
      }
    })
    for (const { card, from } of claimed) {
      this.board.addEvent(card.id, "dispatch.claimed", from, "in_progress", {
        lock: this.instanceID,
        attempt: card.attempts,
      })
      this.options.bus?.emit("kanban.card.claimed", { card })
    }
    return claimed.map((entry) => entry.card)
  }

  private launch(card: KanbanCard): void {
    const controller = new AbortController()
    this.active.set(card.id, { controller, startedAt: now() })
    const timeoutMs = this.options.executionTimeoutMs ?? 30 * 60_000
    const timer = setTimeout(() => controller.abort(new Error(`timeout de ejecución (${timeoutMs}ms)`)), timeoutMs)
    void this.execute(card, controller.signal).finally(() => {
      clearTimeout(timer)
      this.active.delete(card.id)
    })
  }

  private async execute(card: KanbanCard, signal: AbortSignal): Promise<void> {
    try {
      const outcome = await raceAbort(this.options.executor(card, signal), signal)
      if (signal.aborted) {
        this.finish(card.id, "blocked", "dispatch.cancelled", "Cancelado por el usuario")
        return
      }
      for (const artifact of outcome.artifacts ?? []) this.board.addArtifact(card.id, artifact)
      if (!outcome.ok) {
        this.retryOrBlock(card.id, outcome.error ?? outcome.summary ?? "fallo sin detalle", outcome.sessionID)
        return
      }
      if (outcome.testsPassed === false) {
        this.finish(card.id, "blocked", "dispatch.tests-failed", outcome.summary, outcome.sessionID)
        return
      }
      const fresh = this.board.getCard(card.id)
      const unchecked = (fresh?.checklist ?? []).some((item) => !item.done)
      if (unchecked) {
        this.board.moveCard(card.id, "review", `checklist pendiente · ${outcome.summary}`)
        this.options.bus?.emit("kanban.card.updated", { cardID: card.id, status: "review" })
        return
      }
      this.finish(card.id, "done", "dispatch.completed", outcome.summary, outcome.sessionID)
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      if (signal.aborted) {
        this.finish(card.id, "blocked", "dispatch.cancelled", reason)
        return
      }
      this.retryOrBlock(card.id, reason)
    }
  }

  private retryOrBlock(cardID: string, reason: string, sessionID?: string): void {
    const card = this.board.getCard(cardID)
    if (!card) return
    if (card.attempts < card.maxAttempts) {
      const backoff = (this.options.backoffBaseMs ?? 5_000) * 2 ** Math.max(0, card.attempts - 1)
      run(
        this.options.db,
        "UPDATE kanban_cards SET status = 'ready', locked_by = NULL, locked_at = NULL, next_retry_at = ?, updated_at = ? WHERE id = ?",
        now() + backoff,
        now(),
        cardID,
      )
      this.board.addEvent(cardID, "dispatch.retry", "in_progress", "ready", { reason, backoffMs: backoff, sessionID })
      this.options.bus?.emit("kanban.card.retry", { cardID, reason, backoffMs: backoff })
      return
    }
    this.finish(cardID, "blocked", "dispatch.failed", reason, sessionID)
  }

  private finish(cardID: string, status: KanbanStatus, type: string, summary: string, sessionID?: string): void {
    const card = this.board.getCard(cardID)
    if (!card) return
    run(
      this.options.db,
      "UPDATE kanban_cards SET status = ?, locked_by = NULL, locked_at = NULL, next_retry_at = NULL, updated_at = ? WHERE id = ?",
      status,
      now(),
      cardID,
    )
    this.board.addEvent(cardID, type, card.status, status, { summary, sessionID })
    this.options.bus?.emit("kanban.card.updated", { cardID, status, summary })
  }
}

/** Reject as soon as the signal aborts, even if the task ignores it. */
function raceAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason instanceof Error ? signal.reason : new Error("abortado"))
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason instanceof Error ? signal.reason : new Error("abortado"))
    signal.addEventListener("abort", onAbort, { once: true })
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort)
        resolve(value)
      },
      (error) => {
        signal.removeEventListener("abort", onAbort)
        reject(error)
      },
    )
  })
}
