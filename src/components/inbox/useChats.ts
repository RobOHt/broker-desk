import { useCallback, useEffect, useRef, useState } from 'react'
import type { ThreadId, ThreadSummary, ThreadView } from '../../domain/model'
import { useLiveUpdates, type Connection } from '../../lib/live'
import type { PageError } from '../ui'

export type ThreadReply = { readonly ok: true; readonly data: ThreadView } | { readonly ok: false; readonly tag: string; readonly message: string }

/** The list of chats, the open one, and live updates. The examples and the signed-in desk both use it. */
export function useChats(options: {
  readonly threads: ReadonlyArray<ThreadSummary>
  /** The open chat is in the address, so the back button and a reload do what people expect. */
  readonly chatId: string | undefined
  readonly onChat: (id: string | undefined, options?: { replace: boolean }) => void
  /** Must stay the same function between renders. */
  readonly getThread: (id: ThreadId) => Promise<ThreadReply>
  readonly live: string
  /** Loads the list again. The open chat is always reloaded. */
  readonly reload?: () => void
}): {
  threads: ReadonlyArray<ThreadSummary>
  view: ThreadView | null
  error: PageError | null
  clearError: () => void
  connection: Connection
  show: (next: ThreadView, open?: boolean) => void
  forget: (id: ThreadId) => void
  finish: (reply: Promise<ThreadReply>, open?: boolean) => Promise<boolean>
} {
  const { chatId, onChat, getThread } = options
  const [threads, setThreads] = useState(options.threads)
  const [opened, setView] = useState<ThreadView | null>(null)
  const [error, setError] = useState<PageError | null>(null)
  const current = useRef<ThreadView | null>(null)
  const view = chatId === undefined ? null : opened

  /** Every reply already contains the updated chat, so nothing is loaded twice. */
  const show = useCallback((next: ThreadView, open = false) => {
    if (open || (current.current?.thread.id === next.thread.id && next.thread.version >= current.current.thread.version)) {
      current.current = next
      setView(next)
    }
    const { id, customerName, scenarioId, state, version, updatedAt, policy } = next.thread
    const lastMessage = next.messages.findLast((m) => m.sender !== 'system')?.body ?? null
    const title = next.messages.find((m) => m.sender === 'customer')?.body ?? null
    const pendingRequest = next.record.requests.find((r) => r.threadId === id && r.status === 'pending')?.summary ?? null
    const summary = { id, customerName, scenarioId, state, version, updatedAt, covers: policy.covers, lastMessage, title, pendingRequest, ping: next.ping }
    setThreads((list) => (list.some((t) => t.id === id) ? list.map((t) => (t.id === id ? summary : t)) : [summary, ...list]))
  }, [])

  /** The chat was deleted, here or on another screen. */
  const forget = useCallback((id: ThreadId) => {
    setThreads((list) => list.filter((t) => t.id !== id))
    if (current.current?.thread.id !== id) return
    current.current = null
    setView(null)
    onChat(undefined, { replace: true })
  }, [onChat])

  const connection = useLiveUpdates(({ threadId, version }) => {
    const now = current.current
    if (threadId === null || (now?.thread.id === threadId && version !== null && version <= now.thread.version)) return
    void getThread(threadId as ThreadId).then((reply) => {
      if (reply.ok) show(reply.data)
      else if (reply.tag === 'NotFound') forget(threadId as ThreadId)
    })
  }, options.live, () => {
    options.reload?.()
    const open = current.current
    if (open !== null) void getThread(open.thread.id).then((reply) => reply.ok && show(reply.data))
  })

  // Live updates can get lost. While Ava is busy, look again now and then until she is done.
  const busy = opened?.drafts.some((d) => d.status === 'thinking' || d.status === 'typing') ? opened.thread.id : null
  useEffect(() => {
    if (busy === null) return
    const timer = setInterval(() => void getThread(busy).then((reply) => reply.ok && show(reply.data)), 5000)
    return () => clearInterval(timer)
  }, [busy, getThread, show])

  // A reloaded list wins, except where this page already has something newer.
  useEffect(() => {
    setThreads((now) => {
      const known = new Map(now.map((t) => [t.id, t]))
      return options.threads.map((t) => {
        const mine = known.get(t.id)
        return mine !== undefined && mine.version > t.version ? mine : t
      })
    })
  }, [options.threads])

  const finish = async (reply: Promise<ThreadReply>, open = false): Promise<boolean> => {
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
    void getThread(chatId as ThreadId).then((reply) => {
      if (stale) return
      if (reply.ok) return show(reply.data, true)
      setError({ message: reply.message, at: undefined })
      onChat(undefined, { replace: true })
    })
    return () => {
      stale = true
    }
  }, [chatId, getThread, onChat, show])

  return { threads, view, error, clearError: () => setError(null), connection, show, finish, forget }
}
