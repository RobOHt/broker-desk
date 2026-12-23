import * as fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import type { BrokerId } from '../src/domain/model'
import * as Desk from '../src/domain/desk'
import { SAM } from '../src/domain/chats'
import { maskPii } from '../src/domain/privacy'
import { makeDesk } from './helpers'

describe('private numbers', () => {
  const digits = (n: number) => fc.string({ unit: fc.constantFrom(...'0123456789'), minLength: n, maxLength: n })
  const gap = fc.constantFrom('', ' ', '-', '.', ' - ')

  test('every way of writing a licence number is hidden', async () => {
    await fc.assert(
      fc.property(fc.constantFrom(...'ABCxyz'), digits(4), digits(5), digits(5), gap, gap, (letter, a, b, c, g1, g2) => {
        const masked = maskPii(`it is ${letter}${a}${g1}${b}${g2}${c} thanks`)
        expect(masked.found).toContain('licence')
        expect(masked.text.replace(/\D/g, '')).toBe(c.slice(-3))
      }),
    )
  })

  test('every way of writing a card number is hidden', async () => {
    await fc.assert(
      fc.property(digits(4), digits(4), digits(4), digits(4), gap, (a, b, c, d, g) => {
        const masked = maskPii(`card ${[a, b, c, d].join(g)} ok`)
        expect(masked.found).toEqual(['card'])
        expect(masked.text.replace(/\D/g, '')).toBe(d)
      }),
    )
  })

  test('calling it twice gives the same answer', () => {
    const text = 'L4821-95310-00426'
    expect(maskPii(text)).toEqual(maskPii(text))
  })

  test('phone and policy numbers are left alone', () => {
    expect(maskPii('call 416 555 0148 about DEMO-4410').found).toEqual([])
  })
})

describe('safety of each write', () => {
  test('a crash half way leaves nothing behind', async () => {
    const desk = makeDesk()
    const chat = await desk.open('owen_new')
    // Break the last write of a takeover. The first two must disappear with it.
    desk.db.exec(`CREATE TRIGGER broken BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT, 'disk on fire'); END`)
    const response = await desk.rpc('takeOver', { threadId: chat.thread.id, expectedVersion: 1, brokerId: 'sam' })
    desk.db.exec('DROP TRIGGER broken')
    expect(response).toEqual({
      status: 500,
      changed: false,
      body: { ok: false, error: { tag: 'Internal', message: 'Something broke on our side. Please try again.' } },
    })
    expect(await desk.read(chat)).toEqual(chat)
  })

  test('the log refuses edits and deletes', () => {
    const desk = makeDesk()
    expect(() => desk.db.exec(`UPDATE audit_events SET actor = 'nobody'`)).toThrow(/append only/)
    expect(() => desk.db.exec('DELETE FROM audit_events')).toThrow(/append only/)
  })

  test('a corrupt row fails instead of looking fine', async () => {
    const desk = makeDesk()
    const chat = await desk.open('owen_new')
    desk.db.exec(`UPDATE threads SET policy = '{broken' WHERE id = ?`, chat.thread.id)
    expect((await desk.rpc('getThread', { threadId: chat.thread.id })).status).toBe(500)
  })

  test('the export has every event', async () => {
    const desk = makeDesk()
    const chat = await desk.open('daniel_sam')
    for (let i = 0; i < 180; i++) await desk.run(desk.customer(chat, `message ${i}`))
    const log = await desk.run(Desk.exportAudit)
    expect(log.total).toBeGreaterThan(180)
    expect(log.events.length).toBe(log.total)
  })
})

describe('who may do what', () => {
  test('an unknown broker is refused, not swapped for a real one', async () => {
    const desk = makeDesk()
    const chat = await desk.open('owen_new')
    const error = await desk.refused(desk.takeOver(chat, 'mallory' as BrokerId))
    expect(error._tag).toBe('UnknownBroker')
    expect((await desk.read(chat)).thread).toEqual(chat.thread)
  })

  test('a broker must be in charge to reply', async () => {
    const desk = makeDesk()
    const chat = await desk.open('owen_new')
    const error = await desk.refused(
      Desk.brokerReply({ threadId: chat.thread.id, brokerId: SAM, expectedVersion: chat.thread.version, body: 'hi' }),
    )
    expect(error._tag).toBe('NotYourChat')
  })

  test('three wrong codes bring in a broker', async () => {
    const desk = makeDesk()
    let chat = await desk.open('owen_code')
    for (const code of ['1111', '2222', '3333']) chat = await desk.run(desk.customer(chat, `YES ${code}`))
    expect(chat.thread.state).toEqual({ _tag: 'NeedsBroker', reason: 'code_failed' })
  })
})

describe('the API', () => {
  test('there is no reset', async () => {
    const desk = makeDesk()
    for (const name of ['resetWorkspace', 'reset', 'constructor', '__proto__']) {
      expect((await desk.rpc(name, {})).status).toBe(404)
    }
  })

  test('bad input is refused with a plain message', async () => {
    const desk = makeDesk()
    const chat = await desk.open('owen_new')
    for (const body of ['', '   ', 'x'.repeat(1001)]) {
      const response = await desk.rpc('customerMessage', { threadId: chat.thread.id, channel: 'sms', body })
      expect(response).toMatchObject({ status: 400, changed: false })
    }
  })

  test('a refused request does not tell other pages to reload', async () => {
    const desk = makeDesk()
    const chat = await desk.open('owen_new')
    const response = await desk.rpc('takeOver', { threadId: chat.thread.id, expectedVersion: 99, brokerId: 'sam' })
    expect(response).toMatchObject({ status: 409, changed: false })
  })
})
