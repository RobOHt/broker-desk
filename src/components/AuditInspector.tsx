import { useCallback, useEffect, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import {
  Activity,
  CheckCircle2,
  Database,
  Download,
  Lock,
  ShieldAlert,
  Terminal,
} from 'lucide-react'
import type { AuditEventRecord } from '../domain/schemas'
import {
  getRpcTelemetry,
  rpcClient,
  subscribeRpcTelemetry,
  type RpcTelemetryEntry,
} from '../lib/rpc-client'
import { colors, fonts, radii } from '../styles/tokens.stylex'
import { AppShell } from './AppShell'

const styles = stylex.create({
  container: {
    maxWidth: 1520,
    width: '100%',
    marginLeft: 'auto',
    marginRight: 'auto',
    padding: 16,
    display: 'flex',
    flexDirection: 'column',
    gap: 14,
  },
  topCard: {
    backgroundColor: colors.bgSurface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.border,
    padding: 16,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    flexWrap: 'wrap',
  },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1.4fr) minmax(0, 1fr)',
    gap: 14,
    alignItems: 'start',
  },
  card: {
    backgroundColor: colors.bgSurface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.border,
    padding: 16,
  },
  btnPrimary: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 7,
    paddingTop: 8,
    paddingBottom: 8,
    paddingLeft: 13,
    paddingRight: 13,
    borderRadius: radii.md,
    borderWidth: 0,
    backgroundColor: colors.coral,
    color: '#ffffff',
    fontSize: 12,
    fontWeight: 600,
    cursor: 'pointer',
  },
  eventRow: {
    padding: 11,
    borderRadius: radii.md,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.border,
    backgroundColor: colors.bgSubtle,
    marginBottom: 8,
    fontSize: 12,
  },
  eventConflict: {
    backgroundColor: colors.redSoft,
    borderColor: colors.redBorder,
  },
  eventBlocked: {
    backgroundColor: colors.amberSoft,
    borderColor: colors.amberBorder,
  },
  mono: {
    fontFamily: fonts.mono,
    fontSize: 11,
  },
  badge: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 4,
    paddingTop: 2,
    paddingBottom: 2,
    paddingLeft: 8,
    paddingRight: 8,
    borderRadius: radii.pill,
    fontSize: 10,
    fontWeight: 700,
  },
  badgeGreen: {
    backgroundColor: colors.greenSoft,
    color: colors.green,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.greenBorder,
  },
  badgeAmber: {
    backgroundColor: colors.amberSoft,
    color: colors.amber,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.amberBorder,
  },
  badgeRed: {
    backgroundColor: colors.redSoft,
    color: colors.red,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.redBorder,
  },
  codeBlock: {
    marginTop: 6,
    padding: 8,
    borderRadius: radii.sm,
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.border,
    fontFamily: fonts.mono,
    fontSize: 11,
    overflowX: 'auto',
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
  },
})

export function AuditInspector() {
  const [events, setEvents] = useState<ReadonlyArray<AuditEventRecord>>([])
  const [runtime, setRuntime] = useState<string>('Cloudflare Durable Object SQLite')
  const [telemetry, setTelemetry] = useState<ReadonlyArray<RpcTelemetryEntry>>(() =>
    getRpcTelemetry(),
  )
  const [filter, setFilter] = useState<'all' | 'ok' | 'blocked' | 'fenced_conflict'>('all')
  const [exportedPreview, setExportedPreview] = useState<string | null>(null)
  const [resetting, setResetting] = useState(false)

  const loadEvents = useCallback(async () => {
    const res = await rpcClient.listAuditEvents()
    if (res.ok) {
      setEvents(res.data.events)
      setRuntime(res.data.runtime)
    }
  }, [])

  useEffect(() => {
    void loadEvents()
    return subscribeRpcTelemetry(() => setTelemetry(getRpcTelemetry()))
  }, [loadEvents])

  const handleExport = async () => {
    const res = await rpcClient.exportRiboBundle()
    if (!res.ok) return
    const jsonStr = JSON.stringify(res.data, null, 2)
    setExportedPreview(jsonStr.slice(0, 1400) + (jsonStr.length > 1400 ? '\n…' : ''))
    const blob = new Blob([jsonStr], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `ribo-spotcheck-audit-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleReset = async () => {
    setResetting(true)
    await rpcClient.resetWorkspace()
    await loadEvents()
    setResetting(false)
  }

  const visibleEvents = events.filter((e) => (filter === 'all' ? true : e.outcome === filter))

  return (
    <AppShell onReset={handleReset} resetting={resetting}>
      <div {...stylex.props(styles.container)}>
        <section {...stylex.props(styles.topCard)}>
          <div>
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Database size={17} color="#ef7025" />
              O. Reg. 991 Immutable SQL Audit Ledger &amp; Effect RPC Inspector
            </h2>
            <p style={{ margin: '4px 0 0', fontSize: 12, color: '#52525b' }}>
              Active storage backend: <span {...stylex.props(styles.mono)}>{runtime}</span> ·
              Every takeover lock, fenced race conflict, RIBO boundary block, and Principal Broker override is append-only logged in SQLite.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleExport()}
            {...stylex.props(styles.btnPrimary)}
            data-testid="export-ribo-bundle-btn"
          >
            <Download size={14} /> Export RIBO Spot-Check Bundle (JSON)
          </button>
        </section>

        {exportedPreview && (
          <section {...stylex.props(styles.card)} data-testid="ribo-export-preview">
            <div style={{ fontSize: 12, fontWeight: 700, color: '#15803d', marginBottom: 6 }}>
              ✓ Exported O. Reg. 991 RIBO Spot-Check Audit Bundle (preview)
            </div>
            <pre {...stylex.props(styles.codeBlock)}>{exportedPreview}</pre>
          </section>
        )}

        <div {...stylex.props(styles.grid)}>
          {/* LEFT: SQLite Immutable Audit Events */}
          <section {...stylex.props(styles.card)}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 12,
                flexWrap: 'wrap',
                gap: 8,
              }}
            >
              <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Lock size={15} color="#ef7025" /> SQLite audit_events ({visibleEvents.length})
              </h3>
              <div style={{ display: 'flex', gap: 4 }}>
                {(
                  [
                    ['all', 'All'],
                    ['ok', 'OK'],
                    ['blocked', 'Blocked'],
                    ['fenced_conflict', '409 Fenced'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setFilter(key)}
                    style={{
                      padding: '4px 9px',
                      borderRadius: 6,
                      border: '1px solid #e7e4de',
                      backgroundColor: filter === key ? '#fff3ec' : '#ffffff',
                      color: filter === key ? '#ef7025' : '#52525b',
                      fontSize: 11,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {visibleEvents.map((ev) => (
              <div
                key={ev.id}
                {...stylex.props(
                  styles.eventRow,
                  ev.outcome === 'fenced_conflict'
                    ? styles.eventConflict
                    : ev.outcome === 'blocked'
                      ? styles.eventBlocked
                      : null,
                )}
                data-testid={`audit-event-${ev.eventType}`}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span
                      {...stylex.props(
                        styles.badge,
                        ev.outcome === 'fenced_conflict'
                          ? styles.badgeRed
                          : ev.outcome === 'blocked'
                            ? styles.badgeAmber
                            : styles.badgeGreen,
                      )}
                    >
                      {ev.outcome === 'fenced_conflict' ? (
                        <ShieldAlert size={10} />
                      ) : (
                        <CheckCircle2 size={10} />
                      )}
                      {ev.eventType}
                    </span>
                    <span style={{ fontWeight: 600 }}>{ev.actorName}</span>
                  </div>
                  <span {...stylex.props(styles.mono)} style={{ color: '#71717a' }}>
                    {ev.rpcProcedure}
                    {ev.versionBefore !== null && ev.versionAfter !== null
                      ? ` · v${ev.versionBefore}→v${ev.versionAfter}`
                      : ''}
                  </span>
                </div>
                {ev.errorTag && (
                  <div style={{ marginTop: 4, color: '#b91c1c', fontWeight: 600, fontSize: 11 }}>
                    Effect TaggedError: {ev.errorTag}
                  </div>
                )}
                <div {...stylex.props(styles.codeBlock)}>{JSON.stringify(ev.payload)}</div>
              </div>
            ))}
          </section>

          {/* RIGHT: Live Effect RPC Telemetry + Architecture Summary */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <section {...stylex.props(styles.card)}>
              <h3 style={{ margin: '0 0 10px', fontSize: 14, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Terminal size={15} color="#ef7025" /> Live Client Effect RPC Calls ({telemetry.length})
              </h3>
              {telemetry.length === 0 ? (
                <div style={{ fontSize: 12, color: '#71717a' }}>
                  Interact with Inbox or Peter QA to inspect live typed RPC traffic here.
                </div>
              ) : (
                telemetry.slice(0, 12).map((t) => (
                  <div
                    key={t.id}
                    style={{
                      padding: '8px 10px',
                      borderRadius: 8,
                      border: '1px solid #e7e4de',
                      marginBottom: 6,
                      fontSize: 11,
                      backgroundColor: t.ok ? '#ffffff' : '#fef2f2',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span {...stylex.props(styles.mono)} style={{ fontWeight: 700 }}>
                        POST /api/rpc/{t.procedure}
                      </span>
                      <span
                        {...stylex.props(
                          styles.badge,
                          t.ok ? styles.badgeGreen : styles.badgeRed,
                        )}
                      >
                        {t.status} · {t.durationMs}ms
                      </span>
                    </div>
                    {t.errorTag && (
                      <div style={{ color: '#b91c1c', marginTop: 3 }}>
                        {t.errorTag}: {t.message}
                      </div>
                    )}
                  </div>
                ))
              )}
            </section>

            <section {...stylex.props(styles.card)}>
              <h3 style={{ margin: '0 0 8px', fontSize: 14, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Activity size={15} color="#ef7025" /> Architecture Built for SWE-128
              </h3>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, lineHeight: 1.65, color: '#52525b' }}>
                <li>
                  <strong>TanStack Start + React 19 + StyleX:</strong> SSR-rendered routes with build-time atomic CSS compilation (<code {...stylex.props(styles.mono)}>@stylexjs/stylex</code> + <code {...stylex.props(styles.mono)}>@stylexjs/unplugin</code>).
                </li>
                <li>
                  <strong>Effect-TS Typed RPC &amp; Tagged Errors:</strong> Runtime <code {...stylex.props(styles.mono)}>Schema</code> decoding and typed <code {...stylex.props(styles.mono)}>Data.TaggedError</code> domain faults (<code {...stylex.props(styles.mono)}>HandoffVersionConflict</code>, <code {...stylex.props(styles.mono)}>RiboBoundaryBlocked</code>, <code {...stylex.props(styles.mono)}>CaslOptOutBlocked</code>, <code {...stylex.props(styles.mono)}>PiiOverSmsBlocked</code>, <code {...stylex.props(styles.mono)}>OverrideReasonRequired</code>).
                </li>
                <li>
                  <strong>Cloudflare Workers + SQLite Durable Object:</strong> Strongly-consistent <code {...stylex.props(styles.mono)}>ctx.storage.sql</code> optimistic locking (<code {...stylex.props(styles.mono)}>WHERE id = ? AND version = ?</code>) plus live SSE broadcast via <code {...stylex.props(styles.mono)}>/api/events</code>.
                </li>
                <li>
                  <strong>Dual SQL Parity (Edge + Docker + Vitest):</strong> Shared <code {...stylex.props(styles.mono)}>SqlExecutor</code> interface runs identical SQLite DDL and transactions on Cloudflare Edge and Node 22 <code {...stylex.props(styles.mono)}>node:sqlite</code>.
                </li>
              </ul>
            </section>
          </div>
        </div>
      </div>
    </AppShell>
  )
}
