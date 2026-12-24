import * as stylex from '@stylexjs/stylex'
import { useEffect, useRef, useState } from 'react'
import type { BrokerId, DeskView, ThreadId, ThreadView } from '../../domain/model'
import { callOffice } from '../../lib/api'
import { colors, media } from '../../styles/tokens.stylex'
import { ApprovalCard } from '../inbox/ApprovalCard'
import { ChatList } from '../inbox/ChatList'
import { Composer } from '../inbox/Composer'
import { Conversation } from '../inbox/Conversation'
import { RecordCards } from '../inbox/RecordCards'
import { SidePanel } from '../inbox/SidePanel'
import { useChats } from '../inbox/useChats'
import { Shell } from '../Shell'
import { BackLink, Banner, Button, Card, ErrorBar } from '../ui'

const s = stylex.create({
  bar: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12 },
  who: { margin: 0 },
  grid: {
    display: 'grid',
    gridTemplateColumns: { default: '290px minmax(0, 1fr) 300px', [media.narrow]: 'minmax(0, 1fr)' },
    gap: { default: 16, [media.phone]: 12 },
    alignItems: 'start',
  },
  column: { display: 'flex', flexDirection: 'column', gap: { default: 16, [media.phone]: 12 }, minWidth: 0 },
  wideOnly: { display: { default: 'flex', [media.narrow]: 'none' } },
  middle: { order: { default: 0, [media.narrow]: -1 } },
  text: { margin: 0, color: colors.muted },
})

interface Props {
  readonly desk: DeskView
  readonly chatId: string | undefined
  readonly onChat: (id: string | undefined, options?: { replace: boolean }) => void
  /** Loads the desk again, for example when a new broker joined. */
  readonly onStale: () => void
}

const getThread = (threadId: ThreadId) => callOffice('getThread', { threadId })
const LIVE = '/api/office/events'

function SignedInBar({ desk }: { desk: DeskView }) {
  return (
    <div {...stylex.props(s.bar)}>
      <p {...stylex.props(s.who)}>
        Signed in as <strong>{desk.me.name}</strong>, {desk.me.role}
      </p>
      <form method="post" action="/auth/sign-out">
        <Button type="submit">Sign out</Button>
      </form>
    </div>
  )
}

export const DeskPage = (props: Props) => (props.desk.me.role === 'broker' ? <BrokerDesk {...props} /> : <CustomerDesk {...props} />)

function CustomerDesk({ desk, chatId, onChat, onStale }: Props) {
  const { threads, view, error, clearError, connection, finish, forget } = useChats({ threads: desk.threads, chatId, onChat, getThread, live: LIVE, reload: onStale })
  const [isDeleting, setDeleting] = useState(false)
  const start = () => void finish(callOffice('startChat', {}), true)

  // Someone with one chat goes straight into it.
  const only = desk.threads.length === 1 ? desk.threads[0]?.id : undefined
  const landed = useRef(false)
  useEffect(() => {
    if (landed.current) return
    landed.current = true
    if (chatId === undefined && only !== undefined) onChat(only, { replace: true })
  }, [chatId, only, onChat])

  const remove = async (id: ThreadId) => {
    if (!window.confirm('Delete this chat? Its messages are removed for you and the brokers, and requests still waiting are cancelled. Your saved details stay.')) return
    setDeleting(true)
    const reply = await callOffice('deleteChat', { threadId: id })
    setDeleting(false)
    if (reply.ok || reply.tag === 'NotFound') forget(id)
  }

  return (
    <Shell connection={connection}>
      <SignedInBar desk={desk} />
      <div {...stylex.props(s.grid)}>
        <div {...stylex.props(s.column, chatId !== undefined && s.wideOnly)}>
          <Button kind="primary" onClick={start}>New chat</Button>
          <ChatList
            own
            title="Your chats"
            empty="No chats yet."
            threads={threads}
            brokers={desk.brokers}
            activeId={view?.thread.id ?? null}
            onOpen={(threadId) => void finish(getThread(threadId), true)}
          />
        </div>
        <div {...stylex.props(s.column, chatId !== undefined && s.middle)}>
          {view === null ? (
            <Card title={chatId === undefined ? 'Pick a chat, or start a new one' : 'Loading…'}>
              <p {...stylex.props(s.text)}>Ava answers right away. A broker can join when you need one.</p>
            </Card>
          ) : (
            <>
              <BackLink to="/desk">Your chats</BackLink>
              <Conversation view={view} brokers={desk.brokers} />
              {view.thread.state._tag === 'OptedOut' ? (
                <Card title="You said STOP">
                  <p {...stylex.props(s.text)}>Nobody can message you in this chat any more. You can start a new one.</p>
                </Card>
              ) : (
                <Composer
                  key={view.thread.id}
                  as="customer"
                  view={view}
                  acting={desk.me.id as BrokerId}
                  onCustomer={(body) => finish(callOffice('customerMessage', { threadId: view.thread.id, channel: 'web', body }))}
                  onBroker={() => Promise.resolve(false)}
                />
              )}
              <Button disabled={isDeleting} onClick={() => void remove(view.thread.id)}>Delete this chat</Button>
            </>
          )}
        </div>
        <div {...stylex.props(s.column)}>{(view?.record ?? desk.record) !== null && <RecordCards record={view?.record ?? desk.record ?? { profile: [], requests: [] }} />}</div>
      </div>
      <ErrorBar error={error} at={chatId} onClose={clearError} />
    </Shell>
  )
}

function BrokerDesk({ desk, chatId, onChat, onStale }: Props) {
  const { threads, view, error, clearError, connection, finish } = useChats({ threads: desk.threads, chatId, onChat, getThread, live: LIVE, reload: onStale })
  const me = desk.me.id as BrokerId

  // A broker who signed in after this page loaded has no name here yet.
  const asked = useRef(new Set<string>())
  useEffect(() => {
    for (const { state } of threads) {
      if (state._tag !== 'BrokerHandling' || asked.current.has(state.brokerId) || desk.brokers.some((b) => b.id === state.brokerId)) continue
      asked.current.add(state.brokerId)
      onStale()
    }
  }, [threads, desk.brokers, onStale])

  const at = (v: ThreadView) => ({ threadId: v.thread.id, expectedVersion: v.thread.version, brokerId: me })
  const waiting = threads.filter((t) => t.state._tag === 'NeedsBroker' || t.pendingRequest !== null || t.ping !== null).length
  const pending = view?.approvals.find((a) => a.status === 'pending')
  const owner = view !== null && {
    brokers: desk.brokers,
    acting: me,
    onTakeOver: () => void finish(callOffice('takeOver', at(view))),
    onHandBack: () => void finish(callOffice('handBack', at(view))),
  }
  return (
    <Shell connection={connection}>
      <SignedInBar desk={desk} />
      <div {...stylex.props(s.grid)}>
        <div {...stylex.props(s.column, chatId !== undefined && s.wideOnly)}>
          <ChatList
            title={waiting === 0 ? 'Customers' : `Customers (${waiting} waiting for you)`}
            empty="Nobody has asked anything yet. New chats show up here by themselves."
            threads={threads}
            brokers={desk.brokers}
            activeId={view?.thread.id ?? null}
            onOpen={(threadId) => void finish(getThread(threadId), true)}
          />
        </div>
        <div {...stylex.props(s.column, chatId !== undefined && s.middle)}>
          {owner === false ? (
            <Card title={chatId === undefined ? 'Pick a customer' : 'Loading…'}>
              <p {...stylex.props(s.text)}>Ava answers by herself. Open a chat to watch, or take over at any time.</p>
            </Card>
          ) : (
            <>
              <BackLink to="/desk">All customers</BackLink>
              {view.ping !== null && (
                <Banner tone="warn" onClose={() => void finish(callOffice('seePing', { threadId: view.thread.id }))}>
                  <strong>Ava pinged you:</strong> {view.ping}
                </Banner>
              )}
              <Conversation view={view} brokers={desk.brokers} owner={owner} />
              {pending !== undefined && (
                <ApprovalCard
                  key={pending.id}
                  approval={pending}
                  citations={desk.citations}
                  onResolve={(decision, body) =>
                    void finish(callOffice('resolveApproval', { approvalId: pending.id, expectedVersion: view.thread.version, brokerId: me, decision, body }))
                  }
                />
              )}
              {view.thread.state._tag !== 'OptedOut' && (
                <Composer
                  key={view.thread.id}
                  as="broker"
                  view={view}
                  acting={me}
                  onCustomer={() => Promise.resolve(false)}
                  onBroker={(body) => finish(callOffice('brokerReply', { ...at(view), body }))}
                />
              )}
            </>
          )}
        </div>
        {owner !== false && <SidePanel
            view={view}
            onRequest={(requestId, decision, detail) => void finish(callOffice('resolveRequest', { requestId, brokerId: me, decision, detail }))}
            onEdit={(field, value) => finish(callOffice('editProfile', { threadId: view.thread.id, brokerId: me, field, value }))}
            {...owner}
          />}
      </div>
      <ErrorBar error={error} at={chatId} onClose={clearError} />
    </Shell>
  )
}
