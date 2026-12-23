import * as stylex from '@stylexjs/stylex'
import { useEffect, useRef } from 'react'
import type { BrokerId, DeskView, ThreadId, ThreadView } from '../../domain/model'
import { callOffice } from '../../lib/api'
import { colors, media } from '../../styles/tokens.stylex'
import { ApprovalCard } from '../inbox/ApprovalCard'
import { ChatList } from '../inbox/ChatList'
import { Composer } from '../inbox/Composer'
import { Conversation } from '../inbox/Conversation'
import { SidePanel } from '../inbox/SidePanel'
import { useChats } from '../inbox/useChats'
import { Shell } from '../Shell'
import { BackLink, Button, Card, ErrorBar } from '../ui'

const s = stylex.create({
  bar: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12 },
  who: { margin: 0 },
  grid: {
    display: 'grid',
    gridTemplateColumns: { default: '290px minmax(0, 1fr) 300px', [media.narrow]: 'minmax(0, 1fr)' },
    gap: { default: 16, [media.phone]: 12 },
    alignItems: 'start',
  },
  one: { maxWidth: 760, marginInline: 'auto' },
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
  const mine = chatId ?? desk.threads[0]?.id
  const { view, error, clearError, connection, finish } = useChats({ threads: desk.threads, chatId: mine, onChat, getThread, live: LIVE, reload: onStale })
  return (
    <Shell connection={connection}>
      <div {...stylex.props(s.one)}>
        <SignedInBar desk={desk} />
        {view === null ? (
          <p role="status">Loading…</p>
        ) : (
          <div {...stylex.props(s.column)}>
            <Conversation view={view} brokers={desk.brokers} />
            {view.thread.state._tag === 'OptedOut' ? (
              <Card title="You said STOP">
                <p {...stylex.props(s.text)}>Nobody can message you here any more.</p>
                <br />
                <Button kind="primary" onClick={() => void finish(callOffice('startChat', {}), true)}>Start a new chat</Button>
              </Card>
            ) : (
              <Composer
                key={view.thread.id}
                as="customer"
                view={view}
                brokers={desk.brokers}
                acting={desk.me.id as BrokerId}
                onCustomer={(channel, body) => finish(callOffice('customerMessage', { threadId: view.thread.id, channel, body }))}
                onBroker={() => Promise.resolve(false)}
              />
            )}
          </div>
        )}
        <ErrorBar error={error} at={mine} onClose={clearError} />
      </div>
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
  const waiting = threads.filter((t) => t.state._tag === 'NeedsBroker').length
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
            live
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
                  brokers={desk.brokers}
                  acting={me}
                  onCustomer={() => Promise.resolve(false)}
                  onBroker={(body) => finish(callOffice('brokerReply', { ...at(view), body }))}
                />
              )}
            </>
          )}
        </div>
        {owner !== false && <SidePanel view={view} {...owner} />}
      </div>
      <ErrorBar error={error} at={chatId} onClose={clearError} />
    </Shell>
  )
}
