import * as stylex from '@stylexjs/stylex'
import { useCallback, useEffect, useState } from 'react'
import { LAUREN } from '../../domain/chats'
import type { Broker, CallDetail, CallId, CallSummary, Citation, FlagId } from '../../domain/model'
import type { Input } from '../../domain/contract'
import { call, type Reply } from '../../lib/api'
import { colors, media, radii } from '../../styles/tokens.stylex'
import { Shell } from '../Shell'
import { BackLink, Badge, Button, Card, ErrorBar, type PageError } from '../ui'
import { CallView } from './CallView'
import { ScoreForm } from './ScoreForm'

const s = stylex.create({
  grid: { display: 'grid', gridTemplateColumns: { default: '320px minmax(0, 1fr)', [media.narrow]: 'minmax(0, 1fr)' }, gap: 16, alignItems: 'start' },
  column: { display: 'flex', flexDirection: 'column', gap: { default: 16, [media.phone]: 12 }, minWidth: 0 },
  // One column shows the list or the call, never both.
  wideOnly: { display: { default: 'block', [media.narrow]: 'none' } },
  wideOnlyColumn: { display: { default: 'flex', [media.narrow]: 'none' } },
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
/** `?call=new` is the form. Anything else is a call id. */
const NEW = 'new'
export const problems = (n: number) => (n === 0 ? 'All good' : n === 1 ? '1 problem' : `${n} problems`)

export function PeterPage(props: {
  calls: ReadonlyArray<CallSummary>
  first: CallDetail | null
  brokers: ReadonlyArray<Broker>
  citations: ReadonlyArray<Citation>
  openId: string | undefined
  onOpen: (id: string | undefined, options?: { replace: boolean }) => void
}) {
  const { openId, onOpen } = props
  const adding = openId === NEW
  const [calls, setCalls] = useState(props.calls)
  const [selected, setSelected] = useState(props.first)
  const [error, setError] = useState<PageError | null>(null)

  const finish = useCallback((reply: Reply<'getCall' | 'scoreCall' | 'resolveFlag'>, at: string | undefined): CallDetail | null => {
    setError(reply.ok ? null : { message: reply.message, at })
    if (!reply.ok) return null
    const detail = reply.data
    setSelected(detail)
    setCalls((list) => (list.some((c) => c.id === detail.id) ? list.map((c) => (c.id === detail.id ? detail : c)) : [detail, ...list]))
    return detail
  }, [])
  const waiting = openId !== undefined && !adding && selected?.id !== openId
  useEffect(() => {
    if (!waiting) return
    let stale = false
    void call('getCall', { callId: openId as CallId }).then((reply) => {
      if (!stale && finish(reply, undefined) === null) onOpen(undefined, { replace: true })
    })
    return () => {
      stale = true
    }
  }, [waiting, openId, onOpen, finish])

  const score = async (input: Input<'scoreCall'>) => {
    const scored = finish(await call('scoreCall', input), openId)
    if (scored !== null) onOpen(scored.id, { replace: true })
  }
  const resolve = async (flagId: FlagId, decision: 'fixed' | 'overridden', note: string) =>
    void finish(await call('resolveFlag', { flagId, brokerId: LAUREN, decision, note }), openId)

  return (
    <Shell>
      <div {...stylex.props(s.grid)}>
        <Card title="Peter checks broker calls" style={openId !== undefined && s.wideOnly}>
          <p {...stylex.props(s.intro)}>He uses 13 fixed rules. There is no AI model in this demo.</p>
          <Button kind="primary" onClick={() => onOpen(NEW)}>Check a new call</Button>
          <ul {...stylex.props(s.list)}>
            {calls.map((c) => {
              const active = !adding && c.id === selected?.id
              return (
                <li key={c.id}>
                  <button type="button" aria-current={active} onClick={() => onOpen(c.id)} {...stylex.props(s.item, active && s.active)}>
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
        <div {...stylex.props(s.column, openId === undefined && s.wideOnlyColumn)}>
          <BackLink to="/peter">All calls</BackLink>
          {waiting && <p role="status">Loading…</p>}
          {adding ? (
            <ScoreForm onScore={score} onCancel={() => onOpen(undefined)} />
          ) : (
            !waiting && selected !== null && <CallView key={selected.id} call={selected} citations={props.citations} onResolve={resolve} />
          )}
        </div>
      </div>
      <ErrorBar error={error} at={openId} onClose={() => setError(null)} />
    </Shell>
  )
}
