import { Clock, Effect, Result, Schema } from 'effect'
import { CHATS, type ChatTemplate } from './chats'
import { officeContract, type OfficeInput, type OfficeOutput, type OfficeProcedure } from './contract'
import * as Desk from './desk'
import { LimitReached, NotAllowed, NotFound, SignedOut, type DeskError } from './errors'
import { BrokerId, Person, type DeskView, type Policy, type Role, type ThreadId, type ThreadView } from './model'
import { readRecord } from './records'
import { migrate, SqlDb, type SqlExecutor } from './sql'

/* ------------------------------------------------------------------ *
 * The shared office: real people who signed in with Google.
 *
 * Customers see only their own chats. Brokers see all of them. Who is asking
 * always comes from the session, never from the request.
 * ------------------------------------------------------------------ */

export const SESSION_MS = 7 * 24 * 60 * 60 * 1000

const personFromRow = Schema.decodeUnknownSync(Person)
const brokerId = Schema.decodeUnknownSync(BrokerId)

export function initOffice(db: SqlExecutor): void {
  db.transaction(() => {
    migrate(db)
    // The session holds a hash, so a copy of this table can't be used to sign in.
    db.exec(`CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      person_id TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL,
      expires_at TEXT NOT NULL
    )`)
    // Chats from the first days carried a made-up car policy. Take it out of them, and off the files.
    db.exec(`UPDATE threads SET policy = ? WHERE policy LIKE '%DEMO-4410%'`, JSON.stringify(NO_POLICY))
    db.exec(`UPDATE profile SET value = TRIM(REPLACE(value, '2021 Honda Civic', ''), char(10)) WHERE field = 'vehicles' AND value LIKE '2021 Honda Civic%'`)
    // The iPhone app gets a one-time code through its web sign-in, then swaps it for a session.
    db.exec(`CREATE TABLE IF NOT EXISTS app_codes (
      code_hash TEXT PRIMARY KEY,
      challenge TEXT NOT NULL,
      person_id TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL,
      expires_at TEXT NOT NULL
    )`)
  })
}

const first = (name: string) => name.split(' ')[0] ?? name

/** BrokerDesk is not connected to an insurer, so nobody has a policy here until one is. */
const NO_POLICY: Policy = { carrier: '', number: '', covers: '', coverages: [] }

const newChatFor = (name: string): ChatTemplate => ({
  ...CHATS.owen_new,
  id: 'signed_in',
  customerName: name,
  channel: 'web',
  policy: NO_POLICY,
  messages: () => [{ sender: 'ava', senderName: 'Ava', body: `Hi ${first(name)}, this is Ava, the AI assistant at your brokerage. How can I help?` }],
})

export function signIn(db: SqlExecutor, now: Date, tokenHash: string, person: Person): void {
  db.transaction(() => {
    db.exec('DELETE FROM sessions WHERE expires_at <= ?', now.toISOString())
    db.exec(
      'INSERT INTO sessions (token_hash, person_id, name, role, expires_at) VALUES (?, ?, ?, ?, ?)',
      tokenHash,
      person.id,
      person.name,
      person.role,
      new Date(now.getTime() + SESSION_MS).toISOString(),
    )
    if (person.role === 'broker') {
      Desk.saveBroker(db, { id: brokerId(person.id), name: person.name, licence: 'Google account', role: 'Signed in with Google' })
    } else if (db.exec('SELECT id FROM threads WHERE customer_id = ? LIMIT 1', person.id).length === 0) {
      Desk.openChat(db, now, newChatFor(person.name), null, person.id)
    }
  })
}

const APP_CODE_MS = 2 * 60 * 1000

export function saveAppCode(db: SqlExecutor, now: Date, codeHash: string, challenge: string, person: Person): void {
  db.exec(
    'INSERT INTO app_codes (code_hash, challenge, person_id, name, role, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
    codeHash,
    challenge,
    person.id,
    person.name,
    person.role,
    new Date(now.getTime() + APP_CODE_MS).toISOString(),
  )
}

/** A code works once, for two minutes, and only for the app that started the sign-in. */
export function useAppCode(db: SqlExecutor, now: Date, codeHash: string, challenge: string): Person | null {
  return db.transaction(() => {
    db.exec('DELETE FROM app_codes WHERE expires_at <= ?', now.toISOString())
    const row = db.exec('DELETE FROM app_codes WHERE code_hash = ? RETURNING challenge, person_id AS id, name, role', codeHash)[0]
    return row === undefined || row.challenge !== challenge ? null : personFromRow(row)
  })
}

export function signOut(db: SqlExecutor, tokenHash: string): void {
  db.exec('DELETE FROM sessions WHERE token_hash = ?', tokenHash)
}

export function whoIs(db: SqlExecutor, now: Date, tokenHash: string): Person | null {
  const row = db.exec('SELECT person_id AS id, name, role FROM sessions WHERE token_hash = ? AND expires_at > ?', tokenHash, now.toISOString())[0]
  return row === undefined ? null : personFromRow(row)
}

/** The one rule about who may see a chat. Used for reads, writes and live updates. */
export function maySee(db: SqlExecutor, me: Person, threadId: string): boolean {
  if (me.role === 'broker') return true
  return db.exec('SELECT id FROM threads WHERE id = ? AND customer_id = ?', threadId, me.id).length === 1
}

/** The chat's own notes are written for brokers. */
function inPlainWords(note: string): string {
  if (note.startsWith('Ava stopped here.')) return 'A broker will answer this one.'
  if (note.startsWith('The customer opted out.')) return 'You said STOP. Nobody will message you here again.'
  return note
    .replace(/ took over\. Ava can’t send anything now\.$/, ' joined the chat.')
    .replace(/ gave the chat back to Ava\.$/, ' left. Ava is back.')
    .replace(/ threw away the draft and is now in charge\.$/, ' joined the chat.')
}

/** What a customer gets: the messages, and that Ava is typing. Not her unsent words, broker drafts or the log. */
export function forCustomer(view: ThreadView): ThreadView {
  const { request } = view.thread
  const codeWasSent = request._tag === 'AwaitingCode' && view.messages.some((m) => m.sender === 'ava' && m.body.includes(request.code))
  return {
    thread: { ...view.thread, request: request._tag === 'AwaitingCode' && !codeWasSent ? { ...request, code: '' } : request },
    messages: view.messages.map((m) => ({ ...m, body: m.sender === 'system' ? inPlainWords(m.body) : m.body, note: null })),
    drafts: view.drafts.filter((d) => d.status === 'thinking' || d.status === 'typing').map((d) => ({ ...d, body: '', source: null })),
    approvals: [],
    events: [],
    ping: null,
    record: view.record,
  }
}

const deskFor = (db: SqlExecutor, me: Person): DeskView => ({
  me,
  record: me.role === 'customer' ? readRecord(db, me.id, '') : null,
  ...(me.role === 'broker'
    ? // A chat shows up once the customer has asked something.
      Desk.viewWorkspace(db, `customer_id IS NOT NULL AND EXISTS (SELECT 1 FROM messages WHERE thread_id = threads.id AND sender = 'customer')`)
    : Desk.viewWorkspace(db, 'customer_id = ?', me.id)),
})

const BROKERS_ONLY: ReadonlySet<OfficeProcedure> = new Set(['takeOver', 'handBack', 'brokerReply', 'resolveApproval', 'resolveRequest', 'seePing', 'editProfile'])
const CUSTOMERS_ONLY: ReadonlySet<OfficeProcedure> = new Set(['customerMessage', 'startChat', 'deleteChat'])

type Handlers = { readonly [P in OfficeProcedure]: (input: OfficeInput<P>) => Effect.Effect<OfficeOutput<P>, DeskError, SqlDb> }

/** Everything a signed-in person can do. Checks come first, then the same commands the examples use. */
export function officeCall<P extends OfficeProcedure>(me: Person | null, name: P, input: OfficeInput<P>): Effect.Effect<OfficeOutput<P>, DeskError, SqlDb> {
  if (me === null) return Effect.fail(new SignedOut({ message: 'Please sign in first.' }))
  if (BROKERS_ONLY.has(name) && me.role !== 'broker') return Effect.fail(new NotAllowed({ message: 'Only a broker can do that.' }))
  if (CUSTOMERS_ONLY.has(name) && me.role !== 'customer') return Effect.fail(new NotAllowed({ message: 'Only the customer can do that.' }))

  const myChat = (threadId: ThreadId) =>
    Effect.gen(function* () {
      // The same answer as for a chat that doesn't exist, so ids can't be probed.
      if (!maySee(yield* SqlDb, me, threadId)) return yield* Effect.fail(new NotFound({ message: 'That chat does not exist.' }))
    })
  const shown = me.role === 'customer' ? Effect.map(forCustomer) : Effect.map((view: ThreadView) => view)
  // The broker is whoever is signed in, whatever the request says.
  const asMe = { brokerId: brokerId(me.id) }

  const handlers: Handlers = {
    getDesk: () => Effect.map(SqlDb, (db) => deskFor(db, me)),
    getThread: (i) => Effect.andThen(myChat(i.threadId), Desk.getThread(i)).pipe(shown),
    customerMessage: (i) => Effect.andThen(myChat(i.threadId), Desk.customerMessage({ ...i, channel: 'web' })).pipe(shown),
    startChat: () => startChat(me).pipe(shown),
    takeOver: (i) => Desk.takeOver({ ...i, ...asMe }),
    handBack: (i) => Desk.handBack({ ...i, ...asMe }),
    brokerReply: (i) => Desk.brokerReply({ ...i, ...asMe }),
    resolveApproval: (i) => Desk.resolveApproval({ ...i, ...asMe }),
    resolveRequest: (i) => Desk.resolveRequest({ ...i, ...asMe }),
    seePing: (i) => Desk.seePing(i),
    editProfile: (i) => Desk.editProfile({ ...i, ...asMe }),
    deleteChat: (i) => Effect.andThen(myChat(i.threadId), deleteChat(me, i.threadId)),
  }
  return handlers[name](input)
}

export const MAX_CHATS = 30

/** Opens a new chat, or returns the one that is still empty, so pressing twice does not leave blanks behind. */
const startChat = (me: { readonly id: string; readonly name: string; readonly role: Role }) =>
  Effect.gen(function* () {
    const db = yield* SqlDb
    const now = new Date(yield* Clock.currentTimeMillis)
    const id = yield* Effect.fromResult(
      db.transaction((): Result.Result<ThreadId, LimitReached> => {
        const mine = Desk.viewWorkspace(db, 'customer_id = ?', me.id).threads
        const empty = mine.find((t) => t.title === null && t.state._tag === 'AvaHandling')
        if (empty !== undefined) return Result.succeed(empty.id)
        if (mine.length >= MAX_CHATS) return Result.fail(new LimitReached({ message: `You can keep ${MAX_CHATS} chats. Delete one first.` }))
        return Result.succeed(Desk.openChat(db, now, newChatFor(me.name), null, me.id).id)
      }),
    )
    return yield* Desk.getThread({ threadId: id })
  })

const deleteChat = (me: Person, threadId: ThreadId) =>
  Effect.gen(function* () {
    const db = yield* SqlDb
    const now = new Date(yield* Clock.currentTimeMillis).toISOString()
    db.transaction(() => Desk.eraseThread(db, now, threadId, me.name))
    return deskFor(db, me)
  })

export const isOfficeProcedure = (name: string): name is OfficeProcedure => Object.hasOwn(officeContract, name)
