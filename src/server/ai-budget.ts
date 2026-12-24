import { DurableObject } from 'cloudflare:workers'

/** For the whole site. An answer takes one to three model calls, about $0.0004, so a full day costs around $0.80. */
export const SITE_PER_DAY = 2000
/** For one network, so clearing cookies does not give a new allowance. */
export const NETWORK_PER_DAY = 200

/** One for the whole site. It counts AI answers per day, because the site is public and I pay for each one. */
export class AiBudgetDO extends DurableObject {
  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env)
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS used (day TEXT NOT NULL, who TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, who))')
  }

  /** Takes one answer from today's budget. False means Ava pings a broker instead. */
  take(network: string): boolean {
    const { sql } = this.ctx.storage
    const day = new Date().toISOString().slice(0, 10)
    return this.ctx.storage.transactionSync(() => {
      sql.exec('DELETE FROM used WHERE day <> ?', day)
      const used = (who: string) => Number(sql.exec('SELECT n FROM used WHERE day = ? AND who = ?', day, who).toArray()[0]?.n ?? 0)
      if (used('site') >= SITE_PER_DAY || used(`net:${network}`) >= NETWORK_PER_DAY) return false
      for (const who of ['site', `net:${network}`]) {
        sql.exec('INSERT INTO used (day, who, n) VALUES (?, ?, 1) ON CONFLICT (day, who) DO UPDATE SET n = n + 1', day, who)
      }
      return true
    })
  }
}
