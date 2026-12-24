import { Schema } from 'effect'

/* ------------------------------------------------------------------ *
 * Ids
 * ------------------------------------------------------------------ */
export const ThreadId = Schema.NonEmptyString.pipe(Schema.brand('ThreadId'))
export type ThreadId = typeof ThreadId.Type
export const BrokerId = Schema.NonEmptyString.pipe(Schema.brand('BrokerId'))
export type BrokerId = typeof BrokerId.Type
export const ApprovalId = Schema.NonEmptyString.pipe(Schema.brand('ApprovalId'))
export type ApprovalId = typeof ApprovalId.Type
export const CallId = Schema.NonEmptyString.pipe(Schema.brand('CallId'))
export type CallId = typeof CallId.Type
export const FlagId = Schema.NonEmptyString.pipe(Schema.brand('FlagId'))
export type FlagId = typeof FlagId.Type

/* ------------------------------------------------------------------ *
 * Who is in charge of a chat
 *
 * One value, not a set of flags, so "opted out but active" or "owned by a
 * broker but Ava may reply" cannot be written down. Ava may only send while
 * the state is AvaHandling.
 * ------------------------------------------------------------------ */
export const ThreadState = Schema.TaggedUnion({
  AvaHandling: {},
  NeedsBroker: {
    reason: Schema.Literals(['coverage_question', 'asked_for_person', 'code_failed']),
  },
  BrokerHandling: { brokerId: BrokerId },
  OptedOut: { at: Schema.String },
})
export type ThreadState = typeof ThreadState.Type

/* The change request a customer is confirming, for example adding a driver. */
export const RequestState = Schema.TaggedUnion({
  NoRequest: {},
  NeedsLicence: { summary: Schema.String },
  /* Ava asked what exactly should change, for example the new address. */
  NeedsDetail: { summary: Schema.String },
  AwaitingCode: {
    summary: Schema.String,
    detail: Schema.optional(Schema.String),
    code: Schema.String,
    expiresAt: Schema.String,
    attemptsLeft: Schema.Int,
  },
  Filed: {
    summary: Schema.String,
    detail: Schema.optional(Schema.String),
    ticketId: Schema.String,
    filedAt: Schema.String,
    /* What the broker decided. Missing on requests from before brokers could decide. */
    status: Schema.optional(Schema.Literals(['pending', 'approved', 'declined'])),
  },
})
export type RequestState = typeof RequestState.Type

export const Channel = Schema.Literals(['web', 'imessage', 'sms', 'email', 'phone'])
export type Channel = typeof Channel.Type

export const Broker = Schema.Struct({
  id: BrokerId,
  name: Schema.String,
  licence: Schema.String,
  role: Schema.String,
})
export type Broker = typeof Broker.Type

export const Coverage = Schema.Struct({
  name: Schema.String,
  limit: Schema.String,
  state: Schema.Literals(['on_policy', 'not_on_policy', 'waiting']),
  note: Schema.String,
})
export const Policy = Schema.Struct({
  carrier: Schema.String,
  number: Schema.String,
  covers: Schema.String,
  coverages: Schema.Array(Coverage),
})
export type Policy = typeof Policy.Type

const threadFields = {
  id: ThreadId,
  customerName: Schema.String,
  channel: Channel,
  scenarioId: Schema.NullOr(Schema.String),
  version: Schema.Int,
  createdAt: Schema.String,
  updatedAt: Schema.String,
}
export const Thread = Schema.Struct({
  ...threadFields,
  state: ThreadState,
  request: RequestState,
  policy: Policy,
})
export type Thread = typeof Thread.Type

export const Message = Schema.Struct({
  id: Schema.String,
  threadId: ThreadId,
  channel: Channel,
  sender: Schema.Literals(['customer', 'ava', 'broker', 'system']),
  senderName: Schema.String,
  body: Schema.String,
  note: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
})
export type Message = typeof Message.Type

/* A request a customer confirmed with their code. Nothing changes until a broker approves it. */
export const ServiceRequest = Schema.Struct({
  id: Schema.String,
  threadId: ThreadId,
  summary: Schema.String,
  detail: Schema.String,
  status: Schema.Literals(['pending', 'approved', 'declined']),
  resolvedBy: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
  resolvedAt: Schema.NullOr(Schema.String),
})
export type ServiceRequest = typeof ServiceRequest.Type

/* What the brokerage has on file. Only an approved request writes here. */
export const ProfileField = Schema.Struct({ field: Schema.String, label: Schema.String, value: Schema.String, updatedAt: Schema.NullOr(Schema.String) })
export type ProfileField = typeof ProfileField.Type
export const CustomerRecord = Schema.Struct({ profile: Schema.Array(ProfileField), requests: Schema.Array(ServiceRequest) })
export type CustomerRecord = typeof CustomerRecord.Type

/* A reply Ava is writing. It is sent only if the chat has not moved on. */
export const Draft = Schema.Struct({
  id: Schema.String,
  threadId: ThreadId,
  channel: Channel,
  body: Schema.String,
  baseVersion: Schema.Int,
  /* `thinking` means the AI has not answered yet, so there is no text. */
  status: Schema.Literals(['thinking', 'typing', 'sent', 'blocked']),
  blockedReason: Schema.NullOr(Schema.String),
  dueAt: Schema.String,
  /* When the text was ready. Null for scripted replies, which are ready at once. */
  writingAt: Schema.NullOr(Schema.String),
  /* Who wrote the text, for example "Written by Claude Haiku 5.5". Null in the examples. */
  source: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
  settledAt: Schema.NullOr(Schema.String),
})
export type Draft = typeof Draft.Type

const approvalFields = {
  id: ApprovalId,
  threadId: ThreadId,
  channel: Channel,
  body: Schema.String,
  reason: Schema.String,
  status: Schema.Literals(['pending', 'approved', 'rejected', 'cancelled']),
  resolvedBy: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
  resolvedAt: Schema.NullOr(Schema.String),
}
export const Approval = Schema.Struct({
  ...approvalFields,
  citationIds: Schema.Array(Schema.String),
})
export type Approval = typeof Approval.Type

export const AuditEvent = Schema.Struct({
  seq: Schema.Int,
  threadId: Schema.NullOr(Schema.String),
  actor: Schema.String,
  event: Schema.String,
  outcome: Schema.Literals(['ok', 'blocked']),
  detail: Schema.String,
  versionBefore: Schema.NullOr(Schema.Int),
  versionAfter: Schema.NullOr(Schema.Int),
  createdAt: Schema.String,
})
export type AuditEvent = typeof AuditEvent.Type

export const Citation = Schema.Struct({
  id: Schema.String,
  code: Schema.String,
  title: Schema.String,
  sourceDoc: Schema.String,
  pageOrSection: Schema.String,
  province: Schema.String,
  authorityTier: Schema.String,
  excerpt: Schema.String,
  brokerTakeaway: Schema.String,
  officialUrl: Schema.String,
})
export type Citation = typeof Citation.Type
export type EdwardCitation = Citation

/* ------------------------------------------------------------------ *
 * Peter
 * ------------------------------------------------------------------ */
export const LENSES = ['L1', 'L2', 'L3', 'L4', 'L5', 'L6'] as const
export const Lens = Schema.Literals(LENSES)
export type Lens = typeof Lens.Type
export const LENS_NAMES: Record<Lens, string> = {
  L1: 'Asked the right questions',
  L2: 'Honest and clear',
  L3: 'Matches the policy',
  L4: 'Followed office process',
  L5: 'Fair quote, disclosures on time',
  L6: 'RIBO rules',
}

export const Severity = Schema.Literals(['must_fix', 'high', 'medium'])
export type Severity = typeof Severity.Type

export const Turn = Schema.Struct({
  index: Schema.Int,
  speaker: Schema.Literals(['customer', 'broker', 'unknown']),
  text: Schema.String,
})
export type Turn = typeof Turn.Type

/* What is really on the policy. Absent means "not provided", never "fine". */
export const BoundSchedule = Schema.Struct({
  overlandWaterBound: Schema.Boolean,
  sewerBackupBound: Schema.Boolean,
  coverageRejectionFormSigned: Schema.Boolean,
  opcf28aDualSigned: Schema.Boolean,
  tacDisclosureAtQuote: Schema.Boolean,
  commissionDisclosureBeforeQuote: Schema.Boolean,
  unlicensedInsurerConsentRequired: Schema.Boolean,
  unlicensedInsurerConsentSigned: Schema.Boolean,
})
export type BoundSchedule = typeof BoundSchedule.Type

export const Gap = Schema.Struct({ item: Schema.String, promised: Schema.String, onPolicy: Schema.String })
export type Gap = typeof Gap.Type

const flagFields = {
  id: FlagId,
  callId: CallId,
  ruleId: Schema.String,
  lens: Lens,
  severity: Severity,
  title: Schema.String,
  detail: Schema.String,
  better: Schema.String,
  citationId: Schema.String,
  /* Null when no single line of the call triggered the flag. */
  turnIndex: Schema.NullOr(Schema.Int),
  status: Schema.Literals(['open', 'fixed', 'overridden']),
  note: Schema.NullOr(Schema.String),
  resolvedBy: Schema.NullOr(Schema.String),
  resolvedAt: Schema.NullOr(Schema.String),
}
export const Flag = Schema.Struct({ ...flagFields, gap: Schema.NullOr(Gap) })
export type Flag = typeof Flag.Type

export const Score = Schema.Struct({
  overall: Schema.Int,
  status: Schema.Literals(['green', 'amber', 'red']),
  openMustFix: Schema.Int,
  open: Schema.Int,
  lenses: Schema.Struct({
    L1: Schema.Int,
    L2: Schema.Int,
    L3: Schema.Int,
    L4: Schema.Int,
    L5: Schema.Int,
    L6: Schema.Int,
  }),
})
export type Score = typeof Score.Type

const callFields = {
  id: CallId,
  filename: Schema.String,
  province: Schema.String,
  brokerName: Schema.String,
  customerName: Schema.String,
  channel: Channel,
  createdAt: Schema.String,
}
export const CallSummary = Schema.Struct({ ...callFields, score: Score })
export type CallSummary = typeof CallSummary.Type
export const CallDetail = Schema.Struct({
  ...callFields,
  score: Score,
  turns: Schema.Array(Turn),
  scheduleProvided: Schema.Boolean,
  flags: Schema.Array(Flag),
})
export type CallDetail = typeof CallDetail.Type

/* ------------------------------------------------------------------ *
 * Stored rows. Decoding fails loudly on corrupt data.
 * ------------------------------------------------------------------ */
export const ThreadRow = Schema.Struct({
  ...threadFields,
  state: Schema.fromJsonString(ThreadState),
  request: Schema.fromJsonString(RequestState),
  policy: Schema.fromJsonString(Policy),
})
export const ApprovalRow = Schema.Struct({
  ...approvalFields,
  citationIds: Schema.fromJsonString(Schema.Array(Schema.String)),
})
export const FlagRow = Schema.Struct({
  ...flagFields,
  gap: Schema.fromJsonString(Schema.NullOr(Gap)),
})
export const CallRow = Schema.Struct({
  ...callFields,
  turns: Schema.fromJsonString(Schema.Array(Turn)),
  schedule: Schema.fromJsonString(Schema.NullOr(BoundSchedule)),
})

/* ------------------------------------------------------------------ *
 * Views returned to the browser
 * ------------------------------------------------------------------ */
export const ThreadSummary = Schema.Struct({
  id: ThreadId,
  customerName: Schema.String,
  covers: Schema.String,
  scenarioId: Schema.NullOr(Schema.String),
  state: ThreadState,
  version: Schema.Int,
  updatedAt: Schema.String,
  lastMessage: Schema.NullOr(Schema.String),
  /* The first thing the customer asked. */
  title: Schema.NullOr(Schema.String),
  /* A request a broker still has to decide on. */
  pendingRequest: Schema.NullOr(Schema.String),
  /* Why Ava pinged the brokers. Null once a broker has seen it. */
  ping: Schema.NullOr(Schema.String),
})
export type ThreadSummary = typeof ThreadSummary.Type

export const ThreadView = Schema.Struct({
  thread: Thread,
  messages: Schema.Array(Message),
  drafts: Schema.Array(Draft),
  approvals: Schema.Array(Approval),
  events: Schema.Array(AuditEvent),
  ping: Schema.NullOr(Schema.String),
  record: CustomerRecord,
})
export type ThreadView = typeof ThreadView.Type

export const WorkspaceView = Schema.Struct({
  brokers: Schema.Array(Broker),
  threads: Schema.Array(ThreadSummary),
  citations: Schema.Array(Citation),
})
export type WorkspaceView = typeof WorkspaceView.Type

/* The signed-in side: real people instead of examples. */
export const Role = Schema.Literals(['customer', 'broker'])
export type Role = typeof Role.Type
export const Person = Schema.Struct({ id: Schema.String, name: Schema.String, role: Role })
export type Person = typeof Person.Type
export const DeskView = Schema.Struct({ me: Person, ...WorkspaceView.fields, record: Schema.NullOr(CustomerRecord) })
export type DeskView = typeof DeskView.Type
