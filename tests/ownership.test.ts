import { Deferred, Effect, Fiber } from 'effect'
import * as fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { JESS, SAM } from '../src/domain/chats'
import { transition } from '../src/domain/decide'
import * as Desk from '../src/domain/desk'
import type { ThreadView } from '../src/domain/model'
import { LICENCE_LEAK } from '../src/domain/scenarios'
import { makeDesk } from './helpers'

const avaMessages = (view: ThreadView) => view.messages.filter((m) => m.sender === 'ava').length

describe('a reply that is already on its way', () => {
  /* Two fibers are alive at once. A Deferred holds Ava's send until the takeover is done. */
  test('is blocked when the takeover lands while Ava is paused mid-send', async () => {
    const desk = makeDesk()
    const chat = await desk.open('owen_new')
    const typing = await desk.run(desk.customer(chat, 'Can you send me my documents?'))
    desk.tick(Desk.OPEN_CHAT_TYPING_MS + 1)

    const settled = await Effect.runPromise(
      desk.ready(
        Effect.gen(function* () {
          const avaIsAboutToSend = yield* Deferred.make<void>()
          const brokerIsDone = yield* Deferred.make<void>()
          const ava = yield* Effect.forkChild(
            Effect.gen(function* () {
              yield* Deferred.succeed(avaIsAboutToSend, undefined)
              yield* Deferred.await(brokerIsDone)
              return yield* Desk.settleDrafts
            }),
          )
          yield* Deferred.await(avaIsAboutToSend)
          yield* desk.takeOver(typing)
          yield* Deferred.succeed(brokerIsDone, undefined)
          return yield* Fiber.join(ava)
        }),
      ),
    )

    const after = await desk.read(chat)
    expect(settled.settled).toEqual([{ threadId: chat.thread.id, status: 'blocked' }])
    expect(avaMessages(after)).toBe(avaMessages(chat))
    expect(after.drafts.map((d) => d.status)).toEqual(['blocked'])
  })

  test('is sent once when two workers try to send it together', async () => {
    const desk = makeDesk()
    const chat = await desk.open('owen_new')
    await desk.run(desk.customer(chat, 'Can you send me my documents?'))
    desk.tick(Desk.OPEN_CHAT_TYPING_MS + 1)
    await desk.run(Effect.all([Desk.settleDrafts, Desk.settleDrafts], { concurrency: 'unbounded' }))
    expect(avaMessages(await desk.read(chat))).toBe(avaMessages(chat) + 1)
  })

  test('is still blocked if the chat is handed back before she finishes', async () => {
    const desk = makeDesk()
    const chat = await desk.open('owen_new')
    const typing = await desk.run(desk.customer(chat, 'Can you send me my documents?'))
    const taken = await desk.run(desk.takeOver(typing))
    await desk.run(Desk.handBack({ threadId: chat.thread.id, brokerId: SAM, expectedVersion: taken.thread.version }))
    await desk.finishTyping()
    expect((await desk.read(chat)).drafts.map((d) => d.status)).toEqual(['blocked'])
  })

  test('survives a second customer message, because Ava is still in charge', async () => {
    const desk = makeDesk()
    const chat = await desk.open('owen_new')
    await desk.run(desk.customer(chat, 'Can you send me my documents?'))
    await desk.run(desk.customer(chat, 'Thanks a lot'))
    await desk.finishTyping()
    expect((await desk.read(chat)).drafts.map((d) => d.status)).toEqual(['sent', 'sent'])
  })
})

/*
 * This is the test that would have caught the original bug. It throws random
 * sequences at the desk and checks one rule after every step: if Ava's message
 * count went up, Ava was in charge.
 */
const move = fc.oneof(
  fc
    .constantFrom(
      'YES 4827', 'yes 1111', 'STOP', 'stop texting me', 'L4821-95310-00426', 'l4821 95310 00426',
      'am I covered for a flood?', 'can I talk to a person', 'send my documents', 'add my partner to my car insurance', 'hello',
    )
    .chain((body) => fc.record({ kind: fc.constant('customer' as const), body: fc.constant(body), channel: fc.constantFrom('sms' as const, 'imessage' as const, 'email' as const) })),
  fc.record({ kind: fc.constant('takeOver' as const), broker: fc.constantFrom(SAM, JESS) }),
  fc.record({ kind: fc.constantFrom('finishTyping' as const, 'handBack' as const, 'approve' as const, 'brokerReply' as const, 'wait' as const) }),
)

test('Ava never speaks unless she is in charge, whatever the order', async () => {
  await fc.assert(
    fc.asyncProperty(fc.array(move, { minLength: 1, maxLength: 14 }), async (moves) => {
      const desk = makeDesk()
      let view = await desk.open('owen_code')
      let optedOut = false
      for (const m of moves) {
        const before = view
        const at = { threadId: view.thread.id, expectedVersion: view.thread.version }
        const owner = view.thread.state._tag === 'BrokerHandling' ? view.thread.state.brokerId : SAM
        const tryIt = (e: Parameters<typeof desk.run>[0]) => desk.run(Effect.exit(e))
        if (m.kind === 'customer') await tryIt(desk.customer(view, m.body, m.channel))
        else if (m.kind === 'takeOver') await tryIt(desk.takeOver(view, m.broker))
        else if (m.kind === 'handBack') await tryIt(Desk.handBack({ ...at, brokerId: owner }))
        else if (m.kind === 'brokerReply') await tryIt(Desk.brokerReply({ ...at, brokerId: owner, body: 'Hi from the broker' }))
        else if (m.kind === 'finishTyping') await desk.finishTyping()
        else if (m.kind === 'wait') desk.tick(11 * 60_000)
        else {
          const approval = view.approvals.at(-1)
          if (approval !== undefined) await tryIt(Desk.resolveApproval({ ...at, approvalId: approval.id, brokerId: SAM, decision: 'approve', body: '' }))
        }
        view = await desk.read(view)

        if (avaMessages(view) > avaMessages(before)) expect(before.thread.state._tag).toBe('AvaHandling')
        // Being quiet is not enough. She must not file or start anything either.
        if (JSON.stringify(view.thread.request) !== JSON.stringify(before.thread.request)) {
          expect(before.thread.state._tag).toBe('AvaHandling')
        }
        if (optedOut) {
          const outgoing = (v: ThreadView) => v.messages.filter((x) => x.sender === 'ava' || x.sender === 'broker').length
          expect(outgoing(view)).toBe(outgoing(before))
          expect(view.thread.state._tag).toBe('OptedOut')
        }
        optedOut = view.thread.state._tag === 'OptedOut'
        expect(view.events.filter((e) => e.event === 'REQUEST_FILED').length).toBeLessThanOrEqual(1 + view.events.filter((e) => e.event === 'REQUEST_STARTED').length)
        expect(view.approvals.filter((a) => a.status === 'approved').length).toBe(
          view.messages.filter((x) => x.note === 'Drafted by Ava, approved by a licensed broker.').length,
        )
        expect(JSON.stringify(view)).not.toMatch(LICENCE_LEAK)
      }
      desk.close()
    }),
    { numRuns: 300 },
  )
})

test('opting out is final', () => {
  const out = { _tag: 'OptedOut', at: '2026-12-23T15:00:00Z' } as const
  expect(transition(out, { _tag: 'BrokerTookOver', brokerId: SAM })).toBeNull()
  expect(transition(out, { _tag: 'HandedBackToAva' })).toBeNull()
  expect(transition(out, { _tag: 'AvaNeedsHelp', reason: 'coverage_question' })).toBeNull()
})

test('a normal request about cancelling is not an opt out', async () => {
  const desk = makeDesk()
  const chat = await desk.open('owen_new')
  const view = await desk.run(desk.customer(chat, 'Cancel my policy at the end of the month'))
  expect(view.thread.state._tag).toBe('AvaHandling')
})

test('the licence check finds a real leak and ignores random ids', () => {
  for (const leak of ['L4821-95310-00426', 'l4821 95310 00426', 'L48219531000426', '95310']) expect(leak).toMatch(LICENCE_LEAK)
  expect('542d5cca-b64d-4ce0-84d6-8c95310b9b65').not.toMatch(LICENCE_LEAK)
})
