import { describe, expect, test } from 'vitest'
import { LAUREN } from '../src/domain/chats'
import { evaluateCall, parseTranscript, scoreFlags } from '../src/domain/peter/engine'
import { ALL_IN_ORDER, SAMPLE_CALLS } from '../src/domain/peter/samples'
import * as Peter from '../src/domain/peter/service'
import { LENSES, type BoundSchedule } from '../src/domain/model'
import { makeDesk } from './helpers'

const rules = (text: string, schedule: BoundSchedule | null = ALL_IN_ORDER) =>
  evaluateCall(parseTranscript(text), 'phone', schedule).map((f) => f.rule.id)

describe('rules', () => {
  test.each([
    ['flood', ['flood_missing', 'late_disclosure']],
    ['sewer', ['sewer_missing']],
    ['exclude', ['excluded_driver_unsigned']],
    ['refuse', ['refused_quote', 'hide_facts', 'no_follow_up']],
    ['jargon', ['jargon', 'no_follow_up']],
    ['clean', []],
  ])('example call "%s"', (id, expected) => {
    const sample = SAMPLE_CALLS.find((s) => s.id === id)
    if (sample === undefined) throw new Error(`No sample ${id}`)
    expect(rules(sample.transcript, sample.schedule).toSorted()).toEqual(expected.toSorted())
  })

  test('"all set" about something else is not a driver exclusion', () => {
    expect(
      rules(`Customer: What is an excluded driver?
Broker: Someone listed on form OPCF 28A. Both of you must sign it.
Customer: OK. Did you get my new email?
Broker: Yes, your email address is all set.`),
    ).toEqual([])
  })

  test('without a policy, promises are not checked and not called fine', async () => {
    const desk = makeDesk()
    const sample = SAMPLE_CALLS[0]
    if (sample === undefined) throw new Error('No samples')
    const call = await desk.run(Peter.scoreCall({ ...sample, schedule: null }))
    expect(call.scheduleProvided).toBe(false)
    expect(call.flags.some((f) => f.ruleId === 'flood_missing')).toBe(false)
  })

  test('a flag with no matching line quotes nothing', () => {
    const [hit] = evaluateCall(parseTranscript('Customer: I drive for Uber.\nBroker: Okay.'), 'phone', ALL_IN_ORDER)
    expect(hit?.hit.turn).toBeNull()
  })
})

describe('scores', () => {
  test('the overall score is always the average of the six lenses, before and after a fix', async () => {
    const desk = makeDesk()
    const { calls } = await desk.run(Peter.listCalls)
    expect(calls.length).toBe(SAMPLE_CALLS.length)
    for (const summary of calls) {
      let call = await desk.run(Peter.getCall({ callId: summary.id }))
      expect(call.score).toEqual(summary.score)
      for (const flag of call.flags) {
        call = await desk.run(Peter.resolveFlag({ flagId: flag.id, brokerId: LAUREN, decision: 'fixed', note: '' }))
        const average = LENSES.reduce((sum, l) => sum + call.score.lenses[l], 0) / 6
        expect(call.score.overall).toBe(Math.round(average))
      }
      expect(call.score).toMatchObject({ overall: 100, status: 'green', open: 0 })
    }
  })

  test('a closed problem cannot be closed again, and an override needs a reason', async () => {
    const desk = makeDesk()
    const { calls } = await desk.run(Peter.listCalls)
    const withFlag = calls.find((c) => c.score.open > 0)
    if (withFlag === undefined) throw new Error('No flagged call')
    const flag = (await desk.run(Peter.getCall({ callId: withFlag.id }))).flags[0]
    if (flag === undefined) throw new Error('No flag')
    const close = (decision: 'fixed' | 'overridden', note: string) => Peter.resolveFlag({ flagId: flag.id, brokerId: LAUREN, decision, note })
    expect((await desk.refused(close('overridden', ' ')))._tag).toBe('ReasonRequired')
    await desk.run(close('fixed', ''))
    expect((await desk.refused(close('overridden', 'Changed my mind')))._tag).toBe('AlreadyResolved')
  })

  test('no flags means 100', () => {
    expect(scoreFlags([]).overall).toBe(100)
  })
})
