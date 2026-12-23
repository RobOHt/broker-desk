import { Clock, Effect, Result, Schema } from 'effect'
import { AlreadyResolved, InvalidInput, LimitReached, NotFound, ReasonRequired, UnknownBroker } from '../errors'
import {
  CallId,
  CallRow,
  FlagRow,
  type BoundSchedule,
  type BrokerId,
  type CallDetail,
  type CallSummary,
  type Channel,
  type Flag,
  type FlagId,
} from '../model'
import { BROKERS } from '../chats'
import { camelRow, record } from '../desk'
import { maskPii } from '../privacy'
import { SqlDb, type SqlExecutor } from '../sql'
import { evaluateCall, parseTranscript, scoreFlags } from './engine'
import { SAMPLE_CALLS } from './samples'

export const MAX_CALLS = 60

const callFromRow = Schema.decodeUnknownSync(CallRow)
const flagFromRow = Schema.decodeUnknownSync(FlagRow)
const callId = Schema.decodeUnknownSync(CallId)

export interface NewCall {
  readonly filename: string
  readonly province: string
  readonly brokerName: string
  readonly customerName: string
  readonly channel: Channel
  readonly transcript: string
  readonly schedule: BoundSchedule | null
}

function insertCall(db: SqlExecutor, now: string, input: NewCall): CallId {
  const id = callId(crypto.randomUUID())
  const turns = parseTranscript(maskPii(input.transcript).text)
  const findings = evaluateCall(turns, input.channel, input.schedule)
  db.exec(
    `INSERT INTO calls (id, filename, province, broker_name, customer_name, channel, turns, schedule, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    input.filename,
    input.province,
    input.brokerName,
    input.customerName,
    input.channel,
    JSON.stringify(turns),
    JSON.stringify(input.schedule),
    now,
  )
  for (const { rule, hit } of findings) {
    db.exec(
      `INSERT INTO flags (id, call_id, rule_id, lens, severity, title, detail, better, citation_id, turn_index, gap, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open')`,
      crypto.randomUUID(),
      id,
      rule.id,
      rule.lens,
      rule.severity,
      rule.title,
      rule.detail,
      rule.better,
      rule.citationId,
      hit.turn?.index ?? null,
      JSON.stringify(hit.gap ?? null),
    )
  }
  record(db, now, {
    threadId: null,
    actor: 'Peter',
    event: 'CALL_SCORED',
    detail: `${input.filename}: ${findings.length} ${findings.length === 1 ? 'problem' : 'problems'} found.`,
  })
  return id
}

/** Example calls go through the same engine as everything else. No score is typed in by hand. */
export function initPeter(db: SqlExecutor, now: Date): void {
  db.transaction(() => {
    if (db.exec('SELECT id FROM calls LIMIT 1').length > 0) return
    for (const sample of [...SAMPLE_CALLS].reverse()) insertCall(db, now.toISOString(), sample)
  })
}

function readCall(db: SqlExecutor, id: string): Result.Result<CallDetail, NotFound> {
  const row = db.exec('SELECT * FROM calls WHERE id = ?', id)[0]
  if (row === undefined) return Result.fail(new NotFound({ message: 'That call does not exist.' }))
  const { schedule, ...call } = callFromRow(camelRow(row))
  const flags = db.exec('SELECT * FROM flags WHERE call_id = ? ORDER BY seq', id).map((r) => flagFromRow(camelRow(r)))
  return Result.succeed({ ...call, flags, scheduleProvided: schedule !== null, score: scoreFlags(flags) })
}

/** Reads only the columns the list needs, not whole transcripts. */
export const listCalls = Effect.gen(function* () {
  const db = yield* SqlDb
  const flags = new Map<string, Array<Pick<Flag, 'ruleId' | 'lens' | 'severity' | 'status'>>>()
  for (const row of db.exec('SELECT call_id, rule_id, lens, severity, status FROM flags')) {
    const key = String(row.call_id)
    const list = flags.get(key) ?? []
    list.push(camelRow(row) as Pick<Flag, 'ruleId' | 'lens' | 'severity' | 'status'>)
    flags.set(key, list)
  }
  const calls = db
    .exec('SELECT id, filename, province, broker_name, customer_name, channel, created_at FROM calls ORDER BY seq DESC LIMIT ?', MAX_CALLS)
    .map((row) => ({ ...camelRow(row), score: scoreFlags(flags.get(String(row.id)) ?? []) }) as unknown as CallSummary)
  return { calls }
}).pipe(Effect.withSpan('Peter.listCalls'))

export const getCall = (input: { readonly callId: CallId }) =>
  Effect.gen(function* () {
    const db = yield* SqlDb
    return yield* Effect.fromResult(readCall(db, input.callId))
  }).pipe(Effect.withSpan('Peter.getCall'))

export const scoreCall = (input: NewCall) =>
  Effect.gen(function* () {
    const db = yield* SqlDb
    const now = new Date(yield* Clock.currentTimeMillis).toISOString()
    return yield* Effect.fromResult(
      db.transaction((): Result.Result<CallDetail, LimitReached | InvalidInput | NotFound> => {
        if (!parseTranscript(input.transcript).some((t) => t.speaker === 'broker')) {
          return Result.fail(new InvalidInput({ message: 'Start each line with "Customer:" or "Broker:" so Peter knows who is talking.' }))
        }
        const count = Number(db.exec('SELECT COUNT(*) AS n FROM calls')[0]?.n ?? 0)
        if (count >= MAX_CALLS) return Result.fail(new LimitReached({ message: 'This demo has too many calls. It clears itself after a day without use.' }))
        return readCall(db, insertCall(db, now, input))
      }),
    )
  }).pipe(Effect.withSpan('Peter.scoreCall'))

export const resolveFlag = (input: {
  readonly flagId: FlagId
  readonly brokerId: BrokerId
  readonly decision: 'fixed' | 'overridden'
  readonly note: string
}) =>
  Effect.gen(function* () {
    const db = yield* SqlDb
    const now = new Date(yield* Clock.currentTimeMillis).toISOString()
    return yield* Effect.fromResult(
      db.transaction((): Result.Result<CallDetail, NotFound | UnknownBroker | ReasonRequired | AlreadyResolved> => {
        const broker = BROKERS.find((b) => b.id === input.brokerId)
        if (broker === undefined) return Result.fail(new UnknownBroker({ message: 'That broker is not on this team.' }))
        const row = db.exec('SELECT * FROM flags WHERE id = ?', input.flagId)[0]
        if (row === undefined) return Result.fail(new NotFound({ message: 'That problem does not exist.' }))
        const flag = flagFromRow(camelRow(row))
        const note = input.note.trim()
        if (input.decision === 'overridden' && note.length < 6) {
          return Result.fail(new ReasonRequired({ message: 'Write a short reason before you mark this as not a problem.' }))
        }
        const changed = db.exec(
          `UPDATE flags SET status = ?, note = ?, resolved_by = ?, resolved_at = ?
           WHERE id = ? AND status = 'open' RETURNING id`,
          input.decision,
          note === '' ? null : note,
          broker.name,
          now,
          flag.id,
        )
        if (changed.length !== 1) return Result.fail(new AlreadyResolved({ message: 'Someone already closed this one.' }))
        record(db, now, {
          threadId: null,
          actor: broker.name,
          event: input.decision === 'fixed' ? 'PROBLEM_FIXED' : 'PROBLEM_OVERRIDDEN',
          detail: `${input.decision === 'fixed' ? 'Marked as fixed' : 'Marked as not a problem'}: ${flag.title}.${note === '' ? '' : ` Note: ${note}`}`,
        })
        return readCall(db, flag.callId)
      }),
    )
  }).pipe(Effect.withSpan('Peter.resolveFlag'))
