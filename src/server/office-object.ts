import type { Person } from '../domain/model'
import { initOffice, maySee, saveAppCode, signIn, signOut, useAppCode, whoIs } from '../domain/office'
import { handleOfficeRpc } from '../domain/router'
import { LiveUpdates } from './live-updates'
import { DeskObject, refuse } from './desk-object'

/** Set by the server from the session cookie. A value sent by a browser is always replaced. */
export const SESSION_HEADER = 'x-session-hash'

/** The one shared office. Everyone who signs in with Google meets here. */
export class OfficeDO extends DeskObject {
  /** If nobody writes anything for a week, every chat, name and session is deleted. */
  protected readonly idleMs = 7 * 24 * 60 * 60 * 1000

  /** Many people at once, instead of one visitor's few tabs. */
  protected override readonly live = new LiveUpdates(200)

  protected createTables(): void {
    initOffice(this.db)
  }

  async signIn(tokenHash: string, person: Person): Promise<void> {
    this.setUp()
    signIn(this.db, new Date(), tokenHash, person)
    await this.schedule()
  }

  async saveAppCode(codeHash: string, challenge: string, person: Person): Promise<void> {
    this.setUp()
    saveAppCode(this.db, new Date(), codeHash, challenge, person)
    await this.schedule()
  }

  /** Swaps the app's one-time code for a session. */
  async signInApp(codeHash: string, challenge: string, tokenHash: string): Promise<boolean> {
    this.setUp()
    const person = useAppCode(this.db, new Date(), codeHash, challenge)
    if (person === null) return false
    await this.signIn(tokenHash, person)
    return true
  }

  signOut(tokenHash: string): void {
    this.setUp()
    signOut(this.db, tokenHash)
  }

  override async fetch(request: Request): Promise<Response> {
    this.setUp()
    const tokenHash = request.headers.get(SESSION_HEADER) ?? ''
    const me = whoIs(this.db, new Date(), tokenHash)
    const { pathname } = new URL(request.url)
    if (pathname === '/api/office/events' && request.method === 'GET') {
      if (me === null) return refuse(401, 'SignedOut', 'Please sign in first.')
      // Checked for every event, so signing out also ends live updates.
      return this.live.open((event) => {
        const now = whoIs(this.db, new Date(), tokenHash)
        return now !== null && event.threadId !== null && maySee(this.db, now, event.threadId)
      })
    }
    const name = /^\/api\/office\/rpc\/([A-Za-z]+)$/.exec(pathname)?.[1]
    if (name === undefined) return refuse(404, 'NotFound', 'Unknown request.')
    return this.rpc(request, name, (run, raw) => handleOfficeRpc(run, me, name, raw))
  }
}
