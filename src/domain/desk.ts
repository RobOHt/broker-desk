import { Clock, Context, Effect, Result, Schema } from 'effect'
import { afterBroker, buildPrompt, describeCustomer, groundedDetail, type AiChoice, type AiPrompt } from './ava-ai'
import { BROKERS, STARTING_CHATS, templateById, type ChatTemplate } from './chats'
import { EDWARD_CITATIONS } from './edward-citations'
import { aiMayHelp, avaMaySend, pickUp, couldNotAnswer, decideFromAi, decideInbound, transition, type DecideContext, type Decision } from './decide'
import {
  AlreadyResolved,
  CustomerOptedOut,
  LimitReached,
  NotFound,
  NotYourChat,
  UnknownBroker,
  VersionConflict,
} from './errors'
import {
  ApprovalRow,
  AuditEvent,
  Broker as BrokerSchema,
  Draft,
  Message,
  ThreadId,
  ThreadRow,
  type Approval,
  type ApprovalId,
  type Broker,
  type BrokerId,
  type Channel,
  type RequestState,
  type Thread,
  type ThreadState,
  type ThreadView,
  type WorkspaceView,
} from './model'
import { maskPii } from './privacy'
import { applyToProfile, customerKey, editField, fileRequest, openDocuments, openPing, ping, readRecord, seePings, summaryExtras } from './records'
import { SCENARIOS } from './scenarios'
import { migrate, SqlDb, type SqlExecutor, type SqlRow } from './sql'

/** How long Ava "types" before her reply goes out. Long enough to click Take over. */
export const TYPING_MS = 3500
/** Slower in the open chats, so a person has time to step in. */
export const OPEN_CHAT_TYPING_MS = 9000
/** How long the AI may think. After this Ava says she can't answer and pings a broker. */
export const AI_DEADLINE_MS = 14_000
/** How long Ava "types" a reply the AI wrote. */
export const AI_TYPING_MS = 7000
/** AI answers per visitor per day. After that Ava pings a broker instead. */
export const AI_TURNS_PER_DAY = 60
export const MAX_THREADS = 80
const MAX_MESSAGES_PER_THREAD = 200

/** Off by default, so the examples and the tests never depend on a model. The server turns it on when it has a key. */
export const AiEnabled = Context.Reference<boolean>('broker-desk/AiEnabled', { defaultValue: () => false })

/* ------------------------------------------------------------------ *
 * Small storage helpers. All of them run inside a caller's transaction.
 * ------------------------------------------------------------------ */

export const camelRow = (row: SqlRow): SqlRow =>
  Object.fromEntries(
    Object.entries(row).map(([key, value]) => [key.replace(/_([a-z])/g, (_m, c: string) => c.toUpperCase()), value]),
  )

const threadFromRow = Schema.decodeUnknownSync(ThreadRow)
const approvalFromRow = Schema.decodeUnknownSync(ApprovalRow)
const messageFromRow = Schema.decodeUnknownSync(Message)
const draftFromRow = Schema.decodeUnknownSync(Draft)
const eventFromRow = Schema.decodeUnknownSync(AuditEvent)
const brokerFromRow = Schema.decodeUnknownSync(BrokerSchema)
const threadId = Schema.decodeUnknownSync(ThreadId)

export interface Entry {
  readonly threadId: string | null
  readonly actor: string
  readonly event: string
  readonly outcome?: 'ok' | 'blocked'
  readonly detail: string
  readonly before?: number
  readonly after?: number
}

export function record(db: SqlExecutor, now: string, entry: Entry): void {
  db.exec(
    `INSERT INTO audit_events (thread_id, actor, event, outcome, detail, version_before, version_after, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    entry.threadId,
    entry.actor,
    entry.event,
    entry.outcome ?? 'ok',
    entry.detail,
    entry.before ?? null,
    entry.after ?? null,
    now,
  )
}

function addMessage(
  db: SqlExecutor,
  now: string,
  message: {
    readonly thread: Pick<Thread, 'id'>
    readonly channel: Channel
    readonly sender: Message['sender']
    readonly senderName: string
    readonly body: string
    readonly note?: string | null
  },
): void {
  db.exec(
    `INSERT INTO messages (id, thread_id, channel, sender, sender_name, body, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    crypto.randomUUID(),
    message.thread.id,
    message.channel,
    message.sender,
    message.senderName,
    message.body,
    message.note ?? null,
    now,
  )
}

function addApproval(
  db: SqlExecutor,
  now: string,
  thread: Pick<Thread, 'id'>,
  approval: { channel: Channel; body: string; reason: string; citationIds: ReadonlyArray<string> },
): void {
  db.exec(
    `INSERT INTO approvals (id, thread_id, channel, body, reason, citation_ids, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`,
    crypto.randomUUID(),
    thread.id,
    approval.channel,
    approval.body,
    approval.reason,
    JSON.stringify(approval.citationIds),
    now,
  )
}

function findThread(db: SqlExecutor, id: string): Result.Result<Thread, NotFound> {
  const row = db.exec('SELECT * FROM threads WHERE id = ?', id)[0]
  return row === undefined
    ? Result.fail(new NotFound({ message: 'That chat does not exist.' }))
    : Result.succeed(threadFromRow(camelRow(row)))
}

/**
 * The only place that changes a chat. It always moves the version forward by one,
 * and only from the version the caller read.
 */
function saveThread(
  db: SqlExecutor,
  now: string,
  thread: Thread,
  change: { readonly state?: ThreadState; readonly request?: RequestState },
): Thread {
  const next = { ...thread, ...change, version: thread.version + 1, updatedAt: now }
  const rows = db.exec(
    `UPDATE threads SET state = ?, request = ?, version = ?, updated_at = ?
     WHERE id = ? AND version = ? RETURNING id`,
    JSON.stringify(next.state),
    JSON.stringify(next.request),
    next.version,
    now,
    thread.id,
    thread.version,
  )
  // Reads and writes share one transaction, so this cannot happen. If it does, roll back.
  if (rows.length !== 1) throw new Error(`Lost update on ${thread.id} at version ${thread.version}`)
  return next
}

function checkVersion(thread: Thread, expected: number): Result.Result<Thread, VersionConflict> {
  return thread.version === expected
    ? Result.succeed(thread)
    : Result.fail(
        new VersionConflict({
          expected,
          actual: thread.version,
          message: `Someone changed this chat first. You had version ${expected}, it is now ${thread.version}.`,
        }),
      )
}

export const listBrokers = (db: SqlExecutor): ReadonlyArray<Broker> => db.exec('SELECT * FROM brokers ORDER BY rowid').map((row) => brokerFromRow(row))

export function saveBroker(db: SqlExecutor, broker: Broker): void {
  db.exec(
    `INSERT INTO brokers (id, name, licence, role) VALUES (?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET name = excluded.name, licence = excluded.licence, role = excluded.role`,
    broker.id,
    broker.name,
    broker.licence,
    broker.role,
  )
}

function findBroker(db: SqlExecutor, id: BrokerId): Result.Result<Broker, UnknownBroker> {
  const row = db.exec('SELECT * FROM brokers WHERE id = ?', id)[0]
  return row === undefined
    ? Result.fail(new UnknownBroker({ message: 'That broker is not on this team.' }))
    : Result.succeed(brokerFromRow(row))
}

const optedOut = () => new CustomerOptedOut({ message: 'This customer opted out. Messages can’t be sent.' })

function refuse<E extends { readonly message: string }>(
  db: SqlExecutor,
  now: string,
  thread: Thread,
  actor: string,
  event: string,
  error: E,
): Result.Result<never, E> {
  record(db, now, {
    threadId: thread.id,
    actor,
    event,
    outcome: 'blocked',
    detail: error.message,
    before: thread.version,
    after: thread.version,
  })
  return Result.fail(error)
}

function viewThread(db: SqlExecutor, thread: Thread): ThreadView {
  const rows = (table: string, limit: number) =>
    db
      .exec(`SELECT * FROM (SELECT * FROM ${table} WHERE thread_id = ? ORDER BY seq DESC LIMIT ?) ORDER BY seq`, thread.id, limit)
      .map(camelRow)
  return {
    thread,
    messages: rows('messages', MAX_MESSAGES_PER_THREAD).map((r) => messageFromRow(r)),
    drafts: rows('drafts', 50).map((r) => draftFromRow(r)),
    approvals: rows('approvals', 50).map((r) => approvalFromRow(r)),
    events: rows('audit_events', 100).map((r) => eventFromRow(r)),
    ping: openPing(db, thread.id),
    record: readRecord(db, customerKey(db, thread.id), thread.policy.covers),
  }
}

/**
 * Runs one command as one transaction. The body reads, decides and writes with no
 * gap in between. A refusal still commits, so it is in the log. A throw rolls back
 * everything and surfaces as a defect, not as an expected error.
 */
const command = <A, E>(
  name: string,
  body: (db: SqlExecutor, now: Date, aiEnabled: boolean) => Result.Result<A, E>,
): Effect.Effect<A, E, SqlDb> =>
  Effect.gen(function* () {
    const db = yield* SqlDb
    const aiEnabled = yield* AiEnabled
    const now = new Date(yield* Clock.currentTimeMillis)
    return yield* Effect.fromResult(db.transaction(() => body(db, now, aiEnabled)))
  }).pipe(Effect.withSpan(`Desk.${name}`))

/* ------------------------------------------------------------------ *
 * Set up
 * ------------------------------------------------------------------ */

export function openChat(db: SqlExecutor, now: Date, template: ChatTemplate, scenarioId: string | null, customerId: string | null = null): Thread {
  const at = now.toISOString()
  const thread: Thread = {
    id: threadId(crypto.randomUUID()),
    customerName: template.customerName,
    channel: template.channel,
    scenarioId,
    state: template.state,
    request: template.request(now),
    policy: template.policy,
    version: 1,
    createdAt: at,
    updatedAt: at,
  }
  db.exec(
    `INSERT INTO threads (id, customer_name, channel, scenario_id, customer_id, state, request, policy, version, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    thread.id,
    thread.customerName,
    thread.channel,
    scenarioId,
    customerId,
    JSON.stringify(thread.state),
    JSON.stringify(thread.request),
    JSON.stringify(thread.policy),
    thread.version,
    at,
    at,
  )
  for (const m of template.messages(thread.request)) addMessage(db, at, { thread, channel: template.channel, ...m })
  if (template.approval !== undefined) addApproval(db, at, thread, { channel: template.channel, ...template.approval })
  record(db, at, { threadId: thread.id, actor: 'System', event: 'CHAT_OPENED', detail: customerId === null ? 'Example chat created.' : 'Chat opened.', after: 1 })
  return thread
}

/** Called once when the database opens, never per request. */
export function initDesk(db: SqlExecutor, now: Date): void {
  db.transaction(() => {
    migrate(db)
    for (const broker of BROKERS) saveBroker(db, broker)
    if (db.exec('SELECT id FROM threads LIMIT 1').length > 0) return
    for (const template of STARTING_CHATS) openChat(db, now, template, null)
  })
}

/* ------------------------------------------------------------------ *
 * Reads
 * ------------------------------------------------------------------ */

export function viewWorkspace(db: SqlExecutor, where = '1 = 1', ...params: ReadonlyArray<string>): WorkspaceView {
  const rows = db.exec(
    `SELECT *, (SELECT body FROM messages WHERE thread_id = threads.id AND sender <> 'system' ORDER BY seq DESC LIMIT 1) AS last_message
     FROM threads WHERE ${where} ORDER BY updated_at DESC, rowid DESC LIMIT ?`,
    ...params,
    MAX_THREADS,
  )
  return {
    brokers: listBrokers(db),
    citations: EDWARD_CITATIONS,
    threads: rows.map((row) => {
      const t = threadFromRow(camelRow(row))
      return {
        id: t.id,
        customerName: t.customerName,
        covers: t.policy.covers,
        scenarioId: t.scenarioId,
        state: t.state,
        version: t.version,
        updatedAt: t.updatedAt,
        lastMessage: typeof row.last_message === 'string' ? row.last_message : null,
        ...summaryExtras(db, t.id),
      }
    }),
  }
}

export const getWorkspace = Effect.gen(function* () {
  return viewWorkspace(yield* SqlDb)
}).pipe(Effect.withSpan('Desk.getWorkspace'))

export const getThread = (input: { readonly threadId: ThreadId }) =>
  command('getThread', (db) => Result.map(findThread(db, input.threadId), (t) => viewThread(db, t)))

export const auditLog = Effect.gen(function* () {
  const db = yield* SqlDb
  const total = Number(db.exec('SELECT COUNT(*) AS n FROM audit_events')[0]?.n ?? 0)
  const events = db.exec('SELECT * FROM audit_events ORDER BY seq DESC LIMIT 150').map((r) => eventFromRow(camelRow(r)))
  return { total, events }
}).pipe(Effect.withSpan('Desk.auditLog'))

/** Every event, oldest first. Nothing is cut off. */
export const exportAudit = Effect.gen(function* () {
  const db = yield* SqlDb
  const now = new Date(yield* Clock.currentTimeMillis).toISOString()
  const events = db.exec('SELECT * FROM audit_events ORDER BY seq').map((r) => eventFromRow(camelRow(r)))
  return { exportedAt: now, total: events.length, events }
}).pipe(Effect.withSpan('Desk.exportAudit'))

/* ------------------------------------------------------------------ *
 * Commands
 * ------------------------------------------------------------------ */

export const startScenario = (input: { readonly scenarioId: string }) =>
  command('startScenario', (db, now): Result.Result<ThreadView, NotFound | LimitReached> => {
    const scenario = SCENARIOS.find((s) => s.id === input.scenarioId)
    if (scenario === undefined) return Result.fail(new NotFound({ message: 'That example does not exist.' }))
    const count = Number(db.exec('SELECT COUNT(*) AS n FROM threads')[0]?.n ?? 0)
    if (count >= MAX_THREADS) {
      return Result.fail(new LimitReached({ message: 'This demo is full. It clears itself after a day without use.' }))
    }
    return Result.succeed(viewThread(db, openChat(db, now, templateById(scenario.chat), scenario.id)))
  })

export const customerMessage = (input: {
  readonly threadId: ThreadId
  readonly channel: Channel
  readonly body: string
}) =>
  command('customerMessage', (db, date, aiEnabled): Result.Result<ThreadView, NotFound | LimitReached> => {
    const now = date.toISOString()
    const found = findThread(db, input.threadId)
    if (Result.isFailure(found)) return Result.fail(found.failure)
    const thread = found.success
    const count = Number(db.exec('SELECT COUNT(*) AS n FROM messages WHERE thread_id = ?', thread.id)[0]?.n ?? 0)
    // Example chats are small. A signed-in customer keeps one chat for longer.
    const customer = db.exec('SELECT customer_id FROM threads WHERE id = ?', thread.id)[0]?.customer_id
    const person = typeof customer === 'string' ? customer : 'visitor'
    if (count >= (person === 'visitor' ? 1 : 5) * MAX_MESSAGES_PER_THREAD) return Result.fail(new LimitReached({ message: 'This chat is full. Start a new one.' }))

    // Mask first. Nothing below ever sees the real number.
    const masked = maskPii(input.body.trim())
    const byRules = decideInbound(
      thread,
      { text: masked.text, pii: masked.found, channel: input.channel },
      decideContext(db, date, thread),
    )

    const forAi = aiEnabled && thread.scenarioId === null && aiMayHelp(byRules)
    const hasTurns = forAi && aiTurnsToday(db, date, person) < AI_TURNS_PER_DAY
    const decision = forAi && !hasTurns ? couldNotAnswer(thread, masked.text) : byRules

    const say = (note: string | null) =>
      addMessage(db, now, {
        thread,
        channel: input.channel,
        sender: 'customer',
        senderName: thread.customerName,
        body: masked.text,
        note,
      })
    const log = (event: string, detail: string, after: Thread, outcome: 'ok' | 'blocked' = 'ok') =>
      record(db, now, { threadId: thread.id, actor: 'Ava', event, detail, outcome, before: thread.version, after: after.version })
    const system = (body: string) =>
      addMessage(db, now, { thread, channel: input.channel, sender: 'system', senderName: 'BrokerDesk', body })

    switch (decision._tag) {
      case 'OptOut': {
        const next = transition(thread.state, { _tag: 'CustomerSaidStop', at: now })
        if (next === null) throw new Error('Opt out was refused')
        say(null)
        const saved = saveThread(db, now, thread, { state: next })
        db.exec(`UPDATE approvals SET status = 'cancelled', resolved_at = ? WHERE thread_id = ? AND status = 'pending'`, now, thread.id)
        system('The customer opted out. Nobody can send them messages now, not Ava and not a broker.')
        log('CUSTOMER_OPTED_OUT', 'STOP received. All sending is off.', saved)
        break
      }
      case 'Silent': {
        say(decision.why)
        const saved = saveThread(db, now, thread, {})
        log('AVA_STAYED_SILENT', decision.why, saved, 'blocked')
        break
      }
      case 'AskBroker': {
        say(null)
        handOff(db, now, thread, input.channel, decision)
        break
      }
      case 'AvaReplies': {
        if (hasTurns) {
          say(null)
          const saved = saveThread(db, now, thread, {})
          // Two messages in a row get one answer that covers both.
          db.exec(`DELETE FROM drafts WHERE thread_id = ? AND status = 'thinking'`, thread.id)
          rebaseDrafts(db, saved)
          startThinking(db, date, saved, input.channel, masked.text)
          db.exec('INSERT INTO ai_turns (who, at) VALUES (?, ?)', person, now)
          log('AVA_ASKED_AI', 'Ava is reading the message.', saved)
          break
        }
        say(decision.note)
        const saved = saveThread(db, now, thread, { request: decision.request })
        if (decision.event === 'REQUEST_FILED' && decision.request._tag === 'Filed') fileRequest(db, now, thread.id, decision.request)
        if (decision.file !== undefined) fileRequest(db, now, thread.id, decision.file)
        if (decision.ping !== undefined) ping(db, now, thread.id, decision.ping)
        rebaseDrafts(db, saved)
        db.exec(
          `INSERT INTO drafts (id, thread_id, channel, body, base_version, status, due_at, created_at)
           VALUES (?, ?, ?, ?, ?, 'typing', ?, ?)`,
          crypto.randomUUID(),
          thread.id,
          input.channel,
          decision.body,
          saved.version,
          new Date(date.getTime() + (thread.scenarioId === null ? OPEN_CHAT_TYPING_MS : TYPING_MS)).toISOString(),
          now,
        )
        log(decision.event, decision.note ?? 'Ava is writing a reply.', saved)
        break
      }
    }
    return Result.map(findThread(db, thread.id), (t) => viewThread(db, t))
  })

function aiTurnsToday(db: SqlExecutor, date: Date, person: string): number {
  const since = new Date(date.getTime() - 24 * 60 * 60 * 1000).toISOString()
  db.exec('DELETE FROM ai_turns WHERE at <= ?', since)
  return Number(db.exec('SELECT COUNT(*) AS n FROM ai_turns WHERE who = ?', person)[0]?.n ?? 0)
}

/** Ava starts on an answer. The server asks the AI right after this is saved. */
function startThinking(db: SqlExecutor, date: Date, thread: Thread, channel: Channel, inbound: string): void {
  db.exec(
    `INSERT INTO drafts (id, thread_id, channel, body, base_version, status, due_at, created_at, inbound)
     VALUES (?, ?, ?, '', ?, 'thinking', ?, ?, ?)`,
    crypto.randomUUID(),
    thread.id,
    channel,
    thread.version,
    new Date(date.getTime() + AI_DEADLINE_MS).toISOString(),
    date.toISOString(),
    inbound,
  )
}

/** Stands in for a customer message when a broker leaves and Ava speaks first. Nobody can type it: messages are trimmed. */
const BROKER_LEFT = ' broker left: '

function decideContext(db: SqlExecutor, now: Date, thread: Pick<Thread, 'id'>): DecideContext {
  const last = db.exec(`SELECT body FROM messages WHERE thread_id = ? AND sender = 'ava' ORDER BY seq DESC LIMIT 1`, thread.id)[0]?.body
  return {
    now,
    newCode: randomCode(),
    newTicket: `CHG-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
    pick: Math.random(),
    lastReply: typeof last === 'string' ? last : null,
    openDocuments: openDocuments(db, thread.id),
  }
}

/** Ava stops and the chat waits for a broker. */
function handOff(db: SqlExecutor, now: string, thread: Thread, channel: Channel, decision: Extract<Decision, { _tag: 'AskBroker' }>): void {
  const next = transition(thread.state, { _tag: 'AvaNeedsHelp', reason: decision.reason })
  if (next === null) throw new Error('Hand off was refused')
  const saved = saveThread(db, now, thread, { state: next })
  if (decision.proposedReply !== null) {
    addApproval(db, now, thread, { channel, body: decision.proposedReply, reason: decision.why, citationIds: decision.citationIds })
  }
  addMessage(db, now, { thread, channel, sender: 'system', senderName: 'BrokerDesk', body: `Ava stopped here. ${decision.why}` })
  record(db, now, {
    threadId: thread.id,
    actor: 'Ava',
    event: 'SENT_TO_BROKER',
    outcome: 'blocked',
    detail: decision.why,
    before: thread.version,
    after: saved.version,
  })
}

/** The AI hears about the cars really on file, not only the first one. */
function promptFor(db: SqlExecutor, thread: Thread, inbound: string): AiPrompt {
  const view = viewThread(db, thread)
  const cars = view.record.profile.find((f) => f.field === 'vehicles')?.value.replaceAll('\n', ', ')
  const prompt = buildPrompt({ ...thread, policy: { ...thread.policy, covers: cars || thread.policy.covers } }, view.messages)
  return inbound.startsWith(BROKER_LEFT) ? afterBroker(prompt, inbound.slice(BROKER_LEFT.length)) : prompt
}

/** Messages waiting for the AI, with exactly what it will be shown. Numbers are already hidden. */
export const pendingTurns = Effect.gen(function* () {
  const db = yield* SqlDb
  return db.exec(`SELECT id, thread_id, inbound FROM drafts WHERE status = 'thinking' ORDER BY seq`).flatMap((row): Array<{ draftId: string; threadId: string; prompt: AiPrompt }> => {
    const found = findThread(db, String(row.thread_id))
    if (Result.isFailure(found) || found.success.state._tag !== 'AvaHandling') return []
    return [{ draftId: String(row.id), threadId: found.success.id, prompt: promptFor(db, found.success, String(row.inbound)) }]
  })
}).pipe(Effect.withSpan('Desk.pendingTurns'))

/** What the look-up tool reads, at the moment Ava asks. */
export const lookUpCustomer = (id: string) =>
  Effect.gen(function* () {
    const found = findThread(yield* SqlDb, id)
    if (Result.isFailure(found)) return 'This chat was deleted.'
    const view = viewThread(yield* SqlDb, found.success)
    return describeCustomer({ record: view.record, policy: found.success.policy })
  }).pipe(Effect.withSpan('Desk.lookUpCustomer'))

/** A broker saw Ava's ping. */
export const seePing = (input: { readonly threadId: ThreadId }) =>
  command('seePing', (db, date): Result.Result<ThreadView, NotFound> => {
    const found = findThread(db, input.threadId)
    if (Result.isFailure(found)) return Result.fail(found.failure)
    seePings(db, date.toISOString(), input.threadId)
    return Result.succeed(viewThread(db, found.success))
  })

export type AiAnswer =
  | { readonly ok: true; readonly choice: AiChoice; readonly model: string; readonly ms: number; /** The tools she used, in words. */ readonly steps?: ReadonlyArray<string> }
  | { readonly ok: false; readonly why: string }

/**
 * The AI answered, failed, or ran out of time. The rules run again here, because the
 * chat may have changed while it was thinking. Its answer is only a suggestion.
 */
export const finishTurn = (draftId: string, answer: AiAnswer) =>
  Effect.gen(function* () {
    const db = yield* SqlDb
    const now = new Date(yield* Clock.currentTimeMillis)
    return db.transaction(() => settleTurn(db, now, draftId, answer))
  }).pipe(Effect.withSpan('Desk.finishTurn'))

function settleTurn(db: SqlExecutor, date: Date, draftId: string, answer: AiAnswer): ThreadId | null {
  // Late or repeated answers find nothing here and change nothing.
  const row = db.exec(`SELECT * FROM drafts WHERE id = ? AND status = 'thinking'`, draftId)[0]
  if (row === undefined) return null
  const now = date.toISOString()
  const draft = draftFromRow(camelRow(row))
  const found = findThread(db, draft.threadId)
  if (Result.isFailure(found)) throw new Error(`Draft ${draftId} has no chat`)
  const thread = found.success
  if (!avaMaySend(thread, draft.baseVersion)) {
    blockDraft(db, now, thread, draft)
    return thread.id
  }

  const text = String(row.inbound)
  const context = decideContext(db, date, thread)
  const theirWords = db.exec(`SELECT body FROM messages WHERE thread_id = ? AND sender = 'customer' ORDER BY seq DESC LIMIT 6`, thread.id).map((m) => m.body).join('\n')
  const fromAi = answer.ok
    ? decideFromAi(thread, { text, channel: draft.channel }, { ...answer.choice, detail: groundedDetail(answer.choice.detail, theirWords) }, context)
    : null
  const pickedUp = text.startsWith(BROKER_LEFT)
  // After a broker leaves she speaks or prepares a change. She doesn't call the broker straight back.
  const decision = pickedUp ? pickUp(thread, text.slice(BROKER_LEFT.length), fromAi) : (fromAi ?? couldNotAnswer(thread, text))
  const source = decision._tag === 'AvaReplies' && decision.event === 'BACK_AGAIN' ? 'Fixed greeting' : answer.ok ? `Written by ${answer.model}` : 'The AI could not answer'
  record(db, now, {
    threadId: thread.id,
    actor: 'Ava',
    event: answer.ok ? 'AI_ANSWERED' : 'AI_NOT_USED',
    outcome: answer.ok ? 'ok' : 'blocked',
    detail: answer.ok
      ? `${answer.model} answered in ${(answer.ms / 1000).toFixed(1)} s. ${answer.steps?.length ? `Steps: ${answer.steps.join(', ')}.` : 'No tools needed.'}`
      : `${answer.why} ${pickedUp ? 'Ava used a short greeting.' : 'Ava said so and pinged the brokers.'}`,
    before: thread.version,
    after: thread.version,
  })

  if (decision._tag === 'AskBroker') {
    db.exec('DELETE FROM drafts WHERE id = ?', draftId)
    handOff(db, now, thread, draft.channel, decision)
    return thread.id
  }
  if (decision._tag !== 'AvaReplies') throw new Error(`Unexpected ${decision._tag} for a waiting message`)
  const saved = saveThread(db, now, thread, { request: decision.request })
  if (decision.file !== undefined) fileRequest(db, now, thread.id, decision.file)
  const reason = pickedUp ? undefined : (answer.ok ? answer.choice.ping : null) ?? decision.ping
  if (reason) {
    ping(db, now, thread.id, reason)
    record(db, now, { threadId: thread.id, actor: 'Ava', event: 'BROKERS_PINGED', detail: 'Ava pinged the brokers.', before: saved.version, after: saved.version })
  }
  rebaseDrafts(db, saved)
  db.exec(
    `UPDATE drafts SET status = 'typing', body = ?, source = ?, writing_at = ?, due_at = ? WHERE id = ?`,
    decision.body,
    source,
    now,
    new Date(date.getTime() + AI_TYPING_MS).toISOString(),
    draftId,
  )
  return thread.id
}

/**
 * Ava is still in charge and nothing took the chat from her, so replies she is
 * already writing stay valid. A takeover or a STOP never calls this, which leaves
 * those drafts on an old version and gets them blocked.
 */
function rebaseDrafts(db: SqlExecutor, thread: Thread): void {
  db.exec(`UPDATE drafts SET base_version = ? WHERE thread_id = ? AND status IN ('thinking', 'typing') AND base_version = ?`,
    thread.version, thread.id, thread.version - 1)
}

function randomCode(): string {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] ?? 0
  return String(1000 + (n % 9000))
}

/**
 * Sends or blocks every reply whose typing time is up. Permission is checked here,
 * at the moment of sending, not when Ava started writing.
 */
export const settleDrafts = Effect.gen(function* () {
  const db = yield* SqlDb
  const date = new Date(yield* Clock.currentTimeMillis)
  const now = date.toISOString()
  // The AI took too long, or the server restarted while it was thinking.
  const late = db.exec(`SELECT id FROM drafts WHERE status = 'thinking' AND due_at <= ? ORDER BY seq`, now)
  const changed = new Set<ThreadId>()
  for (const { id } of late) {
    const threadId = db.transaction(() => settleTurn(db, date, String(id), { ok: false, why: 'The AI took too long.' }))
    if (threadId !== null) changed.add(threadId)
  }
  const due = db.exec(`SELECT id FROM drafts WHERE status = 'typing' AND due_at <= ? ORDER BY seq`, now)
  const settled: Array<{ threadId: ThreadId; status: 'sent' | 'blocked' }> = []
  for (const { id } of due) {
    const outcome = db.transaction(() => settleDraft(db, now, String(id)))
    if (outcome === null) continue
    settled.push(outcome)
    changed.add(outcome.threadId)
  }
  return { settled, changed: [...changed] }
}).pipe(Effect.withSpan('Desk.settleDrafts'))

function blockDraft(db: SqlExecutor, now: string, thread: Thread, draft: Draft): void {
  const doing = draft.status === 'thinking' ? 'thinking' : 'typing'
  const reason =
    thread.state._tag === 'OptedOut'
      ? `The customer opted out while Ava was ${doing}.`
      : thread.state._tag === 'AvaHandling'
        ? `The chat changed hands while Ava was ${doing}.`
        : `A broker took over while Ava was ${doing}.`
  db.exec(`UPDATE drafts SET status = 'blocked', blocked_reason = ?, settled_at = ? WHERE id = ?`, reason, now, draft.id)
  record(db, now, {
    threadId: thread.id,
    actor: 'Ava',
    event: 'AVA_REPLY_BLOCKED',
    outcome: 'blocked',
    detail: `${reason} Her reply was based on version ${draft.baseVersion}, the chat is on ${thread.version}.`,
    before: thread.version,
    after: thread.version,
  })
}

function settleDraft(db: SqlExecutor, now: string, id: string) {
  // Re-read inside the transaction. A second worker finds nothing and does nothing.
  const row = db.exec(`SELECT * FROM drafts WHERE id = ? AND status = 'typing'`, id)[0]
  if (row === undefined) return null
  const draft = draftFromRow(camelRow(row))
  const found = findThread(db, draft.threadId)
  if (Result.isFailure(found)) throw new Error(`Draft ${id} has no chat`)
  const thread = found.success

  if (!avaMaySend(thread, draft.baseVersion)) {
    blockDraft(db, now, thread, draft)
    return { threadId: thread.id, status: 'blocked' as const }
  }

  const saved = saveThread(db, now, thread, {})
  addMessage(db, now, { thread, channel: draft.channel, sender: 'ava', senderName: 'Ava', body: draft.body, note: draft.source })
  db.exec(`UPDATE drafts SET status = 'sent', settled_at = ? WHERE id = ?`, now, id)
  rebaseDrafts(db, saved)
  record(db, now, {
    threadId: thread.id,
    actor: 'Ava',
    event: 'AVA_REPLY_SENT',
    detail: `Still in charge on version ${thread.version}, so the reply went out.`,
    before: thread.version,
    after: saved.version,
  })
  return { threadId: thread.id, status: 'sent' as const }
}

/** When Ava's next step is due, or null when she isn't thinking or typing anywhere. */
export function nextDraftDue(db: SqlExecutor): number | null {
  const due = db.exec(`SELECT MIN(due_at) AS due FROM drafts WHERE status IN ('thinking', 'typing')`)[0]?.due
  return typeof due === 'string' ? Date.parse(due) : null
}

export const takeOver = (input: {
  readonly threadId: ThreadId
  readonly expectedVersion: number
  readonly brokerId: BrokerId
}) =>
  command(
    'takeOver',
    (db, date): Result.Result<ThreadView, NotFound | UnknownBroker | CustomerOptedOut | VersionConflict> => {
      const now = date.toISOString()
      const broker = findBroker(db, input.brokerId)
      if (Result.isFailure(broker)) return Result.fail(broker.failure)
      const found = findThread(db, input.threadId)
      if (Result.isFailure(found)) return Result.fail(found.failure)
      const thread = found.success
      const who = broker.success

      const next = transition(thread.state, { _tag: 'BrokerTookOver', brokerId: who.id })
      if (next === null) return refuse(db, now, thread, who.name, 'TAKE_OVER_REFUSED', optedOut())
      const version = checkVersion(thread, input.expectedVersion)
      if (Result.isFailure(version)) return refuse(db, now, thread, who.name, 'TAKE_OVER_REFUSED', version.failure)

      const saved = saveThread(db, now, thread, { state: next })
      seePings(db, now, thread.id)
      addMessage(db, now, {
        thread,
        channel: thread.channel,
        sender: 'system',
        senderName: 'BrokerDesk',
        body: `${who.name} took over. Ava can’t send anything now.`,
      })
      record(db, now, {
        threadId: thread.id,
        actor: who.name,
        event: 'BROKER_TOOK_OVER',
        detail: `${who.name} (${who.licence}) is in charge.`,
        before: thread.version,
        after: saved.version,
      })
      return Result.succeed(viewThread(db, saved))
    },
  )

/** Finds the chat and checks that this broker is the one in charge. */
function brokerInCharge(
  db: SqlExecutor,
  now: string,
  event: string,
  input: { readonly threadId: ThreadId; readonly expectedVersion: number; readonly brokerId: BrokerId },
): Result.Result<{ thread: Thread; broker: Broker }, NotFound | UnknownBroker | CustomerOptedOut | NotYourChat | VersionConflict> {
  const broker = findBroker(db, input.brokerId)
  if (Result.isFailure(broker)) return Result.fail(broker.failure)
  const found = findThread(db, input.threadId)
  if (Result.isFailure(found)) return Result.fail(found.failure)
  const thread = found.success
  const who = broker.success
  if (thread.state._tag === 'OptedOut') return refuse(db, now, thread, who.name, event, optedOut())
  if (thread.state._tag !== 'BrokerHandling' || thread.state.brokerId !== who.id) {
    return refuse(db, now, thread, who.name, event, new NotYourChat({ message: 'Take over this chat before you do that.' }))
  }
  const version = checkVersion(thread, input.expectedVersion)
  if (Result.isFailure(version)) return refuse(db, now, thread, who.name, event, version.failure)
  return Result.succeed({ thread, broker: who })
}

export const handBack = (input: {
  readonly threadId: ThreadId
  readonly expectedVersion: number
  readonly brokerId: BrokerId
}) =>
  command('handBack', (db, date, aiEnabled) => {
    const now = date.toISOString()
    return Result.map(brokerInCharge(db, now, 'HAND_BACK_REFUSED', input), ({ thread, broker }) => {
      const next = transition(thread.state, { _tag: 'HandedBackToAva' })
      if (next === null) throw new Error('Hand back was refused')
      const saved = saveThread(db, now, thread, { state: next })
      db.exec(`UPDATE approvals SET status = 'cancelled', resolved_at = ? WHERE thread_id = ? AND status = 'pending'`, now, thread.id)
      addMessage(db, now, {
        thread,
        channel: thread.channel,
        sender: 'system',
        senderName: 'BrokerDesk',
        body: `${broker.name} gave the chat back to Ava.`,
      })
      record(db, now, {
        threadId: thread.id,
        actor: broker.name,
        event: 'HANDED_BACK',
        detail: 'Ava is in charge again.',
        before: thread.version,
        after: saved.version,
      })
      // She picks the conversation up herself, so the customer isn't left waiting.
      if (aiEnabled && thread.scenarioId === null) startThinking(db, date, saved, thread.channel, `${BROKER_LEFT}${broker.name.split(' ')[0] ?? broker.name}`)
      return viewThread(db, saved)
    })
  })

export const brokerReply = (input: {
  readonly threadId: ThreadId
  readonly expectedVersion: number
  readonly brokerId: BrokerId
  readonly body: string
}) =>
  command('brokerReply', (db, date) => {
    const now = date.toISOString()
    return Result.map(brokerInCharge(db, now, 'BROKER_REPLY_REFUSED', input), ({ thread, broker }) => {
      const saved = saveThread(db, now, thread, {})
      addMessage(db, now, {
        thread,
        channel: thread.channel,
        sender: 'broker',
        senderName: broker.name,
        body: maskPii(input.body.trim()).text,
      })
      record(db, now, {
        threadId: thread.id,
        actor: broker.name,
        event: 'BROKER_REPLY_SENT',
        detail: `Sent by ${broker.name} (${broker.licence}).`,
        before: thread.version,
        after: saved.version,
      })
      return viewThread(db, saved)
    })
  })

export const resolveApproval = (input: {
  readonly approvalId: ApprovalId
  readonly expectedVersion: number
  readonly brokerId: BrokerId
  readonly decision: 'approve' | 'reject'
  readonly body: string
}) =>
  command(
    'resolveApproval',
    (
      db,
      date,
    ): Result.Result<ThreadView, NotFound | UnknownBroker | AlreadyResolved | CustomerOptedOut | VersionConflict> => {
      const now = date.toISOString()
      const found = findBroker(db, input.brokerId)
      if (Result.isFailure(found)) return Result.fail(found.failure)
      const broker = found.success
      const row = db.exec('SELECT * FROM approvals WHERE id = ?', input.approvalId)[0]
      if (row === undefined) return Result.fail(new NotFound({ message: 'That draft does not exist.' }))
      const approval: Approval = approvalFromRow(camelRow(row))
      const owner = findThread(db, approval.threadId)
      if (Result.isFailure(owner)) throw new Error(`Approval ${approval.id} has no chat`)
      const thread = owner.success

      if (thread.state._tag === 'OptedOut') return refuse(db, now, thread, broker.name, 'APPROVAL_REFUSED', optedOut())
      if (approval.status !== 'pending') {
        return refuse(db, now, thread, broker.name, 'APPROVAL_REFUSED',
          new AlreadyResolved({ message: `This draft was already ${approval.status}. Nothing was sent again.` }))
      }
      const version = checkVersion(thread, input.expectedVersion)
      if (Result.isFailure(version)) return refuse(db, now, thread, broker.name, 'APPROVAL_REFUSED', version.failure)

      const next = transition(thread.state, { _tag: 'BrokerTookOver', brokerId: broker.id })
      if (next === null) throw new Error('Approval could not assign a broker')
      const approved = input.decision === 'approve'
      const body = maskPii(input.body.trim() || approval.body).text
      const changed = db.exec(
        `UPDATE approvals SET status = ?, body = ?, resolved_by = ?, resolved_at = ?
         WHERE id = ? AND status = 'pending' RETURNING id`,
        approved ? 'approved' : 'rejected',
        body,
        broker.name,
        now,
        approval.id,
      )
      if (changed.length !== 1) throw new Error(`Approval ${approval.id} changed mid transaction`)
      const saved = saveThread(db, now, thread, { state: next })
      if (approved) {
        addMessage(db, now, {
          thread,
          channel: approval.channel,
          sender: 'broker',
          senderName: broker.name,
          body,
          note: 'Drafted by Ava, approved by a licensed broker.',
        })
      } else {
        addMessage(db, now, {
          thread,
          channel: approval.channel,
          sender: 'system',
          senderName: 'BrokerDesk',
          body: `${broker.name} threw away the draft and is now in charge.`,
        })
      }
      record(db, now, {
        threadId: thread.id,
        actor: broker.name,
        event: approved ? 'DRAFT_APPROVED' : 'DRAFT_REJECTED',
        detail: `${broker.name} (${broker.licence}) ${approved ? 'approved and sent' : 'rejected'} the draft.`,
        before: thread.version,
        after: saved.version,
      })
      return Result.succeed(viewThread(db, saved))
    },
  )

/**
 * A broker decides on a request. Approving it is the only thing that writes to the
 * customer's profile, and both happen in one transaction.
 */
export const resolveRequest = (input: {
  readonly requestId: string
  readonly brokerId: BrokerId
  readonly decision: 'approve' | 'decline'
  /** The broker may correct it. Empty keeps what the customer wrote. */
  readonly detail: string
}) =>
  command('resolveRequest', (db, date): Result.Result<ThreadView, NotFound | UnknownBroker | AlreadyResolved> => {
    const now = date.toISOString()
    const found = findBroker(db, input.brokerId)
    if (Result.isFailure(found)) return Result.fail(found.failure)
    const broker = found.success
    const row = db.exec('SELECT * FROM requests WHERE id = ?', input.requestId)[0]
    if (row === undefined) return Result.fail(new NotFound({ message: 'That request does not exist.' }))
    const owner = findThread(db, String(row.thread_id))
    if (Result.isFailure(owner)) throw new Error(`Request ${input.requestId} has no chat`)
    const thread = owner.success
    if (row.status !== 'pending') {
      return refuse(db, now, thread, broker.name, 'REQUEST_REFUSED', new AlreadyResolved({ message: `This request was already ${String(row.status)}.` }))
    }

    const approved = input.decision === 'approve'
    const detail = maskPii(input.detail.trim() || String(row.detail)).text
    const status = approved ? ('approved' as const) : ('declined' as const)
    db.exec('UPDATE requests SET status = ?, detail = ?, resolved_by = ?, resolved_at = ? WHERE id = ?', status, detail, broker.name, now, input.requestId)
    const change = approved ? applyToProfile(db, now, String(row.customer_key), String(row.summary), detail, thread.policy.covers) : null
    const { request } = thread
    const saved = saveThread(db, now, thread, request._tag === 'Filed' && request.ticketId === input.requestId ? { request: { ...request, status, detail } } : {})
    rebaseDrafts(db, saved)
    // STOP means no messages at all, so the profile changes quietly.
    if (thread.state._tag !== 'OptedOut') {
      addMessage(db, now, {
        thread,
        channel: thread.channel,
        sender: 'system',
        senderName: 'BrokerDesk',
        body: approved ? `${broker.name} approved request ${input.requestId}. ${change ?? ''}`.trim() : `${broker.name} did not approve request ${input.requestId}. Nothing was changed.`,
      })
    }
    record(db, now, {
      threadId: thread.id,
      actor: broker.name,
      event: approved ? 'REQUEST_APPROVED' : 'REQUEST_DECLINED',
      detail: `${input.requestId}: ${String(row.summary)}. ${approved ? 'Saved to the customer’s profile.' : 'Nothing was changed.'}`,
      before: thread.version,
      after: saved.version,
    })
    return Result.succeed(viewThread(db, saved))
  })

/** A broker corrects the customer's file directly, without a request. The log says who did it, not what it says. */
export const editProfile = (input: { readonly threadId: ThreadId; readonly brokerId: BrokerId; readonly field: string; readonly value: string }) =>
  command('editProfile', (db, date): Result.Result<ThreadView, NotFound | UnknownBroker> => {
    const now = date.toISOString()
    const who = findBroker(db, input.brokerId)
    if (Result.isFailure(who)) return Result.fail(who.failure)
    const found = findThread(db, input.threadId)
    if (Result.isFailure(found)) return Result.fail(found.failure)
    const [broker, thread] = [who.success, found.success]
    const label = editField(db, now, customerKey(db, thread.id), input.field, maskPii(input.value).text)
    if (label === null) return Result.fail(new NotFound({ message: 'That line does not exist.' }))
    const saved = saveThread(db, now, thread, {})
    rebaseDrafts(db, saved)
    if (thread.state._tag !== 'OptedOut') {
      addMessage(db, now, { thread, channel: thread.channel, sender: 'system', senderName: 'BrokerDesk', body: `${broker.name} updated “${label}” on file.` })
    }
    record(db, now, { threadId: thread.id, actor: broker.name, event: 'PROFILE_EDITED', detail: `${broker.name} updated “${label}” on file.`, before: thread.version, after: saved.version })
    return Result.succeed(viewThread(db, saved))
  })

/** Really deletes the chat: messages, drafts and requests. The log keeps that it happened, without any text from it. */
export function eraseThread(db: SqlExecutor, now: string, id: ThreadId, actor: string): void {
  for (const table of ['messages', 'drafts', 'approvals', 'requests', 'pings']) db.exec(`DELETE FROM ${table} WHERE thread_id = ?`, id)
  db.exec('DELETE FROM threads WHERE id = ?', id)
  record(db, now, { threadId: id, actor, event: 'CHAT_DELETED', detail: 'The customer deleted this chat.' })
}
