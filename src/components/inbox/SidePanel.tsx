import * as stylex from '@stylexjs/stylex'
import type { BrokerId, RequestState, ThreadView } from '../../domain/model'
import { colors } from '../../styles/tokens.stylex'
import { RecordCards } from './RecordCards'
import { Badge, Card, Select, type Tone } from '../ui'
import { whoIsInCharge } from './labels'
import { OwnerButton, type OwnerActions } from './OwnerButton'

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
    case 'NeedsDetail':
      return `${request.summary}: waiting for the details.`
    case 'NeedsLicence':
      return `${request.summary}: waiting for the licence number.`
    case 'AwaitingCode':
      return `${request.summary}: waiting for YES ${request.code}.`
    case 'Filed':
      return `${request.summary}: ${request.status === 'approved' ? 'approved' : request.status === 'declined' ? 'declined' : 'waiting for a broker'}, number ${request.ticketId}.`
  }
}

export function SidePanel({ view, onActing, onRequest, ...owner }: OwnerActions & { view: ThreadView; onActing?: (id: BrokerId) => void; onRequest: (id: string, decision: 'approve' | 'decline', detail: string) => void }) {
  const { thread, events } = view
  const who = whoIsInCharge(thread.state, owner.brokers)
  const request = requestText(thread.request)

  return (
    <div {...stylex.props(s.column)}>
      <Card title="Who is in charge?">
        <p data-testid="owner" {...stylex.props(s.owner, s[who.tone])}>{who.name}</p>
        <p {...stylex.props(s.text)}>{who.detail}</p>
        {thread.state._tag !== 'OptedOut' && (
          <div {...stylex.props(s.actions)}>
            {onActing !== undefined && <Select
              label="You are"
              value={owner.acting}
              onChange={(e) => {
                const next = owner.brokers.find((b) => b.id === e.target.value)
                if (next !== undefined) onActing(next.id)
              }}
            >
              {owner.brokers.map((b) => (
                <option key={b.id} value={b.id}>{b.name}, {b.role}</option>
              ))}
            </Select>}
            <OwnerButton state={thread.state} {...owner} />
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

      <RecordCards record={view.record} onRequest={onRequest} />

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
