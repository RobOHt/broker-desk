import { Schema } from 'effect'
import { CODE_TTL_MS } from './decide'
import { BrokerId, type Broker, type Channel, type Message, type Policy, type RequestState, type ThreadState } from './model'

/* Made-up people, policies and licence numbers. */

const broker = (id: string) => Schema.decodeUnknownSync(BrokerId)(id)

export const SAM = broker('sam')
export const JESS = broker('jess')
export const LAUREN = broker('lauren')

export const BROKERS: ReadonlyArray<Broker> = [
  { id: SAM, name: 'Sam Reid', licence: 'demo licence 1001', role: 'Car and home' },
  { id: JESS, name: 'Jess Dao', licence: 'demo licence 1002', role: 'Business' },
  { id: LAUREN, name: 'Lauren Tran', licence: 'demo licence 1003', role: 'Principal broker' },
]

const OWEN_POLICY: Policy = {
  carrier: 'Maple Mutual',
  number: 'DEMO-4410',
  covers: '2021 Honda Civic',
  coverages: [
    { name: 'Liability', limit: '$2,000,000', state: 'on_policy', note: 'Pays others if Owen causes a crash.' },
    { name: 'Collision', limit: '$1,000 deductible', state: 'on_policy', note: 'Pays to fix Owen’s own car.' },
    { name: 'Second driver', limit: 'None listed', state: 'waiting', note: 'Owen wants to add his partner Maya.' },
  ],
}

const PRIYA_POLICY: Policy = {
  carrier: 'Northern Home',
  number: 'DEMO-8829',
  covers: 'House in Markham, ON',
  coverages: [
    { name: 'House and contents', limit: '$920,000', state: 'on_policy', note: 'Fire, theft and similar losses.' },
    { name: 'Sewer backup', limit: '$50,000', state: 'on_policy', note: 'Water coming up through the drains.' },
    { name: 'Overland water (flood)', limit: 'Not added', state: 'not_on_policy', note: 'Water coming in from outside.' },
  ],
}

const DANIEL_POLICY: Policy = {
  carrier: 'Maple Mutual',
  number: 'DEMO-4889',
  covers: '2019 Toyota RAV4',
  coverages: [
    { name: 'Liability', limit: '$2,000,000', state: 'on_policy', note: 'Pays others if Daniel causes a crash.' },
    { name: 'Excluded driver form', limit: '1 of 2 signatures', state: 'waiting', note: 'Daniel’s son still has to sign.' },
  ],
}

export interface ChatTemplate {
  readonly id: string
  readonly customerName: string
  readonly channel: Channel
  readonly policy: Policy
  readonly state: ThreadState
  readonly request: (now: Date) => RequestState
  readonly messages: (
    request: RequestState,
  ) => ReadonlyArray<{ sender: Message['sender']; senderName: string; body: string; note?: string }>
  readonly approval?: { body: string; reason: string; citationIds: ReadonlyArray<string> }
}

const none = (): RequestState => ({ _tag: 'NoRequest' })

const waitingForCode =
  (code: string, ageMs: number) =>
  (now: Date): RequestState => ({
    _tag: 'AwaitingCode',
    summary: 'Add a driver',
    code,
    expiresAt: new Date(now.getTime() + CODE_TTL_MS - ageMs).toISOString(),
    attemptsLeft: 3,
  })

const askedForCode: ChatTemplate['messages'] = (request) => [
  { sender: 'customer', senderName: 'Owen Fraser', body: 'I want to add my partner Maya to my car insurance.' },
  {
    sender: 'ava',
    senderName: 'Ava',
    body: `Got her details, thank you. Reply YES ${request._tag === 'AwaitingCode' ? request.code : ''} to send your request: add a driver. This is not a confirmation of coverage.`,
  },
]

export const CHATS = {
  owen_new: {
    id: 'owen_new',
    customerName: 'Owen Fraser',
    channel: 'imessage',
    policy: OWEN_POLICY,
    state: { _tag: 'AvaHandling' },
    request: none,
    messages: () => [{ sender: 'ava', senderName: 'Ava', body: 'Hi Owen, this is Ava, the AI assistant at your brokerage. How can I help?' }],
  },
  owen_code: {
    id: 'owen_code',
    customerName: 'Owen Fraser',
    channel: 'imessage',
    policy: OWEN_POLICY,
    state: { _tag: 'AvaHandling' },
    request: waitingForCode('4827', 0),
    messages: askedForCode,
  },
  owen_old_code: {
    id: 'owen_old_code',
    customerName: 'Owen Fraser',
    channel: 'imessage',
    policy: OWEN_POLICY,
    state: { _tag: 'AvaHandling' },
    request: waitingForCode('4827', CODE_TTL_MS + 60_000),
    messages: askedForCode,
  },
  owen_sms: {
    id: 'owen_sms',
    customerName: 'Owen Fraser',
    channel: 'sms',
    policy: OWEN_POLICY,
    state: { _tag: 'AvaHandling' },
    request: () => ({ _tag: 'NeedsLicence', summary: 'Add a driver' }),
    messages: () => [
      { sender: 'customer', senderName: 'Owen Fraser', body: 'I want to add my partner Maya to my car insurance.' },
      { sender: 'ava', senderName: 'Ava', body: 'Sure. Please send me the new driver’s licence number on iMessage, so it stays private.' },
    ],
  },
  priya_home: {
    id: 'priya_home',
    customerName: 'Priya Patel',
    channel: 'imessage',
    policy: PRIYA_POLICY,
    state: { _tag: 'AvaHandling' },
    request: none,
    messages: () => [{ sender: 'ava', senderName: 'Ava', body: 'Hi Priya, this is Ava, the AI assistant at your brokerage. How can I help?' }],
  },
  daniel_sam: {
    id: 'daniel_sam',
    customerName: 'Daniel Okafor',
    channel: 'imessage',
    policy: DANIEL_POLICY,
    state: { _tag: 'BrokerHandling', brokerId: SAM },
    request: none,
    messages: () => [
      { sender: 'customer', senderName: 'Daniel Okafor', body: 'I signed the form to take my son off my car insurance. Is he off now?' },
      { sender: 'broker', senderName: 'Sam Reid', body: 'Hi Daniel, not yet. Your son has to sign it too. I’ll resend him the link.' },
    ],
  },
} satisfies Record<string, ChatTemplate>

export type ChatId = keyof typeof CHATS
export const templateById = (id: ChatId): ChatTemplate => CHATS[id]
export const STARTING_CHATS: ReadonlyArray<ChatTemplate> = [CHATS.daniel_sam, CHATS.priya_home, CHATS.owen_new]
