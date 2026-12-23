import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useCallback } from 'react'
import { DeskPage } from '../components/desk/DeskPage'
import { SignIn } from '../components/desk/SignIn'
import { LoadFailed, Loading } from '../components/Shell'
import { callOffice } from '../lib/api'

const optional = (key: string, value: unknown) => (typeof value === 'string' ? { [key]: value } : {})

export const Route = createFileRoute('/desk')({
  ssr: false,
  validateSearch: (search): { chat?: string; problem?: string } => ({ ...optional('chat', search.chat), ...optional('problem', search.problem) }),
  loader: async () => {
    const reply = await callOffice('getDesk', {})
    if (reply.ok) return reply.data
    if (reply.tag === 'SignedOut') return null
    throw new Error(reply.message)
  },
  pendingComponent: Loading,
  errorComponent: LoadFailed,
  component: function Desk() {
    const desk = Route.useLoaderData()
    const { chat, problem } = Route.useSearch()
    const navigate = Route.useNavigate()
    const router = useRouter()
    const onChat = useCallback(
      (id: string | undefined, options?: { replace: boolean }) => void navigate({ search: id === undefined ? {} : { chat: id }, ...options }),
      [navigate],
    )
    const onStale = useCallback(() => void router.invalidate(), [router])
    return desk === null ? <SignIn problem={problem} /> : <DeskPage desk={desk} chatId={chat} onChat={onChat} onStale={onStale} />
  },
})
