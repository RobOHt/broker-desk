import * as stylex from '@stylexjs/stylex'
import { Link, useRouter } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import type { Connection } from '../lib/live'
import { colors, media } from '../styles/tokens.stylex'
import { Badge, Button, Card } from './ui'

const s = stylex.create({
  header: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: { default: 16, [media.phone]: 8 },
    paddingInline: { default: 20, [media.phone]: 8 },
    paddingBlock: { default: 12, [media.phone]: 8 },
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: colors.border,
  },
  brand: { fontSize: 18, fontWeight: 700, flexGrow: 1, minHeight: 44, display: 'flex', alignItems: 'center', color: colors.text, textDecoration: 'none', paddingInline: { default: 0, [media.phone]: 4 } },
  // A phone has no room for good news. Problems still show.
  fine: { display: { default: 'block', [media.phone]: 'none' } },
  main: { maxWidth: 1440, marginInline: 'auto', padding: { default: 20, [media.phone]: 12 } },
  center: { maxWidth: 480, marginInline: 'auto', marginBlock: 60 },
  text: { marginTop: 0 },
})

const LABEL: Record<Connection, string> = { connecting: 'Connecting', live: 'Live', offline: 'Reconnecting' }

export function Shell({ children, connection }: { children: ReactNode; connection?: Connection }) {
  return (
    <>
      <header {...stylex.props(s.header)}>
        <Link to="/desk" search={{}} {...stylex.props(s.brand)}>BrokerDesk</Link>
        {connection !== undefined && (
          <span {...stylex.props(connection === 'live' && s.fine)}>
            <Badge tone={connection === 'live' ? 'good' : 'warn'}>{LABEL[connection]}</Badge>
          </span>
        )}
      </header>
      <main {...stylex.props(s.main)}>{children}</main>
    </>
  )
}

export const Loading = () => (
  <Shell>
    <p role="status">Loading…</p>
  </Shell>
)

export function LoadFailed({ error }: { error: unknown }) {
  const router = useRouter()
  return (
    <Shell>
      <Card title="This page didn’t load" style={s.center}>
        <p {...stylex.props(s.text)}>{error instanceof Error ? error.message : 'Something went wrong.'}</p>
        <Button kind="primary" onClick={() => void router.invalidate()}>Try again</Button>
      </Card>
    </Shell>
  )
}
