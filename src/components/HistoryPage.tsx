import * as stylex from '@stylexjs/stylex'
import { useState } from 'react'
import type { AuditEvent } from '../domain/model'
import { call } from '../lib/api'
import { colors } from '../styles/tokens.stylex'
import { Shell } from './Shell'
import { Badge, Banner, Button, Card } from './ui'

const s = stylex.create({
  top: { display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 14 },
  text: { margin: 0, color: colors.muted },
  scroll: { overflowX: 'auto' },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 15 },
  cell: {
    textAlign: 'left',
    verticalAlign: 'top',
    paddingBlock: 9,
    paddingRight: 14,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: colors.border,
  },
  nowrap: { whiteSpace: 'nowrap' },
})

const time = new Intl.DateTimeFormat('en-CA', { dateStyle: 'medium', timeStyle: 'medium' })

function versions(e: AuditEvent): string {
  if (e.versionAfter === null) return ''
  return e.versionBefore === null || e.versionBefore === e.versionAfter ? `${e.versionAfter}` : `${e.versionBefore} to ${e.versionAfter}`
}

export function HistoryPage({ total, events }: { total: number; events: ReadonlyArray<AuditEvent> }) {
  const [error, setError] = useState<string | null>(null)

  const download = async () => {
    const reply = await call('exportAudit', {})
    setError(reply.ok ? null : reply.message)
    if (!reply.ok) return
    const url = URL.createObjectURL(new Blob([JSON.stringify(reply.data, null, 2)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'brokerdesk-history.json'
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <Shell>
      <Card title="Everything that happened">
        <div {...stylex.props(s.top)}>
          <p {...stylex.props(s.text)}>
            Lines can be added, never changed or removed. Showing {events.length} of {total}.
          </p>
          <Button onClick={() => void download()}>Download all {total}</Button>
        </div>
        {error !== null && <Banner tone="bad">{error}</Banner>}
        <div {...stylex.props(s.scroll)}>
          <table {...stylex.props(s.table)}>
            <thead>
              <tr>
                {['When', 'Who', 'What', 'Result', 'Version'].map((h) => (
                  <th key={h} scope="col" {...stylex.props(s.cell)}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {events.map((e) => (
                <tr key={e.seq}>
                  <td {...stylex.props(s.cell, s.nowrap)}>{time.format(new Date(e.createdAt))}</td>
                  <td {...stylex.props(s.cell, s.nowrap)}>{e.actor}</td>
                  <td {...stylex.props(s.cell)}>{e.detail}</td>
                  <td {...stylex.props(s.cell)}>
                    <Badge tone={e.outcome === 'ok' ? 'good' : 'bad'}>{e.outcome === 'ok' ? 'Done' : 'Blocked'}</Badge>
                  </td>
                  <td {...stylex.props(s.cell, s.nowrap)}>{versions(e)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </Shell>
  )
}
