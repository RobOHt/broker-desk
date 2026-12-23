export type SqlValue = string | number | null | Uint8Array

export type SqlRow = Record<string, SqlValue>

export interface SqlExecutor {
  readonly runtimeName: string
  exec(query: string, ...params: ReadonlyArray<SqlValue>): ReadonlyArray<SqlRow>
  execChanges(query: string, ...params: ReadonlyArray<SqlValue>): number
  transaction<T>(fn: () => T): T
}

/**
 * Wraps Cloudflare Durable Object `ctx.storage.sql` (SQLite-backed DO).
 */
export function createCloudflareSqlAdapter(
  storage: DurableObjectStorage,
): SqlExecutor {
  const sql = storage.sql
  return {
    runtimeName: 'Cloudflare Durable Object SQLite (ctx.storage.sql)',
    exec(query, ...params) {
      const cursor = sql.exec(query, ...params)
      return cursor.toArray() as ReadonlyArray<SqlRow>
    },
    execChanges(query, ...params) {
      const cursor = sql.exec(query, ...params)
      return cursor.rowsWritten
    },
    transaction<T>(fn: () => T): T {
      return storage.transactionSync(fn)
    },
  }
}
