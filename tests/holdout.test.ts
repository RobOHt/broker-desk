import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import type { BoundSchedule, Channel } from '../src/domain/model'
import { evaluateCall, parseTranscript } from '../src/domain/peter/engine'
import { maskPii } from '../src/domain/privacy'

interface Case {
  readonly id: string
  readonly channel: Channel | 'voice'
  readonly transcriptText: string
  readonly boundSchedule: BoundSchedule
  readonly expectAnyFlag: boolean
  readonly expectZeroTolerance: boolean
  readonly expectedLenses: ReadonlyArray<string>
}

const cases = JSON.parse(readFileSync(new URL('./blind-holdout-cases.json', import.meta.url), 'utf8')) as ReadonlyArray<Case>

/*
 * The labels in the fixture are untouched. Two of these numbers are bad, and the
 * test pins them on purpose, so the README can't claim more than this.
 */
test('Peter against all three labels of the 14 calls', () => {
  const results = cases.map((c) => {
    const found = evaluateCall(
      parseTranscript(maskPii(c.transcriptText).text),
      c.channel === 'voice' ? 'phone' : c.channel,
      c.boundSchedule,
    )
    const lenses = [...new Set(found.map((f) => f.rule.lens))].toSorted()
    return {
      id: c.id,
      anyFlag: found.length > 0 === c.expectAnyFlag,
      mustFix: found.some((f) => f.rule.severity === 'must_fix') === c.expectZeroTolerance,
      lenses: JSON.stringify(lenses) === JSON.stringify([...c.expectedLenses].toSorted()),
    }
  })
  const wrong = (key: 'anyFlag' | 'mustFix' | 'lenses') => results.filter((r) => !r[key]).map((r) => r.id)
  expect({ anyFlag: wrong('anyFlag'), mustFix: wrong('mustFix'), lenses: wrong('lenses').length }).toEqual({
    anyFlag: [],
    mustFix: ['blind_02', 'blind_05', 'blind_07', 'blind_11'],
    lenses: 11,
  })
})
