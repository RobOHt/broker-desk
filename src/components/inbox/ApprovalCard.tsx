import * as stylex from '@stylexjs/stylex'
import { useState } from 'react'
import type { Approval, Citation } from '../../domain/model'
import { colors } from '../../styles/tokens.stylex'
import { Button, Card, TextArea } from '../ui'

const s = stylex.create({
  reason: { marginTop: 0, color: colors.muted },
  buttons: { display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  source: { marginTop: 12, fontSize: 14 },
  link: { color: colors.broker },
  excerpt: { marginBlock: 6, color: colors.muted },
})

export function ApprovalCard(props: {
  approval: Approval
  citations: ReadonlyArray<Citation>
  onResolve: (decision: 'approve' | 'reject', body: string) => void
}) {
  const [body, setBody] = useState(props.approval.body)
  const sources = props.citations.filter((c) => props.approval.citationIds.includes(c.id))
  return (
    <Card title="Ava wrote a draft for you to check">
      <p {...stylex.props(s.reason)}>{props.approval.reason}</p>
      <TextArea label="Draft (you can change it)" rows={4} maxLength={1000} value={body} onChange={(e) => setBody(e.target.value)} />
      <div {...stylex.props(s.buttons)}>
        <Button kind="primary" disabled={body.trim() === ''} onClick={() => props.onResolve('approve', body)}>Approve and send</Button>
        <Button onClick={() => props.onResolve('reject', body)}>Throw away</Button>
      </div>
      {sources.map((c) => (
        <details key={c.id} {...stylex.props(s.source)}>
          <summary>Rule: {c.title}</summary>
          <p {...stylex.props(s.excerpt)}>{c.brokerTakeaway}</p>
          <a href={c.officialUrl} target="_blank" rel="noreferrer" {...stylex.props(s.link)}>{c.code}</a>
        </details>
      ))}
    </Card>
  )
}
