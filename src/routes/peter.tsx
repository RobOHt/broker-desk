import { createFileRoute } from '@tanstack/react-router'
import { PeterPage } from '../components/peter/PeterPage'
import { LoadFailed, Loading } from '../components/Shell'
import { load } from '../lib/api'

export const Route = createFileRoute('/peter')({
  ssr: false,
  loader: async () => {
    const [{ calls }, { brokers, citations }] = await Promise.all([load('listCalls', {}), load('getWorkspace', {})])
    const first = calls[0]
    return { calls, brokers, citations, first: first === undefined ? null : await load('getCall', { callId: first.id }) }
  },
  pendingComponent: Loading,
  errorComponent: LoadFailed,
  component: function Peter() {
    return <PeterPage {...Route.useLoaderData()} />
  },
})
