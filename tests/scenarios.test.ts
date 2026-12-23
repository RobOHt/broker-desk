import { expect, test } from 'vitest'
import * as Desk from '../src/domain/desk'
import { SCENARIOS, playStep } from '../src/domain/scenarios'
import { makeDesk } from './helpers'

/* The same examples visitors click, played against a real database. */
test.each(SCENARIOS.map((s) => [s.title, s] as const))('%s', async (_title, scenario) => {
  const desk = makeDesk()
  let view = await desk.run(Desk.startScenario({ scenarioId: scenario.id }))
  for (const step of scenario.steps) {
    const result = await playStep(step, view, desk.driver)
    expect(result.problem, step.caption).toBeNull()
    expect(result.refusal !== null, step.caption).toBe(step.refusedWith !== undefined)
    view = result.view
  }
  for (const check of scenario.checks) expect(check.pass(view), check.label).toBe(true)
  desk.close()
})
