import { Effect } from 'effect'
import { afterEach, describe, expect, it } from 'vitest'
import { createNodeSqliteAdapter } from '../src/server/node-sqlite'
import {
  attemptAvaCommit,
  getWorkspaceSnapshot,
  makeSqlDbLayer,
  releaseToAva,
  simulateRaceCondition,
  takeoverThread,
} from '../src/domain/workspace-service'

describe('SQL Optimistic Concurrency Lock — Ava vs. Licensed Broker Handoff', () => {
  let closeDb: (() => void) | null = null

  afterEach(() => {
    closeDb?.()
    closeDb = null
  })

  it('fences an in-flight Ava reply with HandoffVersionConflict (409) when broker takes over first', async () => {
    const { executor, close } = createNodeSqliteAdapter(':memory:')
    closeDb = close
    const layer = makeSqlDbLayer(executor)

    const result = await Effect.runPromise(
      simulateRaceCondition({
        threadId: 'thr_owen_fraser',
        brokerId: 'brk_marc',
        avaDraftBody: 'Stale in-flight reply from Ava',
      }).pipe(Effect.provide(layer)),
    )

    expect(result.winner).toBe('broker')
    expect(result.duplicateMessagesSent).toBe(0)
    expect(result.finalVersion).toBe(result.startVersion + 1)
    expect(result.avaOutcome.fenced).toBe(true)
    expect(result.avaOutcome.errorTag).toBe('HandoffVersionConflict')
    expect(result.avaOutcome.httpStatus).toBe(409)

    // Verify zero stale Ava messages leaked into messages table, and fenced draft is recorded
    const snap = await Effect.runPromise(
      getWorkspaceSnapshot('test-ws').pipe(Effect.provide(layer)),
    )
    const owen = snap.threads.find((t) => t.thread.id === 'thr_owen_fraser')!
    expect(owen.thread.owner).toBe('broker')
    expect(owen.messages.some((m) => m.body.includes('Stale in-flight reply'))).toBe(false)
    expect(owen.pendingActions.some((a) => a.status === 'fenced')).toBe(true)
  })

  it('rejects a stale-version broker takeover with HandoffVersionConflict', async () => {
    const { executor, close } = createNodeSqliteAdapter(':memory:')
    closeDb = close
    const layer = makeSqlDbLayer(executor)

    const outcome = await Effect.runPromise(
      takeoverThread({
        threadId: 'thr_owen_fraser',
        expectedVersion: 1, // stale — seed version is 3
        brokerId: 'brk_marc',
      }).pipe(Effect.provide(layer), Effect.either),
    )

    expect(outcome._tag).toBe('Left')
    if (outcome._tag === 'Left') {
      expect(outcome.left._tag).toBe('HandoffVersionConflict')
      expect(outcome.left.httpStatus).toBe(409)
    }
  })

  it('preserves 0 duplicate sends across 50 sequential randomized Broker-vs-Ava race rounds', async () => {
    const { executor, close } = createNodeSqliteAdapter(':memory:')
    closeDb = close
    const layer = makeSqlDbLayer(executor)

    let totalFenced = 0
    let totalDuplicateLeaks = 0

    for (let round = 0; round < 50; round++) {
      const snapBefore = await Effect.runPromise(
        getWorkspaceSnapshot('stress').pipe(Effect.provide(layer)),
      )
      const owen = snapBefore.threads.find((t) => t.thread.id === 'thr_owen_fraser')!

      if (owen.thread.owner === 'broker') {
        await Effect.runPromise(
          releaseToAva({
            threadId: 'thr_owen_fraser',
            expectedVersion: owen.thread.version,
            brokerName: 'Marc R.',
          }).pipe(Effect.provide(layer)),
        )
      }

      const fresh = (
        await Effect.runPromise(getWorkspaceSnapshot('stress').pipe(Effect.provide(layer)))
      ).threads.find((t) => t.thread.id === 'thr_owen_fraser')!
      const capturedVersion = fresh.thread.version
      const brokerGoesFirst = round % 2 === 0

      if (brokerGoesFirst) {
        const takeRes = await Effect.runPromise(
          takeoverThread({
            threadId: 'thr_owen_fraser',
            expectedVersion: capturedVersion,
            brokerId: 'brk_marc',
          }).pipe(Effect.provide(layer), Effect.either),
        )
        const avaRes = await Effect.runPromise(
          attemptAvaCommit({
            threadId: 'thr_owen_fraser',
            expectedVersion: capturedVersion,
            channel: 'imessage',
            body: `Ava race round ${round}`,
          }).pipe(Effect.provide(layer), Effect.either),
        )
        expect(takeRes._tag).toBe('Right')
        expect(avaRes._tag).toBe('Left')
        totalFenced++
        if (avaRes._tag === 'Right') totalDuplicateLeaks++
      } else {
        const avaRes = await Effect.runPromise(
          attemptAvaCommit({
            threadId: 'thr_owen_fraser',
            expectedVersion: capturedVersion,
            channel: 'imessage',
            body: `Ava clean commit round ${round}`,
          }).pipe(Effect.provide(layer), Effect.either),
        )
        const takeRes = await Effect.runPromise(
          takeoverThread({
            threadId: 'thr_owen_fraser',
            expectedVersion: capturedVersion, // stale now!
            brokerId: 'brk_marc',
          }).pipe(Effect.provide(layer), Effect.either),
        )
        expect(avaRes._tag).toBe('Right')
        expect(takeRes._tag).toBe('Left')
        totalFenced++
        if (takeRes._tag === 'Right') totalDuplicateLeaks++
      }
    }

    expect(totalFenced).toBe(50)
    expect(totalDuplicateLeaks).toBe(0)
  })
})
