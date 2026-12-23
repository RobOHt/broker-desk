import { Cause, Clock, Effect, Exit, Option } from 'effect'
import type { AiChoice } from '../src/domain/ava-ai'
import { SAM, type ChatId } from '../src/domain/chats'
import * as Desk from '../src/domain/desk'
import type { DeskError } from '../src/domain/errors'
import type { BrokerId, Channel, ThreadView } from '../src/domain/model'
import { initPeter } from '../src/domain/peter/service'
import { handleRpc } from '../src/domain/router'
import { SCENARIOS, type Driver, type Outcome } from '../src/domain/scenarios'
import { sqlLayer, type SqlDb } from '../src/domain/sql'
import { createNodeSql } from '../src/server/node-sqlite'

/** A real database and a clock the test controls. */
export function makeDesk(options: { readonly ai?: boolean } = {}) {
  const { db, close } = createNodeSql()
  let now = Date.parse('2026-12-23T15:00:00Z')
  Desk.initDesk(db, new Date(now))
  initPeter(db, new Date(now))

  // The real clock with its two time readings replaced.
  const clock: Clock.Clock = Object.assign(Object.create(Effect.runSync(Clock.clockWith((c) => Effect.succeed(c)))), {
    currentTimeMillis: Effect.sync(() => now),
    currentTimeMillisUnsafe: () => now,
  })
  const ready = <A, E>(effect: Effect.Effect<A, E, SqlDb>) =>
    effect.pipe(Effect.provide(sqlLayer(db)), Effect.provideService(Clock.Clock, clock), Effect.provideService(Desk.AiEnabled, options.ai ?? false))

  const run = <A, E>(effect: Effect.Effect<A, E, SqlDb>) => Effect.runPromise(ready(effect))
  const refused = <A, E>(effect: Effect.Effect<A, E, SqlDb>) => Effect.runPromise(Effect.flip(ready(effect)))
  const rpc = (name: string, body: unknown) => handleRpc((e) => Effect.runPromiseExit(ready(e)), name, body)

  const outcome = async (effect: Effect.Effect<ThreadView, DeskError, SqlDb>): Promise<Outcome> => {
    const exit = await Effect.runPromiseExit(ready(effect))
    if (Exit.isSuccess(exit)) return { ok: true, view: exit.value }
    const error = Option.getOrThrow(Cause.findErrorOption(exit.cause))
    return { ok: false, tag: error._tag, message: error.message }
  }

  const customer = (view: ThreadView, body: string, channel: Channel = view.thread.channel) =>
    Desk.customerMessage({ threadId: view.thread.id, channel, body })
  const takeOver = (view: ThreadView, brokerId: BrokerId = SAM, expectedVersion = view.thread.version) =>
    Desk.takeOver({ threadId: view.thread.id, brokerId, expectedVersion })
  const read = (view: ThreadView) => run(Desk.getThread({ threadId: view.thread.id }))
  const open = (chat: ChatId) => {
    const scenario = SCENARIOS.find((s) => s.chat === chat)
    if (scenario === undefined) throw new Error(`No example uses ${chat}`)
    return run(Desk.startScenario({ scenarioId: scenario.id }))
  }
  const finishTyping = async () => {
    now += Desk.OPEN_CHAT_TYPING_MS + 1
    return (await run(Desk.settleDrafts)).settled
  }
  /** The untouched chat with Owen, where the AI is allowed to help. */
  const openChat = async () => {
    const owen = (await run(Desk.getWorkspace)).threads.find((t) => t.customerName === 'Owen Fraser' && t.scenarioId === null)
    if (owen === undefined) throw new Error('Owen has no open chat')
    return run(Desk.getThread({ threadId: owen.id }))
  }
  /** Plays the AI: answers every waiting message with this choice, or fails. */
  const aiSays = async (choice: Partial<AiChoice> | null) => {
    for (const { draftId } of await run(Desk.pendingTurns)) {
      await run(
        Desk.finishTurn(
          draftId,
          choice === null
            ? { ok: false, why: 'The AI service had a problem.' }
            : { ok: true, choice: { action: 'reply', change: null, reply: 'Tell me more.', ...choice }, model: 'Test AI', ms: 1200 },
        ),
      )
    }
  }

  const driver: Driver = {
    customer: (view, channel, body) => outcome(customer(view, body, channel)),
    takeOver: (view, broker, version) => outcome(takeOver(view, broker as BrokerId, version)),
    handBack: (view, broker) =>
      outcome(Desk.handBack({ threadId: view.thread.id, brokerId: broker as BrokerId, expectedVersion: view.thread.version })),
    brokerSays: (view, broker, body) =>
      outcome(Desk.brokerReply({ threadId: view.thread.id, brokerId: broker as BrokerId, expectedVersion: view.thread.version, body })),
    approve: (view, broker) => {
      const approval = view.approvals.at(-1)
      if (approval === undefined) throw new Error('No draft to approve')
      return outcome(
        Desk.resolveApproval({
          approvalId: approval.id,
          brokerId: broker as BrokerId,
          expectedVersion: view.thread.version,
          decision: 'approve',
          body: '',
        }),
      )
    },
    waitForAva: async (view) => {
      await finishTyping()
      return outcome(Desk.getThread({ threadId: view.thread.id }))
    },
    refresh: (view) => outcome(Desk.getThread({ threadId: view.thread.id })),
  }

  return { db, close, run, refused, rpc, ready, customer, takeOver, read, open, openChat, aiSays, finishTyping, driver, tick: (ms: number) => (now += ms) }
}
