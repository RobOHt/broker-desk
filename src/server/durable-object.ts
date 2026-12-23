import { DurableObject, exports } from 'cloudflare:workers'
import { Layer, ManagedRuntime } from 'effect'
import { AiEnabled, finishTurn, initDesk, nextDraftDue, pendingTurns, settleDrafts } from '../domain/desk'
import { initPeter } from '../domain/peter/service'
import { handleRpc } from '../domain/router'
import { createCloudflareSql, sqlLayer } from '../domain/sql'
import { askAva } from './ava-client'
import { LiveUpdates } from './live-updates'
import { NETWORK_HEADER } from './visitor'

const MAX_BODY_BYTES = 64 * 1024
/** A visitor's private copy is deleted after a day without use. */
const IDLE_MS = 24 * 60 * 60 * 1000

const refuse = (status: number, tag: string, message: string) =>
  Response.json({ ok: false, error: { tag, message } }, { status })

/** Stops reading as soon as the limit is passed, whatever Content-Length claims. */
async function readLimited(request: Request): Promise<string | null> {
  if (request.body === null) return ''
  const reader = request.body.getReader()
  const chunks: Array<Uint8Array> = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > MAX_BODY_BYTES) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const all = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    all.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(all)
}

/** One per visitor. It runs one thing at a time and owns that visitor's database. */
export class BrokerWorkspaceDO extends DurableObject {
  private readonly db = createCloudflareSql(this.ctx.storage)
  private readonly runtime = ManagedRuntime.make(Layer.merge(sqlLayer(this.db), Layer.succeed(AiEnabled, Boolean(this.env.OPENROUTER_API_KEY))))
  private readonly live = new LiveUpdates()
  private ready = false
  /** Messages already being answered, so none is paid for twice. */
  private readonly asking = new Set<string>()

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env)
    void ctx.blockConcurrencyWhile(async () => this.setUp())
  }

  /** Creates tables and example data once, when the object starts. */
  private setUp(): void {
    if (this.ready) return
    const now = new Date()
    initDesk(this.db, now)
    initPeter(this.db, now)
    this.ready = true
  }

  /** One alarm serves both jobs: sending Ava's replies and cleaning up idle copies. */
  private async schedule(): Promise<void> {
    await this.ctx.storage.setAlarm(nextDraftDue(this.db) ?? Date.now() + IDLE_MS)
  }

  override async alarm(): Promise<void> {
    if (nextDraftDue(this.db) === null) {
      await this.ctx.storage.deleteAll()
      this.ready = false
      return
    }
    const { changed } = await this.runtime.runPromise(settleDrafts)
    for (const threadId of changed) this.live.publish({ threadId, version: null })
    await this.schedule()
  }

  /**
   * Gets the AI's answer for every waiting message. If this never finishes, the alarm
   * reaches the deadline and Ava's script answers instead.
   */
  private async think(network: string): Promise<void> {
    const turns = (await this.runtime.runPromise(pendingTurns)).filter((turn) => !this.asking.has(turn.draftId))
    await Promise.all(
      turns.map(async ({ draftId, prompt }) => {
        this.asking.add(draftId)
        try {
          const allowed = await exports.AiBudgetDO.getByName('site').take(network)
          const answer = allowed
            ? await askAva(prompt, this.env.OPENROUTER_API_KEY ?? '')
            : { ok: false as const, why: 'Today’s AI limit is used up.' }
          const threadId = await this.runtime.runPromise(finishTurn(draftId, answer))
          if (threadId === null) return
          await this.schedule()
          this.live.publish({ threadId, version: null })
        } catch (error) {
          console.error('An AI turn crashed', error)
        } finally {
          this.asking.delete(draftId)
        }
      }),
    )
  }

  override async fetch(request: Request): Promise<Response> {
    this.setUp()
    const { pathname } = new URL(request.url)
    if (pathname === '/api/events' && request.method === 'GET') return this.live.open()

    const name = /^\/api\/rpc\/([A-Za-z]+)$/.exec(pathname)?.[1]
    if (name === undefined) return refuse(404, 'NotFound', 'Unknown request.')

    const text = await readLimited(request)
    if (text === null) return refuse(413, 'TooLarge', 'That is too much text.')
    let raw: unknown
    try {
      raw = JSON.parse(text === '' ? '{}' : text)
    } catch {
      return refuse(400, 'InvalidInput', 'That request is not valid JSON.')
    }

    const result = await handleRpc((effect) => this.runtime.runPromiseExit(effect, { signal: request.signal }), name, raw)
    if (result.changed) {
      this.live.publish(changedThread(result.body))
      await this.schedule()
      if (name === 'customerMessage') this.ctx.waitUntil(this.think(request.headers.get(NETWORK_HEADER) ?? 'unknown'))
    }
    return Response.json(result.body, { status: result.status, headers: { 'cache-control': 'no-store' } })
  }
}

/** The version lets the page that made the change skip a second load. */
function changedThread(body: unknown): { threadId: string | null; version: number | null } {
  const thread = (body as { data?: { thread?: { id: string; version: number } } }).data?.thread
  return { threadId: thread?.id ?? null, version: thread?.version ?? null }
}
