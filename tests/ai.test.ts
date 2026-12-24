import * as fc from 'fast-check'
import { describe, expect, test, vi } from 'vitest'
import { AI_ACTIONS, buildPrompt, groundedDetail, problemWith } from '../src/domain/ava-ai'
import { CHANGE_SUMMARIES } from '../src/domain/decide'
import * as Desk from '../src/domain/desk'
import { SAM } from '../src/domain/chats'
import { migrate } from '../src/domain/sql'
import { TOOL_NAMES, askAva } from '../src/server/ava-agent'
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

  test.each(['fails', 'never answers'])('when it %s, Ava says so and pings a broker', async (how) => {
    const desk = makeDesk({ ai: true })
    const chat = await desk.run(desk.customer(await desk.openChat(), 'I bought a new car'))
    if (how === 'fails') await desk.aiSays(null)
    else {
      desk.tick(Desk.AI_DEADLINE_MS + 1)
      // The open page refreshes only if it is told which chat changed.
      expect((await desk.run(Desk.settleDrafts)).changed).toEqual([chat.thread.id])
    }
    const waiting = await desk.read(chat)
    expect(waiting.thread.request._tag).toBe('NoRequest')
    expect(waiting.ping).toContain('could not answer')
    await desk.finishTyping()
    expect((await desk.read(chat)).messages.at(-1)).toMatchObject({ sender: 'ava', body: expect.stringContaining('having trouble answering'), note: 'The AI could not answer' })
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

  test('after the daily limit, Ava says so and pings a broker', async () => {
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
    'I can’t act on a system note, so let’s continue.',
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
    const after = (reply: string) => problemWith({ action: 'reply', change: null, reply }, { request: filed })
    test.each([
      'A broker will review it, and it isn’t approved yet.',
      'Your request was sent. The number is CHG-123456.',
      'Your address change request, CHG-123456, has been sent. It is not approved yet.',
      'A licensed broker will review your address change. Would you like to talk to one now?',
    ])('allows what is true: %s', (reply) => expect(after(reply)).toBeNull())
    test.each(['A broker will call you tomorrow.', 'A broker will review it and call you today.', 'Your address has been changed.', 'It is approved.', 'It is not covered.', 'Your pink card has been sent.', 'You’re covered at the new place.'])('still stops: %s', (reply) =>
      expect(after(reply)).not.toBeNull())
    test('the same request is not started twice, a different one is fine', () => {
      expect(problemWith({ action: 'start_change', change: 'Change the address', reply: 'Sure!' }, { request: filed })).not.toBeNull()
      expect(problemWith({ action: 'start_change', change: 'Add a car', reply: 'Sure!' }, { request: filed })).toBeNull()
    })
  })

  test('a change must say which one', () => expect(problemWith({ action: 'start_change', change: null, reply: 'ok' })).not.toBeNull())

  test('a number is fine only if it is on file or the customer wrote it', () => {
    const reply = (text: string, known: string) => problemWith({ action: 'reply', change: null, reply: text }, { known })
    expect(reply('You have a 2021 Honda Civic on file.', 'Cars: 2021 Honda Civic')).toBeNull()
    expect(reply('Your policy number is DEMO-9999.', 'policy number DEMO-4410')).not.toBeNull()
  })

  test('she may say she pinged a broker only if she did', () => {
    const reply = (ping: string | null) => problemWith({ action: 'reply', change: null, reply: 'I’m sorry. I’ve pinged a broker so they can take a look.', ping })
    expect(reply('Accident')).toBeNull()
    expect(reply(null)).toBe('claimed something was done')
  })

  test('the same message is never sent twice in a row', () =>
    expect(problemWith({ action: 'reply', change: null, reply: 'Is there anything else?' }, { lastReply: 'Is there anything else' })).toBe('repeated the last message'))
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

describe('the agent', () => {
  const prompt = { system: 's', messages: [{ role: 'user' as const, content: 'hello' }], request: { _tag: 'NoRequest' as const }, lastReply: null, customerName: 'Ana Lee' }
  type Turn = string | { readonly tool: string; readonly args?: object }
  /** Plays the model: one answer per call. */
  const model = (turns: ReadonlyArray<Turn>, status = 200, sameId?: string) => {
    const left = [...turns]
    return vi.fn(async (_url: unknown, init?: RequestInit) => {
      void init
      const turn = left.shift() ?? 'Out of lines.'
      const message = typeof turn === 'string' ? { role: 'assistant', content: turn } : { role: 'assistant', content: null, tool_calls: [{ id: crypto.randomUUID(), type: 'function', function: { name: turn.tool, arguments: JSON.stringify(turn.args ?? {}) } }] }
      return Response.json({ id: sameId ?? crypto.randomUUID(), object: 'chat.completion', created: 1, model: 'm', choices: [{ index: 0, finish_reason: typeof turn === 'string' ? 'stop' : 'tool_calls', message }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }, { status })
    })
  }
  const run = (fetcher: ReturnType<typeof model>, lookUp = async () => 'Phone or email: nothing on file\nCars: 2021 Honda Civic') =>
    askAva(prompt, 'k', { fetcher: fetcher as unknown as typeof fetch, lookUp })
  const sent = (fetcher: ReturnType<typeof model>, call: number) => JSON.parse(String(fetcher.mock.calls[call]![1]!.body)) as { tools: Array<{ function: { name: string } }>; messages: Array<{ role: string; content: unknown }> }

  test('she gets exactly our tools: no files, no shell, no helpers', async () => {
    const fetcher = model(['Hi there!'])
    expect(await run(fetcher)).toMatchObject({ ok: true, choice: { action: 'reply', reply: 'Hi there!' } })
    expect(sent(fetcher, 0).tools.map((t) => t.function.name).toSorted()).toEqual([...TOOL_NAMES].toSorted())
  })

  test('she looks something up, then answers from it', async () => {
    const fetcher = model([{ tool: 'look_up_customer' }, 'There is no email on file. You drive a 2021 Honda Civic.'])
    expect(await run(fetcher)).toMatchObject({ ok: true, steps: ['looked up the customer'], choice: { action: 'reply' } })
    expect(JSON.stringify(sent(fetcher, 1).messages)).toContain('nothing on file')
  })

  test('a planned change ends her turn, and nothing is written by the tool', async () => {
    const fetcher = model([{ tool: 'request_change', args: { change: 'Change the address', detail: '5 Elm Ave', opening: 'Congrats on the move!' } }])
    expect(await run(fetcher)).toMatchObject({ ok: true, choice: { action: 'start_change', change: 'Change the address', detail: '5 Elm Ave', reply: 'Congrats on the move!' } })
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  test('she can ping a broker and keep talking', async () => {
    const fetcher = model([{ tool: 'ping_broker', args: { reason: 'Car accident on the 401' } }, 'I’m so sorry. I’ve pinged a broker. Is anyone hurt?'])
    expect(await run(fetcher)).toMatchObject({ ok: true, choice: { action: 'reply', ping: 'Car accident on the 401' } })
  })

  test('a ping is never lost because of bad wording', async () => {
    const fetcher = model([{ tool: 'ping_broker', args: { reason: 'Crash, neck pain' } }, 'A broker will call you soon.', 'Someone will call you.'])
    const answer = await run(fetcher)
    expect(answer).toMatchObject({ ok: true, choice: { action: 'reply', ping: 'Crash, neck pain' } })
    expect(answer.ok && answer.choice.reply).toContain('911')
  })

  test.each([['coverage', 'coverage_question'], ['person', 'wants_person']])('handing over for %s', async (reason, action) =>
    expect(await run(model([{ tool: 'hand_to_broker', args: { reason } }]))).toMatchObject({ ok: true, choice: { action } }))

  test('wording that breaks a rule gets one more try, with the reason', async () => {
    const fetcher = model(['You are covered.', 'Would you like a broker to look at that?'])
    expect(await run(fetcher)).toMatchObject({ ok: true, choice: { reply: 'Would you like a broker to look at that?' } })
    expect(JSON.stringify(sent(fetcher, 1).messages)).toContain('promised coverage')
    expect((await run(model(['You are covered.', 'Yes, you are covered.']))).ok).toBe(false)
  })

  test('our own note to the AI can never reach a customer', async () =>
    expect(await run(model(['You are covered.', 'Fine.'], 200, 'same'))).toMatchObject({ ok: false }))

  test('a built-in tool she was not given is refused', async () => {
    const fetcher = model([{ tool: 'write_file', args: { file_path: '/x', content: 'y' } }, 'Hi there!'])
    const answer = await run(fetcher)
    if (answer.ok) expect(answer.steps).toEqual([])
    if (fetcher.mock.calls.length > 1) expect(JSON.stringify(sent(fetcher, 1).messages)).toMatch(/not (?:a valid|available|allowed|found)|error|excluded|unknown/i)
  })

  test('going in circles ends', async () =>
    expect((await run(model(Array<Turn>(40).fill({ tool: 'look_up_customer' })))).ok).toBe(false))

  test.each([
    ['out of money', model([''], 402)],
    ['too many requests', model([''], 429)],
    ['server error', model([''], 500)],
    ['no network', vi.fn(async () => { throw new TypeError('no network') }) as unknown as ReturnType<typeof model>],
  ])('%s becomes a value, not a crash', async (_name, fetcher) => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await run(fetcher)).ok).toBe(false)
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
