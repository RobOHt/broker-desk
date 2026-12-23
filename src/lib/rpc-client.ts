import type {
  AuditEventRecord,
  Channel,
  ComplianceAuditRecord,
  ComplianceFlagRecord,
  MessageRecord,
  PendingActionRecord,
  PeterDashboardSummary,
  ThreadRecord,
  WorkspaceSnapshot,
} from '../domain/schemas'
import type { BoundScheduleCheck } from '../domain/peter-engine'

export interface RpcDomainErrorPayload {
  readonly tag: string
  readonly httpStatus: number
  readonly message: string
  readonly details: Record<string, unknown>
}

export interface RpcMeta {
  readonly procedure: string
  readonly durationMs: number
  readonly runtime: string
}

export type RpcResponse<T> =
  | { readonly ok: true; readonly data: T; readonly meta: RpcMeta }
  | { readonly ok: false; readonly error: RpcDomainErrorPayload; readonly meta?: RpcMeta }

export interface RpcTelemetryEntry {
  readonly id: string
  readonly procedure: string
  readonly status: number
  readonly ok: boolean
  readonly durationMs: number
  readonly runtime: string
  readonly errorTag: string | null
  readonly message: string | null
  readonly timestamp: string
}

const telemetryListeners = new Set<() => void>()
let telemetryLog: RpcTelemetryEntry[] = []

export function getRpcTelemetry(): ReadonlyArray<RpcTelemetryEntry> {
  return telemetryLog
}

export function subscribeRpcTelemetry(listener: () => void): () => void {
  telemetryListeners.add(listener)
  return () => telemetryListeners.delete(listener)
}

function recordTelemetry(entry: RpcTelemetryEntry): void {
  telemetryLog = [entry, ...telemetryLog].slice(0, 40)
  for (const fn of telemetryListeners) {
    fn()
  }
}

async function callRpc<T>(
  procedure: string,
  payload: Record<string, unknown> = {},
): Promise<RpcResponse<T>> {
  const started = performance.now()
  const res = await fetch(`/api/rpc/${procedure}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const elapsed = Math.max(1, Math.round(performance.now() - started))
  const json = (await res.json()) as RpcResponse<T>

  recordTelemetry({
    id: `${procedure}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    procedure,
    status: res.status,
    ok: json.ok,
    durationMs: elapsed,
    runtime: json.meta?.runtime ?? 'Cloudflare Edge',
    errorTag: json.ok ? null : json.error.tag,
    message: json.ok ? 'Effect.succeed' : json.error.message,
    timestamp: new Date().toISOString(),
  })

  return json
}

export const rpcClient = {
  getWorkspace: () => callRpc<WorkspaceSnapshot>('getWorkspace'),

  takeoverThread: (input: {
    threadId: string
    expectedVersion: number
    brokerId: string
    reason?: string
  }) => callRpc<{ thread: ThreadRecord; event: AuditEventRecord }>('takeoverThread', input),

  releaseToAva: (input: {
    threadId: string
    expectedVersion: number
    brokerName: string
  }) => callRpc<{ thread: ThreadRecord }>('releaseToAva', input),

  simulateRace: (input: {
    threadId: string
    brokerId: string
    avaDraftBody?: string
  }) =>
    callRpc<{
      startVersion: number
      finalVersion: number
      winner: 'broker'
      duplicateMessagesSent: 0
      brokerCommit: { thread: ThreadRecord; event: AuditEventRecord }
      avaOutcome: {
        fenced: true
        errorTag: 'HandoffVersionConflict'
        httpStatus: 409
        message: string
      }
    }>('simulateRace', input),

  sendCustomerMessage: (input: {
    threadId: string
    channel: Channel
    body: string
  }) =>
    callRpc<{
      thread: ThreadRecord
      customerMessage: MessageRecord
      systemOutcome: string
      avaReply: MessageRecord | null
      pendingAction: PendingActionRecord | null
    }>('sendCustomerMessage', input),

  sendBrokerReply: (input: {
    threadId: string
    expectedVersion: number
    channel: Channel
    brokerName: string
    body: string
    citationIds?: ReadonlyArray<string>
  }) => callRpc<{ thread: ThreadRecord; message: MessageRecord }>('sendBrokerReply', input),

  resolvePendingAction: (input: {
    actionId: string
    decision: 'approve' | 'reject'
    brokerName: string
    editedBody?: string
  }) =>
    callRpc<{
      action: PendingActionRecord
      thread: ThreadRecord
      sentMessage: MessageRecord | null
    }>('resolvePendingAction', input),

  getPeterDashboard: () => callRpc<PeterDashboardSummary>('getPeterDashboard'),

  scoreTranscript: (input: {
    filename: string
    province: string
    brokerName: string
    customerName: string
    channel?: Channel
    transcriptText: string
    boundSchedule?: BoundScheduleCheck
  }) => callRpc<{ audit: ComplianceAuditRecord }>('scoreTranscript', input),

  resolveComplianceFlag: (input: {
    flagId: string
    decision: 'resolved' | 'overridden'
    reviewerName: string
    note: string
  }) =>
    callRpc<{ flag: ComplianceFlagRecord; dashboard: PeterDashboardSummary }>(
      'resolveComplianceFlag',
      input,
    ),

  listAuditEvents: () =>
    callRpc<{ events: ReadonlyArray<AuditEventRecord>; runtime: string }>('listAuditEvents'),

  exportRiboBundle: () => callRpc<Record<string, unknown>>('exportRiboBundle'),

  resetWorkspace: () => callRpc<WorkspaceSnapshot>('resetWorkspace'),
}
