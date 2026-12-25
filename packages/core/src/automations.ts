/** Scheduled automations: persistent jobs that run a prompt on a fixed interval. */
import type { Database } from "bun:sqlite"
import { queryAll, queryOne, run } from "./db"
import { id, now } from "./util"

export interface Automation {
  id: string
  name: string
  prompt: string
  agent?: string
  intervalMs: number
  enabled: boolean
  nextRunAt: number
  lastRunAt?: number
  lastStatus?: string
  lastSessionID?: string
  createdAt: number
  updatedAt: number
}

interface AutomationRow {
  id: string
  name: string
  prompt: string
  agent: string | null
  interval_ms: number
  enabled: number
  next_run_at: number
  last_run_at: number | null
  last_status: string | null
  last_session_id: string | null
  created_at: number
  updated_at: number
}

function mapAutomation(row: AutomationRow): Automation {
  return {
    id: row.id,
    name: row.name,
    prompt: row.prompt,
    agent: row.agent ?? undefined,
    intervalMs: row.interval_ms,
    enabled: row.enabled === 1,
    nextRunAt: row.next_run_at,
    lastRunAt: row.last_run_at ?? undefined,
    lastStatus: row.last_status ?? undefined,
    lastSessionID: row.last_session_id ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export interface CreateAutomationInput {
  name: string
  prompt: string
  intervalMs: number
  agent?: string
  enabled?: boolean
  /** Override for the first run; defaults to now + intervalMs. */
  nextRunAt?: number
}

export class AutomationStore {
  constructor(private readonly db: Database) {}

  create(input: CreateAutomationInput): Automation {
    const name = input.name?.trim()
    const prompt = input.prompt?.trim()
    if (!name) throw new Error("la automatización necesita nombre")
    if (!prompt) throw new Error("la automatización necesita prompt")
    const intervalMs = Math.max(1000, Number(input.intervalMs) || 0)
    if (!intervalMs) throw new Error("intervalMs inválido")
    const timestamp = now()
    const automationID = id("aut")
    run(
      this.db,
      `INSERT INTO automations(id, name, prompt, agent, interval_ms, enabled, next_run_at, created_at, updated_at)
       VALUES(?,?,?,?,?,?,?,?,?)`,
      automationID,
      name,
      prompt,
      input.agent ?? null,
      intervalMs,
      input.enabled === false ? 0 : 1,
      input.nextRunAt ?? timestamp + intervalMs,
      timestamp,
      timestamp,
    )
    return this.get(automationID)!
  }

  get(automationID: string): Automation | undefined {
    const row = queryOne<AutomationRow>(this.db, "SELECT * FROM automations WHERE id = ?", automationID)
    return row ? mapAutomation(row) : undefined
  }

  list(): Automation[] {
    return queryAll<AutomationRow>(this.db, "SELECT * FROM automations ORDER BY created_at DESC").map(mapAutomation)
  }

  due(at: number = now()): Automation[] {
    return queryAll<AutomationRow>(
      this.db,
      "SELECT * FROM automations WHERE enabled = 1 AND next_run_at <= ? ORDER BY next_run_at, created_at",
      at,
    ).map(mapAutomation)
  }

  update(
    automationID: string,
    patch: Partial<Pick<Automation, "name" | "prompt" | "agent" | "intervalMs" | "enabled" | "nextRunAt">>,
  ): Automation | undefined {
    const current = this.get(automationID)
    if (!current) return undefined
    run(
      this.db,
      `UPDATE automations SET name = ?, prompt = ?, agent = ?, interval_ms = ?, enabled = ?, next_run_at = ?, updated_at = ?
       WHERE id = ?`,
      patch.name ?? current.name,
      patch.prompt ?? current.prompt,
      (patch.agent ?? current.agent) ?? null,
      patch.intervalMs ?? current.intervalMs,
      (patch.enabled ?? current.enabled) ? 1 : 0,
      patch.nextRunAt ?? current.nextRunAt,
      now(),
      automationID,
    )
    return this.get(automationID)
  }

  delete(automationID: string): boolean {
    return run(this.db, "DELETE FROM automations WHERE id = ?", automationID).changes > 0
  }

  /**
   * Atomically claim a due automation. Returns false when someone else
   * already claimed it or it is no longer due (idempotent).
   */
  claim(automationID: string, at: number = now()): Automation | undefined {
    const current = this.get(automationID)
    if (!current || !current.enabled || current.nextRunAt > at) return undefined
    const result = run(
      this.db,
      "UPDATE automations SET next_run_at = ?, last_run_at = ?, updated_at = ? WHERE id = ? AND enabled = 1 AND next_run_at <= ?",
      at + current.intervalMs,
      at,
      at,
      automationID,
      at,
    )
    return result.changes === 1 ? this.get(automationID) : undefined
  }

  finish(automationID: string, info: { status: string; sessionID?: string }): void {
    run(
      this.db,
      "UPDATE automations SET last_status = ?, last_session_id = ?, updated_at = ? WHERE id = ?",
      info.status,
      info.sessionID ?? null,
      now(),
      automationID,
    )
  }
}
