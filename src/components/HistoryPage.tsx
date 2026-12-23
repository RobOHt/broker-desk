import * as stylex from '@stylexjs/stylex'
import { useState } from 'react'
import type { AuditEvent } from '../domain/model'
import { call } from '../lib/api'
import { colors, media } from '../styles/tokens.stylex'
import { Shell } from './Shell'
import { Badge, Button, Card, ErrorBar, type PageError } from './ui'

const s = stylex.create({
  top: { display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 14 },
  text: { margin: 0, color: colors.muted },
  scroll: { overflowX: 'auto' },
  // On a phone each row becomes a small block. The roles keep it a table for screen readers.
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 15, display: { default: 'table', [media.phone]: 'block' } },
  head: { display: { default: 'table-header-group', [media.phone]: 'none' } },
  body: { display: { default: 'table-row-group', [media.phone]: 'block' } },
  row: {
    display: { default: 'table-row', [media.phone]: 'grid' },
    gridTemplateColumns: '1fr auto',
    columnGap: 10,
    rowGap: 2,
    paddingBlock: { default: 0, [media.phone]: 12 },
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: colors.border,
  },
  cell: {
    textAlign: 'left',
    verticalAlign: 'top',
    paddingBlock: { default: 9, [media.phone]: 0 },
    paddingRight: { default: 14, [media.phone]: 0 },
  },
  when: { order: { default: 0, [media.phone]: 3 }, color: { default: colors.text, [media.phone]: colors.muted }, fontSize: { default: 15, [media.phone]: 13 } },
  who: { fontWeight: { default: 400, [media.phone]: 650 } },
  what: { order: { default: 0, [media.phone]: 2 }, gridColumn: '1 / -1' },
  result: { justifySelf: 'end' },
  version: { justifySelf: 'end', order: { default: 0, [media.phone]: 4 }, color: { default: colors.text, [media.phone]: colors.muted }, fontSize: { default: 15, [media.phone]: 13 } },
  phoneOnly: { display: { default: 'none', [media.phone]: 'inline' } },
  nowrap: { whiteSpace: 'nowrap' },
})

const time = new Intl.DateTimeFormat('en-CA', { dateStyle: 'medium', timeStyle: 'medium' })

function versions(e: AuditEvent): string {
  if (e.versionAfter === null) return ''
  return e.versionBefore === null || e.versionBefore === e.versionAfter ? `${e.versionAfter}` : `${e.versionBefore} to ${e.versionAfter}`
}

export function HistoryPage({ total, events }: { total: number; events: ReadonlyArray<AuditEvent> }) {
  const [error, setError] = useState<PageError | null>(null)

  const download = async () => {
    const reply = await call('exportAudit', {})
    setError(reply.ok ? null : { message: reply.message, at: undefined })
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
        <div {...stylex.props(s.scroll)}>
          <table role="table" {...stylex.props(s.table)}>
            <thead role="rowgroup" {...stylex.props(s.head)}>
              <tr role="row" {...stylex.props(s.row)}>
                {['When', 'Who', 'What', 'Result', 'Version'].map((h) => (
                  <th key={h} role="columnheader" scope="col" {...stylex.props(s.cell)}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody role="rowgroup" {...stylex.props(s.body)}>
              {events.map((e) => (
                <tr key={e.seq} role="row" {...stylex.props(s.row)}>
                  <td role="cell" {...stylex.props(s.cell, s.nowrap, s.when)}>{time.format(new Date(e.createdAt))}</td>
                  <td role="cell" {...stylex.props(s.cell, s.nowrap, s.who)}>{e.actor}</td>
                  <td role="cell" {...stylex.props(s.cell, s.what)}>{e.detail}</td>
                  <td role="cell" {...stylex.props(s.cell, s.result)}>
                    <Badge tone={e.outcome === 'ok' ? 'good' : 'bad'}>{e.outcome === 'ok' ? 'Done' : 'Blocked'}</Badge>
                  </td>
                  <td role="cell" {...stylex.props(s.cell, s.nowrap, s.version)}>
                    {e.versionAfter !== null && <span {...stylex.props(s.phoneOnly)}>Version </span>}
                    {versions(e)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <ErrorBar error={error} onClose={() => setError(null)} />
    </Shell>
  )
}
