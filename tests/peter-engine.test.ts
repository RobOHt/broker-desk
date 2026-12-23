import { Effect } from 'effect'
import { afterEach, describe, expect, it } from 'vitest'
import { createNodeSqliteAdapter } from '../src/server/node-sqlite'
import {
  getPeterDashboard,
  makeSqlDbLayer,
  resolveComplianceFlag,
  scoreAndPersistTranscript,
} from '../src/domain/workspace-service'

describe('Peter 6-Lens Compliance & Promise-vs-Bound Engine', () => {
  let closeDb: (() => void) | null = null

  afterEach(() => {
    closeDb?.()
    closeDb = null
  })

  it('flags Overland Water promise-vs-bound E&O gap and deferred TAC disclosures on live upload', async () => {
    const { executor, close } = createNodeSqliteAdapter(':memory:')
    closeDb = close
    const layer = makeSqlDbLayer(executor)

    const { audit } = await Effect.runPromise(
      scoreAndPersistTranscript({
        filename: 'test_overland_gap_ON.txt',
        province: 'CA-ON',
        brokerName: 'Marc R.',
        customerName: 'Samir Haddad',
        channel: 'voice',
        transcriptText:
          'Customer: We finished our basement apartment and need spring melt overland flood covered.\nBroker: Yep, we will put full water coverage on there tonight and send written disclosures after we bind.',
        boundSchedule: {
          overlandWaterBound: false,
          sewerBackupBound: true,
          coverageRejectionFormSigned: false,
          opcf28aDualSigned: true,
          tacDisclosureAtQuote: false,
          commissionDisclosureBeforeQuote: false,
          unlicensedInsurerConsentRequired: false,
          unlicensedInsurerConsentSigned: false,
        },
      }).pipe(Effect.provide(layer)),
    )

    expect(audit.zeroToleranceCount).toBeGreaterThanOrEqual(1)
    expect(audit.flags.some((f) => f.lens === 'L3')).toBe(true)
    expect(audit.flags.some((f) => f.lens === 'L5')).toBe(true)
    expect(audit.promiseDiffs.some((d) => d.status === 'mismatch_eo_risk')).toBe(true)
  })

  it('requires a compliance rationale for Principal Broker overrides and updates SQL KPIs on resolve', async () => {
    const { executor, close } = createNodeSqliteAdapter(':memory:')
    closeDb = close
    const layer = makeSqlDbLayer(executor)

    const before = await Effect.runPromise(getPeterDashboard().pipe(Effect.provide(layer)))
    expect(before.zeroToleranceOpen).toBe(3)

    // Override without rationale must fail with OverrideReasonRequired (400)
    const badOverride = await Effect.runPromise(
      resolveComplianceFlag({
        flagId: 'flg_pp_ow',
        decision: 'overridden',
        reviewerName: 'Lauren T.',
        note: 'ok',
      }).pipe(Effect.provide(layer), Effect.either),
    )
    expect(badOverride._tag).toBe('Left')
    if (badOverride._tag === 'Left') {
      expect(badOverride.left._tag).toBe('OverrideReasonRequired')
      expect(badOverride.left.httpStatus).toBe(400)
    }

    // Resolving zero-tolerance flag drops zeroToleranceOpen and raises avgScore
    const resolved = await Effect.runPromise(
      resolveComplianceFlag({
        flagId: 'flg_pp_ow',
        decision: 'resolved',
        reviewerName: 'Lauren T. (Principal Broker)',
        note: 'Added OW-01 endorsement and resent Economical bind summary to Priya Patel.',
      }).pipe(Effect.provide(layer)),
    )
    expect(resolved.flag.status).toBe('resolved')
    expect(resolved.dashboard.zeroToleranceOpen).toBe(2)
    expect(resolved.dashboard.avgScore).toBeGreaterThanOrEqual(before.avgScore)
  })
})
