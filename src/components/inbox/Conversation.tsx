import * as stylex from '@stylexjs/stylex'
import { useEffect, useRef, useState } from 'react'
import type { Broker, Draft, Message, ThreadView } from '../../domain/model'
import { colors, media, radii } from '../../styles/tokens.stylex'
import { Card } from '../ui'
import { CHANNELS, whoIsInCharge } from './labels'
import { OwnerButton, type OwnerActions } from './OwnerButton'

const s = stylex.create({
  card: { display: 'flex', flexDirection: 'column', flexGrow: 1 },
  head: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 10 },
  title: { fontSize: 15, fontWeight: 650, margin: 0 },
  // The side panel says this on a wide screen. On a small one it is too far down.
  small: { display: { default: 'none', [media.narrow]: 'block' } },
  action: { flexShrink: 0, whiteSpace: 'nowrap' },
  status: { margin: 0, fontSize: 14, color: colors.muted },
  log: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    minHeight: { default: 260, [media.narrow]: 170 },
    maxHeight: { default: 520, [media.narrow]: 'none' },
    flexGrow: 1,
    flexBasis: { default: 'auto', [media.narrow]: 0 },
    overflowY: 'auto',
    padding: 2,
  },
  row: { display: 'flex', flexDirection: 'column', maxWidth: { default: '80%', [media.phone]: '88%' } },
  left: { alignSelf: 'flex-start', alignItems: 'flex-start' },
  right: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  name: { fontSize: 13, color: colors.muted, marginBottom: 2 },
  bubble: { borderRadius: radii.large, paddingInline: 14, paddingBlock: 10, overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' },
  customer: { backgroundColor: colors.subtle },
  ava: { backgroundColor: colors.accentSoft },
  broker: { backgroundColor: colors.broker, color: colors.onAccent },
  typing: { borderWidth: 2, borderStyle: 'dashed', borderColor: colors.accentBorder, color: colors.muted },
  blocked: { borderWidth: 2, borderStyle: 'solid', borderColor: colors.bad, color: colors.muted, textDecoration: 'line-through' },
  blockedName: { color: colors.bad, fontWeight: 600 },
  system: { alignSelf: 'center', textAlign: 'center', fontSize: 14, color: colors.muted, maxWidth: '90%', marginBlock: 2 },
  note: { fontSize: 13, color: colors.muted, marginTop: 3 },
})

type Item = { readonly at: string; readonly order: number } & (
  | { readonly kind: 'message'; readonly message: Message }
  | { readonly kind: 'draft'; readonly draft: Draft }
)

/** Unsent replies are shown where they stopped. Sent ones are already in the messages. */
function timeline(view: ThreadView): ReadonlyArray<Item> {
  const items: Array<Item> = view.messages.map((message, order) => ({ kind: 'message', message, at: message.createdAt, order }))
  view.drafts.forEach((draft, i) => {
    if (draft.status === 'sent') return
    items.push({ kind: 'draft', draft, at: draft.settledAt ?? '9999', order: view.messages.length + i })
  })
  return items.toSorted((a, b) => a.at.localeCompare(b.at) || a.order - b.order)
}

function Bubble({ message }: { message: Message }) {
  if (message.sender === 'system') return <p {...stylex.props(s.system)}>{message.body}</p>
  return (
    <div {...stylex.props(s.row, message.sender === 'customer' ? s.left : s.right)}>
      <span {...stylex.props(s.name)}>
        {message.senderName}
        {message.sender === 'ava' ? ' (AI)' : ''} · {CHANNELS[message.channel]}
      </span>
      <div {...stylex.props(s.bubble, s[message.sender])}>{message.body}</div>
      {message.note !== null && <span {...stylex.props(s.note)}>{message.note}</span>}
    </div>
  )
}

/** Time since this reply first showed up here. Uses only this device's clock, so a wrong clock can't break it. */
function useElapsed(active: boolean): number {
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    if (!active) return
    const start = performance.now()
    const timer = setInterval(() => setElapsed(performance.now() - start), 60)
    return () => clearInterval(timer)
  }, [active])
  return elapsed
}

/** Scripted replies pretend to think for the first third. With the AI, the thinking is real. The server alone decides if the reply is sent. */
function UnsentReply({ draft, cutOff }: { draft: Draft; cutOff: boolean }) {
  const row = useRef<HTMLDivElement>(null)
  const blocked = draft.status === 'blocked'
  const elapsed = useElapsed(draft.status === 'typing' && !cutOff)
  const fromAi = draft.writingAt !== null
  const total = Date.parse(draft.dueAt) - Date.parse(draft.writingAt ?? draft.createdAt)
  const pause = fromAi ? 0 : 0.33
  const progress = Math.min(1, Math.max(0, (elapsed / total - pause) / (0.93 - pause)))
  const typed = draft.body.slice(0, Math.floor(progress * draft.body.length))
  useEffect(() => {
    const log = row.current?.parentElement
    log?.scrollTo({ top: log.scrollHeight })
  }, [typed.length])

  const label = blocked
    ? 'Ava (AI) · Blocked, never sent'
    : cutOff
      ? 'Ava (AI) · Cut off'
      : draft.status === 'thinking' || (typed === '' && draft.body !== '')
        ? 'Ava (AI) is thinking…'
        : 'Ava (AI) is typing…'
  return (
    <div ref={row} {...stylex.props(s.row, s.right)}>
      <span {...stylex.props(s.name, (blocked || cutOff) && s.blockedName)}>{label}</span>
      <div aria-hidden={!blocked} {...stylex.props(s.bubble, blocked ? s.blocked : s.typing)}>
        {blocked ? draft.body || 'Nothing written yet' : typed === '' ? '• • •' : `${typed}${cutOff ? '' : '▍'}`}
      </div>
      {draft.blockedReason !== null && <span {...stylex.props(s.note)}>{draft.blockedReason}</span>}
    </div>
  )
}

/** Without `owner` it is the customer's own view, so there is nothing to take over. */
export function Conversation({ view, brokers, owner }: { view: ThreadView; brokers: ReadonlyArray<Broker>; owner?: OwnerActions }) {
  const log = useRef<HTMLDivElement>(null)
  const items = timeline(view)
  const { customerName, state, version } = view.thread
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight })
  }, [view])
  return (
    <Card style={s.card}>
      <div {...stylex.props(s.head)}>
        <div>
          <h2 {...stylex.props(s.title)}>{owner === undefined ? 'Your chat' : `Chat with ${customerName}`}</h2>
          {owner === undefined ? (
            <p data-testid="helper" {...stylex.props(s.status)}>
              {state._tag === 'NeedsBroker' ? 'A broker has been asked to join.' : <>Talking to: <strong>{whoIsInCharge(state, brokers).name}</strong></>}
            </p>
          ) : (
            <p {...stylex.props(s.status, s.small)}>
              In charge: <strong>{whoIsInCharge(state, brokers).name}</strong>. Version {version}.
            </p>
          )}
        </div>
        <div {...stylex.props(s.small, s.action)}>
          {owner !== undefined && <OwnerButton state={state} {...owner} />}
        </div>
      </div>
      <div ref={log} role="log" aria-label="Messages" tabIndex={0} {...stylex.props(s.log)}>
        {items.map((item) =>
          item.kind === 'message' ? <Bubble key={item.message.id} message={item.message} /> : <UnsentReply key={item.draft.id} draft={item.draft} cutOff={state._tag !== 'AvaHandling'} />,
        )}
      </div>
    </Card>
  )
}
