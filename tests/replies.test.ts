import { describe, expect, test } from 'vitest'
import { CHATS } from '../src/domain/chats'
import { decideInbound, type Decision } from '../src/domain/decide'
import type { RequestState } from '../src/domain/model'

const now = new Date('2026-01-05T15:00:00Z')
const waiting: RequestState = { _tag: 'AwaitingCode', summary: 'Add a car', code: '1234', expiresAt: '2026-01-05T15:05:00Z', attemptsLeft: 3 }
const ask = (text: string, request: RequestState = { _tag: 'NoRequest' }, pick = 0, lastReply: string | null = null): Decision =>
  decideInbound(
    { customerName: 'Owen Fraser', state: { _tag: 'AvaHandling' }, request, policy: CHATS.owen_new.policy },
    { text, pii: [], channel: 'imessage' },
    { now, newCode: '5678', newTicket: 'CHG-TEST', pick, lastReply, openDocuments: null },
  )
const replyTo = (...args: Parameters<typeof ask>) => {
  const decision = ask(...args)
  if (decision._tag !== 'AvaReplies') throw new Error(`Ava did not reply: ${decision._tag}`)
  return decision
}

describe('asking for a change first gets the missing detail', () => {
  test.each([
    ['I moved to a new place', 'Change the address'],
    ['I just moved last week', 'Change the address'],
    ['I bought a new car', 'Add a car'],
    ['Change my payment date', 'Change the payment date or method'],
    ['Take my ex off my policy', 'Remove a driver'],
    ['I have a new phone number', 'Update contact details'],
    ['cancel my policy', 'Ask a broker about cancelling'],
  ])('%s', (text, summary) => {
    const { request, body } = replyTo(text)
    expect(request).toEqual({ _tag: 'NeedsDetail', summary })
    expect(body).toContain('?')
    expect(body).not.toContain('YES')
  })

  test('the detail then gets a YES code, and is shown back', () => {
    const { request, body } = replyTo('12 King St W, Toronto M5H 1A1', { _tag: 'NeedsDetail', summary: 'Change the address' })
    expect(request).toMatchObject({ _tag: 'AwaitingCode', detail: '12 King St W, Toronto M5H 1A1', code: '5678' })
    expect(body).toContain('Reply YES 5678 to send your request: change the address (12 King St W, Toronto M5H 1A1)')
    expect(body).toContain('not a confirmation of coverage')
  })

  test.each(['I moved', 'yes', 'why do you need that?'])('"%s" is not an address', (text) =>
    expect(replyTo(text, { _tag: 'NeedsDetail', summary: 'Change the address' }).request._tag).toBe('NeedsDetail'))

  test('never mind drops it before a code exists', () =>
    expect(replyTo('never mind', { _tag: 'NeedsDetail', summary: 'Change the address' }).request._tag).toBe('NoRequest'))

  test('adding a person still needs a licence number first', () => {
    expect(replyTo('I want to add my partner Maya to my car insurance.').request._tag).toBe('NeedsLicence')
  })
})

test('after sending a request, "what next?" gets its status', () => {
  const filed: RequestState = { _tag: 'Filed', summary: 'Add a car', ticketId: 'CHG-1', filedAt: '' }
  expect(replyTo('what next?', filed)).toMatchObject({ request: filed, body: expect.stringContaining('CHG-1') })
})

test.each(['a truck just crashed into my car and my neck hurts', 'someone hit me on the 401', 'my car is on fire', 'I was rear-ended by a new car', 'my truck was stolen'])(
  'without the AI, "%s" gets the safety message and pings the brokers',
  (text) => {
    const decision = replyTo(text)
    expect(decision.body).toContain('911')
    expect(decision.ping).toBeDefined()
    expect(decision.request._tag).toBe('NoRequest')
  },
)

test('ordinary news does not look like an accident', () => {
  for (const text of ['I bought a new car', 'I moved to 5 Hurtsville Rd', 'thanks']) expect(replyTo(text).ping).toBeUndefined()
})

describe('while a code is waiting', () => {
  test('the right code files it', () => expect(replyTo('yes 1234', waiting).request).toMatchObject({ _tag: 'Filed', status: 'pending' }))
  test('a wrong code files nothing', () => expect(replyTo('YES 0000', waiting).request).toMatchObject({ _tag: 'AwaitingCode', attemptsLeft: 2 }))
  test('yes without the code files nothing', () => expect(replyTo('yes', waiting).request).toEqual(waiting))
  test('never mind drops it', () => expect(replyTo('Never mind', waiting).request).toEqual({ _tag: 'NoRequest' }))
  test('a lost code is replaced', () => expect(replyTo('I lost the code', waiting).request).toMatchObject({ code: '5678' }))
})

test('small talk varies, has no blanks left, and never repeats itself', () => {
  for (const text of ['hey', 'thanks', 'my dog ate my couch', 'why?', 'this is ridiculous', 'too expensive', 'are you a robot']) {
    const lines = new Set([0, 0.2, 0.4, 0.6, 0.8, 0.99].map((pick) => replyTo(text, undefined, pick).body))
    expect(lines.size).toBeGreaterThan(1)
    for (const line of lines) {
      expect(line).not.toMatch(/[{}]/)
      expect(replyTo(text, undefined, 0, line).body).not.toBe(line)
    }
  }
})
