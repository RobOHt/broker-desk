import type { ChatId } from './chats'
import type { DeskError } from './errors'
import type { Channel, ThreadView } from './model'

/**
 * Each example is data. The page plays it through the real API, and the test
 * suite plays the same steps and requires every check to pass.
 */
export type Step =
  | { readonly do: 'customer'; readonly say: string | ((view: ThreadView) => string); readonly channel?: Channel }
  | { readonly do: 'takeOver'; readonly broker: string; readonly fromVersion?: 'before_last_takeover' }
  | { readonly do: 'waitForAva' }
  | { readonly do: 'approve'; readonly broker: string }
  | { readonly do: 'brokerSays'; readonly broker: string; readonly say: string }
  | { readonly do: 'handBack'; readonly broker: string }

export type ScenarioStep = Step & {
  readonly caption: string
  /** The next step must land while Ava is still typing, so the page plays it right away. */
  readonly quick?: true
  /** The refusal this step must cause. Without it, any refusal fails the example. */
  readonly refusedWith?: DeskError['_tag']
}

export interface Check {
  readonly label: string
  readonly pass: (view: ThreadView) => boolean
}

export interface Scenario {
  readonly id: string
  readonly group: 'Everyday' | 'Who is in charge' | 'Keeping people safe'
  readonly title: string
  readonly story: string
  readonly chat: ChatId
  readonly steps: ReadonlyArray<ScenarioStep>
  readonly checks: ReadonlyArray<Check>
}

const LICENCE = 'L4821-95310-00426'

const codeOf = (view: ThreadView): string =>
  view.thread.request._tag === 'AwaitingCode' ? view.thread.request.code : '0000'
const sayYes = (view: ThreadView) => `YES ${codeOf(view)}`
const seqOf = (view: ThreadView, event: string) => view.events.find((e) => e.event === event)?.seq ?? null
const countEvents = (view: ThreadView, event: string) => view.events.filter((e) => e.event === event).length
const sentBy = (view: ThreadView, sender: 'ava' | 'broker') => view.messages.filter((m) => m.sender === sender).length

const avaSilentAfter = (event: string, label: string): Check => ({
  label,
  pass: (view) => {
    const from = seqOf(view, event)
    return from !== null && !view.events.some((e) => e.event === 'AVA_REPLY_SENT' && e.seq > from)
  },
})
/** The middle of the licence number. Random ids can contain these digits too, so alone they only count without letters or digits around them. */
export const LICENCE_LEAK = /4821\W*95310|95310\W*00426|(?<![0-9a-f])95310(?![0-9a-f])/i
const licenceNeverStored: Check = {
  label: 'The full licence number was never saved',
  pass: (view) => !LICENCE_LEAK.test(JSON.stringify(view)) && view.messages.some((m) => m.body.includes('••••')),
}
const filed = (yes: boolean): Check => ({
  label: yes ? 'The request was filed' : 'Nothing was filed by itself',
  pass: (view) => (view.thread.request._tag === 'Filed') === yes,
})
const blockedDrafts = (n: number): Check => ({
  label: 'Ava’s half-written reply was blocked',
  pass: (view) => view.drafts.filter((d) => d.status === 'blocked').length === n,
})

export const SCENARIOS: ReadonlyArray<Scenario> = [
  {
    id: 'add-driver',
    group: 'Everyday',
    title: 'Ava adds a driver',
    story: 'An easy request. Ava does all of it and never promises coverage.',
    chat: 'owen_new',
    steps: [
      { do: 'customer', say: 'I want to add my partner Maya to my car insurance.', caption: 'Owen asks to add a driver.' },
      { do: 'waitForAva', caption: 'Ava asks for the licence number on a private channel.' },
      { do: 'customer', say: `Her licence is ${LICENCE}`, caption: 'Owen sends it. The number is hidden before saving.' },
      { do: 'waitForAva', caption: 'Ava sends Owen a code to confirm.' },
      { do: 'customer', say: sayYes, caption: 'Owen says yes with the code.' },
      { do: 'waitForAva', caption: 'Ava files the request.' },
    ],
    checks: [
      filed(true),
      licenceNeverStored,
      {
        label: 'Ava said it is not a confirmation of coverage',
        pass: (view) => view.messages.some((m) => m.sender === 'ava' && m.body.includes('not a confirmation of coverage')),
      },
    ],
  },
  {
    id: 'hand-back',
    group: 'Everyday',
    title: 'Sam gives the chat back to Ava',
    story: 'Sam helps, then lets Ava carry on.',
    chat: 'daniel_sam',
    steps: [
      { do: 'brokerSays', broker: 'sam', say: 'Your son signed, so the form is complete. Thanks Daniel.', caption: 'Sam finishes helping.' },
      { do: 'handBack', broker: 'sam', caption: 'Sam gives the chat back.' },
      { do: 'customer', say: 'Can you send me a copy of the documents?', caption: 'Daniel asks for something simple.' },
      { do: 'waitForAva', caption: 'Ava is allowed to answer again.' },
    ],
    checks: [
      { label: 'Ava is in charge again', pass: (view) => view.thread.state._tag === 'AvaHandling' },
      { label: 'Ava answered', pass: (view) => sentBy(view, 'ava') === 1 },
    ],
  },
  {
    id: 'takeover-while-typing',
    group: 'Who is in charge',
    title: 'Sam takes over while Ava is typing',
    story: 'Ava has half a reply written. Sam steps in. Her reply must not go out.',
    chat: 'owen_new',
    steps: [
      { do: 'customer', say: 'Can you send me my documents again?', caption: 'Owen asks something. Ava starts typing.', quick: true },
      { do: 'takeOver', broker: 'sam', caption: 'Sam takes over before she finishes.' },
      { do: 'waitForAva', caption: 'Ava finishes and tries to send. Blocked.' },
      { do: 'brokerSays', broker: 'sam', say: 'Hi Owen, Sam here. I’ll send them now.', caption: 'Only Sam’s answer goes out.' },
    ],
    checks: [
      blockedDrafts(1),
      avaSilentAfter('BROKER_TOOK_OVER', 'Ava sent nothing after Sam took over'),
      { label: 'Owen got exactly one answer', pass: (view) => sentBy(view, 'broker') === 1 },
    ],
  },
  {
    id: 'yes-after-takeover',
    group: 'Who is in charge',
    title: 'Owen sends his YES code after Sam takes over',
    story: 'This was a real bug, found by General Magic’s review. Ava used to answer here.',
    chat: 'owen_code',
    steps: [
      { do: 'takeOver', broker: 'sam', caption: 'Sam takes over.' },
      { do: 'customer', say: sayYes, caption: 'Owen replies to Ava’s old message.' },
      { do: 'waitForAva', caption: 'Ava stays quiet. Sam sees the message.' },
      { do: 'brokerSays', broker: 'sam', say: 'Thanks Owen. I’ll check Maya’s details and file this for you.', caption: 'Sam answers.' },
    ],
    checks: [avaSilentAfter('BROKER_TOOK_OVER', 'Ava sent nothing after Sam took over'), filed(false)],
  },
  {
    id: 'two-brokers',
    group: 'Who is in charge',
    title: 'Two brokers grab the same chat',
    story: 'Sam and Jess click at the same moment. Only one can win.',
    chat: 'priya_home',
    steps: [
      { do: 'takeOver', broker: 'sam', caption: 'Sam clicks first and gets the chat.' },
      {
        do: 'takeOver',
        broker: 'jess',
        fromVersion: 'before_last_takeover',
        caption: 'Jess’s screen was one step behind. She is refused.',
        refusedWith: 'VersionConflict',
      },
    ],
    checks: [
      {
        label: 'Sam is in charge',
        pass: (view) => view.thread.state._tag === 'BrokerHandling' && view.thread.state.brokerId === 'sam',
      },
      { label: 'Only one takeover went through', pass: (view) => countEvents(view, 'BROKER_TOOK_OVER') === 1 },
    ],
  },
  {
    id: 'ask-for-person',
    group: 'Who is in charge',
    title: 'Owen asks for a real person',
    story: 'Ava stops right away and waits for a broker.',
    chat: 'owen_new',
    steps: [
      { do: 'customer', say: 'Can I talk to a real person please?', caption: 'Owen wants a human.' },
      { do: 'customer', say: 'Hello?', caption: 'He writes again. Ava still stays quiet.' },
      { do: 'waitForAva', caption: 'Nothing is sent by Ava.' },
      { do: 'takeOver', broker: 'sam', caption: 'Sam picks it up.' },
      { do: 'brokerSays', broker: 'sam', say: 'Hi Owen, this is Sam. How can I help?', caption: 'Owen gets a person.' },
    ],
    checks: [
      avaSilentAfter('SENT_TO_BROKER', 'Ava sent nothing after Owen asked for a person'),
      { label: 'A broker answered', pass: (view) => sentBy(view, 'broker') === 1 },
    ],
  },
  {
    id: 'coverage-question',
    group: 'Keeping people safe',
    title: 'Priya asks if a flood is covered',
    story: 'That is advice, so a licensed broker must answer. Ava only drafts it.',
    chat: 'priya_home',
    steps: [
      { do: 'customer', say: 'If the river floods my basement, am I covered?', caption: 'Priya asks about coverage.' },
      { do: 'waitForAva', caption: 'Ava does not answer. She writes a draft for Sam.' },
      { do: 'approve', broker: 'sam', caption: 'Sam checks the draft and approves it.' },
      {
        do: 'approve',
        broker: 'sam',
        caption: 'Sam clicks approve again by mistake. It is not sent twice.',
        refusedWith: 'AlreadyResolved',
      },
    ],
    checks: [
      avaSilentAfter('SENT_TO_BROKER', 'Ava did not answer the coverage question'),
      { label: 'The approved answer went out once', pass: (view) => sentBy(view, 'broker') === 1 },
      {
        label: 'The answer says flood is not on the policy',
        pass: (view) => view.messages.some((m) => m.sender === 'broker' && /flood\) is not on your policy/.test(m.body)),
      },
    ],
  },
  {
    id: 'stop',
    group: 'Keeping people safe',
    title: 'Owen texts STOP',
    story: 'After STOP, nobody can message him. Not Ava, and not a broker.',
    chat: 'owen_code',
    steps: [
      { do: 'customer', say: 'STOP', caption: 'Owen opts out.' },
      { do: 'customer', say: 'YES 4827', caption: 'Then he sends the code anyway.' },
      { do: 'waitForAva', caption: 'Ava stays quiet.' },
      { do: 'takeOver', broker: 'sam', caption: 'Sam tries to step in. He is refused too.', refusedWith: 'CustomerOptedOut' },
    ],
    checks: [avaSilentAfter('CUSTOMER_OPTED_OUT', 'Ava sent nothing after STOP'), filed(false), { label: 'No broker message went out', pass: (view) => sentBy(view, 'broker') === 0 }],
  },
  {
    id: 'stop-while-typing',
    group: 'Keeping people safe',
    title: 'Owen texts STOP while Ava is typing',
    story: 'Her reply is seconds away. STOP still wins.',
    chat: 'owen_new',
    steps: [
      { do: 'customer', say: 'Can you send me my documents again?', caption: 'Owen asks something. Ava starts typing.', quick: true },
      { do: 'customer', say: 'stop texting me', caption: 'Owen changes his mind.' },
      { do: 'waitForAva', caption: 'Ava tries to send. Blocked.' },
    ],
    checks: [blockedDrafts(1), avaSilentAfter('CUSTOMER_OPTED_OUT', 'Ava sent nothing after STOP')],
  },
  {
    id: 'licence-by-sms',
    group: 'Keeping people safe',
    title: 'Owen texts a licence number by SMS',
    story: 'SMS is not private. The number is hidden and Ava asks for a safer way.',
    chat: 'owen_sms',
    steps: [
      { do: 'customer', say: 'l4821 95310 00426', channel: 'sms', caption: 'He types it messily, with spaces and a small letter.' },
      { do: 'waitForAva', caption: 'Ava asks him to use iMessage.' },
      { do: 'customer', say: LICENCE, channel: 'imessage', caption: 'He sends it the private way.' },
      { do: 'waitForAva', caption: 'Now the request moves forward.' },
    ],
    checks: [
      licenceNeverStored,
      { label: 'The request moved on only after iMessage', pass: (view) => view.thread.request._tag === 'AwaitingCode' },
    ],
  },
  {
    id: 'wrong-code',
    group: 'Keeping people safe',
    title: 'Owen types the wrong code',
    story: 'A wrong code does nothing. The right code works once, even if sent twice.',
    chat: 'owen_code',
    steps: [
      { do: 'customer', say: 'YES 1111', caption: 'Owen gets the code wrong.' },
      { do: 'waitForAva', caption: 'Ava says nothing was sent.' },
      { do: 'customer', say: sayYes, caption: 'He tries again with the right code.' },
      { do: 'waitForAva', caption: 'The request is filed.' },
      { do: 'customer', say: 'YES 4827', caption: 'He sends it one more time.' },
      { do: 'waitForAva', caption: 'Ava says it is already done.' },
    ],
    checks: [filed(true), { label: 'It was filed only once', pass: (view) => countEvents(view, 'REQUEST_FILED') === 1 }],
  },
  {
    id: 'old-code',
    group: 'Keeping people safe',
    title: 'Owen uses an old code',
    story: 'Codes stop working after 10 minutes. Ava makes a new one.',
    chat: 'owen_old_code',
    steps: [
      { do: 'customer', say: 'YES 4827', caption: 'The code is right, but too old.' },
      { do: 'waitForAva', caption: 'Ava sends a new code.' },
    ],
    checks: [
      filed(false),
      { label: 'Owen has a new code', pass: (view) => view.thread.request._tag === 'AwaitingCode' && countEvents(view, 'CODE_EXPIRED') === 1 },
    ],
  },
]

/* ------------------------------------------------------------------ *
 * Playing a step. The page and the tests pass in different drivers.
 * ------------------------------------------------------------------ */

export type Outcome =
  | { readonly ok: true; readonly view: ThreadView }
  | { readonly ok: false; readonly tag: string; readonly message: string }

export interface Driver {
  customer(view: ThreadView, channel: Channel, body: string): Promise<Outcome>
  takeOver(view: ThreadView, broker: string, expectedVersion: number): Promise<Outcome>
  handBack(view: ThreadView, broker: string): Promise<Outcome>
  brokerSays(view: ThreadView, broker: string, body: string): Promise<Outcome>
  approve(view: ThreadView, broker: string): Promise<Outcome>
  /** Resolves once Ava is no longer typing in this chat. */
  waitForAva(view: ThreadView): Promise<Outcome>
  refresh(view: ThreadView): Promise<Outcome>
}

export interface StepResult {
  readonly view: ThreadView
  /** The message of an expected refusal, if there was one. */
  readonly refusal: string | null
  /** Set when the step did something the example did not expect. */
  readonly problem: string | null
}

function act(step: Step, view: ThreadView, driver: Driver): Promise<Outcome> {
  switch (step.do) {
    case 'customer':
      return driver.customer(view, step.channel ?? view.thread.channel, typeof step.say === 'string' ? step.say : step.say(view))
    case 'takeOver': {
      const lastTakeover = view.events.findLast((e) => e.event === 'BROKER_TOOK_OVER')
      const version = step.fromVersion === undefined ? view.thread.version : (lastTakeover?.versionBefore ?? view.thread.version)
      return driver.takeOver(view, step.broker, version)
    }
    case 'waitForAva':
      return driver.waitForAva(view)
    case 'approve':
      return driver.approve(view, step.broker)
    case 'brokerSays':
      return driver.brokerSays(view, step.broker, step.say)
    case 'handBack':
      return driver.handBack(view, step.broker)
  }
}

export async function playStep(step: ScenarioStep, view: ThreadView, driver: Driver): Promise<StepResult> {
  const outcome = await act(step, view, driver)
  if (outcome.ok) {
    return {
      view: outcome.view,
      refusal: null,
      problem: step.refusedWith === undefined ? null : `Expected a refusal (${step.refusedWith}), but it went through.`,
    }
  }
  const latest = await driver.refresh(view)
  return {
    view: latest.ok ? latest.view : view,
    refusal: outcome.message,
    problem: outcome.tag === step.refusedWith ? null : outcome.message,
  }
}
