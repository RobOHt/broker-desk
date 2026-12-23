import { createFileRoute } from '@tanstack/react-router'
import { HistoryPage } from '../components/HistoryPage'
import { LoadFailed, Loading } from '../components/Shell'
import { load } from '../lib/api'

export const Route = createFileRoute('/audit')({
  ssr: false,
  loader: () => load('auditLog', {}),
  pendingComponent: Loading,
  errorComponent: LoadFailed,
  component: function History() {
    return <HistoryPage {...Route.useLoaderData()} />
  },
})
