/**
 * Local persistence: a single SQLite database (bun:sqlite, no native install
 * step) with forward-only migrations tracked through `PRAGMA user_version`.
 */
import { Database } from "bun:sqlite"
import { mkdirSync } from "node:fs"
import { dirname } from "node:path"
import { databasePath } from "./config"
import { now } from "./util"

export type Row = Record<string, unknown>

const MIGRATIONS: string[] = [
  // v1 - full initial schema
  `
  CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL,
    title TEXT NOT NULL,
    directory TEXT NOT NULL,
    parent_id TEXT,
    agent TEXT NOT NULL DEFAULT 'build',
    provider_id TEXT NOT NULL,
    model_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    compacted_at INTEGER,
    archived INTEGER NOT NULL DEFAULT 0,
    tokens_input INTEGER NOT NULL DEFAULT 0,
    tokens_output INTEGER NOT NULL DEFAULT 0,
    cost REAL NOT NULL DEFAULT 0,
    metadata TEXT NOT NULL DEFAULT '{}'
  );

  CREATE TABLE messages (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    parent_id TEXT,
    provider_id TEXT,
    model_id TEXT,
    tokens_input INTEGER NOT NULL DEFAULT 0,
    tokens_output INTEGER NOT NULL DEFAULT 0,
    cost REAL NOT NULL DEFAULT 0,
    error TEXT,
    metadata TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL
  );
  CREATE INDEX idx_messages_session ON messages(session_id, created_at);

  CREATE TABLE parts (
    id TEXT PRIMARY KEY,
    message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    session_id TEXT NOT NULL,
    type TEXT NOT NULL,
    ordinal INTEGER NOT NULL,
    data TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX idx_parts_message ON parts(message_id, ordinal);

  CREATE TABLE permissions (
    id TEXT PRIMARY KEY,
    session_id TEXT,
    tool TEXT NOT NULL,
    pattern TEXT NOT NULL,
    action TEXT NOT NULL,
    scope TEXT NOT NULL DEFAULT 'session',
    created_at INTEGER NOT NULL
  );

  CREATE TABLE providers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    kind TEXT NOT NULL,
    base_url TEXT,
    api_key_env TEXT,
    enabled INTEGER NOT NULL DEFAULT 1,
    options TEXT NOT NULL DEFAULT '{}'
  );

  CREATE TABLE models (
    provider_id TEXT NOT NULL,
    id TEXT NOT NULL,
    name TEXT NOT NULL,
    context_window INTEGER NOT NULL,
    output_limit INTEGER NOT NULL,
    supports_tools INTEGER NOT NULL DEFAULT 1,
    supports_reasoning INTEGER NOT NULL DEFAULT 0,
    input_price REAL NOT NULL DEFAULT 0,
    output_price REAL NOT NULL DEFAULT 0,
    PRIMARY KEY (provider_id, id)
  );

  CREATE TABLE skills (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    content TEXT NOT NULL,
    scope TEXT NOT NULL,
    path TEXT,
    version INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'active',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    usage_count INTEGER NOT NULL DEFAULT 0,
    last_used_at INTEGER
  );
  CREATE UNIQUE INDEX idx_skills_name ON skills(name);

  CREATE TABLE skill_versions (
    id TEXT PRIMARY KEY,
    skill_id TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    content TEXT NOT NULL,
    approved INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE memory_entries (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    section TEXT NOT NULL DEFAULT 'general',
    content TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'manual',
    importance REAL NOT NULL DEFAULT 0.5,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    last_accessed_at INTEGER NOT NULL DEFAULT 0,
    access_count INTEGER NOT NULL DEFAULT 0,
    hash TEXT NOT NULL UNIQUE
  );
  CREATE INDEX idx_memory_kind ON memory_entries(kind, importance);

  CREATE TABLE kanban_boards (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE kanban_cards (
    id TEXT PRIMARY KEY,
    board_id TEXT NOT NULL REFERENCES kanban_boards(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    prompt TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'backlog',
    priority INTEGER NOT NULL DEFAULT 0,
    labels TEXT NOT NULL DEFAULT '[]',
    assignee TEXT,
    checklist TEXT NOT NULL DEFAULT '[]',
    artifacts TEXT NOT NULL DEFAULT '[]',
    session_id TEXT,
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 3,
    next_retry_at INTEGER,
    locked_by TEXT,
    locked_at INTEGER,
    position INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX idx_kanban_status ON kanban_cards(status, priority, position);

  CREATE TABLE kanban_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    card_id TEXT NOT NULL REFERENCES kanban_cards(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    from_status TEXT,
    to_status TEXT,
    data TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL
  );
  CREATE INDEX idx_kanban_events_card ON kanban_events(card_id, id);

  CREATE TABLE events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL,
    session_id TEXT,
    data TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL
  );

  CREATE TABLE todos (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    content TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    priority TEXT NOT NULL DEFAULT 'medium',
    position INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE kv (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  // v2 - auto-skill learning pipeline
  `
  CREATE TABLE skill_signals (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    prompt TEXT NOT NULL,
    tools TEXT NOT NULL DEFAULT '[]',
    success INTEGER NOT NULL DEFAULT 1,
    message_ids TEXT NOT NULL DEFAULT '[]',
    created_at INTEGER NOT NULL
  );
  CREATE INDEX idx_skill_signals_session ON skill_signals(session_id, created_at);

  CREATE TABLE skill_proposals (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    draft TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    confidence REAL NOT NULL DEFAULT 0.5,
    evidence TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX idx_skill_proposals_status ON skill_proposals(status, created_at);
  `,
  // v3 - file snapshots for revert/undo
  `
  CREATE TABLE snapshots (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    message_id TEXT NOT NULL,
    path TEXT NOT NULL,
    existed INTEGER NOT NULL,
    backup_path TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX idx_snapshots_session ON snapshots(session_id, created_at);
  CREATE INDEX idx_snapshots_message ON snapshots(session_id, message_id);
  `,
  // v4 - per-session prompt inbox (queue + steer)
  `
  CREATE TABLE session_inbox (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    prompt TEXT NOT NULL,
    agent TEXT,
    mode TEXT NOT NULL DEFAULT 'queue',
    status TEXT NOT NULL DEFAULT 'pending',
    result TEXT,
    files TEXT NOT NULL DEFAULT '[]',
    created_at INTEGER NOT NULL,
    started_at INTEGER,
    finished_at INTEGER
  );
  CREATE INDEX idx_inbox_session ON session_inbox(session_id, status, created_at);
  `,
  // v5 - scheduled automations
  `
  CREATE TABLE automations (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    prompt TEXT NOT NULL,
    agent TEXT,
    interval_ms INTEGER NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    next_run_at INTEGER NOT NULL,
    last_run_at INTEGER,
    last_status TEXT,
    last_session_id TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX idx_automations_due ON automations(enabled, next_run_at);
  `,
  // v6 - inbox attempts for crash recovery
  `
  ALTER TABLE session_inbox ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
  `,
  // v7 - cache token accounting (read/write) on messages and sessions
  `
  ALTER TABLE messages ADD COLUMN tokens_cache_read INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE messages ADD COLUMN tokens_cache_write INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE sessions ADD COLUMN tokens_cache_read INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE sessions ADD COLUMN tokens_cache_write INTEGER NOT NULL DEFAULT 0;
  `,
  // v8 - undo/redo stack per session
  `
  CREATE TABLE session_reverts (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    payload TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX idx_session_reverts_session ON session_reverts(session_id, created_at);
  `,
  // v9 - inbox owner tracking so a server start never steals a turn from a live process (TUI)
  `
  ALTER TABLE session_inbox ADD COLUMN owner_pid INTEGER;
  ALTER TABLE session_inbox ADD COLUMN heartbeat_at INTEGER;
  `,
]

export interface OpenDatabaseOptions {
  path?: string
  readonly?: boolean
}

export function openDatabase(options: OpenDatabaseOptions = {}): Database {
  const path = options.path ?? databasePath()
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true })
  const db = new Database(path, { create: !options.readonly, readwrite: !options.readonly })
  db.exec("PRAGMA foreign_keys = ON;")
  db.exec("PRAGMA busy_timeout = 5000;")
  if (!options.readonly && path !== ":memory:") db.exec("PRAGMA journal_mode = WAL;")
  if (!options.readonly) migrate(db)
  return db
}

export function migrate(db: Database): number {
  const row = db.query("PRAGMA user_version").get() as { user_version: number } | null
  let version = row?.user_version ?? 0
  while (version < MIGRATIONS.length) {
    const sql = MIGRATIONS[version]!
    db.transaction(() => {
      db.exec(sql)
      db.exec(`PRAGMA user_version = ${version + 1}`)
    })()
    version++
  }
  return version
}

export function schemaVersion(db: Database): number {
  const row = db.query("PRAGMA user_version").get() as { user_version: number } | null
  return row?.user_version ?? 0
}

export function queryAll<T = Row>(db: Database, sql: string, ...params: unknown[]): T[] {
  return db.query(sql).all(...(params as never[])) as T[]
}

export function queryOne<T = Row>(db: Database, sql: string, ...params: unknown[]): T | undefined {
  const row = db.query(sql).get(...(params as never[])) as T | null
  return row ?? undefined
}

export function run(db: Database, sql: string, ...params: unknown[]): { changes: number; lastInsertRowid: number } {
  const result = db.query(sql).run(...(params as never[]))
  return { changes: Number(result.changes), lastInsertRowid: Number(result.lastInsertRowid) }
}

export function transaction<T>(db: Database, fn: () => T): T {
  return db.transaction(fn)()
}

export function kvGet<T>(db: Database, key: string): T | undefined {
  const row = queryOne<{ value: string }>(db, "SELECT value FROM kv WHERE key = ?", key)
  if (!row) return undefined
  try {
    return JSON.parse(row.value) as T
  } catch {
    return undefined
  }
}

export function kvSet(db: Database, key: string, value: unknown): void {
  run(
    db,
    "INSERT INTO kv(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    key,
    JSON.stringify(value),
  )
}

/** Append to the durable event log; the in-process bus is separate. */
export function logEvent(db: Database, type: string, properties: Record<string, unknown>, sessionID?: string): void {
  run(
    db,
    "INSERT INTO events(type, session_id, data, created_at) VALUES(?, ?, ?, ?)",
    type,
    sessionID ?? null,
    JSON.stringify(properties),
    now(),
  )
}

export function defaultBoardID(db: Database): string {
  const row = queryOne<{ id: string }>(db, "SELECT id FROM kanban_boards ORDER BY created_at LIMIT 1")
  if (row) return row.id
  const boardID = "board_default"
  run(db, "INSERT INTO kanban_boards(id, name, created_at) VALUES(?, ?, ?)", boardID, "L.U.N.E.S.", now())
  return boardID
}
