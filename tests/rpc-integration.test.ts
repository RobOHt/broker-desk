import { afterEach, describe, expect, it } from 'vitest'
import { handleRpcHttpRequest } from '../src/domain/rpc-router'
import { createNodeSqliteAdapter } from '../src/server/node-sqlite'

describe('Effect JSON-RPC Router & O. Reg. 991 Audit Bundle Integration', () => {
  let closeDb: (() => void) | null = null

  afterEach(() => {
    closeDb?.()
    closeDb = null
  })

  it('returns 400 ValidationError on invalid Schema input and 200 on getWorkspace + exportRiboBundle', async () => {
    const { executor, close } = createNodeSqliteAdapter(':memory:')
    closeDb = close

    const bad = await handleRpcHttpRequest(
      executor,
      'takeoverThread',
      { threadId: '', expectedVersion: 'not-a-number' },
      'ws-test',
    )
    expect(bad.status).toBe(400)
    expect((bad.body as { error: { tag: string } }).error.tag).toBe('ValidationError')

    const ws = await handleRpcHttpRequest(executor, 'getWorkspace', {}, 'ws-test')
    expect(ws.status).toBe(200)
    expect((ws.body as { ok: boolean; data: { threads: unknown[] } }).data.threads.length).toBe(4)

    const race = await handleRpcHttpRequest(
      executor,
      'simulateRace',
      { threadId: 'thr_owen_fraser', brokerId: 'brk_marc' },
      'ws-test',
    )
    expect(race.status).toBe(200)
    expect(race.mutated).toBe(true)

    const bundle = await handleRpcHttpRequest(executor, 'exportRiboBundle', {}, 'ws-test')
    expect(bundle.status).toBe(200)
    const exported = (
      bundle.body as { data: { standard: string; auditEvents: Array<{ eventType: string }> } }
    ).data
    expect(exported.standard).toContain('O. Reg. 991')
    expect(exported.auditEvents.some((e) => e.eventType === 'AVA_INFLIGHT_REPLY_FENCED')).toBe(true)
  })
})
