import { createFileRoute, redirect } from '@tanstack/react-router'

/** The desk is the home page. */
export const Route = createFileRoute('/')({
  beforeLoad: () => {
    throw redirect({ to: '/desk' })
  },
})
