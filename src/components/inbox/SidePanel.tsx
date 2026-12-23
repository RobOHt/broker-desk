import * as stylex from '@stylexjs/stylex'
import type { Broker, BrokerId, RequestState, ThreadView } from '../../domain/model'
import { colors } from '../../styles/tokens.stylex'
import { Badge, Button, Card, Select, type Tone } from '../ui'
import { whoIsInCharge } from './labels'

const s = stylex.create({
  column: { display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 },
  owner: { fontSize: 24, fontWeight: 700, lineHeight: 1.2, margin: 0, marginBottom: 4 },
  accent: { color: colors.accent },
  broker: { color: colors.broker },
  warn: { color: colors.warn },
  bad: { color: colors.bad },
  good: { color: colors.good },
  neutral: { color: colors.text },
  text: { margin: 0, color: colors.muted, fontSize: 15 },
  actions: { display: 'flex', flexDirection: 'column', gap: 10, marginTop: 14 },
  version: { fontSize: 40, fontWeight: 700, lineHeight: 1.1, margin: 0 },
  list: { listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 },
  line: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, fontWeight: 600, fontSize: 15 },
})

const COVERAGE: Record<string, { label: string; tone: Tone }> = {
  on_policy: { label: 'Yes', tone: 'good' },
  not_on_policy: { label: 'No', tone: 'bad' },
  waiting: { label: 'Waiting', tone: 'warn' },
}

function requestText(request: RequestState): string | null {
  switch (request._tag) {
    case 'NoRequest':
      return null
    case 'NeedsLicence':
      return `${request.summary}: waiting for the licence number.`
    case 'AwaitingCode':
      return `${request.summary}: waiting for YES ${request.code}.`
    case 'Filed':
      return `${request.summary}: filed as ${request.ticketId}.`
  }
}

export function SidePanel(props: {
  view: ThreadView
  brokers: ReadonlyArray<Broker>
  acting: BrokerId
  onActing: (id: BrokerId) => void
  onTakeOver: () => void
  onHandBack: () => void
}) {
  const { thread, events } = props.view
  const who = whoIsInCharge(thread.state, props.brokers)
  const me = props.brokers.find((b) => b.id === props.acting)
  const mine = thread.state._tag === 'BrokerHandling' && thread.state.brokerId === props.acting
  const request = requestText(thread.request)

  return (
    <div {...stylex.props(s.column)}>
      <Card title="Who is in charge?">
        <p data-testid="owner" {...stylex.props(s.owner, s[who.tone])}>{who.name}</p>
        <p {...stylex.props(s.text)}>{who.detail}</p>
        {thread.state._tag !== 'OptedOut' && (
          <div {...stylex.props(s.actions)}>
            <Select
              label="You are"
              value={props.acting}
              onChange={(e) => {
                const next = props.brokers.find((b) => b.id === e.target.value)
                if (next !== undefined) props.onActing(next.id)
              }}
            >
              {props.brokers.map((b) => (
                <option key={b.id} value={b.id}>{b.name}, {b.role}</option>
              ))}
            </Select>
            {mine ? (
              <Button onClick={props.onHandBack}>Give back to Ava</Button>
            ) : (
              <Button kind="primary" onClick={props.onTakeOver}>Take over as {me?.name.split(' ')[0]}</Button>
            )}
          </div>
        )}
      </Card>

      <Card title="Chat version">
        <p data-testid="version" {...stylex.props(s.version)}>{thread.version}</p>
        <p {...stylex.props(s.text)}>Goes up by 1 each time the chat changes. An old number can’t send.</p>
      </Card>

      {request !== null && (
        <Card title="Request">
          <p {...stylex.props(s.text)}>{request}</p>
        </Card>
      )}

      <Card title={`Policy: ${thread.policy.covers}`}>
        <ul {...stylex.props(s.list)}>
          {thread.policy.coverages.map((c) => {
            const state = COVERAGE[c.state]
            return (
              <li key={c.name}>
                <span {...stylex.props(s.line)}>
                  {c.name}
                  <Badge tone={state?.tone ?? 'neutral'}>{state?.label}</Badge>
                </span>
                <p {...stylex.props(s.text)}>{c.note}</p>
              </li>
            )
          })}
        </ul>
      </Card>

      <Card title="What just happened">
        <ul {...stylex.props(s.list)}>
          {events.slice(-4).toReversed().map((e) => (
            <li key={e.seq} {...stylex.props(s.text)}>
              <strong>{e.actor}</strong>: {e.detail}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  )
}
