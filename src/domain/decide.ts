import type { PiiKind } from './privacy'
import {
  RequestState,
  ThreadState,
  type BrokerId,
  type Channel,
  type Policy,
} from './model'

/* ------------------------------------------------------------------ *
 * Pure rules. No clock, no storage, no randomness.
 * ------------------------------------------------------------------ */

export type ThreadEvent =
  | { readonly _tag: 'CustomerSaidStop'; readonly at: string }
  | {
      readonly _tag: 'AvaNeedsHelp'
      readonly reason: 'coverage_question' | 'asked_for_person' | 'code_failed'
    }
  | { readonly _tag: 'BrokerTookOver'; readonly brokerId: BrokerId }
  | { readonly _tag: 'HandedBackToAva' }

/** The only function that produces the next owner of a chat. Null means "not allowed". */
export function transition(state: ThreadState, event: ThreadEvent): ThreadState | null {
  // Opting out is final. Nothing may turn an opted out chat back on.
  if (state._tag === 'OptedOut') return null
  switch (event._tag) {
    case 'CustomerSaidStop':
      return { _tag: 'OptedOut', at: event.at }
    case 'AvaNeedsHelp':
      return state._tag === 'AvaHandling' ? { _tag: 'NeedsBroker', reason: event.reason } : null
    case 'BrokerTookOver':
      return { _tag: 'BrokerHandling', brokerId: event.brokerId }
    case 'HandedBackToAva':
      return state._tag === 'BrokerHandling' ? { _tag: 'AvaHandling' } : null
  }
}

/** The one permission check for anything Ava sends. */
export const avaMaySend = (
  thread: { readonly state: ThreadState; readonly version: number },
  draftVersion: number,
): boolean => thread.state._tag === 'AvaHandling' && thread.version === draftVersion

/* ------------------------------------------------------------------ *
 * What to do with an incoming customer message
 * ------------------------------------------------------------------ */

export interface Inbound {
  /** Already masked. */
  readonly text: string
  readonly pii: ReadonlyArray<PiiKind>
  readonly channel: Channel
}

export interface DecideContext {
  readonly now: Date
  readonly newCode: string
  readonly newTicket: string
  /** 0 to 1. Picks one of the small-talk lines. */
  readonly pick: number
}

/* `Silent` has no reply field, so a silent outcome cannot carry a message. */
export type Decision =
  | { readonly _tag: 'OptOut' }
  | { readonly _tag: 'Silent'; readonly why: string }
  | {
      readonly _tag: 'AskBroker'
      readonly reason: 'coverage_question' | 'asked_for_person' | 'code_failed'
      readonly why: string
      readonly proposedReply: string | null
      readonly citationIds: ReadonlyArray<string>
    }
  | {
      readonly _tag: 'AvaReplies'
      readonly event: string
      readonly body: string
      readonly request: RequestState
      readonly note: string | null
    }

export const CODE_TTL_MS = 10 * 60 * 1000
const CODE_ATTEMPTS = 3

// The whole message must be an opt-out. "Cancel my policy" is not one.
const STOP = /^\s*(?:please\s+)?(?:stop|unsubscribe|arr[eê]t(?:er|ez)?|stop\s+(?:texting|messaging|contacting)(?:\s+me)?)\s*[.!]*\s*$/i
const YES_CODE = /^\s*yes\s+(\d{4})\s*[.!]*\s*$/i
const PERSON = /\b(?:real|actual)\s+(?:person|human)\b|\b(?:talk|speak|chat)\s+(?:to|with)\s+(?:a\s+|an\s+|my\s+)?(?:person|human|someone|agent|broker)\b/i
const COVERAGE =
  /\b(?:am\s+i\s+(?:\w+\s+)?covered|are\s+we\s+(?:\w+\s+)?covered|will\s+(?:i|we|it|that)\s+be\s+covered|is\s+.{1,40}\s+covered|(?:does|do|will)\s+(?:my|the|this)\s+(?:policy|insurance)\s+cover|should\s+(?:i|we)\s+(?:add|drop|get|buy|increase|lower|raise|remove)|(?:do|would)\s+you\s+recommend|what\s+limit|bind\s+(?:it|coverage|tonight|now|today)|add\s+(?:overland|flood|sewer|collision|comprehensive|earthquake)|am\s+i\s+eligible)\b/i
const ADD_DRIVER = /\badd\b.{1,60}\b(?:driver|(?:car|auto)\s*(?:insurance|policy)?|policy)\b/i
const DOCUMENTS = /\b(?:documents?|paperwork|pink\s+(?:card|slip)|proof\s+of\s+insurance|copy\s+of\s+my\s+policy)\b/i

const GREETING = /^\s*(?:hi|hello|hey|yo|good\s+(?:morning|afternoon|evening))\b.{0,20}$/i
const THANKS = /\b(?:thanks|thank\s+you|thx|cheers)\b/i

/** Scripted small talk for anything the rules above don't know. No line promises coverage or an action. */
function smallTalk(name: string, text: string, pick: number): string {
  const lines = GREETING.test(text)
    ? [
        `Hi ${name}! I can help you add a driver, get your documents, or reach a broker. What do you need today?`,
        `Hello ${name}, good to hear from you. Tell me what’s going on and I’ll point you the right way.`,
      ]
    : THANKS.test(text)
      ? [
          `You’re welcome, ${name}. Is there anything else you want to ask about while we’re here?`,
          `Happy to help, ${name}. If something else comes up, just message me here any time.`,
        ]
      : [
          `Thanks for telling me, ${name}. Can you share a little more, like when it happened and what you’d like to do next?`,
          `I hear you, ${name}. Let me make sure I understand. Is this about the policy you have now, or something new?`,
          `Good question, ${name}. I can help with the simple parts, and a licensed broker can step in for advice about coverage.`,
          `Okay ${name}, I’m with you. What would help most right now: your documents, a change to your policy, or a broker?`,
        ]
  return lines[Math.min(lines.length - 1, Math.floor(pick * lines.length))] ?? ''
}

const isPrivateChannel = (channel: Channel) => channel === 'imessage'
const firstName = (name: string) => name.split(' ')[0] ?? name

function citationsFor(text: string): ReadonlyArray<string> {
  if (/water|flood|basement|sump|sewer/i.test(text)) return ['cit_riba_s2', 'cit_overland_water']
  if (/exclud|28a/i.test(text)) return ['cit_riba_s2', 'cit_opcf_28a']
  return ['cit_riba_s2']
}

function proposedCoverageReply(customerName: string, text: string, policy: Policy): string {
  const topic = /flood|water|basement|sewer|sump/i.test(text) ? /water|flood|sewer/i : null
  const relevant = topic === null ? [] : policy.coverages.filter((c) => topic.test(c.name))
  const facts = relevant
    .map((c) =>
      c.state === 'on_policy'
        ? `${c.name} is on your policy (${c.limit}).`
        : `${c.name} is not on your policy right now.`,
    )
    .join(' ')
  return `Hi ${firstName(customerName)}, I checked your ${policy.carrier} policy. ${
    facts || 'I want to go through the exact wording with you before I answer.'
  } Nothing changes on your policy until we both confirm it in writing. Can I call you today?`
}

export function decideInbound(
  thread: {
    readonly customerName: string
    readonly state: ThreadState
    readonly request: RequestState
    readonly policy: Policy
  },
  inbound: Inbound,
  ctx: DecideContext,
): Decision {
  // 1. Did the customer ask us to stop? This wins over everything.
  if (STOP.test(inbound.text) && thread.state._tag !== 'OptedOut') return { _tag: 'OptOut' }

  // 2. Who is in charge? Only one answer lets Ava go further.
  return ThreadState.match(thread.state, {
    OptedOut: (): Decision => ({ _tag: 'Silent', why: 'The customer opted out, so nothing is sent.' }),
    BrokerHandling: (): Decision => ({ _tag: 'Silent', why: 'A broker is in charge, so Ava stays quiet.' }),
    NeedsBroker: (): Decision => ({ _tag: 'Silent', why: 'Waiting for a broker, so Ava stays quiet.' }),
    AvaHandling: (): Decision => decideForAva(thread, inbound, ctx),
  })
}

function decideForAva(
  thread: {
    readonly customerName: string
    readonly request: RequestState
    readonly policy: Policy
  },
  inbound: Inbound,
  ctx: DecideContext,
): Decision {
  const { text } = inbound
  const { request } = thread
  const reply = (
    event: string,
    body: string,
    next: RequestState = request,
    note: string | null = null,
  ): Decision => ({ _tag: 'AvaReplies', event, body, request: next, note })

  if (PERSON.test(text)) {
    return {
      _tag: 'AskBroker',
      reason: 'asked_for_person',
      why: 'The customer asked for a person.',
      proposedReply: null,
      citationIds: [],
    }
  }

  if (COVERAGE.test(text)) {
    return {
      _tag: 'AskBroker',
      reason: 'coverage_question',
      why: 'This is advice about coverage. Only a licensed broker can answer it.',
      proposedReply: proposedCoverageReply(thread.customerName, text, thread.policy),
      citationIds: citationsFor(text),
    }
  }

  if (inbound.pii.length > 0) {
    if (!isPrivateChannel(inbound.channel)) {
      return reply(
        'PRIVATE_NUMBER_HIDDEN',
        'For your privacy, please don’t send licence or card numbers this way. I hid the number and did not keep it. Please send it on iMessage instead.',
        request,
        'Number hidden before saving. Wrong channel for private details.',
      )
    }
    if (request._tag === 'NeedsLicence' && inbound.pii.includes('licence')) {
      return askForCode(request.summary, 'LICENCE_RECEIVED', 'Got it, thank you.', ctx, 'Number hidden before saving.')
    }
    return reply(
      'PRIVATE_NUMBER_HIDDEN',
      'Thanks. I hid that number in your file. What would you like me to do with it?',
      request,
      'Number hidden before saving.',
    )
  }

  const code = YES_CODE.exec(text)?.[1]
  if (code !== undefined) return decideCode(request, code, ctx, reply)

  if (ADD_DRIVER.test(text)) {
    return reply(
      'REQUEST_STARTED',
      'Sure. Please send me the new driver’s licence number on iMessage, so it stays private.',
      { _tag: 'NeedsLicence', summary: 'Add a driver' },
    )
  }

  if (DOCUMENTS.test(text)) {
    return reply(
      'DOCUMENTS_REQUESTED',
      `I’ll email the documents for policy ${thread.policy.number} to the address on file.`,
    )
  }

  return reply('SMALL_TALK', smallTalk(firstName(thread.customerName), text, ctx.pick))
}

function askForCode(
  summary: string,
  event: string,
  opening: string,
  ctx: DecideContext,
  note: string | null,
): Decision {
  return {
    _tag: 'AvaReplies',
    event,
    body: `${opening} Reply YES ${ctx.newCode} to send your request: ${summary.toLowerCase()}. This is not a confirmation of coverage.`,
    request: {
      _tag: 'AwaitingCode',
      summary,
      code: ctx.newCode,
      expiresAt: new Date(ctx.now.getTime() + CODE_TTL_MS).toISOString(),
      attemptsLeft: CODE_ATTEMPTS,
    },
    note,
  }
}

function decideCode(
  request: RequestState,
  code: string,
  ctx: DecideContext,
  reply: (event: string, body: string, next?: RequestState, note?: string | null) => Decision,
): Decision {
  return RequestState.match(request, {
    NoRequest: () => reply('CODE_NOT_EXPECTED', 'I don’t have a request waiting for a code. What can I help with?'),
    NeedsLicence: () => reply('CODE_NOT_EXPECTED', 'I still need the driver’s licence number first. Please send it on iMessage.'),
    Filed: (filed) =>
      reply('ALREADY_FILED', `Your request is already in. The number is ${filed.ticketId}. You don’t need to do anything else.`),
    AwaitingCode: (waiting): Decision => {
      if (ctx.now.getTime() > Date.parse(waiting.expiresAt)) {
        return askForCode(waiting.summary, 'CODE_EXPIRED', 'That code has expired, so I made a new one.', ctx, 'Old code. Nothing was filed.')
      }
      if (code !== waiting.code) {
        const attemptsLeft = waiting.attemptsLeft - 1
        if (attemptsLeft <= 0) {
          return {
            _tag: 'AskBroker',
            reason: 'code_failed',
            why: 'Three wrong codes in a row. A broker needs to check who this is.',
            proposedReply: null,
            citationIds: [],
          }
        }
        return reply(
          'CODE_WRONG',
          'That code doesn’t match, so I haven’t sent anything. Please check my last message and try again.',
          { ...waiting, attemptsLeft },
          `Wrong code. ${attemptsLeft} ${attemptsLeft === 1 ? 'try' : 'tries'} left.`,
        )
      }
      return reply(
        'REQUEST_FILED',
        `Done. Your request is in, and a broker will review it. The number is ${ctx.newTicket}. This is not a confirmation of coverage.`,
        { _tag: 'Filed', summary: waiting.summary, ticketId: ctx.newTicket, filedAt: ctx.now.toISOString() },
        'Code matched. Request filed.',
      )
    },
  })
}
