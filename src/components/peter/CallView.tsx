import * as stylex from '@stylexjs/stylex'
import { useState } from 'react'
import { LENSES, LENS_NAMES, type CallDetail, type Citation, type Flag, type FlagId, type Severity } from '../../domain/model'
import { colors, media, radii } from '../../styles/tokens.stylex'
import { Badge, Banner, Button, Card, TextField, type Tone } from '../ui'

const s = stylex.create({
  score: { fontSize: 40, fontWeight: 700, lineHeight: 1.1, margin: 0 },
  muted: { color: colors.muted, margin: 0, fontSize: 15 },
  lenses: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: { default: 12, [media.phone]: 6 }, margin: 0, marginTop: 14 },
  lens: { display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 14 },
  meter: { width: '100%', height: 12 },
  value: { margin: 0 },
  turns: { listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 },
  turn: { borderRadius: radii.small, paddingInline: 12, paddingBlock: 8 },
  customer: { backgroundColor: colors.subtle },
  broker: { backgroundColor: colors.brokerSoft },
  unknown: { backgroundColor: colors.warnSoft },
  hit: { outlineWidth: 2, outlineStyle: 'solid', outlineColor: colors.bad },
  who: { fontSize: 13, color: colors.muted, display: 'block' },
  head: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  title: { fontSize: 17, fontWeight: 650, margin: 0 },
  detail: { marginBlock: 8 },
  better: { marginBlock: 8, padding: 12, borderRadius: radii.small, backgroundColor: colors.goodSoft },
  table: { display: 'grid', gridTemplateColumns: 'auto 1fr', columnGap: 12, rowGap: 4, margin: 0, marginBlock: 8, fontSize: 15 },
  term: { color: colors.muted },
  actions: { display: 'flex', flexWrap: 'wrap', alignItems: 'end', gap: 8, marginTop: 12 },
  source: { display: 'inline-block', paddingBlock: { default: 2, [media.narrow]: 10 }, fontSize: 14, color: colors.broker },
  note: { flexGrow: { default: 0, [media.phone]: 1 }, flexBasis: { default: 'auto', [media.phone]: '100%' } },
})

const SEVERITY: Record<Severity, { label: string; tone: Tone }> = {
  must_fix: { label: 'Must fix', tone: 'bad' },
  high: { label: 'Serious', tone: 'warn' },
  medium: { label: 'Improve', tone: 'neutral' },
}
const SPEAKER = { customer: 'Customer', broker: 'Broker', unknown: 'Unknown speaker' } as const

function FlagCard(props: {
  flag: Flag
  quote: string | null
  citation: Citation | undefined
  onResolve: (id: FlagId, decision: 'fixed' | 'overridden', note: string) => void
}) {
  const { flag } = props
  const [note, setNote] = useState('')
  const severity = SEVERITY[flag.severity]
  return (
    <Card>
      <div {...stylex.props(s.head)}>
        <Badge tone={flag.status === 'open' ? severity.tone : 'good'}>
          {flag.status === 'open' ? severity.label : flag.status === 'fixed' ? 'Fixed' : 'Not a problem'}
        </Badge>
        <h3 {...stylex.props(s.title)}>{flag.title}</h3>
      </div>
      <p {...stylex.props(s.detail)}>{flag.detail}</p>
      {props.quote !== null && <p {...stylex.props(s.detail)}>The broker said: “{props.quote}”</p>}
      <p {...stylex.props(s.better)}>Better: “{flag.better}”</p>
      {flag.gap !== null && (
        <dl {...stylex.props(s.table)}>
          <dt {...stylex.props(s.term)}>Item</dt>
          <dd {...stylex.props(s.value)}>{flag.gap.item}</dd>
          <dt {...stylex.props(s.term)}>On the call</dt>
          <dd {...stylex.props(s.value)}>{flag.gap.promised}</dd>
          <dt {...stylex.props(s.term)}>On file</dt>
          <dd {...stylex.props(s.value)}>{flag.gap.onPolicy}</dd>
        </dl>
      )}
      {props.citation !== undefined && (
        <a href={props.citation.officialUrl} target="_blank" rel="noreferrer" {...stylex.props(s.source)}>Rule: {props.citation.code}</a>
      )}
      {flag.status === 'open' ? (
        <div {...stylex.props(s.actions)}>
          <div {...stylex.props(s.note)}>
            <TextField label="Note" maxLength={400} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <Button kind="primary" onClick={() => props.onResolve(flag.id, 'fixed', note)}>Mark as fixed</Button>
          <Button onClick={() => props.onResolve(flag.id, 'overridden', note)}>Not a problem</Button>
        </div>
      ) : (
        <p {...stylex.props(s.muted)}>
          Closed by {flag.resolvedBy}
          {flag.note === null ? '' : `: ${flag.note}`}
        </p>
      )}
    </Card>
  )
}

export function CallView(props: {
  call: CallDetail
  citations: ReadonlyArray<Citation>
  onResolve: (id: FlagId, decision: 'fixed' | 'overridden', note: string) => void
}) {
  const { call } = props
  const openLines = new Set(call.flags.filter((f) => f.status === 'open').map((f) => f.turnIndex))
  return (
    <>
      <Card title={`${call.customerName}, handled by ${call.brokerName}`}>
        <p data-testid="score" {...stylex.props(s.score)}>{call.score.overall}/100</p>
        <p {...stylex.props(s.muted)}>
          {call.score.open === 0 ? 'Nothing left to fix.' : `${call.score.open} open, ${call.score.openMustFix} must be fixed.`} The score is the average of these six.
        </p>
        <dl {...stylex.props(s.lenses)}>
          {LENSES.map((lens) => (
            <div key={lens}>
              <dt {...stylex.props(s.lens)}>
                <span>{LENS_NAMES[lens]}</span>
                <strong>{call.score.lenses[lens]}</strong>
              </dt>
              <dd {...stylex.props(s.value)}>
                <meter min={0} max={100} low={70} high={90} optimum={100} value={call.score.lenses[lens]} aria-label={LENS_NAMES[lens]} {...stylex.props(s.meter)} />
              </dd>
            </div>
          ))}
        </dl>
      </Card>
      {!call.scheduleProvided && (
        <Banner tone="warn">No policy details were given, so Peter could not check promises against the policy.</Banner>
      )}
      {call.flags.map((flag) => (
        <FlagCard
          key={flag.id}
          flag={flag}
          quote={flag.turnIndex === null ? null : (call.turns[flag.turnIndex]?.text ?? null)}
          citation={props.citations.find((c) => c.id === flag.citationId)}
          onResolve={props.onResolve}
        />
      ))}
      <Card title="The call">
        <ol {...stylex.props(s.turns)}>
          {call.turns.map((t) => (
            <li key={t.index} {...stylex.props(s.turn, s[t.speaker], openLines.has(t.index) && s.hit)}>
              <span {...stylex.props(s.who)}>{SPEAKER[t.speaker]}</span>
              {t.text}
            </li>
          ))}
        </ol>
      </Card>
    </>
  )
}
