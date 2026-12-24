import * as stylex from '@stylexjs/stylex'
import { useState } from 'react'
import type { CustomerRecord, ProfileField, ServiceRequest } from '../../domain/model'
import { colors } from '../../styles/tokens.stylex'
import { Badge, Button, Card, TextArea, type Tone } from '../ui'

const s = stylex.create({
  list: { listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 12 },
  label: { fontSize: 14, color: colors.muted },
  value: { margin: 0, whiteSpace: 'pre-line', overflowWrap: 'anywhere' },
  top: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, fontWeight: 600, fontSize: 15 },
  line: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  buttons: { display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 },
})

const STATUS: Record<ServiceRequest['status'], { label: string; tone: Tone }> = {
  pending: { label: 'Waiting', tone: 'warn' },
  approved: { label: 'Approved', tone: 'good' },
  declined: { label: 'Declined', tone: 'bad' },
}

type Decide = (id: string, decision: 'approve' | 'decline', detail: string) => void

type Edit = (field: string, value: string) => Promise<boolean>

/** Requests and what is on file. With `onRequest` and `onEdit` the reader is a broker and can decide and correct it. */
export function RecordCards({ record, onRequest, onEdit }: { record: CustomerRecord; onRequest?: Decide; onEdit?: Edit }) {
  return (
    <>
      {record.requests.length > 0 && (
        <Card title="Requests">
          <ul {...stylex.props(s.list)}>
            {record.requests.map((request) => (
              <li key={request.id}>
                <span {...stylex.props(s.top)}>
                  {request.summary}
                  <Badge tone={STATUS[request.status].tone}>{STATUS[request.status].label}</Badge>
                </span>
                {request.status === 'pending' && onRequest !== undefined ? <Decision request={request} onRequest={onRequest} /> : <p {...stylex.props(s.value)}>{request.detail}</p>}
                <span {...stylex.props(s.label)}>
                  {request.id}
                  {request.resolvedBy !== null && `, ${request.resolvedBy}`}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card title="On file">
        <ul {...stylex.props(s.list)}>
          {record.profile.map((f) => (
            <li key={f.field}>
              <Line field={f} {...(onEdit === undefined ? {} : { onEdit })} />
            </li>
          ))}
        </ul>
      </Card>
    </>
  )
}

function Line({ field, onEdit }: { field: ProfileField; onEdit?: Edit }) {
  const [draft, setDraft] = useState<string | null>(null)
  const [isSaving, setSaving] = useState(false)
  const save = async () => {
    if (draft === null || onEdit === undefined) return
    setSaving(true)
    if (await onEdit(field.field, draft)) setDraft(null)
    setSaving(false)
  }
  if (draft !== null) {
    return (
      <>
        <TextArea label={field.label} rows={2} maxLength={400} value={draft} autoFocus onChange={(e) => setDraft(e.target.value)} />
        <div {...stylex.props(s.buttons)}>
          <Button kind="primary" disabled={isSaving} onClick={() => void save()}>Save</Button>
          <Button disabled={isSaving} onClick={() => setDraft(null)}>Cancel</Button>
        </div>
      </>
    )
  }
  return (
    <div {...stylex.props(s.line)}>
      <div>
        <span {...stylex.props(s.label)}>{field.label}</span>
        <p {...stylex.props(s.value)}>{field.value === '' ? 'Nothing yet' : field.value}</p>
      </div>
      {onEdit !== undefined && <Button aria-label={`Edit ${field.label.toLowerCase()}`} onClick={() => setDraft(field.value)}>Edit</Button>}
    </div>
  )
}

function Decision({ request, onRequest }: { request: ServiceRequest; onRequest: Decide }) {
  const [detail, setDetail] = useState(request.detail)
  return (
    <>
      <TextArea label="Save this to the profile" rows={2} maxLength={200} value={detail} onChange={(e) => setDetail(e.target.value)} />
      <div {...stylex.props(s.buttons)}>
        <Button kind="primary" disabled={detail.trim() === ''} onClick={() => onRequest(request.id, 'approve', detail)}>Approve</Button>
        <Button onClick={() => onRequest(request.id, 'decline', '')}>Decline</Button>
      </div>
    </>
  )
}
