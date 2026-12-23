import * as stylex from '@stylexjs/stylex'
import { useEffect, useRef } from 'react'
import type { Draft, Message, ThreadView } from '../../domain/model'
import { colors, radii } from '../../styles/tokens.stylex'
import { Card } from '../ui'
import { CHANNELS } from './labels'

const s = stylex.create({
  log: { display: 'flex', flexDirection: 'column', gap: 10, minHeight: 260, maxHeight: 520, overflowY: 'auto', padding: 2 },
  row: { display: 'flex', flexDirection: 'column', maxWidth: '80%' },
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

function UnsentReply({ draft }: { draft: Draft }) {
  const blocked = draft.status === 'blocked'
  return (
    <div {...stylex.props(s.row, s.right)}>
      <span {...stylex.props(s.name, blocked && s.blockedName)}>{blocked ? 'Ava (AI) · Blocked, never sent' : 'Ava (AI) is typing…'}</span>
      <div {...stylex.props(s.bubble, blocked ? s.blocked : s.typing)}>{draft.body}</div>
      {draft.blockedReason !== null && <span {...stylex.props(s.note)}>{draft.blockedReason}</span>}
    </div>
  )
}

export function Conversation({ view }: { view: ThreadView }) {
  const log = useRef<HTMLDivElement>(null)
  const items = timeline(view)
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight })
  }, [view])
  return (
    <Card title={`Chat with ${view.thread.customerName}`}>
      <div ref={log} role="log" aria-label="Messages" tabIndex={0} {...stylex.props(s.log)}>
        {items.map((item) =>
          item.kind === 'message' ? <Bubble key={item.message.id} message={item.message} /> : <UnsentReply key={item.draft.id} draft={item.draft} />,
        )}
      </div>
    </Card>
  )
}
