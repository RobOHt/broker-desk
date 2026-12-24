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
  oneLine: { display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  empty: { margin: 0, color: colors.muted },
})

const PRIORITY = { NeedsBroker: 0, AvaHandling: 1, BrokerHandling: 1, OptedOut: 2 } as const

const rank = (t: ThreadSummary) => (t.ping !== null || t.pendingRequest !== null ? 0 : PRIORITY[t.state._tag])

export function ChatList(props: {
  title?: string
  /** Shows what was said last, with chats that wait for a broker on top. */
  live?: boolean
  /** The customer's own list: named after what they asked. */
  own?: boolean
  empty?: string
  threads: ReadonlyArray<ThreadSummary>
  brokers: ReadonlyArray<Broker>
  activeId: ThreadId | null
  onOpen: (id: ThreadId) => void
}) {
  const threads = props.live
    ? props.threads.toSorted((a, b) => (props.own ? 0 : rank(a) - rank(b)) || b.updatedAt.localeCompare(a.updatedAt))
    : props.threads
  return (
    <Card title={props.title ?? 'Open chats'}>
      {threads.length === 0 && props.empty !== undefined && <p {...stylex.props(s.empty)}>{props.empty}</p>}
      <ul {...stylex.props(s.list)}>
        {threads.map((t) => {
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
                  <span {...stylex.props(s.oneLine)}>{props.own ? (t.title ?? 'New chat') : t.customerName}</span>
                  {props.live && !props.own && t.ping !== null ? (
                    <Badge tone="bad">Ping</Badge>
                  ) : props.live && !props.own && t.pendingRequest !== null ? (
                    <Badge tone="warn">Request</Badge>
                  ) : (
                    <Badge tone={who.tone}>{t.state._tag === 'NeedsBroker' ? 'Waiting' : who.name.split(' ')[0]}</Badge>
                  )}
                </span>
                <span {...stylex.props(s.sub, props.live && s.oneLine)}>{props.live ? (t.lastMessage ?? '') : (SCENARIOS.find((x) => x.id === t.scenarioId)?.title ?? t.covers)}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
