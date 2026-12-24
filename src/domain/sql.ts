import { Context, Layer } from 'effect'

export type SqlValue = string | number | null
export type SqlRow = Record<string, unknown>

/** The small part of SQLite both runtimes share. Everything is synchronous. */
export interface SqlExecutor {
  /** Runs one statement and returns its rows. Use RETURNING to count changed rows. */
  exec(query: string, ...params: ReadonlyArray<SqlValue>): ReadonlyArray<SqlRow>
  /** Commits if `body` returns, rolls everything back if it throws. */
  transaction<T>(body: () => T): T
}

export class SqlDb extends Context.Service<SqlDb, SqlExecutor>()('broker-desk/SqlDb') {}
export const sqlLayer = (db: SqlExecutor) => Layer.succeed(SqlDb, db)

export function createCloudflareSql(storage: DurableObjectStorage): SqlExecutor {
  return {
    exec: (query, ...params) => storage.sql.exec(query, ...params).toArray(),
    transaction: (body) => storage.transactionSync(body),
  }
}

export const SCHEMA: ReadonlyArray<string> = [
  `CREATE TABLE IF NOT EXISTS brokers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    licence TEXT NOT NULL,
    role TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS requests (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    thread_id TEXT NOT NULL,
    customer_key TEXT NOT NULL,
    summary TEXT NOT NULL,
    detail TEXT NOT NULL,
    status TEXT NOT NULL,
    resolved_by TEXT,
    created_at TEXT NOT NULL,
    resolved_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_requests_customer ON requests(customer_key, seq)`,
  `CREATE INDEX IF NOT EXISTS idx_requests_thread ON requests(thread_id, status)`,
  `CREATE TABLE IF NOT EXISTS profile (
    customer_key TEXT NOT NULL,
    field TEXT NOT NULL,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (customer_key, field)
  )`,
  `CREATE TABLE IF NOT EXISTS pings (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    thread_id TEXT NOT NULL,
    reason TEXT NOT NULL,
    created_at TEXT NOT NULL,
    seen_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_pings_thread ON pings(thread_id, seen_at)`,
  // Counted per person, so deleting a chat does not give a new allowance.
  `CREATE TABLE IF NOT EXISTS ai_turns (who TEXT NOT NULL, at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS idx_ai_turns ON ai_turns(who, at)`,
  `CREATE TABLE IF NOT EXISTS threads (
    id TEXT PRIMARY KEY,
    customer_name TEXT NOT NULL,
    channel TEXT NOT NULL,
    scenario_id TEXT,
    customer_id TEXT,
    state TEXT NOT NULL,
    request TEXT NOT NULL,
    policy TEXT NOT NULL,
    version INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_threads_updated ON threads(updated_at DESC)`,
  `CREATE TABLE IF NOT EXISTS messages (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    thread_id TEXT NOT NULL REFERENCES threads(id),
    channel TEXT NOT NULL,
    sender TEXT NOT NULL,
    sender_name TEXT NOT NULL,
    body TEXT NOT NULL,
    note TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_messages_thread ON messages(thread_id, seq)`,
  `CREATE TABLE IF NOT EXISTS drafts (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    thread_id TEXT NOT NULL REFERENCES threads(id),
    channel TEXT NOT NULL,
    body TEXT NOT NULL,
    base_version INTEGER NOT NULL,
    status TEXT NOT NULL,
    blocked_reason TEXT,
    due_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    settled_at TEXT,
    inbound TEXT,
    writing_at TEXT,
    source TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_drafts_due ON drafts(status, due_at)`,
  `CREATE INDEX IF NOT EXISTS idx_drafts_thread ON drafts(thread_id, seq)`,
  `CREATE TABLE IF NOT EXISTS approvals (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    thread_id TEXT NOT NULL REFERENCES threads(id),
    channel TEXT NOT NULL,
    body TEXT NOT NULL,
    reason TEXT NOT NULL,
    citation_ids TEXT NOT NULL,
    status TEXT NOT NULL,
    resolved_by TEXT,
    created_at TEXT NOT NULL,
    resolved_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_approvals_thread ON approvals(thread_id, seq)`,
  `CREATE TABLE IF NOT EXISTS calls (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    filename TEXT NOT NULL,
    province TEXT NOT NULL,
    broker_name TEXT NOT NULL,
    customer_name TEXT NOT NULL,
    channel TEXT NOT NULL,
    turns TEXT NOT NULL,
    schedule TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS flags (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    call_id TEXT NOT NULL REFERENCES calls(id),
    rule_id TEXT NOT NULL,
    lens TEXT NOT NULL,
    severity TEXT NOT NULL,
    title TEXT NOT NULL,
    detail TEXT NOT NULL,
    better TEXT NOT NULL,
    citation_id TEXT NOT NULL,
    turn_index INTEGER,
    gap TEXT NOT NULL,
    status TEXT NOT NULL,
    note TEXT,
    resolved_by TEXT,
    resolved_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_flags_call ON flags(call_id, seq)`,
  `CREATE TABLE IF NOT EXISTS audit_events (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    thread_id TEXT,
    actor TEXT NOT NULL,
    event TEXT NOT NULL,
    outcome TEXT NOT NULL,
    detail TEXT NOT NULL,
    version_before INTEGER,
    version_after INTEGER,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_audit_thread ON audit_events(thread_id, seq)`,
  // The log can only grow. The database itself refuses edits and deletes.
  `CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit_events
    BEGIN SELECT RAISE(ABORT, 'audit_events is append only'); END`,
  `CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit_events
    BEGIN SELECT RAISE(ABORT, 'audit_events is append only'); END`,
]

/** Columns added after the first release. Copies made before then get them when they next open. */
const ADDED_COLUMNS = { drafts: ['inbound', 'writing_at', 'source'], threads: ['customer_id'] }

export function migrate(db: SqlExecutor): void {
  for (const statement of SCHEMA) db.exec(statement)
  for (const [table, columns] of Object.entries(ADDED_COLUMNS)) {
    const existing = new Set(db.exec(`SELECT name FROM pragma_table_info('${table}')`).map((row) => row.name))
    for (const column of columns) if (!existing.has(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} TEXT`)
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_threads_customer ON threads(customer_id, created_at)')
}
