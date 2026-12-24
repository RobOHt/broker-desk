import * as stylex from '@stylexjs/stylex'
import type { ThreadView } from '../../domain/model'
import { colors } from '../../styles/tokens.stylex'
import { RecordCards } from './RecordCards'
import { Card } from '../ui'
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
  list: { listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 },
})

/** Steps that say nothing a broker needs. The full log keeps them. */
const ROUTINE = new Set(['AVA_ASKED_AI', 'AVA_REPLY_SENT', 'AI_ANSWERED', 'CHAT_OPENED'])

export function SidePanel({ view, onRequest, onEdit, ...owner }: OwnerActions & { view: ThreadView; onRequest: (id: string, decision: 'approve' | 'decline', detail: string) => void; onEdit: (field: string, value: string) => Promise<boolean> }) {
  const { thread, events } = view
  const who = whoIsInCharge(thread.state, owner.brokers)
  const activity = events.filter((e) => !ROUTINE.has(e.event)).slice(-5).toReversed()

  return (
    <div {...stylex.props(s.column)}>
      <Card title="Who is in charge?">
        <p data-testid="owner" {...stylex.props(s.owner, s[who.tone])}>{who.name}</p>
        <p {...stylex.props(s.text)}>{who.detail}</p>
        {thread.state._tag !== 'OptedOut' && (
          <div {...stylex.props(s.actions)}>
            <OwnerButton state={thread.state} {...owner} />
          </div>
        )}
      </Card>



      <RecordCards record={view.record} onRequest={onRequest} onEdit={onEdit} />

      {activity.length > 0 && (
      <Card title="Activity">
        <ul {...stylex.props(s.list)}>
          {activity.map((e) => (
            <li key={e.seq} {...stylex.props(s.text)}>
              <strong>{e.actor}</strong>: {e.detail}
            </li>
          ))}
        </ul>
      </Card>
      )}
    </div>
  )
}
