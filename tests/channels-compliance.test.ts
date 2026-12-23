import { Effect } from 'effect'
import { afterEach, describe, expect, it } from 'vitest'
import { createNodeSqliteAdapter } from '../src/server/node-sqlite'
import {
  getWorkspaceSnapshot,
  makeSqlDbLayer,
  resolvePendingAction,
  sendBrokerReply,
  sendCustomerMessage,
} from '../src/domain/workspace-service'

describe('Omnichannel Compliance Guardrails (PII, YES Lock, CASL STOP, RIBO Terms §5.3)', () => {
  let closeDb: (() => void) | null = null

  afterEach(() => {
    closeDb?.()
    closeDb = null
  })

  it('blocks raw Ontario driver licence over unencrypted SMS with PiiOverSmsBlocked (422) and masks in log', async () => {
    const { executor, close } = createNodeSqliteAdapter(':memory:')
    closeDb = close
    const layer = makeSqlDbLayer(executor)

    const outcome = await Effect.runPromise(
      sendCustomerMessage({
        threadId: 'thr_owen_fraser',
        channel: 'sms',
        body: 'Here is my licence L4821-95310-00426',
      }).pipe(Effect.provide(layer), Effect.either),
    )

    expect(outcome._tag).toBe('Left')
    if (outcome._tag === 'Left') {
      expect(outcome.left._tag).toBe('PiiOverSmsBlocked')
      expect(outcome.left.httpStatus).toBe(422)
    }

    const snap = await Effect.runPromise(
      getWorkspaceSnapshot('test').pipe(Effect.provide(layer)),
    )
    const owen = snap.threads.find((t) => t.thread.id === 'thr_owen_fraser')!
    // Raw licence number must NEVER appear in persisted messages
    expect(owen.messages.some((m) => m.body.includes('95310'))).toBe(false)
    expect(owen.messages.some((m) => m.piiRedacted && m.body.includes('L4821-•••••-00426'))).toBe(
      true,
    )
  })

  it('accepts encrypted iMessage PII with masking and completes YES 4827 confirmation filing', async () => {
    const { executor, close } = createNodeSqliteAdapter(':memory:')
    closeDb = close
    const layer = makeSqlDbLayer(executor)

    const wrongCode = await Effect.runPromise(
      sendCustomerMessage({
        threadId: 'thr_owen_fraser',
        channel: 'imessage',
        body: 'YES 9999',
      }).pipe(Effect.provide(layer), Effect.either),
    )
    expect(wrongCode._tag).toBe('Left')
    if (wrongCode._tag === 'Left') {
      expect(wrongCode.left._tag).toBe('ConfirmationCodeMismatch')
    }

    const valid = await Effect.runPromise(
      sendCustomerMessage({
        threadId: 'thr_owen_fraser',
        channel: 'imessage',
        body: 'YES 4827',
      }).pipe(Effect.provide(layer)),
    )
    expect(valid.systemOutcome).toBe('confirmation_filed')
    expect(valid.thread.confirmationAccepted).toBe(true)
    expect(valid.thread.requestTicketId).toBe('CHG-20931')
    expect(valid.avaReply?.body).toContain('This is not a confirmation of coverage')
  })

  it('enforces atomic CASL STOP suppression across subsequent broker outbound replies', async () => {
    const { executor, close } = createNodeSqliteAdapter(':memory:')
    closeDb = close
    const layer = makeSqlDbLayer(executor)

    const stopRes = await Effect.runPromise(
      sendCustomerMessage({
        threadId: 'thr_owen_fraser',
        channel: 'sms',
        body: 'STOP',
      }).pipe(Effect.provide(layer)),
    )
    expect(stopRes.systemOutcome).toBe('casl_opted_out')
    expect(stopRes.thread.caslOptedOut).toBe(true)

    const blockedReply = await Effect.runPromise(
      sendBrokerReply({
        threadId: 'thr_owen_fraser',
        expectedVersion: stopRes.thread.version,
        channel: 'sms',
        brokerName: 'Marc R.',
        body: 'Just checking in!',
      }).pipe(Effect.provide(layer), Effect.either),
    )
    expect(blockedReply._tag).toBe('Left')
    if (blockedReply._tag === 'Left') {
      expect(blockedReply.left._tag).toBe('CaslOptOutBlocked')
      expect(blockedReply.left.httpStatus).toBe(403)
    }
  })

  it('blocks Ava on RIBO coverage advice questions and allows licensed broker approval of pending draft', async () => {
    const { executor, close } = createNodeSqliteAdapter(':memory:')
    closeDb = close
    const layer = makeSqlDbLayer(executor)

    const escalated = await Effect.runPromise(
      sendCustomerMessage({
        threadId: 'thr_owen_fraser',
        channel: 'imessage',
        body: 'Am I covered if overland flood hits my garage, and can you bind it tonight?',
      }).pipe(Effect.provide(layer)),
    )
    expect(escalated.systemOutcome).toBe('ribo_escalated')
    expect(escalated.pendingAction).not.toBeNull()
    expect(escalated.pendingAction?.requiredLicense).toBe('RIBO')

    const approved = await Effect.runPromise(
      resolvePendingAction({
        actionId: escalated.pendingAction!.id,
        decision: 'approve',
        brokerName: 'Marc R. (RIBO #44819)',
        editedBody: 'Marc R. here — I will send your Overland Water quote and written disclosures now.',
      }).pipe(Effect.provide(layer)),
    )
    expect(approved.action.status).toBe('approved')
    expect(approved.thread.owner).toBe('broker')
    expect(approved.sentMessage?.sender).toBe('broker')
  })
})
