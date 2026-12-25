/**
 * File snapshots for revert/undo: before a modifying tool runs, the affected
 * files are copied under ~/.lunes/snapshots/<session>/ and recorded per
 * message. Reverting restores the oldest captured state of each path and
 * removes files that did not exist before.
 */
import type { Database } from "bun:sqlite"
import { copyFileSync, existsSync, mkdirSync, unlinkSync } from "node:fs"
import { dirname, isAbsolute, join, relative, resolve } from "node:path"
import { lunesHome } from "./config"
import { queryAll, run } from "./db"
import { id, now } from "./util"

export interface SnapshotRecord {
  id: string
  sessionID: string
  messageID: string
  path: string
  existed: boolean
  backupPath?: string
  createdAt: number
}

interface SnapshotRow {
  id: string
  session_id: string
  message_id: string
  path: string
  existed: number
  backup_path: string | null
  created_at: number
}

function mapSnapshot(row: SnapshotRow): SnapshotRecord {
  return {
    id: row.id,
    sessionID: row.session_id,
    messageID: row.message_id,
    path: row.path,
    existed: row.existed === 1,
    backupPath: row.backup_path ?? undefined,
    createdAt: row.created_at,
  }
}

export interface RevertSummary {
  restored: string[]
  removed: string[]
  snapshots: number
}

export class SnapshotManager {
  constructor(
    private readonly db: Database,
    private readonly root: string = join(lunesHome(), "snapshots"),
  ) {}

  private storedPath(directory: string, filePath: string): string {
    const absolute = isAbsolute(filePath) ? filePath : resolve(directory, filePath)
    const rel = relative(directory, absolute)
    if (!rel || rel.startsWith("..") || isAbsolute(rel)) return absolute
    return rel.replace(/\\/g, "/")
  }

  private absolutePath(directory: string, stored: string): string {
    return isAbsolute(stored) ? stored : resolve(directory, stored)
  }

  /** Copy the current state of each path before a tool modifies it. */
  capture(sessionID: string, messageID: string, directory: string, paths: string[]): SnapshotRecord[] {
    const captured: SnapshotRecord[] = []
    const timestamp = now()
    const safeSession = sessionID.replace(/[^a-zA-Z0-9_-]/g, "_")
    for (const raw of paths) {
      if (!raw || typeof raw !== "string") continue
      const absolute = isAbsolute(raw) ? raw : resolve(directory, raw)
      const existed = existsSync(absolute)
      const snapshotID = id("snp")
      let backupPath: string | undefined
      if (existed) {
        const backupDir = join(this.root, safeSession)
        mkdirSync(backupDir, { recursive: true })
        backupPath = join(backupDir, snapshotID)
        copyFileSync(absolute, backupPath)
      }
      const stored = this.storedPath(directory, absolute)
      run(
        this.db,
        "INSERT INTO snapshots(id, session_id, message_id, path, existed, backup_path, created_at) VALUES(?,?,?,?,?,?,?)",
        snapshotID,
        sessionID,
        messageID,
        stored,
        existed ? 1 : 0,
        backupPath ?? null,
        timestamp,
      )
      captured.push({ id: snapshotID, sessionID, messageID, path: stored, existed, backupPath, createdAt: timestamp })
    }
    return captured
  }

  list(sessionID: string, messageID?: string): SnapshotRecord[] {
    const rows = messageID
      ? queryAll<SnapshotRow>(this.db, "SELECT * FROM snapshots WHERE session_id = ? AND message_id = ? ORDER BY created_at, rowid", sessionID, messageID)
      : queryAll<SnapshotRow>(this.db, "SELECT * FROM snapshots WHERE session_id = ? ORDER BY created_at, rowid", sessionID)
    return rows.map(mapSnapshot)
  }

  /**
   * Restore the state before the given message (or every change in the
   * session when messageID is omitted). The oldest snapshot of each path wins.
   */
  revert(sessionID: string, directory: string, messageID?: string): RevertSummary {
    const rows = this.list(sessionID, messageID)
    const summary = this.applyRows(rows, directory)
    if (messageID) run(this.db, "DELETE FROM snapshots WHERE session_id = ? AND message_id = ?", sessionID, messageID)
    else run(this.db, "DELETE FROM snapshots WHERE session_id = ?", sessionID)
    return summary
  }

  /**
   * Restore the files captured for a set of assistant messages (used by
   * `/undo` to revert exactly the last user turn).
   */
  revertMessages(sessionID: string, directory: string, messageIDs: string[]): RevertSummary {
    if (messageIDs.length === 0) return { restored: [], removed: [], snapshots: 0 }
    const placeholders = messageIDs.map(() => "?").join(",")
    const rows = queryAll<SnapshotRow>(
      this.db,
      `SELECT * FROM snapshots WHERE session_id = ? AND message_id IN (${placeholders}) ORDER BY created_at, rowid`,
      sessionID,
      ...messageIDs,
    ).map(mapSnapshot)
    const summary = this.applyRows(rows, directory)
    run(this.db, `DELETE FROM snapshots WHERE session_id = ? AND message_id IN (${placeholders})`, sessionID, ...messageIDs)
    return summary
  }

  private applyRows(rows: SnapshotRecord[], directory: string): RevertSummary {
    const byPath = new Map<string, SnapshotRecord>()
    for (const row of rows) {
      if (!byPath.has(row.path)) byPath.set(row.path, row)
    }
    const restored: string[] = []
    const removed: string[] = []
    for (const [stored, snapshot] of byPath) {
      const target = this.absolutePath(directory, stored)
      if (snapshot.existed && snapshot.backupPath && existsSync(snapshot.backupPath)) {
        mkdirSync(dirname(target), { recursive: true })
        copyFileSync(snapshot.backupPath, target)
        restored.push(stored)
      } else if (!snapshot.existed && existsSync(target)) {
        unlinkSync(target)
        removed.push(stored)
      }
    }
    return { restored, removed, snapshots: rows.length }
  }
}

/** File-modifying tools and the arguments that name their target files. */
export function snapshotTargets(tool: string, input: Record<string, unknown>): string[] {
  if (tool === "write" || tool === "edit") {
    return typeof input.path === "string" && input.path ? [input.path] : []
  }
  if (tool === "patch") {
    const diff = typeof input.diff === "string" ? input.diff : ""
    const paths: string[] = []
    for (const line of diff.split(/\r?\n/)) {
      if (!line.startsWith("+++ ")) continue
      const name = line.slice(4).trim().replace(/^b\//, "").split("\t")[0]
      if (name && name !== "/dev/null" && !paths.includes(name)) paths.push(name)
    }
    return paths
  }
  return []
}
