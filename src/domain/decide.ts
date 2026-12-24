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
  /** Ava's last message in this chat. */
  readonly lastReply: string | null
  /** The number of a document request a broker has not handled yet. */
  readonly openDocuments: string | null
}

export const DOCUMENTS = 'Send documents'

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
      /** Why the brokers should look now. */
      readonly ping?: string
      /** A request that needs no code, because it changes nothing. */
      readonly file?: { readonly ticketId: string; readonly summary: string; readonly detail: string }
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
const WANTS_DOCUMENTS = /\b(?:documents?|paperwork|pink\s+(?:card|slip)|proof\s+of\s+insurance|copy\s+of\s+my\s+policy)\b/i

export const CHANGE_SUMMARIES = [
  'Change the address',
  'Add a car',
  'Remove a driver',
  'Change the payment date or method',
  'Update contact details',
  'Ask a broker about cancelling',
] as const
export type ChangeSummary = (typeof CHANGE_SUMMARIES)[number]

/** What a broker needs to know before they can do it, and how to ask for it. */
export const DETAIL_QUESTIONS: Readonly<Record<ChangeSummary, string>> = {
  'Change the address': 'What’s the new address, with the city and postal code?',
  'Add a car': 'Which car is it? Please send the year, make and model.',
  'Remove a driver': 'What’s the full name of the driver to remove?',
  'Change the payment date or method': 'What should it change to, for example the 15th of each month?',
  'Update contact details': 'What’s the new phone number or email?',
  'Ask a broker about cancelling': 'What date should it end, and may I ask why?',
}

/** Changes that need a YES code but no private number. The first match wins. */
const CHANGES: ReadonlyArray<{ readonly match: RegExp; readonly summary: ChangeSummary; readonly openings: ReadonlyArray<string> }> = [
  {
    match: /\b(?:i|we)(?:['’]ve|\s+have|\s+just)*\s+moved\b|\bmoving\b|\bnew\s+(?:address|place|apartment|house)\b|\bchange\b.{0,20}\baddress\b/i,
    summary: 'Change the address',
    openings: ['Congrats on the move!', 'Okay, let’s get your address changed.', 'Moving is a lot of work, so let’s make this part easy.'],
  },
  {
    match: /\b(?:a|another|new|second)\s+(?:new\s+|used\s+)?(?:car|vehicle|truck|suv|van)\b(?!\s+(?:insurance|policy))/i,
    summary: 'Add a car',
    openings: ['Nice, a new ride!', 'Sounds good, I can start that for you.', 'Okay, let’s get that car onto the request list.'],
  },
  {
    match: /\b(?:remove|delete|take)\b.{1,40}\b(?:off|from|driver)\b|\bremove\b.{1,30}\b(?:policy|insurance)\b/i,
    summary: 'Remove a driver',
    openings: ['Okay, I can start that.', 'Understood. A broker will check it before anything changes.', 'Sure, that happens a lot.'],
  },
  {
    match: /\b(?:change|move|switch|update)\b.{0,30}\b(?:payment|billing|pay|bill|card|bank)\b/i,
    summary: 'Change the payment date or method',
    openings: ['No problem, I can ask for that.', 'Sure, let’s sort out your payments.', 'Okay, billing changes are quick.'],
  },
  {
    match: /\b(?:new|change|update)\b.{0,20}\b(?:phone|email|number)\b/i,
    summary: 'Update contact details',
    openings: ['Thanks for keeping us up to date.', 'Sure, let’s fix your contact details.', 'Good call, we don’t want to lose you.'],
  },
  {
    match: /\bcancel\b.{0,30}\b(?:policy|insurance)\b/i,
    summary: 'Ask a broker about cancelling',
    openings: ['Sorry to hear that. Your policy stays active until a broker talks to you.', 'Okay. Nothing is cancelled yet, but I can ask a broker to call you.'],
  },
]

/** Something bad happened. This comes before every kind of request: "a truck hit my car" is not a new truck. */
const ACCIDENT =
  /\b(?:accidents?|crash(?:ed|es)?|collision|rear[\s-]?ended|totall?ed|hit\s+(?:me|us|my|a|by)|got\s+hit|stolen|theft|broke\s+in(?:to)?|(?:on|caught)\s+fire|injur(?:y|ed|ies)|hurts?|bleeding|ambulance|damaged?|leak(?:s|ed|ing)?)\b/i

/** Always the same words, checked by a person, because they matter most. */
export const accidentReply = (customerName: string): string =>
  `I’m so sorry, ${firstName(customerName)}. Is everyone safe? If anyone may be hurt, please call 911 first. I’ve pinged the brokers about this, and you can keep telling me what happened here.`

const BARE_YES = /^\s*(?:yes|yeah|yep|yup|sure|ok|okay|confirm|do it|go ahead)\b[^\d]{0,20}$/i
const NEVER_MIND = /\b(?:never\s?mind|forget\s+it|changed\s+my\s+mind|cancel\s+(?:that|it|this|my\s+request))\b|^\s*no\b.{0,15}$/i
const NEW_CODE = /\b(?:new|another|lost|resend|send|forgot|what(?:['’]s|\s+is|\s+was)?)\b.{0,20}\bcode\b/i

/** Scripted small talk for anything the rules don't know. No line promises coverage or an action. */
const SMALL_TALK: ReadonlyArray<{ readonly match: RegExp; readonly lines: ReadonlyArray<string> }> = [
  {
    match: /\b(?:price|cost|expensive|cheaper|discount|rate|premium|quote|how\s+much)\b/i,
    lines: [
      'I get it, {name}, nobody likes a big bill. I can’t quote prices myself, but a broker can compare options with you.',
      'Fair question, {name}. Prices depend on a few things, like your car, your record and where you live. Has any of that changed?',
      'Let’s look at it, {name}. Is it the monthly payment that’s too high, or did the price go up at renewal?',
    ],
  },
  {
    match: /\b(?:are\s+you\s+(?:a\s+)?(?:real|human|robot|bot|ai)|who\s+are\s+you|what\s+are\s+you|what\s+can\s+you\s+do)\b/i,
    lines: [
      'I’m Ava, the AI assistant here. I handle simple requests, and a licensed broker can step in whenever you need one.',
      'I’m an AI assistant, {name}, not a person. I can start a change, get your documents, or bring in a broker.',
    ],
  },
  {
    match: /\b(?:angry|upset|annoyed|ridiculous|terrible|useless|worst|frustrat\w+|wtf|hate)\b/i,
    lines: [
      'I’m sorry, {name}. That’s frustrating. Tell me what went wrong and I’ll try to get you to the right place.',
      'You’re right to be annoyed, {name}. Do you want to tell me more, or would you rather talk to a broker?',
    ],
  },
  {
    match: /^\s*(?:hi|hello|hey|yo|sup|good\s+(?:morning|afternoon|evening))\b.{0,20}$/i,
    lines: [
      'Hi {name}! I can help you change your address, add a car, get your documents, or reach a broker. What do you need today?',
      'Hello {name}, good to hear from you. Tell me what’s going on and I’ll point you the right way.',
      'Hey {name}! Is this about your {covers}, or something else?',
    ],
  },
  {
    match: /\b(?:thanks|thank\s+you|thx|cheers)\b/i,
    lines: [
      'You’re welcome, {name}. Is there anything else you want to ask about while we’re here?',
      'Happy to help, {name}. If something else comes up, just message me here any time.',
      'Any time, {name}. Have a good day, and drive safe.',
    ],
  },
  {
    match: /\?\s*$/,
    lines: [
      'Good question, {name}. I can help with the simple parts, and a licensed broker can step in for advice about coverage.',
      'Let me make sure I get this right, {name}. Are you asking about the policy you have now, or a new one?',
      'I’m not certain about that one, {name}, and I don’t want to guess. Can you give me a bit more detail?',
      'Hmm, {name}, that depends. Is this about your {covers}?',
    ],
  },
  {
    match: /(?:)/,
    lines: [
      'Thanks for telling me, {name}. Can you share a little more, like when it happened and what you’d like to do next?',
      'I hear you, {name}. Is this about the policy you have now, or something new?',
      'Okay {name}, I’m with you. What would help most right now: your documents, a change to your policy, or a broker?',
      'Got it, {name}. Is there something you’d like to change because of that, or were you just letting us know?',
      'Ha, that’s a new one for me, {name}. How can I help with it on the insurance side?',
      'Interesting, {name}. Before I go further, does this affect your {covers} at all?',
    ],
  },
]

/** Picks a line, but never the same one twice in a row. */
function choose(lines: ReadonlyArray<string>, ctx: DecideContext): string {
  const fresh = lines.filter((line) => ctx.lastReply === null || !ctx.lastReply.startsWith(line))
  const from = fresh.length > 0 ? fresh : lines
  return from[Math.min(from.length - 1, Math.floor(ctx.pick * from.length))] ?? ''
}

const firstName = (name: string) => name.split(' ')[0] ?? name
const isPrivateChannel = (channel: Channel) => channel === 'imessage' || channel === 'web'
/** Where to send a private number. The signed-in web chat is private already. */
const privately = (channel: Channel) => (channel === 'web' ? 'here. I hide it before it’s saved' : 'on iMessage, so it stays private')

function citationsFor(text: string): ReadonlyArray<string> {
  if (/water|flood|basement|sump|sewer/i.test(text)) return ['cit_riba_s2', 'cit_overland_water']
  if (/exclud|28a/i.test(text)) return ['cit_riba_s2', 'cit_opcf_28a']
  return ['cit_riba_s2']
}

function proposedCoverageReply(customerName: string, text: string, policy: Policy): string {
  if (policy.carrier === '') {
    return `Hi ${firstName(customerName)}, thanks for asking. I want to check the exact wording of your policy before I answer that. Nothing changes on your policy until we both confirm it in writing. Can I call you today?`
  }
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

  if (PERSON.test(text)) return askedForPerson
  if (COVERAGE.test(text)) return askedAboutCoverage(thread, text)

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
      return askForCode(request.summary, text, 'LICENCE_RECEIVED', 'Got it, thank you.', ctx, 'Number hidden before saving.')
    }
    return reply(
      'PRIVATE_NUMBER_HIDDEN',
      'Thanks. I hid that number in your file. What would you like me to do with it?',
      request,
      'Number hidden before saving.',
    )
  }

  const code = YES_CODE.exec(text)?.[1]
  if (code !== undefined) return decideCode(request, code, inbound.channel, ctx, reply)

  if (request._tag === 'AwaitingCode') {
    if (NEVER_MIND.test(text)) {
      return reply('REQUEST_DROPPED', 'No problem, I dropped that request. Nothing was sent. The old code won’t work anymore.', { _tag: 'NoRequest' })
    }
    if (NEW_CODE.test(text)) {
      return askForCode(request.summary, request.detail, 'CODE_REPLACED', 'Here’s a new code. The old one won’t work anymore.', ctx, null)
    }
    if (BARE_YES.test(text)) {
      return reply('CODE_MISSING', `Almost there! I need the code too, so I know it’s really you. Reply YES ${request.code}.`)
    }
  }

  if (ACCIDENT.test(text)) {
    return { _tag: 'AvaReplies', event: 'ACCIDENT', body: accidentReply(thread.customerName), request, note: null, ping: 'Possible accident, damage or injury' }
  }

  const change = CHANGES.find((c) => c.match.test(text))
  if (request._tag === 'NeedsDetail') {
    if (NEVER_MIND.test(text)) return reply('REQUEST_DROPPED', 'No problem, I dropped that request. Nothing was sent.', { _tag: 'NoRequest' })
    // "I moved" again is not an address. Anything else that isn't a question is the answer.
    const isAnswer = !/\?\s*$/.test(text) && !BARE_YES.test(text) && (change === undefined || /\d/.test(text))
    if (isAnswer) return askForCode(request.summary, text.trim(), 'DETAIL_RECEIVED', 'Got it, thank you.', ctx, null)
    if (change === undefined || change.summary === request.summary) return reply('DETAIL_MISSING', questionFor(request.summary))
  }
  if (change !== undefined) return askForDetail(change.summary, choose(change.openings, ctx))

  if (ADD_DRIVER.test(text)) return addDriver(inbound.channel)
  if (WANTS_DOCUMENTS.test(text)) return sendDocuments(thread, ctx)

  if (request._tag === 'Filed' && /\?|\b(?:next|now|when|status|update|how\s+long|go\s+through)\b/i.test(text)) {
    return reply('REQUEST_STATUS', requestStatus(request))
  }

  const fill = (line: string) => line.replaceAll('{name}', firstName(thread.customerName)).replaceAll('{covers}', thread.policy.covers)
  const lines = SMALL_TALK.find((t) => t.match.test(text))?.lines ?? []
  return reply('SMALL_TALK', choose(lines.map(fill), ctx))
}

type ChatFacts = { readonly customerName: string; readonly request: RequestState; readonly policy: Policy }

const askedForPerson: Decision = {
  _tag: 'AskBroker',
  reason: 'asked_for_person',
  why: 'The customer asked for a person.',
  proposedReply: null,
  citationIds: [],
}

const askedAboutCoverage = (thread: ChatFacts, text: string): Decision => ({
  _tag: 'AskBroker',
  reason: 'coverage_question',
  why: 'This is advice about coverage. Only a licensed broker can answer it.',
  proposedReply: proposedCoverageReply(thread.customerName, text, thread.policy),
  citationIds: citationsFor(text),
})

const addDriver = (channel: Channel): Decision => ({
  _tag: 'AvaReplies',
  event: 'REQUEST_STARTED',
  body: `Sure. Please send me the new driver’s licence number ${privately(channel)}.`,
  request: { _tag: 'NeedsLicence', summary: 'Add a driver' },
  note: null,
})

const forPolicy = (thread: ChatFacts) => (thread.policy.number === '' ? '' : ` for policy ${thread.policy.number}`)

/** Ava can't send files, so she asks a person and says so. */
const sendDocuments = (thread: ChatFacts, ctx: DecideContext): Decision => {
  const base = { _tag: 'AvaReplies', event: 'DOCUMENTS_REQUESTED', request: thread.request, note: null } as const
  return ctx.openDocuments === null
    ? {
        ...base,
        body: `I’ve asked the brokers for your documents${forPolicy(thread)}. The request number is ${ctx.newTicket}. A broker has to send them, so nothing has been sent yet.`,
        file: { ticketId: ctx.newTicket, summary: DOCUMENTS, detail: `Proof of insurance${forPolicy(thread)}` },
      }
    : { ...base, body: `Your documents request, ${ctx.openDocuments}, is still with the brokers. Nothing has been sent yet. Would you like to talk to a broker now?` }
}

/* ------------------------------------------------------------------ *
 * Where the AI fits
 * ------------------------------------------------------------------ */

/**
 * True when the message only needs to be understood. Everything else (STOP, who is in
 * charge, a person, coverage, private numbers, YES codes) is already settled by the
 * rules above, and the AI is never asked.
 */
export const aiMayHelp = (decision: Decision): boolean =>
  decision._tag === 'AvaReplies' && ['SMALL_TALK', 'REQUEST_STATUS', 'REQUEST_STARTED', 'DOCUMENTS_REQUESTED', 'DETAIL_RECEIVED', 'DETAIL_MISSING', 'ACCIDENT'].includes(decision.event)

/**
 * The AI is down, too slow or over its limit. Ava does not pretend: she says so and
 * gets a person. After a crash the safety message goes out, whatever happens.
 */
export const couldNotAnswer = (thread: ChatFacts, text: string): Decision => ({
  _tag: 'AvaReplies',
  event: 'COULD_NOT_ANSWER',
  body: ACCIDENT.test(text)
    ? accidentReply(thread.customerName)
    : 'Sorry, I’m having trouble answering right now. I’ve pinged a broker, so a person can read this. You can also try again in a minute.',
  request: thread.request,
  note: null,
  ping: ACCIDENT.test(text) ? 'Possible accident, damage or injury' : 'Ava could not answer. Please take a look.',
})

/** Ava's first words after a broker leaves. That the broker left is said by us, so it is always said, and once. */
export function pickUp(thread: ChatFacts, broker: string, fromAi: Decision | null): Decision {
  const left = `${broker} has left the chat, so it’s me, Ava, again.`
  return fromAi?._tag === 'AvaReplies' && ['AI_REPLIED', 'REQUEST_STARTED', 'DETAIL_RECEIVED'].includes(fromAi.event)
    ? { ...fromAi, body: `${left} ${fromAi.body}` }
    : { _tag: 'AvaReplies', event: 'BACK_AGAIN', body: `${left} What would you like to do next?`, request: thread.request, note: null }
}

/** Turns the AI's menu pick into the same decisions the rules make. Its words are used only for small talk and openings. */
export function decideFromAi(
  thread: ChatFacts,
  { text, channel }: Pick<Inbound, 'text' | 'channel'>,
  choice: { readonly action: string; readonly change: ChangeSummary | null; readonly detail?: string | null | undefined; readonly reply: string },
  ctx: DecideContext,
): Decision | null {
  switch (choice.action) {
    case 'wants_person':
      return askedForPerson
    case 'coverage_question':
      return askedAboutCoverage(thread, text)
    case 'add_driver':
      return addDriver(channel)
    case 'send_documents':
      return sendDocuments(thread, ctx)
    case 'start_change':
      if (choice.change === null) return null
      return choice.detail
        ? askForCode(choice.change, choice.detail, 'DETAIL_RECEIVED', choice.reply.trim(), ctx, null)
        : askForDetail(choice.change, choice.reply.trim())
    case 'reply':
      return { _tag: 'AvaReplies', event: 'AI_REPLIED', body: choice.reply.trim(), request: thread.request, note: null }
    default:
      return null
  }
}

const isChange = (summary: string): summary is ChangeSummary => Object.hasOwn(DETAIL_QUESTIONS, summary)
const questionFor = (summary: string) => (isChange(summary) ? DETAIL_QUESTIONS[summary] : 'Can you tell me a bit more?')

function askForDetail(summary: ChangeSummary, opening: string): Decision {
  return {
    _tag: 'AvaReplies',
    event: 'REQUEST_STARTED',
    body: `${opening} ${questionFor(summary)}`,
    request: { _tag: 'NeedsDetail', summary },
    note: null,
  }
}

/** Only what is true right now. */
function requestStatus(request: Extract<RequestState, { _tag: 'Filed' }>): string {
  switch (request.status) {
    case 'approved':
      return `A broker approved request ${request.ticketId}, and your details are saved. Is there anything else?`
    case 'declined':
      return `A broker did not approve request ${request.ticketId}, so nothing changed. Would you like to talk to a broker about it?`
    default:
      return `Your request is with the brokers. The number is ${request.ticketId}. A broker will review it, and it isn’t approved yet. Would you like to talk to a broker now?`
  }
}

function askForCode(
  summary: string,
  detail: string | undefined,
  event: string,
  opening: string,
  ctx: DecideContext,
  note: string | null,
): Decision {
  return {
    _tag: 'AvaReplies',
    event,
    body: `${opening} Reply YES ${ctx.newCode} to send your request: ${summary.toLowerCase()}${detail === undefined ? '' : ` (${detail})`}. This is not a confirmation of coverage.`,
    request: {
      _tag: 'AwaitingCode',
      summary,
      ...(detail === undefined ? {} : { detail }),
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
  channel: Channel,
  ctx: DecideContext,
  reply: (event: string, body: string, next?: RequestState, note?: string | null) => Decision,
): Decision {
  return RequestState.match(request, {
    NoRequest: () => reply('CODE_NOT_EXPECTED', 'I don’t have a request waiting for a code. What can I help with?'),
    NeedsDetail: (needs) => reply('CODE_NOT_EXPECTED', questionFor(needs.summary)),
    NeedsLicence: () => reply('CODE_NOT_EXPECTED', `I still need the driver’s licence number first. Please send it ${channel === 'web' ? 'here' : 'on iMessage'}.`),
    Filed: (filed) =>
      reply('ALREADY_FILED', `Your request is already in. The number is ${filed.ticketId}. You don’t need to do anything else.`),
    AwaitingCode: (waiting): Decision => {
      if (ctx.now.getTime() > Date.parse(waiting.expiresAt)) {
        return askForCode(waiting.summary, waiting.detail, 'CODE_EXPIRED', 'That code has expired, so I made a new one.', ctx, 'Old code. Nothing was filed.')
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
        {
          _tag: 'Filed',
          summary: waiting.summary,
          ...(waiting.detail === undefined ? {} : { detail: waiting.detail }),
          ticketId: ctx.newTicket,
          filedAt: ctx.now.toISOString(),
          status: 'pending',
        },
        'Code matched. Request filed.',
      )
    },
  })
}
