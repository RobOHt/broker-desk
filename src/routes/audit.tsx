import { createFileRoute } from '@tanstack/react-router'
import { AuditInspector } from '../components/AuditInspector'

export const Route = createFileRoute('/audit')({
  component: AuditInspector,
})
