import * as stylex from '@stylexjs/stylex'
import type { Broker, ThreadId, ThreadSummary } from '../../domain/model'
import { SCENARIOS } from '../../domain/scenarios'
import { colors, media, radii } from '../../styles/tokens.stylex'
import { Badge, Card } from '../ui'
import { whoIsInCharge } from './labels'

const s = stylex.create({
  list: { listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 2, maxHeight: { default: 360, [media.narrow]: 'none' }, overflowY: 'auto' },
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
  sub: { fontSize: 14, color: colors.muted },
})

export function ChatList(props: {
  threads: ReadonlyArray<ThreadSummary>
  brokers: ReadonlyArray<Broker>
  activeId: ThreadId | null
  onOpen: (id: ThreadId) => void
}) {
  return (
    <Card title="Open chats">
      <ul {...stylex.props(s.list)}>
        {props.threads.map((t) => {
          const who = whoIsInCharge(t.state, props.brokers)
          return (
            <li key={t.id}>
              <button
                type="button"
                aria-current={t.id === props.activeId}
                onClick={() => props.onOpen(t.id)}
                {...stylex.props(s.item, t.id === props.activeId && s.active)}
              >
                <span {...stylex.props(s.top)}>
                  {t.customerName}
                  <Badge tone={who.tone}>{t.state._tag === 'NeedsBroker' ? 'Waiting' : who.name.split(' ')[0]}</Badge>
                </span>
                <span {...stylex.props(s.sub)}>{SCENARIOS.find((x) => x.id === t.scenarioId)?.title ?? t.covers}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
