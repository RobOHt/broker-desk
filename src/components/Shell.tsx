import * as stylex from '@stylexjs/stylex'
import { Link, useRouter } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import type { Connection } from '../lib/live'
import { colors, media, radii } from '../styles/tokens.stylex'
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
  brand: { fontSize: 18, fontWeight: 700, display: { default: 'inline', [media.phone]: 'none' } },
  nav: { display: 'flex', flexWrap: 'wrap', gap: { default: 4, [media.phone]: 0 }, flexGrow: 1 },
  link: {
    display: 'flex',
    alignItems: 'center',
    minHeight: 44,
    whiteSpace: 'nowrap',
    paddingInline: { default: 12, [media.phone]: 8 },
    borderRadius: radii.small,
    color: colors.muted,
    fontWeight: 600,
    textDecoration: 'none',
    backgroundColor: { default: 'transparent', ':hover': colors.subtle },
  },
  wide: { display: { default: 'inline', [media.phone]: 'none' } },
  short: { display: { default: 'none', [media.phone]: 'inline' } },
  // A phone has no room for good news. Problems still show.
  fine: { display: { default: 'block', [media.phone]: 'none' } },
  active: { color: colors.accent, backgroundColor: colors.accentSoft },
  main: { maxWidth: 1440, marginInline: 'auto', padding: { default: 20, [media.phone]: 12 } },
  center: { maxWidth: 480, marginInline: 'auto', marginBlock: 60 },
  text: { marginTop: 0 },
})

const LINKS = [
  { to: '/desk', label: 'Live desk', short: 'Live desk' },
  { to: '/', label: 'Examples', short: 'Examples' },
  { to: '/peter', label: 'Call checker', short: 'Calls' },
  { to: '/audit', label: 'History', short: 'History' },
] as const

const LABEL: Record<Connection, string> = { connecting: 'Connecting', live: 'Live', offline: 'Reconnecting' }

export function Shell({ children, connection }: { children: ReactNode; connection?: Connection }) {
  return (
    <>
      <header {...stylex.props(s.header)}>
        <span {...stylex.props(s.brand)}>BrokerDesk</span>
        <nav aria-label="Pages" {...stylex.props(s.nav)}>
          {LINKS.map((link) => (
            <Link key={link.to} to={link.to} activeOptions={{ exact: true, includeSearch: false }} activeProps={stylex.props(s.link, s.active)} inactiveProps={stylex.props(s.link)}>
              <span {...stylex.props(s.wide)}>{link.label}</span>
              <span {...stylex.props(s.short)}>{link.short}</span>
            </Link>
          ))}
        </nav>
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
