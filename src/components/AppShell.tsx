import type { ReactNode } from 'react'
import { Link, useRouterState } from '@tanstack/react-router'
import * as stylex from '@stylexjs/stylex'
import {
  Activity,
  MessageSquare,
  RotateCcw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react'
import { colors, fonts, radii } from '../styles/tokens.stylex'

const styles = stylex.create({
  shell: {
    minHeight: '100vh',
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: colors.bgCanvas,
    color: colors.textPrimary,
    fontFamily: fonts.sans,
  },
  header: {
    position: 'sticky',
    top: 0,
    zIndex: 30,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
    paddingTop: 10,
    paddingBottom: 10,
    paddingLeft: 20,
    paddingRight: 20,
    backgroundColor: colors.bgSurface,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: colors.border,
  },
  brandGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
  },
  brandMark: {
    width: 30,
    height: 30,
    borderRadius: radii.md,
    backgroundColor: colors.coral,
    color: '#ffffff',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontWeight: 700,
    fontSize: 14,
    flexShrink: 0,
  },
  brandTitle: {
    fontSize: 15,
    fontWeight: 700,
    letterSpacing: '-0.02em',
    color: colors.textPrimary,
    margin: 0,
    lineHeight: 1.2,
  },
  brandSub: {
    fontSize: 11,
    color: colors.textMuted,
    margin: 0,
    lineHeight: 1.2,
  },
  nav: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.bgSubtle,
    padding: 4,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.border,
  },
  navLink: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 7,
    paddingTop: 6,
    paddingBottom: 6,
    paddingLeft: 13,
    paddingRight: 13,
    borderRadius: radii.pill,
    fontSize: 13,
    fontWeight: 500,
    color: colors.textSecondary,
    textDecoration: 'none',
    transition: 'background-color 120ms ease, color 120ms ease',
  },
  navLinkActive: {
    backgroundColor: colors.bgSurface,
    color: colors.textPrimary,
    fontWeight: 600,
    boxShadow: '0 1px 2px rgba(24, 24, 27, 0.08)',
  },
  rightControls: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
  },
  runtimePill: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    paddingTop: 5,
    paddingBottom: 5,
    paddingLeft: 10,
    paddingRight: 10,
    borderRadius: radii.pill,
    backgroundColor: colors.greenSoft,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.greenBorder,
    color: colors.green,
    fontSize: 11,
    fontWeight: 600,
    fontFamily: fonts.mono,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: radii.pill,
    backgroundColor: colors.green,
  },
  resetBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    paddingTop: 6,
    paddingBottom: 6,
    paddingLeft: 11,
    paddingRight: 11,
    borderRadius: radii.md,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.border,
    backgroundColor: colors.bgSurface,
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: 500,
    cursor: 'pointer',
  },
  main: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
  },
})

interface AppShellProps {
  readonly children: ReactNode
  readonly onReset?: () => void
  readonly resetting?: boolean
}

export function AppShell({ children, onReset, resetting }: AppShellProps) {
  const pathname = useRouterState({ select: (s) => s.location.pathname })

  return (
    <div {...stylex.props(styles.shell)}>
      <header {...stylex.props(styles.header)}>
        <div {...stylex.props(styles.brandGroup)}>
          <div {...stylex.props(styles.brandMark)}>
            <Sparkles size={16} />
          </div>
          <div>
            <h1 {...stylex.props(styles.brandTitle)}>BrokerDesk</h1>
            <p {...stylex.props(styles.brandSub)}>
              Ava Omnichannel · Peter 6-Lens QA · Effect RPC + Cloudflare DO SQLite
            </p>
          </div>
        </div>

        <nav {...stylex.props(styles.nav)} aria-label="Primary workspace navigation">
          <Link
            to="/"
            {...stylex.props(styles.navLink, pathname === '/' && styles.navLinkActive)}
          >
            <MessageSquare size={14} />
            Ava Live Inbox
          </Link>
          <Link
            to="/peter"
            {...stylex.props(styles.navLink, pathname === '/peter' && styles.navLinkActive)}
          >
            <ShieldCheck size={14} />
            Peter Compliance QA
          </Link>
          <Link
            to="/audit"
            {...stylex.props(styles.navLink, pathname === '/audit' && styles.navLinkActive)}
          >
            <Activity size={14} />
            Audit &amp; Effect RPC
          </Link>
        </nav>

        <div {...stylex.props(styles.rightControls)}>
          <span {...stylex.props(styles.runtimePill)} title="Strongly-consistent SQLite inside Cloudflare Durable Object">
            <span {...stylex.props(styles.dot)} />
            SQLite DO · Live
          </span>
          {onReset && (
            <button
              type="button"
              onClick={onReset}
              disabled={resetting}
              {...stylex.props(styles.resetBtn)}
              data-testid="reset-workspace-btn"
            >
              <RotateCcw size={13} />
              {resetting ? 'Resetting…' : 'Reset Demo'}
            </button>
          )}
        </div>
      </header>

      <main {...stylex.props(styles.main)}>{children}</main>
    </div>
  )
}
