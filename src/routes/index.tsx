import { createFileRoute } from '@tanstack/react-router'
import { InboxWorkspace } from '../components/InboxWorkspace'

export const Route = createFileRoute('/')({
  component: InboxWorkspace,
})
