import fs from 'node:fs'
import path from 'node:path'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'
import { evaluateTranscriptEffect, type BoundScheduleCheck } from '../src/domain/peter-engine'
import type { Channel } from '../src/domain/schemas'

interface BlindCase {
  id: string
  filename: string
  province: string
  brokerName: string
  customerName: string
  channel: Channel
  transcriptText: string
  boundSchedule: BoundScheduleCheck
  expectAnyFlag: boolean
  expectZeroTolerance: boolean
  expectedLenses: string[]
  rationale: string
}

describe('Blind Holdout Canadian Compliance Benchmark (14 unseen cases)', () => {
  const cases = JSON.parse(
    fs.readFileSync(path.resolve(__dirname, 'blind-holdout-cases.json'), 'utf8'),
  ) as BlindCase[]

  it('detects all 11 violating blind transcripts and passes all 3 clean transcripts with 0 false positives', () => {
    let flagDetectPass = 0
    let cleanPass = 0

    for (const c of cases) {
      const out = Effect.runSync(
        evaluateTranscriptEffect(
          c.id,
          {
            filename: c.filename,
            province: c.province,
            brokerName: c.brokerName,
            customerName: c.customerName,
            channel: c.channel,
            transcriptText: c.transcriptText,
            boundSchedule: c.boundSchedule,
          },
          '2026-12-22T00:00:00Z',
        ),
      )

      const hasAny = out.flags.length > 0
      expect(hasAny, `${c.id} (${c.filename}) flag detection mismatch`).toBe(c.expectAnyFlag)
      flagDetectPass++
      if (!c.expectAnyFlag) cleanPass++
    }

    expect(flagDetectPass).toBe(14)
    expect(cleanPass).toBe(3)
  })
})
