import { Schema } from 'effect'

export const ChannelSchema = Schema.Literal('voice', 'imessage', 'sms', 'email')
export type Channel = typeof ChannelSchema.Type

export const ThreadOwnerSchema = Schema.Literal('ava', 'broker')
export type ThreadOwner = typeof ThreadOwnerSchema.Type

export const ThreadStatusSchema = Schema.Literal(
  'active',
  'needs_licensed_broker',
  'awaiting_confirmation',
  'filed',
  'opted_out',
)
export type ThreadStatus = typeof ThreadStatusSchema.Type

export const LensKeySchema = Schema.Literal('L1', 'L2', 'L3', 'L4', 'L5', 'L6')
export type LensKey = typeof LensKeySchema.Type

export interface BrokerMember {
  readonly id: string
  readonly initials: string
  readonly name: string
  readonly licenseNumber: string
  readonly line: string
  readonly availability: 'available' | 'assigned' | 'busy'
}

export interface ThreadRecord {
  readonly id: string
  readonly customerName: string
  readonly customerInitials: string
  readonly customerPhone: string
  readonly customerEmail: string
  readonly province: string
  readonly policyNumber: string
  readonly vehicleOrProperty: string
  readonly activeChannel: Channel
  readonly owner: ThreadOwner
  readonly assignedBrokerId: string
  readonly assignedBrokerName: string
  readonly assignedBrokerLine: string
  readonly status: ThreadStatus
  readonly version: number
  readonly caslOptedOut: boolean
  readonly caslOptedOutAt: string | null
  readonly identityVerified: boolean
  readonly confirmationCode: string | null
  readonly confirmationAccepted: boolean
  readonly requestTicketId: string | null
  readonly updatedAt: string
}

export interface MessageRecord {
  readonly id: string
  readonly threadId: string
  readonly channel: Channel
  readonly sender: 'customer' | 'ava' | 'broker' | 'system'
  readonly senderName: string
  readonly body: string
  readonly metaTag: string | null
  readonly piiRedacted: boolean
  readonly citationIds: ReadonlyArray<string>
  readonly createdAt: string
}

export interface WorkflowStepRecord {
  readonly id: string
  readonly threadId: string
  readonly stepIndex: number
  readonly title: string
  readonly subtitle: string
  readonly status: 'pending' | 'active' | 'done' | 'blocked'
  readonly updatedAt: string
}

export interface PendingActionRecord {
  readonly id: string
  readonly threadId: string
  readonly actionType:
    | 'outbound_reply'
    | 'bind_endorsement'
    | 'send_pink_card'
    | 'file_change_request'
  readonly channel: Channel
  readonly proposedBody: string
  readonly triggerRule: string
  readonly requiredLicense: 'RIBO' | 'OTL' | 'NONE'
  readonly citationIds: ReadonlyArray<string>
  readonly status: 'pending' | 'approved' | 'rejected' | 'fenced'
  readonly resolvedBy: string | null
  readonly createdAt: string
  readonly resolvedAt: string | null
}

export interface PolicyCoverageItem {
  readonly code: string
  readonly name: string
  readonly limit: string
  readonly deductible: string
  readonly status: 'bound' | 'missing_from_bind' | 'declined_unsigned' | 'declined_signed' | 'pending_signature'
  readonly promisedInTranscript: boolean
  readonly notes: string
}

export interface PolicyDisclosures {
  readonly tacAtQuoteSent: boolean
  readonly cisroPrinciplesSent: boolean
  readonly riboFactSheetSent: boolean
  readonly commissionDisclosureSent: boolean
  readonly unlicensedInsurerConsentRequired: boolean
  readonly unlicensedInsurerConsentSigned: boolean
}

export interface PolicyRecord {
  readonly policyNumber: string
  readonly threadId: string
  readonly carrier: string
  readonly lineOfBusiness: string
  readonly province: string
  readonly effectiveDate: string
  readonly renewalDate: string
  readonly annualPremium: string
  readonly coverages: ReadonlyArray<PolicyCoverageItem>
  readonly disclosures: PolicyDisclosures
}

export interface TranscriptTurn {
  readonly index: number
  readonly timestamp: string
  readonly speaker: 'customer' | 'broker' | 'ava'
  readonly speakerLabel: string
  readonly text: string
}

export interface PromiseBoundDiffItem {
  readonly id: string
  readonly item: string
  readonly promisedInCall: string
  readonly boundScheduleState: string
  readonly status: 'matched' | 'mismatch_eo_risk' | 'unsigned_declination' | 'missing_disclosure'
  readonly citationId: string
}

export interface LensScores {
  readonly l1CoreUnderwriting: number
  readonly l2CodeOfConduct: number
  readonly l3CarrierManual: number
  readonly l4BrokerageProcess: number
  readonly l5TacUdap: number
  readonly l6RiboGuidance: number
}

export interface ComplianceFlagRecord {
  readonly id: string
  readonly auditId: string
  readonly turnIndex: number
  readonly lens: LensKey
  readonly category: string
  readonly severity: 'zero_tolerance' | 'high' | 'medium'
  readonly title: string
  readonly detail: string
  readonly brokerSaid: string
  readonly peterWouldHaveSaid: string
  readonly citationId: string
  readonly status: 'open' | 'resolved' | 'overridden'
  readonly resolutionNote: string | null
  readonly resolvedBy: string | null
  readonly resolvedAt: string | null
}

export interface ComplianceAuditRecord {
  readonly id: string
  readonly threadId: string | null
  readonly filename: string
  readonly province: string
  readonly brokerName: string
  readonly customerName: string
  readonly channel: Channel
  readonly messageCount: number
  readonly overallScore: number
  readonly status: 'green' | 'amber' | 'red'
  readonly zeroToleranceCount: number
  readonly lenses: LensScores
  readonly turns: ReadonlyArray<TranscriptTurn>
  readonly promiseDiffs: ReadonlyArray<PromiseBoundDiffItem>
  readonly flags: ReadonlyArray<ComplianceFlagRecord>
  readonly createdAt: string
}

export interface AuditEventRecord {
  readonly id: string
  readonly threadId: string | null
  readonly actorType: 'ava' | 'broker' | 'peter' | 'customer' | 'system'
  readonly actorName: string
  readonly eventType: string
  readonly rpcProcedure: string
  readonly versionBefore: number | null
  readonly versionAfter: number | null
  readonly outcome: 'ok' | 'blocked' | 'fenced_conflict'
  readonly errorTag: string | null
  readonly payload: Record<string, unknown>
  readonly createdAt: string
}

export interface EdwardCitation {
  readonly id: string
  readonly code: string
  readonly title: string
  readonly sourceDoc: string
  readonly pageOrSection: string
  readonly province: string
  readonly authorityTier: 'Manual' | 'Statutory / Regulatory' | 'Endorsement'
  readonly excerpt: string
  readonly brokerTakeaway: string
  readonly officialUrl: string
}

export interface ThreadBundle {
  readonly thread: ThreadRecord
  readonly messages: ReadonlyArray<MessageRecord>
  readonly workflowSteps: ReadonlyArray<WorkflowStepRecord>
  readonly pendingActions: ReadonlyArray<PendingActionRecord>
  readonly policy: PolicyRecord | null
}

export interface WorkspaceSnapshot {
  readonly workspaceId: string
  readonly runtime: string
  readonly brokers: ReadonlyArray<BrokerMember>
  readonly threads: ReadonlyArray<ThreadBundle>
  readonly citations: ReadonlyArray<EdwardCitation>
}

export interface PeterDashboardSummary {
  readonly avgScore: number
  readonly statusLabel: 'GREEN' | 'AMBER' | 'RED'
  readonly trendDelta: number
  readonly callsScored: number
  readonly greenCount: number
  readonly amberCount: number
  readonly redCount: number
  readonly zeroToleranceOpen: number
  readonly lenses: LensScores
  readonly focusAreas: ReadonlyArray<{
    readonly name: string
    readonly flaggedCalls: number
    readonly totalCalls: number
  }>
  readonly strengths: ReadonlyArray<{
    readonly name: string
    readonly passRatePct: number
  }>
  readonly audits: ReadonlyArray<ComplianceAuditRecord>
}

// RPC Input Schemas (validated at runtime via Effect Schema)

export const TakeoverThreadInput = Schema.Struct({
  threadId: Schema.String.pipe(Schema.minLength(1)),
  expectedVersion: Schema.Number.pipe(Schema.int(), Schema.greaterThanOrEqualTo(1)),
  brokerId: Schema.String.pipe(Schema.minLength(1)),
  reason: Schema.optional(Schema.String),
})

export const ReleaseToAvaInput = Schema.Struct({
  threadId: Schema.String.pipe(Schema.minLength(1)),
  expectedVersion: Schema.Number.pipe(Schema.int(), Schema.greaterThanOrEqualTo(1)),
  brokerName: Schema.String.pipe(Schema.minLength(1)),
})

export const SimulateRaceInput = Schema.Struct({
  threadId: Schema.String.pipe(Schema.minLength(1)),
  brokerId: Schema.String.pipe(Schema.minLength(1)),
  avaDraftBody: Schema.optional(Schema.String),
})

export const SendCustomerMessageInput = Schema.Struct({
  threadId: Schema.String.pipe(Schema.minLength(1)),
  channel: ChannelSchema,
  body: Schema.String.pipe(Schema.minLength(1)),
})

export const SendBrokerReplyInput = Schema.Struct({
  threadId: Schema.String.pipe(Schema.minLength(1)),
  expectedVersion: Schema.Number.pipe(Schema.int(), Schema.greaterThanOrEqualTo(1)),
  channel: ChannelSchema,
  brokerName: Schema.String.pipe(Schema.minLength(1)),
  body: Schema.String.pipe(Schema.minLength(1)),
  citationIds: Schema.optional(Schema.Array(Schema.String)),
})

export const ResolvePendingActionInput = Schema.Struct({
  actionId: Schema.String.pipe(Schema.minLength(1)),
  decision: Schema.Literal('approve', 'reject'),
  brokerName: Schema.String.pipe(Schema.minLength(1)),
  editedBody: Schema.optional(Schema.String),
})

export const ResolveComplianceFlagInput = Schema.Struct({
  flagId: Schema.String.pipe(Schema.minLength(1)),
  decision: Schema.Literal('resolved', 'overridden'),
  reviewerName: Schema.String.pipe(Schema.minLength(1)),
  note: Schema.String,
})

export const ScoreTranscriptInput = Schema.Struct({
  filename: Schema.String.pipe(Schema.minLength(1)),
  province: Schema.String.pipe(Schema.minLength(2)),
  brokerName: Schema.String.pipe(Schema.minLength(1)),
  customerName: Schema.String.pipe(Schema.minLength(1)),
  channel: Schema.optional(ChannelSchema),
  transcriptText: Schema.String.pipe(Schema.minLength(10)),
  boundSchedule: Schema.optional(
    Schema.Struct({
      overlandWaterBound: Schema.Boolean,
      sewerBackupBound: Schema.Boolean,
      coverageRejectionFormSigned: Schema.Boolean,
      opcf28aDualSigned: Schema.Boolean,
      tacDisclosureAtQuote: Schema.Boolean,
      commissionDisclosureBeforeQuote: Schema.Boolean,
      unlicensedInsurerConsentRequired: Schema.Boolean,
      unlicensedInsurerConsentSigned: Schema.Boolean,
    }),
  ),
})
