import { Cause, Effect, Exit, Option } from 'effect'
import { expect, test, vi } from 'vitest'
import type { AiChoice } from '../src/domain/ava-ai'
import type { OfficeInput, OfficeOutput, OfficeProcedure } from '../src/domain/contract'
import * as Desk from '../src/domain/desk'
import type { Person, Role, ThreadId } from '../src/domain/model'
import { SESSION_MS, initOffice, maySee, officeCall, saveAppCode, signIn, signOut, useAppCode, whoIs } from '../src/domain/office'
import { handleOfficeRpc } from '../src/domain/router'
import { sqlLayer, type SqlDb } from '../src/domain/sql'
import { finishAppSignIn, finishSignIn, hashToken, randomToken, sessionToken, startSignIn } from '../src/server/auth'
import { checkRequest } from '../src/server/visitor'
import { createNodeSql } from '../src/server/node-sqlite'

/* ---------------- who may see and do what ---------------- */

function makeOffice() {
  const { db } = createNodeSql()
  initOffice(db)
  const join = (id: string, name: string, role: Role): Person => {
    const person = { id, name, role }
    signIn(db, new Date(), `hash-${id}-${role}`, person)
    return person
  }
  const ready = <A, E>(effect: Effect.Effect<A, E, SqlDb>) => effect.pipe(Effect.provide(sqlLayer(db)), Effect.provideService(Desk.AiEnabled, true))
  const as = <P extends OfficeProcedure>(me: Person | null, name: P, input: OfficeInput<P>): Promise<OfficeOutput<P>> => Effect.runPromise(ready(officeCall(me, name, input)))
  const refusal = async <P extends OfficeProcedure>(me: Person | null, name: P, input: OfficeInput<P>) => {
    const exit = await Effect.runPromiseExit(ready(officeCall(me, name, input)))
    return Exit.isSuccess(exit) ? 'allowed' : Option.getOrThrow(Cause.findErrorOption(exit.cause))._tag
  }
  const run = <A, E>(effect: Effect.Effect<A, E, SqlDb>) => Effect.runPromise(ready(effect))
  const aiSays = async (choice: Partial<AiChoice>) => {
    for (const { draftId } of await run(Desk.pendingTurns)) {
      await run(Desk.finishTurn(draftId, { ok: true, model: 'Test AI', ms: 1, choice: { action: 'reply', change: null, reply: 'Secret draft', ...choice } }))
    }
  }
  const ask = async (who: Person, body: string) => {
    const threadId = (await as(who, 'getDesk', {})).threads[0]!.id
    return as(who, 'customerMessage', { threadId, channel: 'web', body })
  }
  return { db, join, as, refusal, run, aiSays, ask, ready }
}

test('a customer sees only their own chat, a broker sees everyone who asked', async () => {
  const office = makeOffice()
  const [ana, ben, cat] = [office.join('a', 'Ana Lee', 'customer'), office.join('b', 'Ben Wu', 'customer'), office.join('c', 'Cat Doe', 'customer')]
  const broker = office.join('s', 'Noor S', 'broker')
  await office.ask(ana, 'I moved')
  const bens = await office.ask(ben, 'hello')
  expect((await office.as(ana, 'getDesk', {})).threads.map((t) => t.customerName)).toEqual(['Ana Lee'])
  // Cat signed in but has not asked anything.
  expect((await office.as(broker, 'getDesk', {})).threads.map((t) => t.customerName).toSorted()).toEqual(['Ana Lee', 'Ben Wu'])

  const threadId = bens.thread.id
  expect(await office.refusal(ana, 'getThread', { threadId })).toBe('NotFound')
  expect(await office.refusal(ana, 'customerMessage', { threadId, channel: 'web', body: 'hi' })).toBe('NotFound')
  expect([ana, cat, ben, broker].map((p) => maySee(office.db, p, threadId))).toEqual([false, false, true, true])
})

test('nobody can act without signing in, or outside their role', async () => {
  const office = makeOffice()
  const ana = office.join('a', 'Ana Lee', 'customer')
  const broker = office.join('s', 'Noor S', 'broker')
  const { thread } = await office.ask(ana, 'hello')
  const at = { threadId: thread.id, expectedVersion: thread.version, brokerId: 's' as never }
  for (const name of ['getDesk', 'startChat'] as const) expect(await office.refusal(null, name, {})).toBe('SignedOut')
  expect(await office.refusal(ana, 'takeOver', at)).toBe('NotAllowed')
  expect(await office.refusal(ana, 'handBack', at)).toBe('NotAllowed')
  expect(await office.refusal(ana, 'brokerReply', { ...at, body: 'I am the broker' })).toBe('NotAllowed')
  expect(await office.refusal(ana, 'resolveApproval', { ...at, approvalId: 'x' as never, decision: 'approve', body: '' })).toBe('NotAllowed')
  expect(await office.refusal(broker, 'customerMessage', { threadId: thread.id, channel: 'web', body: 'YES 1234' })).toBe('NotAllowed')
})

test('a broker acts under their own name, even if the request names someone else', async () => {
  const office = makeOffice()
  const ana = office.join('a', 'Ana Lee', 'customer')
  const noor = office.join('n', 'Noor S', 'broker')
  office.join('p', 'Parsa Y', 'broker')
  const { thread } = await office.ask(ana, 'hello')
  const taken = await office.as(noor, 'takeOver', { threadId: thread.id, expectedVersion: thread.version, brokerId: 'p' as never })
  expect(taken.thread.state).toEqual({ _tag: 'BrokerHandling', brokerId: 'n' })
  const replied = await office.as(noor, 'brokerReply', { threadId: thread.id, expectedVersion: taken.thread.version, brokerId: 'p' as never, body: 'Hi Ana' })
  expect(replied.messages.at(-1)).toMatchObject({ sender: 'broker', senderName: 'Noor S' })
})

test('taking over a real customer blocks Ava, and the customer never sees the blocked words', async () => {
  const office = makeOffice()
  const ana = office.join('a', 'Ana Lee', 'customer')
  const noor = office.join('n', 'Noor S', 'broker')
  const { thread } = await office.ask(ana, 'hello')
  await office.aiSays({ reply: 'Secret draft' })
  const typing = await office.as(ana, 'getThread', { threadId: thread.id })
  expect(typing.drafts).toMatchObject([{ status: 'typing', body: '' }])
  const seen = await office.as(noor, 'getThread', { threadId: thread.id })
  expect(seen.drafts.at(-1)?.body).toBe('Secret draft')
  await office.as(noor, 'takeOver', { threadId: thread.id, expectedVersion: seen.thread.version, brokerId: 'n' as never })
  office.db.exec(`UPDATE drafts SET due_at = '2000-01-01T00:00:00Z'`)
  await office.run(Desk.settleDrafts)
  expect((await office.as(noor, 'getThread', { threadId: thread.id })).drafts.at(-1)?.status).toBe('blocked')
  const after = JSON.stringify(await office.as(ana, 'getThread', { threadId: thread.id }))
  expect(after).not.toContain('Secret draft')
  expect(after).toContain('Noor S joined the chat.')
  expect(after).not.toContain('can’t send anything')
})

test('a customer never gets the broker draft, the log, or a code that was not sent', async () => {
  const office = makeOffice()
  const ana = office.join('a', 'Ana Lee', 'customer')
  const noor = office.join('n', 'Noor S', 'broker')
  await office.ask(ana, 'I moved to 5 Elm Ave')
  await office.aiSays({ action: 'start_change', change: 'Change the address', detail: '5 Elm Ave', reply: 'Congrats!' })
  const threadId = (await office.as(ana, 'getDesk', {})).threads[0]!.id
  expect((await office.as(ana, 'getThread', { threadId })).thread.request).toMatchObject({ _tag: 'AwaitingCode', code: '' })
  const view = await office.ask(ana, 'am I covered for a flood?')
  expect(view).toMatchObject({ approvals: [], events: [] })
  expect((await office.as(noor, 'getThread', { threadId })).approvals).toHaveLength(1)
})

test('STOP ends a chat for good, and the customer can open a new one', async () => {
  const office = makeOffice()
  const ana = office.join('a', 'Ana Lee', 'customer')
  await office.ask(ana, 'hello')
  await office.ask(ana, 'STOP')
  const fresh = await office.as(ana, 'startChat', {})
  expect(fresh.thread.state._tag).toBe('AvaHandling')
  expect((await office.as(ana, 'getDesk', {})).threads[0]?.id).toBe(fresh.thread.id)
})

test('in the web chat Ava asks for a licence number right there, and it is hidden', async () => {
  const office = makeOffice()
  const ana = office.join('a', 'Ana Lee', 'customer')
  await office.ask(ana, 'my wife drives it too')
  await office.aiSays({ action: 'add_driver', reply: '' })
  office.db.exec(`UPDATE drafts SET due_at = '2000-01-01T00:00:00Z'`)
  await office.run(Desk.settleDrafts)
  const view = await office.ask(ana, 'L4821-95310-00426')
  expect(view.messages.map((m) => m.body).join()).not.toContain('iMessage')
  expect(view.messages.at(-1)?.body).toContain('••••')
  expect(view.thread.request._tag).toBe('AwaitingCode')
})

test('the AI gets a first name only', async () => {
  const office = makeOffice()
  await office.ask(office.join('a', 'Ana Verylongname', 'customer'), 'hello')
  const prompt = JSON.stringify(await office.run(Desk.pendingTurns))
  expect(prompt).toContain('Ana')
  expect(prompt).not.toContain('Verylongname')
})

test('a session ends on sign out and after a week, and signing in again keeps the chat', async () => {
  const office = makeOffice()
  const ana = office.join('a', 'Ana Lee', 'customer')
  const hash = 'hash-a-customer'
  expect(whoIs(office.db, new Date(), hash)).toEqual(ana)
  expect(whoIs(office.db, new Date(Date.now() + SESSION_MS + 1000), hash)).toBeNull()
  expect(whoIs(office.db, new Date(), 'made up')).toBeNull()
  await office.ask(ana, 'hello')
  signOut(office.db, hash)
  expect(whoIs(office.db, new Date(), hash)).toBeNull()
  office.join('a', 'Ana Lee', 'customer')
  expect((await office.as(ana, 'getDesk', {})).threads).toHaveLength(1)
})

test('a signed-out request gets a 401', async () => {
  const office = makeOffice()
  expect(await handleOfficeRpc((e) => Effect.runPromiseExit(office.ready(e)), null, 'getDesk', {})).toMatchObject({ status: 401, changed: false })
})

/* ---------------- many chats, and requests that really do something ---------------- */

/** Ana asks, gives the detail, and confirms with her code. */
async function sendRequest(office: ReturnType<typeof makeOffice>, who: Person, threadId: ThreadId, ask: string, choice: Partial<AiChoice>) {
  await office.as(who, 'customerMessage', { threadId, channel: 'web', body: ask })
  await office.aiSays({ action: 'start_change', reply: 'Sure!', ...choice })
  const broker = office.db.exec('SELECT request FROM threads WHERE id = ?', threadId)[0]!
  const { code } = JSON.parse(String(broker.request)) as { code: string }
  const view = await office.as(who, 'customerMessage', { threadId, channel: 'web', body: `YES ${code}` })
  return view.record.requests[0]!
}
const onFile = (view: { record: { profile: ReadonlyArray<{ field: string; value: string }> } | null }, field: string) => view.record?.profile.find((f) => f.field === field)?.value

test('an address changes only after a broker approves it, and then in every chat', async () => {
  const office = makeOffice()
  const ana = office.join('a', 'Ana Lee', 'customer')
  const noor = office.join('n', 'Noor S', 'broker')
  const first = (await office.as(ana, 'getDesk', {})).threads[0]!.id
  const request = await sendRequest(office, ana, first, 'I moved to 5 Elm Ave Toronto', { change: 'Change the address', detail: '5 Elm Ave Toronto' })
  expect(request).toMatchObject({ summary: 'Change the address', detail: '5 Elm Ave Toronto', status: 'pending' })
  expect(onFile(await office.as(ana, 'getDesk', {}), 'address')).toBe('')

  expect((await office.as(noor, 'getDesk', {})).threads[0]).toMatchObject({ pendingRequest: 'Change the address', title: 'I moved to 5 Elm Ave Toronto' })
  const input = { requestId: request.id, brokerId: 'x' as never, decision: 'approve' as const, detail: '5 Elm Ave, Toronto M4B 1B3' }
  expect(await office.refusal(ana, 'resolveRequest', input)).toBe('NotAllowed')
  const done = await office.as(noor, 'resolveRequest', input)
  expect(done.messages.at(-1)?.body).toBe(`Noor S approved request ${request.id}. Address on file: 5 Elm Ave, Toronto M4B 1B3.`)
  expect(done.thread.request).toMatchObject({ _tag: 'Filed', status: 'approved' })
  expect(await office.refusal(noor, 'resolveRequest', input)).toBe('AlreadyResolved')

  const second = await office.as(ana, 'startChat', {})
  expect(second.thread.id).not.toBe(first)
  expect(onFile(second, 'address')).toBe('5 Elm Ave, Toronto M4B 1B3')
  expect((await office.as(noor, 'getDesk', {})).threads.find((t) => t.id === first)?.pendingRequest).toBeNull()
})

test('a declined request changes nothing', async () => {
  const office = makeOffice()
  const ana = office.join('a', 'Ana Lee', 'customer')
  const noor = office.join('n', 'Noor S', 'broker')
  const threadId = (await office.as(ana, 'getDesk', {})).threads[0]!.id
  const request = await sendRequest(office, ana, threadId, 'I bought a 2024 RAV4', { change: 'Add a car', detail: '2024 RAV4' })
  const after = await office.as(noor, 'resolveRequest', { requestId: request.id, brokerId: 'n' as never, decision: 'decline', detail: '' })
  expect(onFile(after, 'vehicles')).toBe('')
  expect(after.messages.at(-1)?.body).toContain('Nothing was changed')
})

test('a car is added to the list, and the AI hears about it', async () => {
  const office = makeOffice()
  const ana = office.join('a', 'Ana Lee', 'customer')
  const noor = office.join('n', 'Noor S', 'broker')
  const threadId = (await office.as(ana, 'getDesk', {})).threads[0]!.id
  const request = await sendRequest(office, ana, threadId, 'I bought a 2024 RAV4', { change: 'Add a car', detail: '2024 RAV4' })
  const after = await office.as(noor, 'resolveRequest', { requestId: request.id, brokerId: 'n' as never, decision: 'approve', detail: '' })
  expect(onFile(after, 'vehicles')).toBe('2024 RAV4')
  await office.as(ana, 'customerMessage', { threadId, channel: 'web', body: 'thanks' })
  expect(JSON.stringify(await office.run(Desk.pendingTurns))).toContain('2024 RAV4')
})

test('asking for proof of insurance files a real request, once, and never claims an email went out', async () => {
  const office = makeOffice()
  const ana = office.join('a', 'Ana Lee', 'customer')
  const noor = office.join('n', 'Noor S', 'broker')
  await office.ask(ana, 'I need proof of insurance')
  await office.aiSays({ action: 'send_documents', reply: '' })
  const seen = await office.as(noor, 'getDesk', {})
  expect(seen.threads[0]).toMatchObject({ pendingRequest: 'Send documents' })
  const threadId = seen.threads[0]!.id
  const draft = (await office.as(noor, 'getThread', { threadId })).drafts.at(-1)!.body
  expect(draft).toContain('nothing has been sent yet')
  expect(draft).not.toMatch(/email/i)

  await office.ask(ana, 'where is my proof of insurance')
  await office.aiSays({ action: 'send_documents', reply: '' })
  const after = await office.as(noor, 'getThread', { threadId })
  expect(after.record.requests).toHaveLength(1)
  expect(after.drafts.at(-1)!.body).toContain('still with the brokers')
})

test('nobody gets a made-up policy, and old chats lose theirs', async () => {
  const office = makeOffice()
  const ana = office.join('a', 'Ana Lee', 'customer')
  const noor = office.join('n', 'Noor S', 'broker')
  await office.ask(ana, 'am I covered for a flood?')
  office.db.exec('UPDATE threads SET policy = ?', JSON.stringify({ carrier: 'Maple Mutual', number: 'DEMO-4410', covers: '2021 Honda Civic', coverages: [] }))
  office.db.exec(`INSERT INTO profile (customer_key, field, value, updated_at) VALUES ('a', 'vehicles', ?, 'x')`, '2021 Honda Civic\n2024 RAV4')
  initOffice(office.db)
  const threadId = (await office.as(noor, 'getDesk', {})).threads[0]!.id
  const view = await office.as(noor, 'getThread', { threadId })
  expect(onFile(view, 'vehicles')).toBe('2024 RAV4')
  expect(JSON.stringify([view, await office.as(ana, 'getDesk', {}), await office.run(Desk.lookUpCustomer(threadId))])).not.toMatch(/civic|maple|demo/i)
})

test('a broker can correct the file directly, a customer cannot', async () => {
  const office = makeOffice()
  const ana = office.join('a', 'Ana Lee', 'customer')
  const noor = office.join('n', 'Noor S', 'broker')
  const { thread } = await office.ask(ana, 'hello')
  const input = { threadId: thread.id, brokerId: 'x' as never, field: 'vehicles', value: ' 2024 RAV4 \n\n2019 Golf' }
  expect(await office.refusal(ana, 'editProfile', input)).toBe('NotAllowed')
  expect(await office.refusal(noor, 'editProfile', { ...input, field: 'name' })).toBe('NotFound')
  const after = await office.as(noor, 'editProfile', input)
  expect(onFile(after, 'vehicles')).toBe('2024 RAV4\n2019 Golf')
  expect(after.thread.state._tag).toBe('AvaHandling')
  expect(after.messages.at(-1)?.body).toBe('Noor S updated “Cars” on file.')
  expect(JSON.stringify(after.events)).not.toContain('RAV4')
  expect(onFile(await office.as(ana, 'getDesk', {}), 'vehicles')).toContain('2019 Golf')
  // Ava was already thinking. Her answer still counts, because she is still in charge.
  await office.aiSays({ reply: 'Hello!' })
  expect((await office.as(noor, 'getThread', { threadId: thread.id })).drafts.at(-1)?.status).toBe('typing')
  expect(onFile(await office.as(noor, 'editProfile', { ...input, value: '' }), 'vehicles')).toBe('')
})

test('when a broker leaves, Ava speaks first, and only speaks', async () => {
  const office = makeOffice()
  const ana = office.join('a', 'Ana Lee', 'customer')
  const noor = office.join('n', 'Noor S', 'broker')
  const { thread } = await office.ask(ana, 'I moved')
  const leave = async () => {
    const at = async () => ({ threadId: thread.id, brokerId: 'n' as never, expectedVersion: (await office.as(noor, 'getThread', { threadId: thread.id })).thread.version })
    await office.as(noor, 'takeOver', await at())
    await office.as(noor, 'handBack', await at())
  }
  const latest = async () => office.as(noor, 'getThread', { threadId: thread.id })
  office.db.exec(`DELETE FROM drafts`)

  await leave()
  const [turn] = await office.run(Desk.pendingTurns)
  expect(turn!.prompt.messages.at(-1)?.content).toContain('(Noor left the chat.)')
  await office.aiSays({ reply: 'What is your new address?' })
  expect((await latest()).drafts.at(-1)).toMatchObject({ status: 'typing', body: 'Noor has left the chat, so it’s me, Ava, again. What is your new address?' })

  // The AI fails, or tries to do more than speak: a short true line, no ping, no request, no bouncing back.
  for (const choice of [{ action: 'wants_person' as const, reply: '' }, { action: 'send_documents' as const, reply: '', ping: 'x' }]) {
    await leave()
    await office.aiSays(choice)
    const after = await latest()
    expect(after.drafts.at(-1)?.body).toBe('Noor has left the chat, so it’s me, Ava, again. What would you like to do next?')
    expect(after).toMatchObject({ ping: null, thread: { state: { _tag: 'AvaHandling' } }, record: { requests: [] } })
  }

  // The customer writes first: one answer, to their message.
  await leave()
  await office.ask(ana, 'hello?')
  expect((await office.run(Desk.pendingTurns)).map((t) => t.prompt.messages.at(-1)?.content.includes('left the chat'))).toEqual([false])
})

test('a ping reaches every broker and goes away when one looks', async () => {
  const office = makeOffice()
  const ana = office.join('a', 'Ana Lee', 'customer')
  const noor = office.join('n', 'Noor S', 'broker')
  const { thread } = await office.ask(ana, 'someone hit me on the 401')
  await office.aiSays({ reply: 'I’ve pinged a broker. Is anyone hurt?', ping: 'Accident on the 401' })
  expect((await office.as(noor, 'getDesk', {})).threads[0]).toMatchObject({ ping: 'Accident on the 401', state: { _tag: 'AvaHandling' } })
  expect((await office.as(ana, 'getThread', { threadId: thread.id })).ping).toBeNull()
  expect(await office.refusal(ana, 'seePing', { threadId: thread.id })).toBe('NotAllowed')
  expect((await office.as(noor, 'seePing', { threadId: thread.id })).ping).toBeNull()
})

test('no ping goes out if a broker took over while she was thinking', async () => {
  const office = makeOffice()
  const ana = office.join('a', 'Ana Lee', 'customer')
  const noor = office.join('n', 'Noor S', 'broker')
  const { thread } = await office.ask(ana, 'I moved')
  const [turn] = await office.run(Desk.pendingTurns)
  await office.as(noor, 'takeOver', { threadId: thread.id, expectedVersion: thread.version, brokerId: 'n' as never })
  await office.run(Desk.finishTurn(turn!.draftId, { ok: true, model: 'Test AI', ms: 1, choice: { action: 'send_documents', change: null, reply: '', ping: 'x' } }))
  const after = await office.as(noor, 'getThread', { threadId: thread.id })
  expect(after).toMatchObject({ ping: null, record: { requests: [] } })
})

test('chats are kept per person, and an empty one is reused', async () => {
  const office = makeOffice()
  const [ana, ben] = [office.join('a', 'Ana Lee', 'customer'), office.join('b', 'Ben Wu', 'customer')]
  await office.ask(ana, 'hello')
  const second = await office.as(ana, 'startChat', {})
  expect((await office.as(ana, 'startChat', {})).thread.id).toBe(second.thread.id)
  expect((await office.as(ana, 'getDesk', {})).threads).toHaveLength(2)
  expect((await office.as(ben, 'getDesk', {})).threads).toHaveLength(1)
  signOut(office.db, 'hash-a-customer')
  office.join('a', 'Ana Lee', 'customer')
  expect((await office.as(ana, 'getDesk', {})).threads).toHaveLength(2)
})

test('deleting a chat really removes its text, for everyone', async () => {
  const office = makeOffice()
  const [ana, ben] = [office.join('a', 'Ana Lee', 'customer'), office.join('b', 'Ben Wu', 'customer')]
  const noor = office.join('n', 'Noor S', 'broker')
  const threadId = (await office.as(ana, 'getDesk', {})).threads[0]!.id
  await sendRequest(office, ana, threadId, 'I moved to 77 Zebra Lane', { change: 'Change the address', detail: '77 Zebra Lane' })
  expect(await office.refusal(ben, 'deleteChat', { threadId })).toBe('NotFound')
  expect(await office.refusal(noor, 'deleteChat', { threadId })).toBe('NotAllowed')

  await office.as(ana, 'customerMessage', { threadId, channel: 'web', body: 'hello again' })
  const [turn] = await office.run(Desk.pendingTurns)
  expect((await office.as(ana, 'deleteChat', { threadId })).threads).toHaveLength(0)
  expect(await office.refusal(noor, 'getThread', { threadId })).toBe('NotFound')
  // An AI answer that arrives after the deletion has nowhere to go.
  await office.run(Desk.finishTurn(turn!.draftId, { ok: true, model: 'Test AI', ms: 1, choice: { action: 'reply', change: null, reply: 'Hi' } }))
  const tables = office.db.exec(`SELECT name FROM sqlite_master WHERE type = 'table'`).map((t) => String(t.name))
  for (const table of tables) expect(JSON.stringify(office.db.exec(`SELECT * FROM ${table}`)), table).not.toMatch(/zebra/i)
})

test('deleting chats does not reset the daily AI limit', async () => {
  const office = makeOffice()
  const ana = office.join('a', 'Ana Lee', 'customer')
  for (let i = 0; i < Desk.AI_TURNS_PER_DAY; i++) office.db.exec('INSERT INTO ai_turns (who, at) VALUES (?, ?)', 'a', new Date().toISOString())
  const { threads } = await office.as(ana, 'getDesk', {})
  await office.as(ana, 'deleteChat', { threadId: threads[0]!.id })
  await office.as(ana, 'startChat', {})
  expect((await office.ask(ana, 'hello')).drafts.at(-1)?.status).toBe('typing')
})

/* ---------------- signing in with Google ---------------- */

const SITE = 'https://desk.test'
const keys = { id: 'client-1', secret: 'secret-1' }
const jwt = (claims: object) => `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.x`

async function attempt(change: { claims?: object; state?: string; query?: string; cookie?: string; status?: number; app?: string } = {}, as = 'broker') {
  const start = await startSignIn(new URL(`${SITE}/auth/google?as=${as}${change.app === undefined ? '' : `&app=${change.app}`}`), keys)
  const google = new URL(start.headers.get('location')!)
  const cookie = change.cookie ?? start.headers.getSetCookie()[0]!.split(';')[0]!
  const claims = { iss: 'https://accounts.google.com', aud: 'client-1', exp: Date.now() / 1000 + 600, nonce: google.searchParams.get('nonce'), sub: '42', name: 'Zoë Tran', ...change.claims }
  const fetcher = vi.fn(async () => Response.json({ id_token: jwt(claims) }, { status: change.status ?? 200 }))
  const url = new URL(`${SITE}/auth/callback?state=${change.state ?? google.searchParams.get('state')}${change.query ?? '&code=abc'}`)
  const save = vi.fn(async () => {})
  const saveCode = vi.fn(async (_code: string, _challenge: string, _person: object) => {})
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
  const response = await finishSignIn(new Request(url, { headers: { cookie } }), url, keys, save, saveCode, { fetcher: fetcher as unknown as typeof fetch })
  quiet.mockRestore()
  return { google, response, save, saveCode, fetcher }
}

test('a good sign-in saves the person and sets a private cookie', async () => {
  const { google, response, save, fetcher } = await attempt()
  expect(google.searchParams.get('scope')).toBe('openid profile')
  expect(google.searchParams.get('code_challenge_method')).toBe('S256')
  expect(google.toString()).not.toContain('secret-1')
  const sent = new URLSearchParams(String((fetcher.mock.calls[0] as unknown as [string, RequestInit])[1].body))
  expect(await hashToken(sent.get('code_verifier')!)).toBe(google.searchParams.get('code_challenge'))

  const session = response.headers.getSetCookie().find((c) => c.startsWith('bd_session='))!
  for (const flag of ['HttpOnly', 'Secure', 'SameSite=Lax']) expect(session).toContain(flag)
  const token = sessionToken(new Request(SITE, { headers: { cookie: session.split(';')[0]! } }))!
  // Only the hash is stored.
  expect(save).toHaveBeenCalledWith(await hashToken(token), { id: 'google-42', name: 'Zoë Tran', role: 'broker' })
  expect(response.headers.get('location')).toBe('/desk')
})

test('anything but an exact "broker" signs in as a customer', async () => {
  expect((await attempt({}, 'admin')).save).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ role: 'customer' }))
})

test.each([
  ['a state that does not match', { state: 'wrong' }],
  ['no cookie from this browser', { cookie: 'x=y' }],
  ['pressing cancel', { query: '&error=access_denied' }],
  ['no code', { query: '' }],
  ['Google saying no', { status: 400 }],
  ['a token for another app', { claims: { aud: 'other-app' } }],
  ['a token from someone else', { claims: { iss: 'https://evil.test' } }],
  ['an old token', { claims: { exp: 1 } }],
  ['a replayed token', { claims: { nonce: 'other' } }],
  ['a token without an id', { claims: { sub: undefined } }],
])('sign-in fails safely with %s', async (_name, change) => {
  const { response, save } = await attempt(change)
  expect(save).not.toHaveBeenCalled()
  expect(response.headers.get('location')).toMatch(/^\/desk\?problem=/)
  expect(response.headers.getSetCookie().some((c) => c.startsWith('bd_session='))).toBe(false)
})

test('without keys the page says sign-in is off', async () => {
  expect((await startSignIn(new URL(`${SITE}/auth/google`), { id: '', secret: '' })).headers.get('location')).toBe('/desk?problem=setup')
})

test('other sites cannot call the office', () => {
  const url = new URL(`${SITE}/api/office/rpc/takeOver`)
  const from = (origin: string, type = 'application/json') => checkRequest(new Request(url, { method: 'POST', headers: { origin, 'content-type': type } }), url)
  expect(from('https://evil.test')?.status).toBe(403)
  expect(from(SITE, 'text/plain')?.status).toBe(415)
  expect(from(SITE)).toBeNull()
  expect(checkRequest(new Request(url), url)?.status).toBe(405)
})

/* ---------------- the iPhone app ---------------- */

test('the app gets a one-time code, never the session itself', async () => {
  const secret = randomToken()
  const challenge = await hashToken(secret)
  const { response, save, saveCode } = await attempt({ app: challenge })
  const back = new URL(response.headers.get('location')!)
  const code = back.searchParams.get('code')!
  expect(back.protocol).toBe('brokerdesk:')
  expect(save).not.toHaveBeenCalled()
  expect(response.headers.getSetCookie().some((c) => c.startsWith('bd_session='))).toBe(false)
  expect(saveCode).toHaveBeenCalledWith(await hashToken(code), challenge, expect.objectContaining({ role: 'broker' }))

  const { db } = createNodeSql()
  initOffice(db)
  const person = { id: 'google-42', name: 'Zoë Tran', role: 'broker' as const }
  const swap = async (codeHash: string, sent: string) => useAppCode(db, new Date(), codeHash, sent) !== null
  const send = (body: object) => finishAppSignIn(new Request(`${SITE}/auth/app`, { method: 'POST', body: JSON.stringify(body) }), swap)
  saveAppCode(db, new Date(), await hashToken(code), challenge, person)
  expect((await send({ code, secret }))?.token).toMatch(/^[\w-]{43}$/)
  expect(await send({ code, secret })).toBeNull()

  // Another app that caught the code does not know the secret, and its try uses the code up.
  saveAppCode(db, new Date(), await hashToken(code), challenge, person)
  expect(await send({ code, secret: randomToken() })).toBeNull()
  expect(await send({ code, secret })).toBeNull()

  saveAppCode(db, new Date(Date.now() - 180_000), await hashToken(code), challenge, person)
  expect(await send({ code, secret })).toBeNull()
  expect(await send({})).toBeNull()
})

test('a cancelled app sign-in goes back to the app', async () => {
  const { response } = await attempt({ app: await hashToken('x'), query: '&error=access_denied' })
  expect(response.headers.get('location')).toBe('brokerdesk://signed-in?problem=cancelled')
})

test('the app signs requests with a header', () => {
  const token = randomToken()
  expect(sessionToken(new Request(SITE, { headers: { authorization: `Bearer ${token}` } }))).toBe(token)
  expect(sessionToken(new Request(SITE, { headers: { authorization: 'Bearer nope' } }))).toBeNull()
})
