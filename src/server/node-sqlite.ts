import { DatabaseSync, type StatementSync } from 'node:sqlite'
import type { SqlExecutor } from '../domain/sql'

/** The same SqlExecutor on Node's built-in SQLite, used by the tests. */
export function createNodeSql(filename = ':memory:'): { readonly db: SqlExecutor; readonly close: () => void } {
  const database = new DatabaseSync(filename)
  database.exec('PRAGMA foreign_keys = ON')
  const statements = new Map<string, StatementSync>()
  const prepare = (query: string) => {
    const cached = statements.get(query)
    if (cached !== undefined) return cached
    const statement = database.prepare(query)
    statements.set(query, statement)
    return statement
  }
  return {
    close: () => database.close(),
    db: {
      exec: (query, ...params) => prepare(query).all(...params),
      transaction: (body) => {
        database.exec('BEGIN IMMEDIATE')
        try {
          const result = body()
          database.exec('COMMIT')
          return result
        } catch (error) {
          database.exec('ROLLBACK')
          throw error
        }
      },
    },
  }
}
