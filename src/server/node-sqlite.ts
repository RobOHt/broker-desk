import { DatabaseSync } from 'node:sqlite'
import type { SqlExecutor, SqlRow, SqlValue } from '../domain/sql-adapter'

/**
 * Node 22 built-in SQLite adapter implementing the exact same SqlExecutor interface
 * as Cloudflare Durable Object `ctx.storage.sql` — used in Vitest and Docker local mode.
 */
export function createNodeSqliteAdapter(filename = ':memory:'): {
  executor: SqlExecutor
  close: () => void
} {
  const db = new DatabaseSync(filename)

  const executor: SqlExecutor = {
    runtimeName:
      filename === ':memory:'
        ? 'Node 22 SQLite (in-memory)'
        : `Node 22 SQLite (${filename})`,
    exec(query: string, ...params: ReadonlyArray<SqlValue>): ReadonlyArray<SqlRow> {
      const stmt = db.prepare(query)
      const upper = query.trimStart().toUpperCase()
      if (upper.startsWith('SELECT') || upper.startsWith('PRAGMA') || upper.startsWith('WITH')) {
        return stmt.all(...params) as ReadonlyArray<SqlRow>
      }
      stmt.run(...params)
      return []
    },
    execChanges(query: string, ...params: ReadonlyArray<SqlValue>): number {
      const stmt = db.prepare(query)
      const info = stmt.run(...params)
      return Number(info.changes)
    },
    transaction<T>(fn: () => T): T {
      db.exec('BEGIN IMMEDIATE')
      try {
        const result = fn()
        db.exec('COMMIT')
        return result
      } catch (err) {
        db.exec('ROLLBACK')
        throw err
      }
    },
  }

  return {
    executor,
    close: () => db.close(),
  }
}
