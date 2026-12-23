import { createFileRoute } from '@tanstack/react-router'
import { InboxPage } from '../components/inbox/InboxPage'
import { LoadFailed, Loading } from '../components/Shell'
import { load } from '../lib/api'

export const Route = createFileRoute('/')({
  ssr: false,
  loader: () => load('getWorkspace', {}),
  pendingComponent: Loading,
  errorComponent: LoadFailed,
  component: function Index() {
    return <InboxPage workspace={Route.useLoaderData()} />
  },
})
