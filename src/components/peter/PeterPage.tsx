import * as stylex from '@stylexjs/stylex'
import { useState } from 'react'
import { LAUREN } from '../../domain/chats'
import type { Broker, CallDetail, CallId, CallSummary, Citation, FlagId } from '../../domain/model'
import type { Input } from '../../domain/contract'
import { call, type Reply } from '../../lib/api'
import { colors, radii } from '../../styles/tokens.stylex'
import { Shell } from '../Shell'
import { Badge, Banner, Button, Card } from '../ui'
import { CallView } from './CallView'
import { ScoreForm } from './ScoreForm'

const NARROW = '@media (max-width: 900px)'

const s = stylex.create({
  grid: { display: 'grid', gridTemplateColumns: { default: '320px minmax(0, 1fr)', [NARROW]: 'minmax(0, 1fr)' }, gap: 16, alignItems: 'start' },
  column: { display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 },
  intro: { marginTop: 0, color: colors.muted },
  list: { listStyle: 'none', margin: 0, marginTop: 12, padding: 0, display: 'flex', flexDirection: 'column', gap: 2 },
  item: {
    width: '100%',
    textAlign: 'left',
    borderWidth: 0,
    borderRadius: radii.small,
    padding: 10,
    cursor: 'pointer',
    backgroundColor: { default: 'transparent', ':hover': colors.subtle },
  },
  active: { backgroundColor: colors.subtle },
  top: { display: 'flex', justifyContent: 'space-between', gap: 8, fontWeight: 600 },
  sub: { fontSize: 14, color: colors.muted, overflowWrap: 'anywhere' },
})

const TONE = { green: 'good', amber: 'warn', red: 'bad' } as const
export const problems = (n: number) => (n === 0 ? 'All good' : n === 1 ? '1 problem' : `${n} problems`)

export function PeterPage(props: {
  calls: ReadonlyArray<CallSummary>
  first: CallDetail | null
  brokers: ReadonlyArray<Broker>
  citations: ReadonlyArray<Citation>
}) {
  const [calls, setCalls] = useState(props.calls)
  const [selected, setSelected] = useState(props.first)
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const finish = (reply: Reply<'getCall' | 'scoreCall' | 'resolveFlag'>): boolean => {
    setError(reply.ok ? null : reply.message)
    if (!reply.ok) return false
    const detail = reply.data
    setSelected(detail)
    setCalls((list) => (list.some((c) => c.id === detail.id) ? list.map((c) => (c.id === detail.id ? detail : c)) : [detail, ...list]))
    return true
  }
  const open = async (callId: CallId) => {
    if (finish(await call('getCall', { callId }))) setAdding(false)
  }
  const score = async (input: Input<'scoreCall'>) => {
    if (finish(await call('scoreCall', input))) setAdding(false)
  }
  const resolve = async (flagId: FlagId, decision: 'fixed' | 'overridden', note: string) =>
    void finish(await call('resolveFlag', { flagId, brokerId: LAUREN, decision, note }))

  return (
    <Shell>
      <div {...stylex.props(s.grid)}>
        <Card title="Peter checks broker calls">
          <p {...stylex.props(s.intro)}>He uses 13 fixed rules. There is no AI model in this demo.</p>
          <Button kind="primary" onClick={() => setAdding(true)}>Check a new call</Button>
          <ul {...stylex.props(s.list)}>
            {calls.map((c) => {
              const active = !adding && c.id === selected?.id
              return (
                <li key={c.id}>
                  <button type="button" aria-current={active} onClick={() => void open(c.id)} {...stylex.props(s.item, active && s.active)}>
                    <span {...stylex.props(s.top)}>
                      {c.customerName}
                      <Badge tone={TONE[c.score.status]}>{problems(c.score.open)}</Badge>
                    </span>
                    <span {...stylex.props(s.sub)}>{c.filename}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </Card>
        <div {...stylex.props(s.column)}>
          {error !== null && <Banner tone="bad">{error}</Banner>}
          {adding ? (
            <ScoreForm onScore={score} onCancel={() => setAdding(false)} />
          ) : (
            selected !== null && <CallView key={selected.id} call={selected} citations={props.citations} onResolve={resolve} />
          )}
        </div>
      </div>
    </Shell>
  )
}
