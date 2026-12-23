import * as stylex from '@stylexjs/stylex'
import { useCallback, useEffect, useRef, useState } from 'react'
import { SAM } from '../../domain/chats'
import type { BrokerId, ThreadId, ThreadView, WorkspaceView } from '../../domain/model'
import { SCENARIOS, type Driver, type Outcome } from '../../domain/scenarios'
import { call, type Reply } from '../../lib/api'
import { useLiveUpdates } from '../../lib/live'
import { colors, media } from '../../styles/tokens.stylex'
import { Shell } from '../Shell'
import { BackLink, Button, Card, ErrorBar, type PageError } from '../ui'
import { ApprovalCard } from './ApprovalCard'
import { ChatList } from './ChatList'
import { Composer } from './Composer'
import { Conversation } from './Conversation'
import { ExampleList } from './ExampleList'
import { ExamplePlayer } from './ExamplePlayer'
import { SidePanel } from './SidePanel'

const s = stylex.create({
  grid: {
    display: 'grid',
    gridTemplateColumns: { default: '290px minmax(0, 1fr) 300px', [media.narrow]: 'minmax(0, 1fr)' },
    gap: { default: 16, [media.phone]: 12 },
    alignItems: 'start',
  },
  column: { display: 'flex', flexDirection: 'column', gap: { default: 16, [media.phone]: 12 }, minWidth: 0 },
  middle: { order: { default: 0, [media.narrow]: -1 } },
  wideOnly: { display: { default: 'flex', [media.narrow]: 'none' } },
  // On a small screen the example and its chat fill the screen together.
  stage: { minHeight: { default: 0, [media.narrow]: 'calc(100dvh - 100px)' } },
  chat: { flexGrow: 1 },
  welcome: { fontSize: 18, marginBlock: 0 },
  small: { marginBlock: 14, color: colors.muted },
})

type ThreadProcedure = 'getThread' | 'startScenario' | 'customerMessage' | 'takeOver' | 'handBack' | 'brokerReply' | 'resolveApproval'

const toOutcome = (reply: Reply<ThreadProcedure>): Outcome => (reply.ok ? { ok: true, view: reply.data } : reply)

/** The open chat is in the address, so the back button and a reload do what people expect. */
export function InboxPage(props: {
  workspace: WorkspaceView
  chatId: string | undefined
  onChat: (id: string | undefined, options?: { replace: boolean }) => void
}) {
  const { workspace, chatId, onChat } = props
  const [threads, setThreads] = useState(workspace.threads)
  const [opened, setView] = useState<ThreadView | null>(null)
  const view = chatId === undefined ? null : opened
  const [acting, setActing] = useState<BrokerId>(SAM)
  const [error, setError] = useState<PageError | null>(null)
  const current = useRef<ThreadView | null>(null)
  const chat = useRef<HTMLDivElement>(null)

  /** Every reply already contains the updated chat, so nothing is loaded twice. */
  const show = useCallback((next: ThreadView, open = false) => {
    if (open || (current.current?.thread.id === next.thread.id && next.thread.version >= current.current.thread.version)) {
      current.current = next
      setView(next)
    }
    const { id, customerName, scenarioId, state, version, updatedAt, policy } = next.thread
    const summary = { id, customerName, scenarioId, state, version, updatedAt, covers: policy.covers }
    setThreads((list) => (list.some((t) => t.id === id) ? list.map((t) => (t.id === id ? summary : t)) : [summary, ...list]))
  }, [])

  const connection = useLiveUpdates(({ threadId, version }) => {
    const now = current.current
    if (threadId === null || (now?.thread.id === threadId && version !== null && version <= now.thread.version)) return
    void call('getThread', { threadId: threadId as ThreadId }).then((reply) => reply.ok && show(reply.data))
  })

  const finish = async (reply: Promise<Reply<ThreadProcedure>>, open = false): Promise<boolean> => {
    const result = await reply
    setError(result.ok ? null : { message: result.message, at: chatId })
    if (result.ok) {
      show(result.data, open)
      if (open) onChat(result.data.thread.id, { replace: chatId !== undefined })
    }
    return result.ok
  }

  useEffect(() => {
    if (chatId === current.current?.thread.id) return
    current.current = null
    setView(null)
    if (chatId === undefined) return
    let stale = false
    void call('getThread', { threadId: chatId as ThreadId }).then((reply) => {
      if (stale) return
      if (reply.ok) return show(reply.data, true)
      setError({ message: reply.message, at: undefined })
      onChat(undefined, { replace: true })
    })
    return () => {
      stale = true
    }
  }, [chatId, onChat, show])

  /** On a small screen the message box is below the chat. After sending, go back up to it. */
  const say = async (reply: Promise<Reply<ThreadProcedure>>): Promise<boolean> => {
    const ok = await finish(reply)
    if (ok && chat.current !== null && chat.current.getBoundingClientRect().top < 0) {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      chat.current.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
    return ok
  }

  const openThread = (threadId: ThreadId) => void finish(call('getThread', { threadId }), true)
  const start = (scenarioId: string) => void finish(call('startScenario', { scenarioId }), true)

  const act = async (reply: Promise<Reply<ThreadProcedure>>): Promise<Outcome> => {
    const outcome = toOutcome(await reply)
    if (outcome.ok) show(outcome.view)
    return outcome
  }
  const at = (v: ThreadView, broker: string) => ({
    threadId: v.thread.id,
    expectedVersion: v.thread.version,
    brokerId: broker as BrokerId,
  })
  const driver: Driver = {
    customer: (v, channel, body) => act(call('customerMessage', { threadId: v.thread.id, channel, body })),
    takeOver: (v, broker, expectedVersion) => act(call('takeOver', { ...at(v, broker), expectedVersion })),
    handBack: (v, broker) => act(call('handBack', at(v, broker))),
    brokerSays: (v, broker, body) => act(call('brokerReply', { ...at(v, broker), body })),
    approve: (v, broker) => {
      const approval = v.approvals.at(-1)
      if (approval === undefined) return Promise.resolve({ ok: false, tag: 'NotFound', message: 'There is no draft to approve.' })
      const { expectedVersion, brokerId } = at(v, broker)
      return act(call('resolveApproval', { approvalId: approval.id, expectedVersion, brokerId, decision: 'approve', body: '' }))
    },
    waitForAva: async (v) => {
      for (;;) {
        const outcome = await act(call('getThread', { threadId: v.thread.id }))
        if (!outcome.ok) return outcome
        const due = outcome.view.drafts.filter((d) => d.status === 'typing' || d.status === 'thinking').map((d) => Date.parse(d.dueAt))
        if (due.length === 0) return outcome
        await new Promise((resolve) => setTimeout(resolve, Math.min(4000, Math.max(300, Math.min(...due) - Date.now() + 200))))
      }
    },
    refresh: (v) => act(call('getThread', { threadId: v.thread.id })),
  }

  const scenario = view === null ? undefined : SCENARIOS.find((x) => x.id === view.thread.scenarioId)
  const pending = view?.approvals.find((a) => a.status === 'pending')
  const owner = view !== null && {
    brokers: workspace.brokers,
    acting,
    onTakeOver: () => void finish(call('takeOver', at(view, acting))),
    onHandBack: () => void finish(call('handBack', at(view, acting))),
  }

  return (
    <Shell connection={connection}>
      <div {...stylex.props(s.grid)}>
        <div {...stylex.props(s.column, chatId !== undefined && s.wideOnly)}>
          <ExampleList activeId={scenario?.id ?? null} onStart={start} />
          <ChatList threads={threads} brokers={workspace.brokers} activeId={view?.thread.id ?? null} onOpen={openThread} />
        </div>
        <div {...stylex.props(s.column, s.middle)}>
          {owner === false && chatId !== undefined && <p role="status">Loading…</p>}
          {owner === false && chatId === undefined && (
            <Card title="An AI and human brokers share the same chats">
              <p {...stylex.props(s.welcome)}>
                Ava plays the AI. She can only talk while she is in charge. When a broker steps in, she has to stop, even halfway through a reply.
              </p>
              <p {...stylex.props(s.small)}>
                The people are made up. In the open chats below, Ava is a real AI, so please don’t type anything private. In the examples her lines are fixed, so they play the same way each time.
              </p>
              <Button kind="primary" onClick={() => start('takeover-while-typing')}>Show me: Sam takes over while Ava is typing</Button>
            </Card>
          )}
          {owner !== false && (
            <>
              <div {...stylex.props(s.column, s.stage)}>
                <BackLink to="/">All examples</BackLink>
              {scenario !== undefined && (
                <ExamplePlayer key={view.thread.id} scenario={scenario} view={view} driver={driver} onRestart={() => start(scenario.id)} />
              )}
                <div ref={chat} {...stylex.props(s.column, s.chat)}>
                  <Conversation view={view} {...owner} />
                </div>
              </div>
              {pending !== undefined && (
                <ApprovalCard
                  key={pending.id}
                  approval={pending}
                  citations={workspace.citations}
                  onResolve={(decision, body) =>
                    void finish(
                      call('resolveApproval', { approvalId: pending.id, expectedVersion: view.thread.version, brokerId: acting, decision, body }),
                    )
                  }
                />
              )}
              <Composer
                key={`composer-${view.thread.id}`}
                view={view}
                brokers={workspace.brokers}
                acting={acting}
                onCustomer={(channel, body) => say(call('customerMessage', { threadId: view.thread.id, channel, body }))}
                onBroker={(body) => say(call('brokerReply', { ...at(view, acting), body }))}
              />
            </>
          )}
        </div>
        {owner !== false && <SidePanel view={view} onActing={setActing} {...owner} />}
      </div>
      <ErrorBar error={error} at={chatId} onClose={() => setError(null)} />
    </Shell>
  )
}
