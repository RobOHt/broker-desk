import { initDesk } from '../domain/desk'
import { initPeter } from '../domain/peter/service'
import { handleRpc } from '../domain/router'
import { DeskObject, refuse } from './desk-object'

/** One per visitor, for the examples. It runs one thing at a time and owns that visitor's database. */
export class BrokerWorkspaceDO extends DeskObject {
  /** A visitor's private copy is deleted after a day without use. */
  protected readonly idleMs = 24 * 60 * 60 * 1000

  protected createTables(now: Date): void {
    initDesk(this.db, now)
    initPeter(this.db, now)
  }

  override async fetch(request: Request): Promise<Response> {
    this.setUp()
    const { pathname } = new URL(request.url)
    if (pathname === '/api/events' && request.method === 'GET') return this.live.open()
    const name = /^\/api\/rpc\/([A-Za-z]+)$/.exec(pathname)?.[1]
    if (name === undefined) return refuse(404, 'NotFound', 'Unknown request.')
    return this.rpc(request, name, (run, raw) => handleRpc(run, name, raw))
  }
}
