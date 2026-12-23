import * as stylex from '@stylexjs/stylex'
import { useEffect, useRef, useState } from 'react'
import type { ThreadView } from '../../domain/model'
import { playStep, type Driver, type Scenario } from '../../domain/scenarios'
import { colors, media } from '../../styles/tokens.stylex'
import { Badge, Banner, Button, Card } from '../ui'

const s = stylex.create({
  story: { marginTop: 0, marginBottom: 12, color: colors.muted },
  steps: { margin: 0, paddingLeft: 22, display: 'flex', flexDirection: 'column', gap: 4 },
  // On a small screen only the current step shows, so the chat stays in view.
  wideOnly: { display: { default: 'list-item', [media.narrow]: 'none' } },
  wideOnlyFlex: { display: { default: 'flex', [media.narrow]: 'none' } },
  wideOnlyBlock: { display: { default: 'block', [media.narrow]: 'none' } },
  todo: { color: colors.muted },
  now: { fontWeight: 650 },
  hidden: { display: 'none' },
  refusal: { display: 'block', fontSize: 14, color: colors.bad, fontWeight: 400 },
  buttons: { display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  checks: { listStyle: 'none', margin: 0, marginTop: 12, padding: 0, display: 'flex', flexDirection: 'column', gap: 6 },
  problem: { marginTop: 12 },
})

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const BETWEEN_STEPS_MS = 1300

export function ExamplePlayer(props: { scenario: Scenario; view: ThreadView; driver: Driver; onRestart: () => void }) {
  const { scenario, driver } = props
  const [done, setDone] = useState(0)
  const [running, setRunning] = useState(false)
  const [auto, setAuto] = useState(false)
  const [refusals, setRefusals] = useState<Readonly<Record<number, string>>>({})
  const [problem, setProblem] = useState<string | null>(null)
  // Opened again later, from the list or by a reload. Its first step can't be played twice.
  const [reopened] = useState(props.view.thread.version > 1)
  const mounted = useRef(true)
  const latest = useRef(props.view)
  useEffect(() => {
    latest.current = props.view
  }, [props.view])
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const finished = done === scenario.steps.length
  const fresh = done === 0 && !running

  const play = async (all: boolean) => {
    setRunning(true)
    setAuto(all)
    let index = done
    let more = true
    while (more && mounted.current) {
      const step = scenario.steps[index]
      if (step === undefined) break
      const result = await playStep(step, latest.current, driver)
      if (!mounted.current) return
      latest.current = result.view
      if (result.problem !== null) {
        setProblem(result.problem)
        break
      }
      const refusal = result.refusal
      const at = index
      if (refusal !== null) setRefusals((r) => ({ ...r, [at]: refusal }))
      index += 1
      setDone(index)
      more = (all || step.quick === true) && index < scenario.steps.length
      if (more) await pause(BETWEEN_STEPS_MS)
    }
    if (mounted.current) setRunning(false)
  }

  return (
    <Card title={scenario.title}>
      <p {...stylex.props(s.story, !fresh && s.wideOnlyBlock)}>{scenario.story}</p>
      <ol {...stylex.props(s.steps, reopened && s.hidden)}>
        {scenario.steps.map((step, i) => (
          <li
            key={step.caption}
            value={i + 1}
            aria-current={i === done ? 'step' : undefined}
            {...stylex.props(i === done ? s.now : i > done && s.todo, (fresh || i !== done) && refusals[i] === undefined && s.wideOnly)}
          >
            {step.caption}
            {refusals[i] !== undefined && <span {...stylex.props(s.refusal)}>Refused: {refusals[i]}</span>}
          </li>
        ))}
      </ol>
      {finished && (
        <ul aria-label="Results" {...stylex.props(s.checks)}>
          {scenario.checks.map((check) => {
            const pass = check.pass(props.view)
            return (
              <li key={check.label}>
                <Badge tone={pass ? 'good' : 'bad'}>{pass ? 'Yes' : 'No'}</Badge> {check.label}
              </li>
            )
          })}
        </ul>
      )}
      {problem !== null && (
        <div {...stylex.props(s.problem)}>
          <Banner tone="bad">This example went off track: {problem}</Banner>
        </div>
      )}
      <div {...stylex.props(s.buttons, running && auto && s.wideOnlyFlex)}>
        {!reopened && !finished && problem === null && (
          <>
            <Button kind="primary" disabled={running} onClick={() => void play(false)}>
              {running ? 'Playing…' : done === 0 ? 'Start' : 'Next step'}
            </Button>
            <Button disabled={running} onClick={() => void play(true)}>Play all</Button>
          </>
        )}
        {(reopened || finished || problem !== null) && <Button kind="primary" onClick={props.onRestart}>Play it again in a new chat</Button>}
      </div>
    </Card>
  )
}
