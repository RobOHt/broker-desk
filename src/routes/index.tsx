import { createFileRoute } from '@tanstack/react-router'
import { useCallback } from 'react'
import { InboxPage } from '../components/inbox/InboxPage'
import { LoadFailed, Loading } from '../components/Shell'
import { load } from '../lib/api'

export const Route = createFileRoute('/')({
  ssr: false,
  validateSearch: (search): { chat?: string } => (typeof search.chat === 'string' ? { chat: search.chat } : {}),
  loader: () => load('getWorkspace', {}),
  pendingComponent: Loading,
  errorComponent: LoadFailed,
  component: function Index() {
    const navigate = Route.useNavigate()
    const onChat = useCallback(
      (id: string | undefined, options?: { replace: boolean }) => void navigate({ search: id === undefined ? {} : { chat: id }, ...options }),
      [navigate],
    )
    return <InboxPage workspace={Route.useLoaderData()} chatId={Route.useSearch().chat} onChat={onChat} />
  },
})
