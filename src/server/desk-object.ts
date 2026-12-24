import { DurableObject, exports } from 'cloudflare:workers'
import { Layer, ManagedRuntime } from 'effect'
import { AiEnabled, finishTurn, lookUpCustomer, nextDraftDue, pendingTurns, settleDrafts } from '../domain/desk'
import type { HttpResult, Run } from '../domain/router'
import { createCloudflareSql, sqlLayer, type SqlExecutor } from '../domain/sql'
import { askAva } from './ava-agent'
import { LiveUpdates } from './live-updates'
import { NETWORK_HEADER } from './visitor'

const MAX_BODY_BYTES = 64 * 1024

export const refuse = (status: number, tag: string, message: string) =>
  Response.json({ ok: false, error: { tag, message } }, { status, headers: { 'cache-control': 'no-store' } })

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

/** What a visitor's private copy and the shared office have in common: storage, Ava's timer, the AI and live updates. */
export abstract class DeskObject extends DurableObject {
  protected readonly db: SqlExecutor = createCloudflareSql(this.ctx.storage)
  protected readonly live: LiveUpdates = new LiveUpdates()
  private readonly runtime = ManagedRuntime.make(Layer.merge(sqlLayer(this.db), Layer.succeed(AiEnabled, Boolean(this.env.OPENROUTER_API_KEY))))
  private ready = false
  /** Messages already being answered, so none is paid for twice. */
  private readonly asking = new Set<string>()

  /** Everything is deleted after this long without a change. */
  protected abstract readonly idleMs: number
  protected abstract createTables(now: Date): void

  /** Runs before every use, because an idle clean-up can empty the storage while the object is alive. */
  protected setUp(): void {
    if (this.ready) return
    this.createTables(new Date())
    this.ready = true
  }

  /** One alarm serves both jobs: sending Ava's replies and cleaning up when idle. */
  protected async schedule(): Promise<void> {
    await this.ctx.storage.setAlarm(nextDraftDue(this.db) ?? Date.now() + this.idleMs)
  }

  override async alarm(): Promise<void> {
    this.setUp()
    if (nextDraftDue(this.db) === null) {
      await this.ctx.storage.deleteAll()
      this.ready = false
      return
    }
    const { changed } = await this.runtime.runPromise(settleDrafts)
    for (const threadId of changed) this.live.publish({ threadId, version: null })
    await this.schedule()
  }

  protected async rpc(request: Request, name: string, handle: (run: Run, raw: unknown) => Promise<HttpResult>): Promise<Response> {
    const text = await readLimited(request)
    if (text === null) return refuse(413, 'TooLarge', 'That is too much text.')
    let raw: unknown
    try {
      raw = JSON.parse(text === '' ? '{}' : text)
    } catch {
      return refuse(400, 'InvalidInput', 'That request is not valid JSON.')
    }
    const result = await handle((effect) => this.runtime.runPromiseExit(effect, { signal: request.signal }), raw)
    if (result.changed) {
      this.live.publish(name === 'deleteChat' ? { threadId: (raw as { threadId: string }).threadId, version: null } : changedThread(result.body))
      await this.schedule()
      if (name === 'customerMessage' || name === 'handBack') this.ctx.waitUntil(this.think(request.headers.get(NETWORK_HEADER) ?? 'unknown'))
    }
    return Response.json(result.body, { status: result.status, headers: { 'cache-control': 'no-store' } })
  }

  /**
   * Gets the AI's answer for every waiting message. If this never finishes, the alarm
   * reaches the deadline and Ava's script answers instead.
   */
  private async think(network: string): Promise<void> {
    const turns = (await this.runtime.runPromise(pendingTurns)).filter((turn) => !this.asking.has(turn.draftId))
    await Promise.all(
      turns.map(async ({ draftId, threadId: chat, prompt }) => {
        this.asking.add(draftId)
        try {
          const allowed = await exports.AiBudgetDO.getByName('site').take(network)
          const answer = allowed
            ? await askAva(prompt, this.env.OPENROUTER_API_KEY ?? '', { lookUp: () => this.runtime.runPromise(lookUpCustomer(chat)) })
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
}

/** The version lets the page that made the change skip a second load. */
function changedThread(body: unknown): { threadId: string | null; version: number | null } {
  const thread = (body as { data?: { thread?: { id: string; version: number } } }).data?.thread
  return { threadId: thread?.id ?? null, version: thread?.version ?? null }
}
