import { createFileRoute } from '@tanstack/react-router'
import { useCallback } from 'react'
import { PeterPage } from '../components/peter/PeterPage'
import { LoadFailed, Loading } from '../components/Shell'
import { load } from '../lib/api'

export const Route = createFileRoute('/peter')({
  ssr: false,
  validateSearch: (search): { call?: string } => (typeof search.call === 'string' ? { call: search.call } : {}),
  loader: async () => {
    const [{ calls }, { brokers, citations }] = await Promise.all([load('listCalls', {}), load('getWorkspace', {})])
    const first = calls[0]
    return { calls, brokers, citations, first: first === undefined ? null : await load('getCall', { callId: first.id }) }
  },
  pendingComponent: Loading,
  errorComponent: LoadFailed,
  component: function Peter() {
    const navigate = Route.useNavigate()
    const onOpen = useCallback(
      (id: string | undefined, options?: { replace: boolean }) => void navigate({ search: id === undefined ? {} : { call: id }, ...options }),
      [navigate],
    )
    return <PeterPage {...Route.useLoaderData()} openId={Route.useSearch().call} onOpen={onOpen} />
  },
})
