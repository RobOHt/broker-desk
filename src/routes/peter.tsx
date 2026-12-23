import { createFileRoute } from '@tanstack/react-router'
import { PeterWorkbench } from '../components/PeterWorkbench'

export const Route = createFileRoute('/peter')({
  component: PeterWorkbench,
})
