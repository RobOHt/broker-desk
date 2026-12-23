import * as fc from 'fast-check'
import { describe, expect, test, vi } from 'vitest'
import { AI_ACTIONS, buildPrompt, groundedDetail, parseChoice, problemWith } from '../src/domain/ava-ai'
import { CHANGE_SUMMARIES } from '../src/domain/decide'
import * as Desk from '../src/domain/desk'
import { SAM } from '../src/domain/chats'
import { migrate } from '../src/domain/sql'
import { askAva } from '../src/server/ava-client'
import { createNodeSql } from '../src/server/node-sqlite'
import { networkOf } from '../src/server/visitor'
import { makeDesk } from './helpers'

const avaLines = (view: { messages: ReadonlyArray<{ sender: string; body: string }> }) => view.messages.filter((m) => m.sender === 'ava')

describe('what the AI may decide', () => {
  test('its words go out while Ava is in charge, and the chat says who wrote them', async () => {
    const desk = makeDesk({ ai: true })
    const chat = await desk.run(desk.customer(await desk.openChat(), 'my dog ate my couch'))
    expect(chat.drafts.at(-1)).toMatchObject({ status: 'thinking', body: '' })
    await desk.aiSays({ reply: 'Oh no, poor couch!' })
    expect((await desk.read(chat)).drafts.at(-1)).toMatchObject({ status: 'typing', body: 'Oh no, poor couch!' })
    await desk.finishTyping()
    expect((await desk.read(chat)).messages.at(-1)).toMatchObject({ body: 'Oh no, poor couch!', note: 'Written by Test AI' })
  })

  test('without the detail it can only ask for it', async () => {
    const desk = makeDesk({ ai: true })
    const chat = await desk.run(desk.customer(await desk.openChat(), 'I moved'))
    await desk.aiSays({ action: 'start_change', change: 'Change the address', detail: '99 Made Up Road, Ottawa', reply: 'Congrats!' })
    const after = await desk.read(chat)
    expect(after.thread.request).toEqual({ _tag: 'NeedsDetail', summary: 'Change the address' })
    expect(after.drafts.at(-1)?.body).toBe('Congrats! What’s the new address, with the city and postal code?')
  })

  test('a detail counts only if the customer wrote it', () => {
    expect(groundedDetail('12 King St W, Toronto', 'hey i moved to 12 king st w toronto last week')).toBe('12 King St W, Toronto')
    expect(groundedDetail('12 King St W, Toronto, ON', 'i moved to 12 king st w toronto')).toBeNull()
    expect(groundedDetail('new phone number 416 555 0199', 'it is 416 555 0199 now')).not.toBeNull()
    expect(groundedDetail('  ', 'x')).toBeNull()
  })

  test('a change still needs the YES code, made by the system', async () => {
    const desk = makeDesk({ ai: true })
    const chat = await desk.run(desk.customer(await desk.openChat(), 'we traded the Civic for a RAV4'))
    await desk.aiSays({ action: 'start_change', change: 'Add a car', detail: 'RAV4', reply: 'Nice ride!' })
    const after = await desk.read(chat)
    const { request } = after.thread
    if (request._tag !== 'AwaitingCode') throw new Error('No code was made')
    expect(after.drafts.at(-1)?.body).toContain(`Nice ride! Reply YES ${request.code}`)
  })

  test('a coverage question the rules missed goes to a broker', async () => {
    const desk = makeDesk({ ai: true })
    const chat = await desk.run(desk.customer(await desk.openChat(), 'if my buddy crashes my car who is on the hook'))
    expect(chat.thread.state._tag).toBe('AvaHandling')
    await desk.aiSays({ action: 'coverage_question', reply: 'You are covered!' })
    const after = await desk.read(chat)
    expect(after.thread.state).toMatchObject({ _tag: 'NeedsBroker', reason: 'coverage_question' })
    await desk.finishTyping()
    expect(avaLines(await desk.read(chat))).toHaveLength(1)
  })

  test.each(['STOP', 'I want to talk to a person', 'Am I covered for floods?', 'Her licence is L4821-95310-00426', 'YES 1234'])('the AI is never asked about: %s', async (text) => {
    const desk = makeDesk({ ai: true })
    await desk.run(desk.customer(await desk.openChat(), text))
    expect(await desk.run(Desk.pendingTurns)).toHaveLength(0)
  })

  test('the examples never use it', async () => {
    const desk = makeDesk({ ai: true })
    await desk.run(desk.customer(await desk.open('owen_new'), 'hello'))
    expect(await desk.run(Desk.pendingTurns)).toHaveLength(0)
  })
})

describe('when the AI is late, down or interrupted', () => {
  test('taking over while it thinks blocks the reply', async () => {
    const desk = makeDesk({ ai: true })
    const chat = await desk.run(desk.customer(await desk.openChat(), 'hello'))
    const [turn] = await desk.run(Desk.pendingTurns)
    await desk.run(desk.takeOver(chat))
    await desk.run(Desk.finishTurn(turn!.draftId, { ok: true, choice: { action: 'reply', change: null, reply: 'Hi!' }, model: 'Test AI', ms: 1 }))
    await desk.finishTyping()
    const after = await desk.read(chat)
    expect(after.drafts.at(-1)).toMatchObject({ status: 'blocked', blockedReason: 'A broker took over while Ava was thinking.' })
    expect(avaLines(after)).toHaveLength(1)
  })

  test.each(['fails', 'never answers'])('the script answers when it %s', async (how) => {
    const desk = makeDesk({ ai: true })
    const chat = await desk.run(desk.customer(await desk.openChat(), 'I bought a new car'))
    if (how === 'fails') await desk.aiSays(null)
    else {
      desk.tick(Desk.AI_DEADLINE_MS + 1)
      // The open page refreshes only if it is told which chat changed.
      expect((await desk.run(Desk.settleDrafts)).changed).toEqual([chat.thread.id])
    }
    const waiting = await desk.read(chat)
    expect(waiting.thread.request._tag).toBe('NeedsDetail')
    await desk.finishTyping()
    expect((await desk.read(chat)).messages.at(-1)).toMatchObject({ sender: 'ava', note: 'Scripted backup reply' })
  })

  test('a second answer to the same message changes nothing', async () => {
    const desk = makeDesk({ ai: true })
    const chat = await desk.run(desk.customer(await desk.openChat(), 'hello'))
    const [turn] = await desk.run(Desk.pendingTurns)
    await desk.aiSays({})
    const before = await desk.read(chat)
    await desk.run(Desk.finishTurn(turn!.draftId, { ok: true, choice: { action: 'wants_person', change: null, reply: '' }, model: 'Test AI', ms: 1 }))
    expect(await desk.read(chat)).toEqual(before)
  })

  test('two quick messages get one answer that sees both', async () => {
    const desk = makeDesk({ ai: true })
    let chat = await desk.run(desk.customer(await desk.openChat(), 'hello'))
    chat = await desk.run(desk.customer(chat, 'my dog ate my couch'))
    const turns = await desk.run(Desk.pendingTurns)
    expect(turns).toHaveLength(1)
    expect(turns[0]!.prompt.messages.at(-1)?.content).toBe('hello\nmy dog ate my couch')
  })

  test('after the daily limit, Ava uses her script', async () => {
    const desk = makeDesk({ ai: true })
    let chat = await desk.openChat()
    for (let i = 0; i < Desk.AI_TURNS_PER_DAY; i++) chat = await desk.run(desk.customer(chat, 'hello'))
    expect(chat.drafts.at(-1)?.status).toBe('thinking')
    chat = await desk.run(desk.customer(chat, 'hello'))
    expect(chat.drafts.at(-1)?.status).toBe('typing')
  })

  test('in any order of events, Ava only ever sends while she is in charge', async () => {
    const step = fc.oneof(
      fc.constantFrom('hello', 'I moved', 'STOP', 'talk to a person').map((say) => ({ do: 'customer' as const, say })),
      fc.record({ do: fc.constant('ai' as const), action: fc.constantFrom(...AI_ACTIONS), change: fc.constantFrom(null, ...CHANGE_SUMMARIES) }),
      fc.constantFrom('aiFails', 'takeOver', 'handBack', 'wait').map((d) => ({ do: d as 'aiFails' | 'takeOver' | 'handBack' | 'wait' })),
    )
    await fc.assert(
      fc.asyncProperty(fc.array(step, { minLength: 3, maxLength: 14 }), async (steps) => {
        const desk = makeDesk({ ai: true })
        const chat = await desk.openChat()
        for (const s of steps) {
          const before = await desk.read(chat)
          if (s.do === 'customer') await desk.run(desk.customer(before, s.say))
          if (s.do === 'ai') await desk.aiSays({ action: s.action, change: s.change })
          if (s.do === 'aiFails') await desk.aiSays(null)
          if (s.do === 'takeOver') await desk.driver.takeOver(before, SAM, before.thread.version)
          if (s.do === 'handBack') await desk.driver.handBack(before, SAM)
          if (s.do === 'wait') await desk.finishTyping()
          const after = await desk.read(chat)
          if (before.thread.state._tag !== 'AvaHandling') expect(avaLines(after)).toHaveLength(avaLines(before).length)
          if (s.do !== 'wait') expect(avaLines(after)).toHaveLength(avaLines(before).length)
        }
        desk.close()
      }),
      { numRuns: 200 },
    )
  })
})

describe('the second check on its words', () => {
  const say = (reply: string) => problemWith({ action: 'reply', change: null, reply })
  test.each([
    'Good news, you’re covered for that.',
    'You are fully insured in Florida.',
    'Your policy covers it.',
    'Let’s get your policy updated so you stay properly covered.',
    'I’ve passed your request to our team.',
    'I just updated your address.',
    'Your address has been changed.',
    'I’ll have someone call you.',
    'A licensed broker will call you today.',
    'It would be $40 a month.',
    'You could get 10% off.',
    'Reply YES 1234 to confirm.',
    'I’m a real person, promise.',
    '',
    'a'.repeat(400),
  ])('stops: %s', (reply) => expect(say(reply)).not.toBeNull())
  test.each([
    'Oh no, poor couch! Is there anything I can help with today?',
    'I’m sorry, a 30% increase is frustrating. Would you like a broker to step in?',
    'I’m Ava, an AI assistant. Would you like to talk to a broker?',
    'That sounds scary. Is everyone safe? If anyone is hurt, call 911.',
  ])('allows: %s', (reply) => expect(say(reply)).toBeNull())
  describe('after a request was sent', () => {
    const filed = { _tag: 'Filed' as const, summary: 'Change the address', ticketId: 'CHG-123456', filedAt: '' }
    const after = (reply: string) => problemWith({ action: 'reply', change: null, reply }, filed)
    test.each([
      'A broker will review it, and it isn’t approved yet.',
      'Your request was sent. The number is CHG-123456.',
      'Your address change request, CHG-123456, has been sent. It is not approved yet.',
      'A licensed broker will review your address change. Would you like to talk to one now?',
    ])('allows what is true: %s', (reply) => expect(after(reply)).toBeNull())
    test.each(['A broker will call you tomorrow.', 'A broker will review it and call you today.', 'Your address has been changed.', 'It is approved.', 'It is not covered.', 'Your pink card has been sent.', 'You’re covered at the new place.'])('still stops: %s', (reply) =>
      expect(after(reply)).not.toBeNull())
    test('the same request is not started twice, a different one is fine', () => {
      expect(problemWith({ action: 'start_change', change: 'Change the address', reply: 'Sure!' }, filed)).not.toBeNull()
      expect(problemWith({ action: 'start_change', change: 'Add a car', reply: 'Sure!' }, filed)).toBeNull()
    })
  })

  test('a change must be on the list', () => {
    expect(parseChoice('{"action":"start_change","change":"Give a refund","reply":"ok"}')).toBeNull()
    expect(problemWith({ action: 'start_change', change: null, reply: 'ok' })).not.toBeNull()
  })
})

test('the AI never sees a code or a private number', async () => {
  const desk = makeDesk({ ai: true })
  let chat = await desk.run(desk.customer(await desk.openChat(), 'I moved to 5 Elm Ave'))
  await desk.aiSays({ action: 'start_change', change: 'Change the address', detail: '5 Elm Ave', reply: 'Congrats!' })
  await desk.finishTyping()
  chat = await desk.run(desk.customer(await desk.read(chat), 'my licence is L4821-95310-00426'))
  await desk.finishTyping()
  chat = await desk.read(chat)
  const { request } = chat.thread
  if (request._tag !== 'AwaitingCode') throw new Error('No code was made')
  const prompt = JSON.stringify(buildPrompt(chat.thread, chat.messages))
  expect(prompt).toContain('YES ****')
  expect(prompt).not.toContain(request.code)
  expect(prompt).not.toContain('95310')
})

describe('calling the AI service', () => {
  const prompt = { system: 's', messages: [], request: { _tag: 'NoRequest' as const } }
  const answer = (content: string, finish_reason = 'stop', status = 200) =>
    vi.fn(async () => Response.json({ choices: [{ finish_reason, message: { content } }] }, { status })) as unknown as typeof fetch
  const good = '{"action":"reply","change":null,"reply":"Hi there!"}'

  test('wording that breaks a rule gets one more try, with the reason', async () => {
    const replies = ['{"action":"reply","change":null,"reply":"You are covered."}', good]
    const fetcher = vi.fn(async () => Response.json({ choices: [{ finish_reason: 'stop', message: { content: replies.shift() } }] }))
    expect(await askAva(prompt, 'k', { fetcher: fetcher as unknown as typeof fetch })).toMatchObject({ ok: true, choice: { reply: 'Hi there!' } })
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(String((fetcher.mock.calls[1] as unknown as [string, RequestInit])[1].body)).toContain('promised coverage')
  })

  test('a good answer comes back', async () => expect(await askAva(prompt, 'k', { fetcher: answer(good) })).toMatchObject({ ok: true, choice: { reply: 'Hi there!' } }))
  test.each([
    ['out of money', answer('', 'stop', 402)],
    ['too many requests', answer('', 'stop', 429)],
    ['server error', answer('', 'stop', 500)],
    ['not JSON', answer('Hi there!')],
    ['cut short', answer(good, 'length')],
    ['breaks a rule', answer('{"action":"reply","change":null,"reply":"You are covered."}')],
    ['no network', vi.fn(async () => { throw new TypeError('no network') }) as unknown as typeof fetch],
  ])('%s becomes a value, not a crash', async (_name, fetcher) => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await askAva(prompt, 'k', { fetcher })).ok).toBe(false)
    quiet.mockRestore()
  })
})

test('a copy made before the AI existed still opens', () => {
  const { db, close } = createNodeSql()
  db.exec(`CREATE TABLE drafts (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, thread_id TEXT NOT NULL, channel TEXT NOT NULL,
    body TEXT NOT NULL, base_version INTEGER NOT NULL, status TEXT NOT NULL, blocked_reason TEXT, due_at TEXT NOT NULL, created_at TEXT NOT NULL, settled_at TEXT)`)
  migrate(db)
  migrate(db)
  expect(db.exec(`SELECT name FROM pragma_table_info('drafts')`).map((r) => r.name)).toEqual(expect.arrayContaining(['inbound', 'writing_at', 'source']))
  close()
})

test('one home on IPv6 counts as one network', async () => {
  const from = (ip: string) => networkOf(new Request('https://x.test', { headers: { 'cf-connecting-ip': ip } }))
  expect(await from('2001:db8:1:2:aaaa::1')).toBe(await from('2001:db8:1:2:bbbb::9'))
  expect(await from('2001:db8:1:2::1')).not.toBe(await from('2001:db8:1:3::1'))
  expect(await from('1.2.3.4')).not.toBe(await from('1.2.3.5'))
})
