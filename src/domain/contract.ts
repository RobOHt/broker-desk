import { Schema } from 'effect'
import {
  ApprovalId,
  AuditEvent,
  BoundSchedule,
  BrokerId,
  CallDetail,
  CallId,
  CallSummary,
  Channel,
  DeskView,
  FlagId,
  ThreadId,
  ThreadView,
  WorkspaceView,
} from './model'

/**
 * One table for every request. The server decodes input with it, and the browser
 * decodes replies with it, so neither side trusts the other's shape.
 */
const text = (max: number) => Schema.Trim.pipe(Schema.check(Schema.isMinLength(1), Schema.isMaxLength(max)))
const optionalText = (max: number) => Schema.Trim.pipe(Schema.check(Schema.isMaxLength(max)))
const version = Schema.Int.pipe(Schema.check(Schema.isGreaterThanOrEqualTo(1)))
const onThread = { threadId: ThreadId, expectedVersion: version, brokerId: BrokerId }

export const contract = {
  getWorkspace: { mutates: false, input: Schema.Struct({}), output: WorkspaceView },
  getThread: { mutates: false, input: Schema.Struct({ threadId: ThreadId }), output: ThreadView },
  startScenario: { mutates: true, input: Schema.Struct({ scenarioId: text(60) }), output: ThreadView },
  customerMessage: {
    mutates: true,
    input: Schema.Struct({ threadId: ThreadId, channel: Channel, body: text(1000) }),
    output: ThreadView,
  },
  takeOver: { mutates: true, input: Schema.Struct(onThread), output: ThreadView },
  handBack: { mutates: true, input: Schema.Struct(onThread), output: ThreadView },
  brokerReply: { mutates: true, input: Schema.Struct({ ...onThread, body: text(1000) }), output: ThreadView },
  resolveApproval: {
    mutates: true,
    input: Schema.Struct({
      approvalId: ApprovalId,
      expectedVersion: version,
      brokerId: BrokerId,
      decision: Schema.Literals(['approve', 'reject']),
      body: optionalText(1000),
    }),
    output: ThreadView,
  },
  resolveRequest: {
    mutates: true,
    input: Schema.Struct({ requestId: text(40), brokerId: BrokerId, decision: Schema.Literals(['approve', 'decline']), detail: optionalText(200) }),
    output: ThreadView,
  },
  editProfile: { mutates: true, input: Schema.Struct({ threadId: ThreadId, brokerId: BrokerId, field: text(20), value: optionalText(400) }), output: ThreadView },
  seePing: { mutates: true, input: Schema.Struct({ threadId: ThreadId }), output: ThreadView },
  listCalls: { mutates: false, input: Schema.Struct({}), output: Schema.Struct({ calls: Schema.Array(CallSummary) }) },
  getCall: { mutates: false, input: Schema.Struct({ callId: CallId }), output: CallDetail },
  scoreCall: {
    mutates: true,
    input: Schema.Struct({
      filename: text(80),
      province: text(20),
      brokerName: text(80),
      customerName: text(80),
      channel: Channel,
      transcript: text(20_000),
      schedule: Schema.NullOr(BoundSchedule),
    }),
    output: CallDetail,
  },
  resolveFlag: {
    mutates: true,
    input: Schema.Struct({
      flagId: FlagId,
      brokerId: BrokerId,
      decision: Schema.Literals(['fixed', 'overridden']),
      note: optionalText(400),
    }),
    output: CallDetail,
  },
  auditLog: {
    mutates: false,
    input: Schema.Struct({}),
    output: Schema.Struct({ total: Schema.Int, events: Schema.Array(AuditEvent) }),
  },
  exportAudit: {
    mutates: false,
    input: Schema.Struct({}),
    output: Schema.Struct({ exportedAt: Schema.String, total: Schema.Int, events: Schema.Array(AuditEvent) }),
  },
} as const

export type Contract = typeof contract
export type Procedure = keyof Contract
export type Input<P extends Procedure> = Contract[P]['input']['Type']
export type Output<P extends Procedure> = Contract[P]['output']['Type']

export const isProcedure = (name: string): name is Procedure => Object.hasOwn(contract, name)

/** What signed-in people can call. Same commands, plus who is asking comes from the session. */
export const officeContract = {
  getDesk: { mutates: false, input: Schema.Struct({}), output: DeskView },
  startChat: { mutates: true, input: Schema.Struct({}), output: ThreadView },
  deleteChat: { mutates: true, input: Schema.Struct({ threadId: ThreadId }), output: DeskView },
  getThread: contract.getThread,
  customerMessage: contract.customerMessage,
  takeOver: contract.takeOver,
  handBack: contract.handBack,
  brokerReply: contract.brokerReply,
  resolveApproval: contract.resolveApproval,
  resolveRequest: contract.resolveRequest,
  seePing: contract.seePing,
  editProfile: contract.editProfile,
} as const
export type OfficeProcedure = keyof typeof officeContract
export type OfficeInput<P extends OfficeProcedure> = (typeof officeContract)[P]['input']['Type']
export type OfficeOutput<P extends OfficeProcedure> = (typeof officeContract)[P]['output']['Type']

export const ErrorBody = Schema.Struct({
  ok: Schema.Literal(false),
  error: Schema.Struct({ tag: Schema.String, message: Schema.String }),
})
