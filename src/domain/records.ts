import { Schema } from 'effect'
import { DOCUMENTS } from './decide'
import { ServiceRequest, type CustomerRecord, type ProfileField, type ThreadId } from './model'
import type { SqlExecutor } from './sql'

/* What the brokerage has on file, and the requests that change it. All of it runs inside a caller's transaction. */

const requestFromRow = Schema.decodeUnknownSync(ServiceRequest)

/** Signed-in customers have one profile for all their chats. An example chat has its own. */
export function customerKey(db: SqlExecutor, threadId: string): string {
  const customer = db.exec('SELECT customer_id FROM threads WHERE id = ?', threadId)[0]?.customer_id
  return typeof customer === 'string' ? customer : threadId
}

const LABELS = {
  address: 'Address',
  contact: 'Phone or email',
  vehicles: 'Cars',
  drivers: 'Other drivers',
  payment: 'Payments',
  policy: 'Policy',
} as const
type Field = keyof typeof LABELS

/** Which part of the profile a request changes, and how. Lists have one item per line. */
const EFFECTS: Readonly<Record<string, { readonly field: Field; readonly how: 'replace' | 'add' | 'remove' }>> = {
  'Change the address': { field: 'address', how: 'replace' },
  'Add a car': { field: 'vehicles', how: 'add' },
  'Add a driver': { field: 'drivers', how: 'add' },
  'Remove a driver': { field: 'drivers', how: 'remove' },
  'Change the payment date or method': { field: 'payment', how: 'replace' },
  'Update contact details': { field: 'contact', how: 'replace' },
  'Ask a broker about cancelling': { field: 'policy', how: 'replace' },
}

export function readRecord(db: SqlExecutor, key: string, covers: string): CustomerRecord {
  const saved = new Map(db.exec('SELECT field, value, updated_at FROM profile WHERE customer_key = ?', key).map((row) => [String(row.field), row]))
  const starting: Partial<Record<Field, string>> = { vehicles: covers }
  const profile = (Object.keys(LABELS) as Array<Field>).map((field): ProfileField => {
    const row = saved.get(field)
    return {
      field,
      label: LABELS[field],
      value: row === undefined ? (starting[field] ?? '') : String(row.value),
      updatedAt: row === undefined ? null : String(row.updated_at),
    }
  })
  const requests = db
    .exec(
      `SELECT id, thread_id AS threadId, summary, detail, status, resolved_by AS resolvedBy, created_at AS createdAt, resolved_at AS resolvedAt
       FROM requests WHERE customer_key = ? ORDER BY seq DESC LIMIT 50`,
      key,
    )
    .map((row) => requestFromRow(row))
  return { profile, requests }
}

export function fileRequest(db: SqlExecutor, now: string, threadId: ThreadId, request: { readonly ticketId: string; readonly summary: string; readonly detail?: string | undefined }): void {
  db.exec(
    `INSERT INTO requests (id, thread_id, customer_key, summary, detail, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)`,
    request.ticketId,
    threadId,
    customerKey(db, threadId),
    request.summary,
    request.detail ?? '',
    now,
  )
}

function writeField(db: SqlExecutor, now: string, key: string, field: Field, value: string): void {
  db.exec(
    `INSERT INTO profile (customer_key, field, value, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (customer_key, field) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    key,
    field,
    value,
    now,
  )
}

const isField = (field: string): field is Field => Object.hasOwn(LABELS, field)

/** A broker's own correction. Null when that line does not exist, otherwise its name. */
export function editField(db: SqlExecutor, now: string, key: string, field: string, value: string): string | null {
  if (!isField(field)) return null
  // One item per line, without blank ones.
  writeField(db, now, key, field, value.split('\n').map((line) => line.trim()).filter((line) => line !== '').join('\n'))
  return LABELS[field]
}

/** Writes the approved change and says what is on file now. */
export function applyToProfile(db: SqlExecutor, now: string, key: string, summary: string, detail: string, covers: string): string {
  const effect = EFFECTS[summary]
  if (effect === undefined) return ''
  const before = readRecord(db, key, covers).profile.find((f) => f.field === effect.field)?.value ?? ''
  const lines = before.split('\n').filter((line) => line !== '')
  const wanted = detail.toLowerCase()
  const value =
    effect.how === 'replace'
      ? effect.field === 'policy' ? `Cancellation approved: ${detail}` : detail
      : effect.how === 'add'
        ? [...lines.filter((line) => line.toLowerCase() !== wanted), detail].join('\n')
        : lines.filter((line) => !line.toLowerCase().includes(wanted) && !wanted.includes(line.toLowerCase())).join('\n')
  writeField(db, now, key, effect.field, value)
  return `${LABELS[effect.field]} on file: ${value === '' ? 'none' : value.replaceAll('\n', ', ')}.`
}

/** A second ping while the first is unseen only updates the reason. */
export function ping(db: SqlExecutor, now: string, threadId: string, reason: string): void {
  const changed = db.exec('UPDATE pings SET reason = ? WHERE thread_id = ? AND seen_at IS NULL RETURNING seq', reason, threadId)
  if (changed.length === 0) db.exec('INSERT INTO pings (thread_id, reason, created_at) VALUES (?, ?, ?)', threadId, reason, now)
}

export const seePings = (db: SqlExecutor, now: string, threadId: string): void => {
  db.exec('UPDATE pings SET seen_at = ? WHERE thread_id = ? AND seen_at IS NULL', now, threadId)
}

export function openPing(db: SqlExecutor, threadId: string): string | null {
  const reason = db.exec('SELECT reason FROM pings WHERE thread_id = ? AND seen_at IS NULL ORDER BY seq DESC LIMIT 1', threadId)[0]?.reason
  return typeof reason === 'string' ? reason : null
}

/** A document request a broker has not handled yet. */
export function openDocuments(db: SqlExecutor, threadId: string): string | null {
  const id = db.exec(`SELECT id FROM requests WHERE customer_key = ? AND summary = ? AND status = 'pending' ORDER BY seq DESC LIMIT 1`, customerKey(db, threadId), DOCUMENTS)[0]?.id
  return typeof id === 'string' ? id : null
}

export function summaryExtras(db: SqlExecutor, threadId: string): { title: string | null; pendingRequest: string | null; ping: string | null } {
  const title = db.exec(`SELECT body FROM messages WHERE thread_id = ? AND sender = 'customer' ORDER BY seq LIMIT 1`, threadId)[0]?.body
  const pending = db.exec(`SELECT summary FROM requests WHERE thread_id = ? AND status = 'pending' ORDER BY seq DESC LIMIT 1`, threadId)[0]?.summary
  return { title: typeof title === 'string' ? title : null, pendingRequest: typeof pending === 'string' ? pending : null, ping: openPing(db, threadId) }
}
