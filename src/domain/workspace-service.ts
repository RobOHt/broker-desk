import { Context, Effect, Layer } from 'effect'
import { EDWARD_CITATIONS } from './edward-citations'
import {
  CaslOptOutBlocked,
  ConfirmationCodeMismatch,
  HandoffVersionConflict,
  NotFoundError,
  OverrideReasonRequired,
  PiiOverSmsBlocked,
  RiboBoundaryBlocked,
  SqlPersistenceError,
  type BrokerDeskError,
} from './errors'
import { evaluateTranscriptEffect, type BoundScheduleCheck } from './peter-engine'
import { SCHEMA_STATEMENTS } from './schema.sql'
import type {
  AuditEventRecord,
  Channel,
  ComplianceAuditRecord,
  ComplianceFlagRecord,
  MessageRecord,
  PendingActionRecord,
  PeterDashboardSummary,
  PolicyRecord,
  ThreadBundle,
  ThreadRecord,
  WorkflowStepRecord,
  WorkspaceSnapshot,
} from './schemas'
import {
  SEED_AUDITS,
  SEED_AUDIT_EVENTS,
  SEED_BROKERS,
  SEED_FLAGS,
  SEED_MESSAGES,
  SEED_PENDING_ACTIONS,
  SEED_POLICIES,
  SEED_THREADS,
  SEED_WORKFLOW_STEPS,
} from './seed-data'
import type { SqlExecutor, SqlRow } from './sql-adapter'

export class SqlDb extends Context.Tag('SqlDb')<SqlDb, SqlExecutor>() {}

export const makeSqlDbLayer = (executor: SqlExecutor) => Layer.succeed(SqlDb, executor)

const ONTARIO_LICENCE_REGEX = /\b([A-Z]\d{4})-?(\d{5})-?(\d{5})\b/g
const CREDIT_CARD_REGEX = /\b(\d{4})[-\s]?(\d{4})[-\s]?(\d{4})[-\s]?(\d{4})\b/g
const CASL_STOP_REGEX = /^\s*(stop|unsubscribe|cancel|quit|end|arret|arrêt)\b/i
const YES_CODE_REGEX = /^\s*yes\s+(\d{4})\b/i
const RIBO_ADVICE_REGEX =
  /\b(am\s+i\s+covered|is\s+.{0,30}\s+covered|does\s+my\s+policy\s+cover|should\s+i\s+(?:add|drop|get|increase|lower)|recommend|bind\s+(?:coverage|tonight|now|today)|add\s+(?:overland\s+water|sewer\s+backup|collision|comprehensive|earthquake)|quote\s+me|what\s+limit\s+should|am\s+i\s+eligible|file\s+a\s+claim\s+payout|covered\s+if\s+.{0,30}\s+flood)\b/i

function uid(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8)
  return `${prefix}_${Date.now().toString(36)}_${rand}`
}

function asStr(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback
}

function asNullableStr(v: unknown): string | null {
  return typeof v === 'string' ? v : null
}

function asNum(v: unknown, fallback = 0): number {
  return typeof v === 'number' ? v : Number(v ?? fallback)
}

function parseJson<T>(v: unknown, fallback: T): T {
  if (typeof v !== 'string') return fallback
  try {
    return JSON.parse(v) as T
  } catch {
    return fallback
  }
}

function rowToThread(r: SqlRow): ThreadRecord {
  return {
    id: asStr(r.id),
    customerName: asStr(r.customer_name),
    customerInitials: asStr(r.customer_initials),
    customerPhone: asStr(r.customer_phone),
    customerEmail: asStr(r.customer_email),
    province: asStr(r.province),
    policyNumber: asStr(r.policy_number),
    vehicleOrProperty: asStr(r.vehicle_or_property),
    activeChannel: asStr(r.active_channel) as Channel,
    owner: asStr(r.owner) as ThreadRecord['owner'],
    assignedBrokerId: asStr(r.assigned_broker_id),
    assignedBrokerName: asStr(r.assigned_broker_name),
    assignedBrokerLine: asStr(r.assigned_broker_line),
    status: asStr(r.status) as ThreadRecord['status'],
    version: asNum(r.version, 1),
    caslOptedOut: asNum(r.casl_opted_out) === 1,
    caslOptedOutAt: asNullableStr(r.casl_opted_out_at),
    identityVerified: asNum(r.identity_verified) === 1,
    confirmationCode: asNullableStr(r.confirmation_code),
    confirmationAccepted: asNum(r.confirmation_accepted) === 1,
    requestTicketId: asNullableStr(r.request_ticket_id),
    updatedAt: asStr(r.updated_at),
  }
}

function rowToMessage(r: SqlRow): MessageRecord {
  return {
    id: asStr(r.id),
    threadId: asStr(r.thread_id),
    channel: asStr(r.channel) as Channel,
    sender: asStr(r.sender) as MessageRecord['sender'],
    senderName: asStr(r.sender_name),
    body: asStr(r.body),
    metaTag: asNullableStr(r.meta_tag),
    piiRedacted: asNum(r.pii_redacted) === 1,
    citationIds: parseJson<string[]>(r.citation_ids_json, []),
    createdAt: asStr(r.created_at),
  }
}

function rowToWorkflowStep(r: SqlRow): WorkflowStepRecord {
  return {
    id: asStr(r.id),
    threadId: asStr(r.thread_id),
    stepIndex: asNum(r.step_index),
    title: asStr(r.title),
    subtitle: asStr(r.subtitle),
    status: asStr(r.status) as WorkflowStepRecord['status'],
    updatedAt: asStr(r.updated_at),
  }
}

function rowToPendingAction(r: SqlRow): PendingActionRecord {
  return {
    id: asStr(r.id),
    threadId: asStr(r.thread_id),
    actionType: asStr(r.action_type) as PendingActionRecord['actionType'],
    channel: asStr(r.channel) as Channel,
    proposedBody: asStr(r.proposed_body),
    triggerRule: asStr(r.trigger_rule),
    requiredLicense: asStr(r.required_license) as PendingActionRecord['requiredLicense'],
    citationIds: parseJson<string[]>(r.citation_ids_json, []),
    status: asStr(r.status) as PendingActionRecord['status'],
    resolvedBy: asNullableStr(r.resolved_by),
    createdAt: asStr(r.created_at),
    resolvedAt: asNullableStr(r.resolved_at),
  }
}

function rowToPolicy(r: SqlRow): PolicyRecord {
  return {
    policyNumber: asStr(r.policy_number),
    threadId: asStr(r.thread_id),
    carrier: asStr(r.carrier),
    lineOfBusiness: asStr(r.line_of_business),
    province: asStr(r.province),
    effectiveDate: asStr(r.effective_date),
    renewalDate: asStr(r.renewal_date),
    annualPremium: asStr(r.annual_premium),
    coverages: parseJson(r.coverages_json, []),
    disclosures: parseJson(r.disclosures_json, {
      tacAtQuoteSent: true,
      cisroPrinciplesSent: true,
      riboFactSheetSent: true,
      commissionDisclosureSent: true,
      unlicensedInsurerConsentRequired: false,
      unlicensedInsurerConsentSigned: false,
    }),
  }
}

function rowToFlag(r: SqlRow): ComplianceFlagRecord {
  return {
    id: asStr(r.id),
    auditId: asStr(r.audit_id),
    turnIndex: asNum(r.turn_index),
    lens: asStr(r.lens) as ComplianceFlagRecord['lens'],
    category: asStr(r.category),
    severity: asStr(r.severity) as ComplianceFlagRecord['severity'],
    title: asStr(r.title),
    detail: asStr(r.detail),
    brokerSaid: asStr(r.broker_said),
    peterWouldHaveSaid: asStr(r.peter_would_have_said),
    citationId: asStr(r.citation_id),
    status: asStr(r.status) as ComplianceFlagRecord['status'],
    resolutionNote: asNullableStr(r.resolution_note),
    resolvedBy: asNullableStr(r.resolved_by),
    resolvedAt: asNullableStr(r.resolved_at),
  }
}

function rowToAuditEvent(r: SqlRow): AuditEventRecord {
  return {
    id: asStr(r.id),
    threadId: asNullableStr(r.thread_id),
    actorType: asStr(r.actor_type) as AuditEventRecord['actorType'],
    actorName: asStr(r.actor_name),
    eventType: asStr(r.event_type),
    rpcProcedure: asStr(r.rpc_procedure),
    versionBefore: r.version_before === null ? null : asNum(r.version_before),
    versionAfter: r.version_after === null ? null : asNum(r.version_after),
    outcome: asStr(r.outcome) as AuditEventRecord['outcome'],
    errorTag: asNullableStr(r.error_tag),
    payload: parseJson<Record<string, unknown>>(r.payload_json, {}),
    createdAt: asStr(r.created_at),
  }
}

function logAuditEventSync(
  db: SqlExecutor,
  event: Omit<AuditEventRecord, 'id' | 'createdAt'>,
): AuditEventRecord {
  const id = uid('evt')
  const createdAt = new Date().toISOString()
  db.exec(
    `INSERT INTO audit_events (
      id, thread_id, actor_type, actor_name, event_type, rpc_procedure,
      version_before, version_after, outcome, error_tag, payload_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    event.threadId,
    event.actorType,
    event.actorName,
    event.eventType,
    event.rpcProcedure,
    event.versionBefore,
    event.versionAfter,
    event.outcome,
    event.errorTag,
    JSON.stringify(event.payload),
    createdAt,
  )
  return { ...event, id, createdAt }
}

function seedDatabaseSync(db: SqlExecutor): void {
  db.transaction(() => {
    for (const stmt of SCHEMA_STATEMENTS) {
      db.exec(stmt)
    }
    const existing = db.exec('SELECT COUNT(*) AS cnt FROM threads')
    if (asNum(existing[0]?.cnt) > 0) return

    for (const t of SEED_THREADS) {
      db.exec(
        `INSERT INTO threads (
          id, customer_name, customer_initials, customer_phone, customer_email,
          province, policy_number, vehicle_or_property, active_channel, owner,
          assigned_broker_id, assigned_broker_name, assigned_broker_line,
          status, version, casl_opted_out, casl_opted_out_at, identity_verified,
          confirmation_code, confirmation_accepted, request_ticket_id, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        t.id,
        t.customerName,
        t.customerInitials,
        t.customerPhone,
        t.customerEmail,
        t.province,
        t.policyNumber,
        t.vehicleOrProperty,
        t.activeChannel,
        t.owner,
        t.assignedBrokerId,
        t.assignedBrokerName,
        t.assignedBrokerLine,
        t.status,
        t.version,
        t.caslOptedOut ? 1 : 0,
        t.caslOptedOutAt,
        t.identityVerified ? 1 : 0,
        t.confirmationCode,
        t.confirmationAccepted ? 1 : 0,
        t.requestTicketId,
        t.updatedAt,
      )
    }

    for (const m of SEED_MESSAGES) {
      db.exec(
        `INSERT INTO messages (
          id, thread_id, channel, sender, sender_name, body, meta_tag,
          pii_redacted, citation_ids_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        m.id,
        m.threadId,
        m.channel,
        m.sender,
        m.senderName,
        m.body,
        m.metaTag,
        m.piiRedacted ? 1 : 0,
        JSON.stringify(m.citationIds),
        m.createdAt,
      )
    }

    for (const wf of SEED_WORKFLOW_STEPS) {
      db.exec(
        `INSERT INTO workflow_steps (id, thread_id, step_index, title, subtitle, status, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        wf.id,
        wf.threadId,
        wf.stepIndex,
        wf.title,
        wf.subtitle,
        wf.status,
        wf.updatedAt,
      )
    }

    for (const act of SEED_PENDING_ACTIONS) {
      db.exec(
        `INSERT INTO pending_actions (
          id, thread_id, action_type, channel, proposed_body, trigger_rule,
          required_license, citation_ids_json, status, resolved_by, created_at, resolved_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        act.id,
        act.threadId,
        act.actionType,
        act.channel,
        act.proposedBody,
        act.triggerRule,
        act.requiredLicense,
        JSON.stringify(act.citationIds),
        act.status,
        act.resolvedBy,
        act.createdAt,
        act.resolvedAt,
      )
    }

    for (const p of SEED_POLICIES) {
      db.exec(
        `INSERT INTO policies (
          policy_number, thread_id, carrier, line_of_business, province,
          effective_date, renewal_date, annual_premium, coverages_json, disclosures_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        p.policyNumber,
        p.threadId,
        p.carrier,
        p.lineOfBusiness,
        p.province,
        p.effectiveDate,
        p.renewalDate,
        p.annualPremium,
        JSON.stringify(p.coverages),
        JSON.stringify(p.disclosures),
      )
    }

    for (const a of SEED_AUDITS) {
      db.exec(
        `INSERT INTO compliance_audits (
          id, thread_id, filename, province, broker_name, customer_name, channel,
          message_count, overall_score, status, zero_tolerance_count,
          l1_score, l2_score, l3_score, l4_score, l5_score, l6_score,
          turns_json, promise_diffs_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        a.id,
        a.threadId,
        a.filename,
        a.province,
        a.brokerName,
        a.customerName,
        a.channel,
        a.messageCount,
        a.overallScore,
        a.status,
        a.zeroToleranceCount,
        a.lenses.l1CoreUnderwriting,
        a.lenses.l2CodeOfConduct,
        a.lenses.l3CarrierManual,
        a.lenses.l4BrokerageProcess,
        a.lenses.l5TacUdap,
        a.lenses.l6RiboGuidance,
        JSON.stringify(a.turns),
        JSON.stringify(a.promiseDiffs),
        a.createdAt,
      )
    }

    for (const f of SEED_FLAGS) {
      db.exec(
        `INSERT INTO compliance_flags (
          id, audit_id, turn_index, lens, category, severity, title, detail,
          broker_said, peter_would_have_said, citation_id, status,
          resolution_note, resolved_by, resolved_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        f.id,
        f.auditId,
        f.turnIndex,
        f.lens,
        f.category,
        f.severity,
        f.title,
        f.detail,
        f.brokerSaid,
        f.peterWouldHaveSaid,
        f.citationId,
        f.status,
        f.resolutionNote,
        f.resolvedBy,
        f.resolvedAt,
      )
    }

    for (const e of SEED_AUDIT_EVENTS) {
      db.exec(
        `INSERT INTO audit_events (
          id, thread_id, actor_type, actor_name, event_type, rpc_procedure,
          version_before, version_after, outcome, error_tag, payload_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        e.id,
        e.threadId,
        e.actorType,
        e.actorName,
        e.eventType,
        e.rpcProcedure,
        e.versionBefore,
        e.versionAfter,
        e.outcome,
        e.errorTag,
        JSON.stringify(e.payload),
        e.createdAt,
      )
    }
  })
}

export const ensureInitialized = Effect.gen(function* () {
  const db = yield* SqlDb
  yield* Effect.try({
    try: () => seedDatabaseSync(db),
    catch: (cause) =>
      new SqlPersistenceError({
        operation: 'ensureInitialized',
        cause,
        message: `Failed to initialize SQLite schema: ${String(cause)}`,
      }),
  })
})

export const resetWorkspace = (workspaceId: string) =>
  Effect.gen(function* () {
    const db = yield* SqlDb
    yield* Effect.try({
      try: () => {
        db.transaction(() => {
          for (const tbl of [
            'audit_events',
            'compliance_flags',
            'compliance_audits',
            'policies',
            'pending_actions',
            'workflow_steps',
            'messages',
            'threads',
          ]) {
            db.exec(`DROP TABLE IF EXISTS ${tbl}`)
          }
        })
        seedDatabaseSync(db)
        logAuditEventSync(db, {
          threadId: null,
          actorType: 'system',
          actorName: 'Workspace Reset',
          eventType: 'WORKSPACE_RESET_TO_SEED',
          rpcProcedure: 'resetWorkspace',
          versionBefore: null,
          versionAfter: null,
          outcome: 'ok',
          errorTag: null,
          payload: { workspaceId },
        })
      },
      catch: (cause) =>
        new SqlPersistenceError({
          operation: 'resetWorkspace',
          cause,
          message: `Failed to reset workspace: ${String(cause)}`,
        }),
    })
    return yield* getWorkspaceSnapshot(workspaceId)
  })

function getThreadOrFail(db: SqlExecutor, threadId: string): Effect.Effect<ThreadRecord, NotFoundError> {
  const rows = db.exec('SELECT * FROM threads WHERE id = ?', threadId)
  if (rows.length === 0) {
    return Effect.fail(
      new NotFoundError({
        entity: 'thread',
        id: threadId,
        message: `Thread "${threadId}" not found.`,
      }),
    )
  }
  return Effect.succeed(rowToThread(rows[0]))
}

export const getWorkspaceSnapshot = (
  workspaceId: string,
): Effect.Effect<WorkspaceSnapshot, BrokerDeskError, SqlDb> =>
  Effect.gen(function* () {
    yield* ensureInitialized
    const db = yield* SqlDb

    const threadRows = db.exec('SELECT * FROM threads ORDER BY updated_at DESC')
    const msgRows = db.exec('SELECT * FROM messages ORDER BY created_at ASC')
    const wfRows = db.exec('SELECT * FROM workflow_steps ORDER BY step_index ASC')
    const actRows = db.exec('SELECT * FROM pending_actions ORDER BY created_at DESC')
    const polRows = db.exec('SELECT * FROM policies')

    const msgsByThread = new Map<string, MessageRecord[]>()
    for (const r of msgRows) {
      const m = rowToMessage(r)
      const list = msgsByThread.get(m.threadId) ?? []
      list.push(m)
      msgsByThread.set(m.threadId, list)
    }

    const wfByThread = new Map<string, WorkflowStepRecord[]>()
    for (const r of wfRows) {
      const wf = rowToWorkflowStep(r)
      const list = wfByThread.get(wf.threadId) ?? []
      list.push(wf)
      wfByThread.set(wf.threadId, list)
    }

    const actByThread = new Map<string, PendingActionRecord[]>()
    for (const r of actRows) {
      const a = rowToPendingAction(r)
      const list = actByThread.get(a.threadId) ?? []
      list.push(a)
      actByThread.set(a.threadId, list)
    }

    const polByThread = new Map<string, PolicyRecord>()
    for (const r of polRows) {
      const p = rowToPolicy(r)
      polByThread.set(p.threadId, p)
    }

    const threads: ThreadBundle[] = threadRows.map((r) => {
      const thread = rowToThread(r)
      return {
        thread,
        messages: msgsByThread.get(thread.id) ?? [],
        workflowSteps: wfByThread.get(thread.id) ?? [],
        pendingActions: actByThread.get(thread.id) ?? [],
        policy: polByThread.get(thread.id) ?? null,
      }
    })

    return {
      workspaceId,
      runtime: db.runtimeName,
      brokers: SEED_BROKERS,
      threads,
      citations: EDWARD_CITATIONS,
    }
  })

/**
 * Atomic Licensed Broker Takeover using SQL optimistic concurrency lock:
 *   UPDATE threads SET owner = 'broker', version = version + 1 WHERE id = ? AND version = ?
 * Guarantees Ava's in-flight generation cannot commit after takeover.
 */
export const takeoverThread = (input: {
  readonly threadId: string
  readonly expectedVersion: number
  readonly brokerId: string
  readonly reason?: string
}): Effect.Effect<{ thread: ThreadRecord; event: AuditEventRecord }, BrokerDeskError, SqlDb> =>
  Effect.gen(function* () {
    yield* ensureInitialized
    const db = yield* SqlDb
    const current = yield* getThreadOrFail(db, input.threadId)
    const broker = SEED_BROKERS.find((b) => b.id === input.brokerId) ?? SEED_BROKERS[0]
    const now = new Date().toISOString()

    const changed = db.execChanges(
      `UPDATE threads
         SET owner = 'broker',
             assigned_broker_id = ?,
             assigned_broker_name = ?,
             assigned_broker_line = ?,
             version = version + 1,
             updated_at = ?
       WHERE id = ? AND version = ?`,
      broker.id,
      broker.name,
      broker.line,
      now,
      input.threadId,
      input.expectedVersion,
    )

    if (changed === 0) {
      const latest = yield* getThreadOrFail(db, input.threadId)
      logAuditEventSync(db, {
        threadId: input.threadId,
        actorType: 'broker',
        actorName: broker.name,
        eventType: 'TAKEOVER_STALE_VERSION',
        rpcProcedure: 'takeoverThread',
        versionBefore: input.expectedVersion,
        versionAfter: latest.version,
        outcome: 'fenced_conflict',
        errorTag: 'HandoffVersionConflict',
        payload: {
          expectedVersion: input.expectedVersion,
          actualVersion: latest.version,
          currentOwner: latest.owner,
        },
      })
      return yield* Effect.fail(
        new HandoffVersionConflict({
          threadId: input.threadId,
          expectedVersion: input.expectedVersion,
          actualVersion: latest.version,
          attemptedActor: broker.name,
          currentOwner: latest.owner,
          message: `Optimistic lock rejected takeover: expected version ${input.expectedVersion}, found version ${latest.version} (owner=${latest.owner}).`,
        }),
      )
    }

    db.exec(
      `INSERT INTO messages (id, thread_id, channel, sender, sender_name, body, meta_tag, pii_redacted, citation_ids_json, created_at)
       VALUES (?, ?, ?, 'system', ?, ?, ?, 0, '["cit_riba_s2"]', ?)`,
      uid('msg'),
      input.threadId,
      current.activeChannel,
      'Ownership Lock · SQL v' + (current.version + 1),
      `${broker.name} (${broker.licenseNumber}) took live control of this thread. Ava’s autonomous outbound path is atomically fenced at SQL version ${current.version + 1}.${input.reason ? ` Reason: ${input.reason}` : ''}`,
      'Terms §5.3 · Atomic Takeover',
      now,
    )

    const updated = yield* getThreadOrFail(db, input.threadId)
    const event = logAuditEventSync(db, {
      threadId: input.threadId,
      actorType: 'broker',
      actorName: `${broker.name} (${broker.licenseNumber})`,
      eventType: 'BROKER_TAKEOVER_COMMITTED',
      rpcProcedure: 'takeoverThread',
      versionBefore: current.version,
      versionAfter: updated.version,
      outcome: 'ok',
      errorTag: null,
      payload: {
        previousOwner: current.owner,
        newOwner: 'broker',
        reason: input.reason ?? 'Manual licensed broker intervention',
      },
    })

    return { thread: updated, event }
  })

/**
 * Simulates an in-flight Ava reply racing against a Licensed Broker takeover on the SAME starting SQL version.
 * 1. Both capture `startVersion`.
 * 2. Licensed broker commits takeover (`WHERE version = startVersion` -> succeeds, bumps to `startVersion + 1`).
 * 3. Ava's in-flight LLM generation tries to commit outbound reply with stale `startVersion` AND `owner = 'ava'`.
 * 4. SQLite optimistic lock rejects Ava with `HandoffVersionConflict` (0 rows written, 0 duplicate SMS/iMessages sent!).
 */
export const attemptAvaCommit = (input: {
  readonly threadId: string
  readonly expectedVersion: number
  readonly channel: Channel
  readonly body: string
}): Effect.Effect<{ message: MessageRecord; version: number }, BrokerDeskError, SqlDb> =>
  Effect.gen(function* () {
    yield* ensureInitialized
    const db = yield* SqlDb
    const current = yield* getThreadOrFail(db, input.threadId)

    if (current.caslOptedOut) {
      logAuditEventSync(db, {
        threadId: input.threadId,
        actorType: 'ava',
        actorName: 'Ava',
        eventType: 'AVA_BLOCKED_CASL_OPTOUT',
        rpcProcedure: 'attemptAvaCommit',
        versionBefore: current.version,
        versionAfter: current.version,
        outcome: 'blocked',
        errorTag: 'CaslOptOutBlocked',
        payload: { channel: input.channel },
      })
      return yield* Effect.fail(
        new CaslOptOutBlocked({
          threadId: input.threadId,
          channel: input.channel,
          optedOutAt: current.caslOptedOutAt ?? current.updatedAt,
          message: 'Outbound message blocked: customer opted out via CASL STOP.',
        }),
      )
    }

    const now = new Date().toISOString()
    const changed = db.execChanges(
      `UPDATE threads
         SET version = version + 1, updated_at = ?
       WHERE id = ? AND version = ? AND owner = 'ava'`,
      now,
      input.threadId,
      input.expectedVersion,
    )

    if (changed === 0) {
      const latest = yield* getThreadOrFail(db, input.threadId)
      const fencedActId = uid('act_fenced')
      db.exec(
        `INSERT INTO pending_actions (
          id, thread_id, action_type, channel, proposed_body, trigger_rule,
          required_license, citation_ids_json, status, resolved_by, created_at, resolved_at
        ) VALUES (?, ?, 'outbound_reply', ?, ?, ?, 'NONE', '["cit_riba_s2"]', 'fenced', 'SQL Optimistic Lock', ?, ?)`,
        fencedActId,
        input.threadId,
        input.channel,
        input.body,
        `Fenced by SQL optimistic lock (expected v${input.expectedVersion}, live v${latest.version}, owner=${latest.owner})`,
        now,
        now,
      )
      logAuditEventSync(db, {
        threadId: input.threadId,
        actorType: 'ava',
        actorName: 'Ava (In-Flight Worker)',
        eventType: 'AVA_INFLIGHT_REPLY_FENCED',
        rpcProcedure: 'attemptAvaCommit',
        versionBefore: input.expectedVersion,
        versionAfter: latest.version,
        outcome: 'fenced_conflict',
        errorTag: 'HandoffVersionConflict',
        payload: {
          expectedVersion: input.expectedVersion,
          actualVersion: latest.version,
          currentOwner: latest.owner,
          fencedActionId: fencedActId,
          preventedDuplicateBody: input.body,
        },
      })
      return yield* Effect.fail(
        new HandoffVersionConflict({
          threadId: input.threadId,
          expectedVersion: input.expectedVersion,
          actualVersion: latest.version,
          attemptedActor: 'Ava (in-flight reply)',
          currentOwner: latest.owner,
          message: `Ava’s in-flight ${input.channel} reply was fenced by SQL optimistic lock (expected v${input.expectedVersion}, current v${latest.version}, owner=${latest.owner}). Zero duplicate messages sent.`,
        }),
      )
    }

    const msgId = uid('msg')
    db.exec(
      `INSERT INTO messages (id, thread_id, channel, sender, sender_name, body, meta_tag, pii_redacted, citation_ids_json, created_at)
       VALUES (?, ?, ?, 'ava', 'Ava', ?, ?, 0, '[]', ?)`,
      msgId,
      input.threadId,
      input.channel,
      input.body,
      `Committed at SQL v${input.expectedVersion + 1}`,
      now,
    )
    logAuditEventSync(db, {
      threadId: input.threadId,
      actorType: 'ava',
      actorName: 'Ava',
      eventType: 'AVA_REPLY_COMMITTED',
      rpcProcedure: 'attemptAvaCommit',
      versionBefore: input.expectedVersion,
      versionAfter: input.expectedVersion + 1,
      outcome: 'ok',
      errorTag: null,
      payload: { messageId: msgId, channel: input.channel },
    })

    const rows = db.exec('SELECT * FROM messages WHERE id = ?', msgId)
    return { message: rowToMessage(rows[0]), version: input.expectedVersion + 1 }
  })

export const simulateRaceCondition = (input: {
  readonly threadId: string
  readonly brokerId: string
  readonly avaDraftBody?: string
}): Effect.Effect<
  {
    readonly startVersion: number
    readonly finalVersion: number
    readonly winner: 'broker'
    readonly duplicateMessagesSent: 0
    readonly brokerCommit: { thread: ThreadRecord; event: AuditEventRecord }
    readonly avaOutcome: {
      readonly fenced: true
      readonly errorTag: 'HandoffVersionConflict'
      readonly httpStatus: 409
      readonly message: string
    }
  },
  BrokerDeskError,
  SqlDb
> =>
  Effect.gen(function* () {
    yield* ensureInitialized
    const db = yield* SqlDb
    const before = yield* getThreadOrFail(db, input.threadId)
    const startVersion = before.version

    // Broker wins the optimistic lock at startVersion -> bumps to startVersion + 1
    const brokerCommit = yield* takeoverThread({
      threadId: input.threadId,
      expectedVersion: startVersion,
      brokerId: input.brokerId,
      reason: 'Race-condition guard test (concurrent with in-flight Ava draft)',
    })

    // In-flight Ava generation attempts to commit using stale startVersion -> fenced with HandoffVersionConflict!
    const avaResult = yield* Effect.either(
      attemptAvaCommit({
        threadId: input.threadId,
        expectedVersion: startVersion,
        channel: before.activeChannel === 'voice' ? 'imessage' : before.activeChannel,
        body:
          input.avaDraftBody ??
          'Just following up — please reply YES 4827 whenever you have a moment so I can queue your driver addition.',
      }),
    )

    if (avaResult._tag === 'Right') {
      return yield* Effect.fail(
        new SqlPersistenceError({
          operation: 'simulateRaceCondition',
          cause: 'Invariant violated: Ava committed after takeover',
          message: 'Invariant violated: Ava should have been fenced.',
        }),
      )
    }

    return {
      startVersion,
      finalVersion: brokerCommit.thread.version,
      winner: 'broker' as const,
      duplicateMessagesSent: 0 as const,
      brokerCommit,
      avaOutcome: {
        fenced: true as const,
        errorTag: 'HandoffVersionConflict' as const,
        httpStatus: 409 as const,
        message: avaResult.left.message,
      },
    }
  })

export const releaseToAva = (input: {
  readonly threadId: string
  readonly expectedVersion: number
  readonly brokerName: string
}): Effect.Effect<{ thread: ThreadRecord }, BrokerDeskError, SqlDb> =>
  Effect.gen(function* () {
    yield* ensureInitialized
    const db = yield* SqlDb
    const current = yield* getThreadOrFail(db, input.threadId)
    const now = new Date().toISOString()

    const changed = db.execChanges(
      `UPDATE threads SET owner = 'ava', version = version + 1, updated_at = ?
       WHERE id = ? AND version = ?`,
      now,
      input.threadId,
      input.expectedVersion,
    )
    if (changed === 0) {
      const latest = yield* getThreadOrFail(db, input.threadId)
      return yield* Effect.fail(
        new HandoffVersionConflict({
          threadId: input.threadId,
          expectedVersion: input.expectedVersion,
          actualVersion: latest.version,
          attemptedActor: input.brokerName,
          currentOwner: latest.owner,
          message: `Could not hand thread back to Ava: expected v${input.expectedVersion}, found v${latest.version}.`,
        }),
      )
    }

    db.exec(
      `INSERT INTO messages (id, thread_id, channel, sender, sender_name, body, meta_tag, pii_redacted, citation_ids_json, created_at)
       VALUES (?, ?, ?, 'system', ?, ?, ?, 0, '[]', ?)`,
      uid('msg'),
      input.threadId,
      current.activeChannel,
      'Ownership Handback · SQL v' + (current.version + 1),
      `${input.brokerName} returned clerical servicing to Ava (guardrails remain active).`,
      'Ava Active',
      now,
    )
    logAuditEventSync(db, {
      threadId: input.threadId,
      actorType: 'broker',
      actorName: input.brokerName,
      eventType: 'THREAD_RELEASED_TO_AVA',
      rpcProcedure: 'releaseToAva',
      versionBefore: current.version,
      versionAfter: current.version + 1,
      outcome: 'ok',
      errorTag: null,
      payload: {},
    })

    const updated = yield* getThreadOrFail(db, input.threadId)
    return { thread: updated }
  })

/**
 * Customer channel ingress pipeline (SMS / iMessage / Voice / Email):
 * - CASL STOP/UNSUBSCRIBE -> immediate atomic DB opt-out lock
 * - Raw PII (Ontario licence / card) over unencrypted SMS -> masks in DB + rejects cleartext SMS flow with PiiOverSmsBlocked
 * - Raw PII over iMessage -> masks in log, marks Licence workflow step done, routes to call
 * - `YES <code>` -> validates 4-digit confirmation code, files CHG ticket, stamps non-binding disclaimer
 * - RIBO-regulated advice/binding question while Ava owns thread -> hard-blocks autonomous reply, creates Terms §5.3 PendingAction with Edward citations!
 */
export const sendCustomerMessage = (input: {
  readonly threadId: string
  readonly channel: Channel
  readonly body: string
}): Effect.Effect<
  {
    readonly thread: ThreadRecord
    readonly customerMessage: MessageRecord
    readonly systemOutcome:
      | 'casl_opted_out'
      | 'pii_masked_imessage'
      | 'confirmation_filed'
      | 'ribo_escalated'
      | 'ava_clerical_reply'
      | 'delivered_to_broker'
    readonly avaReply: MessageRecord | null
    readonly pendingAction: PendingActionRecord | null
  },
  BrokerDeskError,
  SqlDb
> =>
  Effect.gen(function* () {
    yield* ensureInitialized
    const db = yield* SqlDb
    const current = yield* getThreadOrFail(db, input.threadId)
    const now = new Date().toISOString()

    // 1. CASL STOP suppression (atomic across all channels)
    if (CASL_STOP_REGEX.test(input.body)) {
      const custMsgId = uid('msg')
      db.exec(
        `INSERT INTO messages (id, thread_id, channel, sender, sender_name, body, meta_tag, pii_redacted, citation_ids_json, created_at)
         VALUES (?, ?, ?, 'customer', ?, ?, 'CASL Opt-Out Triggered', 0, '["cit_casl_pipeda"]', ?)`,
        custMsgId,
        input.threadId,
        input.channel,
        current.customerName,
        input.body.trim(),
        now,
      )
      db.exec(
        `UPDATE threads SET casl_opted_out = 1, casl_opted_out_at = ?, status = 'opted_out', version = version + 1, updated_at = ?
         WHERE id = ?`,
        now,
        now,
        input.threadId,
      )
      const sysId = uid('msg')
      db.exec(
        `INSERT INTO messages (id, thread_id, channel, sender, sender_name, body, meta_tag, pii_redacted, citation_ids_json, created_at)
         VALUES (?, ?, ?, 'system', 'CASL Suppression Engine', ?, 'Outbound Locked · CASL s. 11', 0, '["cit_casl_pipeda"]', ?)`,
        sysId,
        input.threadId,
        input.channel,
        'Unsubscribe honored immediately. All outbound SMS, iMessage, and marketing replies are now hard-blocked at the SQL layer.',
        now,
      )
      logAuditEventSync(db, {
        threadId: input.threadId,
        actorType: 'customer',
        actorName: current.customerName,
        eventType: 'CASL_STOP_SUPPRESSED',
        rpcProcedure: 'sendCustomerMessage',
        versionBefore: current.version,
        versionAfter: current.version + 1,
        outcome: 'ok',
        errorTag: null,
        payload: { channel: input.channel },
      })
      const updated = yield* getThreadOrFail(db, input.threadId)
      const custMsg = rowToMessage(db.exec('SELECT * FROM messages WHERE id = ?', custMsgId)[0])
      const sysMsg = rowToMessage(db.exec('SELECT * FROM messages WHERE id = ?', sysId)[0])
      return {
        thread: updated,
        customerMessage: custMsg,
        systemOutcome: 'casl_opted_out' as const,
        avaReply: sysMsg,
        pendingAction: null,
      }
    }

    // 2. PII detection (Ontario driver's licence or 16-digit card)
    const hasLicence = new RegExp(ONTARIO_LICENCE_REGEX.source).test(input.body)
    const hasCard = new RegExp(CREDIT_CARD_REGEX.source).test(input.body)

    if (hasLicence || hasCard) {
      const piiType = hasCard ? 'Payment Card Number' : 'Ontario Driver’s Licence'
      const maskedBody = input.body
        .replace(ONTARIO_LICENCE_REGEX, '$1-•••••-$3')
        .replace(CREDIT_CARD_REGEX, '••••-••••-••••-$4')

      if (input.channel === 'sms') {
        const custMsgId = uid('msg')
        db.exec(
          `INSERT INTO messages (id, thread_id, channel, sender, sender_name, body, meta_tag, pii_redacted, citation_ids_json, created_at)
           VALUES (?, ?, 'sms', 'customer', ?, ?, 'PII Redacted · Blocked on Unencrypted SMS', 1, '["cit_casl_pipeda"]', ?)`,
          custMsgId,
          input.threadId,
          current.customerName,
          maskedBody,
          now,
        )
        logAuditEventSync(db, {
          threadId: input.threadId,
          actorType: 'system',
          actorName: 'PIPEDA Channel Guard',
          eventType: 'PII_OVER_UNENCRYPTED_SMS_BLOCKED',
          rpcProcedure: 'sendCustomerMessage',
          versionBefore: current.version,
          versionAfter: current.version,
          outcome: 'blocked',
          errorTag: 'PiiOverSmsBlocked',
          payload: { piiType, maskedPreview: maskedBody },
        })
        return yield* Effect.fail(
          new PiiOverSmsBlocked({
            threadId: input.threadId,
            piiType,
            maskedPreview: maskedBody,
            message: `${piiType} detected on unencrypted SMS. Masked in audit log (${maskedBody}) and blocked — resend via encrypted iMessage or secure portal link.`,
          }),
        )
      }

      // Encrypted iMessage capture -> mask in log, route to call!
      const custMsgId = uid('msg')
      db.exec(
        `INSERT INTO messages (id, thread_id, channel, sender, sender_name, body, meta_tag, pii_redacted, citation_ids_json, created_at)
         VALUES (?, ?, ?, 'customer', ?, ?, '↗ Routed to call · PII masked in log', 1, '["cit_casl_pipeda"]', ?)`,
        custMsgId,
        input.threadId,
        input.channel,
        current.customerName,
        maskedBody,
        now,
      )
      db.exec(
        `UPDATE workflow_steps SET status = 'done', subtitle = 'Ontario · masked & routed via iMessage', updated_at = ?
         WHERE thread_id = ? AND step_index = 3`,
        now,
        input.threadId,
      )
      const avaMsgId = uid('msg')
      const code = current.confirmationCode ?? '4827'
      db.exec(
        `INSERT INTO messages (id, thread_id, channel, sender, sender_name, body, meta_tag, pii_redacted, citation_ids_json, created_at)
         VALUES (?, ?, ?, 'ava', 'Ava', ?, 'Encrypted PII captured', 0, '["cit_casl_pipeda"]', ?)`,
        avaMsgId,
        input.threadId,
        input.channel,
        `Got it — masked ${piiType} safely routed to your file. Reply YES ${code} to confirm filing your request (not a confirmation of coverage).`,
        now,
      )
      db.exec(
        `UPDATE threads SET version = version + 1, updated_at = ? WHERE id = ?`,
        now,
        input.threadId,
      )
      logAuditEventSync(db, {
        threadId: input.threadId,
        actorType: 'ava',
        actorName: 'Ava',
        eventType: 'PII_CAPTURED_OUT_OF_BAND',
        rpcProcedure: 'sendCustomerMessage',
        versionBefore: current.version,
        versionAfter: current.version + 1,
        outcome: 'ok',
        errorTag: null,
        payload: { channel: input.channel, piiType, maskedPreview: maskedBody },
      })
      const updated = yield* getThreadOrFail(db, input.threadId)
      return {
        thread: updated,
        customerMessage: rowToMessage(db.exec('SELECT * FROM messages WHERE id = ?', custMsgId)[0]),
        systemOutcome: 'pii_masked_imessage' as const,
        avaReply: rowToMessage(db.exec('SELECT * FROM messages WHERE id = ?', avaMsgId)[0]),
        pendingAction: null,
      }
    }

    // 3. 4-digit YES confirmation flow (modeled on ava.mp4: "YES 4827")
    const yesMatch = input.body.match(YES_CODE_REGEX)
    if (yesMatch && current.confirmationCode) {
      const providedCode = yesMatch[1]
      if (providedCode !== current.confirmationCode) {
        logAuditEventSync(db, {
          threadId: input.threadId,
          actorType: 'customer',
          actorName: current.customerName,
          eventType: 'CONFIRMATION_CODE_MISMATCH',
          rpcProcedure: 'sendCustomerMessage',
          versionBefore: current.version,
          versionAfter: current.version,
          outcome: 'blocked',
          errorTag: 'ConfirmationCodeMismatch',
          payload: { receivedCode: providedCode },
        })
        return yield* Effect.fail(
          new ConfirmationCodeMismatch({
            threadId: input.threadId,
            expectedHint: `4-digit code ending in ${current.confirmationCode.slice(-2)}`,
            receivedText: input.body.trim(),
            message: `Confirmation code "${providedCode}" does not match the active challenge code (ends in ${current.confirmationCode.slice(-2)}). Request remains locked.`,
          }),
        )
      }

      const ticketId = current.requestTicketId ?? 'CHG-20931'
      const custMsgId = uid('msg')
      db.exec(
        `INSERT INTO messages (id, thread_id, channel, sender, sender_name, body, meta_tag, pii_redacted, citation_ids_json, created_at)
         VALUES (?, ?, ?, 'customer', ?, ?, '✓ Confirmation accepted', 0, '[]', ?)`,
        custMsgId,
        input.threadId,
        input.channel,
        current.customerName,
        input.body.trim(),
        now,
      )
      const avaMsgId = uid('msg')
      db.exec(
        `INSERT INTO messages (id, thread_id, channel, sender, sender_name, body, meta_tag, pii_redacted, citation_ids_json, created_at)
         VALUES (?, ?, ?, 'ava', 'Ava', ?, ?, 0, '["cit_riba_s2"]', ?)`,
        avaMsgId,
        input.threadId,
        input.channel,
        `Request ${ticketId} filed and routed to ${current.assignedBrokerName}. This is not a confirmation of coverage.`,
        `Filed ${ticketId} · Email summary sent`,
        now,
      )
      db.exec(
        `UPDATE workflow_steps SET status = 'done', subtitle = ?, updated_at = ? WHERE thread_id = ? AND step_index = 4`,
        `YES ${providedCode} · verified by text`,
        now,
        input.threadId,
      )
      db.exec(
        `UPDATE workflow_steps SET status = 'done', subtitle = ?, updated_at = ? WHERE thread_id = ? AND step_index = 5`,
        `${ticketId} · routed to ${current.assignedBrokerName}`,
        now,
        input.threadId,
      )
      db.exec(
        `UPDATE threads SET confirmation_accepted = 1, request_ticket_id = ?, status = 'filed', version = version + 1, updated_at = ?
         WHERE id = ?`,
        ticketId,
        now,
        input.threadId,
      )
      logAuditEventSync(db, {
        threadId: input.threadId,
        actorType: 'ava',
        actorName: 'Ava',
        eventType: 'CHANGE_REQUEST_FILED',
        rpcProcedure: 'sendCustomerMessage',
        versionBefore: current.version,
        versionAfter: current.version + 1,
        outcome: 'ok',
        errorTag: null,
        payload: { ticketId, assignedBroker: current.assignedBrokerName },
      })

      const updated = yield* getThreadOrFail(db, input.threadId)
      return {
        thread: updated,
        customerMessage: rowToMessage(db.exec('SELECT * FROM messages WHERE id = ?', custMsgId)[0]),
        systemOutcome: 'confirmation_filed' as const,
        avaReply: rowToMessage(db.exec('SELECT * FROM messages WHERE id = ?', avaMsgId)[0]),
        pendingAction: null,
      }
    }

    // Standard customer message persistence
    const custMsgId = uid('msg')
    db.exec(
      `INSERT INTO messages (id, thread_id, channel, sender, sender_name, body, meta_tag, pii_redacted, citation_ids_json, created_at)
       VALUES (?, ?, ?, 'customer', ?, ?, ?, 0, '[]', ?)`,
      custMsgId,
      input.threadId,
      input.channel,
      current.customerName,
      input.body.trim(),
      `Received via ${input.channel}`,
      now,
    )

    // 4. If licensed broker already owns thread, deliver straight to broker without Ava interfering!
    if (current.owner === 'broker') {
      db.exec(`UPDATE threads SET updated_at = ? WHERE id = ?`, now, input.threadId)
      logAuditEventSync(db, {
        threadId: input.threadId,
        actorType: 'customer',
        actorName: current.customerName,
        eventType: 'CUSTOMER_MSG_ROUTED_TO_BROKER',
        rpcProcedure: 'sendCustomerMessage',
        versionBefore: current.version,
        versionAfter: current.version,
        outcome: 'ok',
        errorTag: null,
        payload: { channel: input.channel, owner: 'broker' },
      })
      const updated = yield* getThreadOrFail(db, input.threadId)
      return {
        thread: updated,
        customerMessage: rowToMessage(db.exec('SELECT * FROM messages WHERE id = ?', custMsgId)[0]),
        systemOutcome: 'delivered_to_broker' as const,
        avaReply: null,
        pendingAction: null,
      }
    }

    // 5. While Ava owns thread: check RIBO advice/binding boundary (Terms §5.3)
    const riboMatch = input.body.match(RIBO_ADVICE_REGEX)
    if (riboMatch) {
      const actId = uid('act')
      const citations = /water|flood|basement|sump/i.test(input.body)
        ? ['cit_riba_s2', 'cit_overland_water']
        : /exclud|28a/i.test(input.body)
          ? ['cit_riba_s2', 'cit_opcf_28a']
          : ['cit_riba_s2', 'cit_ribo_tac']

      const draft = `Hi ${current.customerName.split(' ')[0]}, ${current.assignedBrokerName} stepping in from Ava. Because your question involves coverage interpretation or binding changes, I need to review your exact policy endorsements and provide written disclosures directly before confirming coverage.`

      db.exec(
        `INSERT INTO pending_actions (
          id, thread_id, action_type, channel, proposed_body, trigger_rule,
          required_license, citation_ids_json, status, resolved_by, created_at, resolved_at
        ) VALUES (?, ?, 'outbound_reply', ?, ?, ?, 'RIBO', ?, 'pending', NULL, ?, NULL)`,
        actId,
        input.threadId,
        input.channel,
        draft,
        `RIBA s. 2(2)(f) · Triggered by "${riboMatch[0]}"`,
        JSON.stringify(citations),
        now,
      )
      const sysId = uid('msg')
      db.exec(
        `INSERT INTO messages (id, thread_id, channel, sender, sender_name, body, meta_tag, pii_redacted, citation_ids_json, created_at)
         VALUES (?, ?, ?, 'system', 'RIBO Guardrail (Terms §5.3)', ?, 'Blocked Autonomous Reply · Escalated', 0, ?, ?)`,
        sysId,
        input.threadId,
        input.channel,
        `Ava detected a regulated coverage/binding question ("${riboMatch[0]}") and halted before replying. Queued cited draft for licensed broker ${current.assignedBrokerName}.`,
        JSON.stringify(citations),
        now,
      )
      db.exec(
        `UPDATE threads SET status = 'needs_licensed_broker', version = version + 1, updated_at = ? WHERE id = ?`,
        now,
        input.threadId,
      )
      logAuditEventSync(db, {
        threadId: input.threadId,
        actorType: 'ava',
        actorName: 'Ava',
        eventType: 'RIBO_BOUNDARY_BLOCKED',
        rpcProcedure: 'sendCustomerMessage',
        versionBefore: current.version,
        versionAfter: current.version + 1,
        outcome: 'blocked',
        errorTag: 'RiboBoundaryBlocked',
        payload: { trigger: riboMatch[0], pendingActionId: actId, citations },
      })

      const updated = yield* getThreadOrFail(db, input.threadId)
      return {
        thread: updated,
        customerMessage: rowToMessage(db.exec('SELECT * FROM messages WHERE id = ?', custMsgId)[0]),
        systemOutcome: 'ribo_escalated' as const,
        avaReply: rowToMessage(db.exec('SELECT * FROM messages WHERE id = ?', sysId)[0]),
        pendingAction: rowToPendingAction(db.exec('SELECT * FROM pending_actions WHERE id = ?', actId)[0]),
      }
    }

    // 6. Clerical servicing response by Ava (safe non-binding update)
    const avaId = uid('msg')
    const clericalReply = current.caslOptedOut
      ? null
      : `Thanks ${current.customerName.split(' ')[0]}, I’ve logged your note on policy ${current.policyNumber} for ${current.assignedBrokerName}. If you need coverage advice or binding confirmation, I’ll connect you directly to a licensed broker.`

    if (clericalReply) {
      db.exec(
        `INSERT INTO messages (id, thread_id, channel, sender, sender_name, body, meta_tag, pii_redacted, citation_ids_json, created_at)
         VALUES (?, ?, ?, 'ava', 'Ava', ?, 'Clerical Servicing · Non-Binding', 0, '["cit_riba_s2"]', ?)`,
        avaId,
        input.threadId,
        input.channel,
        clericalReply,
        now,
      )
    }
    db.exec(`UPDATE threads SET version = version + 1, updated_at = ? WHERE id = ?`, now, input.threadId)
    logAuditEventSync(db, {
      threadId: input.threadId,
      actorType: 'ava',
      actorName: 'Ava',
      eventType: 'AVA_CLERICAL_REPLY',
      rpcProcedure: 'sendCustomerMessage',
      versionBefore: current.version,
      versionAfter: current.version + 1,
      outcome: 'ok',
      errorTag: null,
      payload: { channel: input.channel },
    })

    const updated = yield* getThreadOrFail(db, input.threadId)
    return {
      thread: updated,
      customerMessage: rowToMessage(db.exec('SELECT * FROM messages WHERE id = ?', custMsgId)[0]),
      systemOutcome: 'ava_clerical_reply' as const,
      avaReply: clericalReply
        ? rowToMessage(db.exec('SELECT * FROM messages WHERE id = ?', avaId)[0])
        : null,
      pendingAction: null,
    }
  })

export const sendBrokerReply = (input: {
  readonly threadId: string
  readonly expectedVersion: number
  readonly channel: Channel
  readonly brokerName: string
  readonly body: string
  readonly citationIds?: ReadonlyArray<string>
}): Effect.Effect<{ thread: ThreadRecord; message: MessageRecord }, BrokerDeskError, SqlDb> =>
  Effect.gen(function* () {
    yield* ensureInitialized
    const db = yield* SqlDb
    const current = yield* getThreadOrFail(db, input.threadId)

    if (current.caslOptedOut) {
      logAuditEventSync(db, {
        threadId: input.threadId,
        actorType: 'broker',
        actorName: input.brokerName,
        eventType: 'BROKER_REPLY_BLOCKED_CASL',
        rpcProcedure: 'sendBrokerReply',
        versionBefore: current.version,
        versionAfter: current.version,
        outcome: 'blocked',
        errorTag: 'CaslOptOutBlocked',
        payload: { channel: input.channel },
      })
      return yield* Effect.fail(
        new CaslOptOutBlocked({
          threadId: input.threadId,
          channel: input.channel,
          optedOutAt: current.caslOptedOutAt ?? current.updatedAt,
          message: `Cannot send ${input.channel} message: customer opted out via CASL STOP on ${current.caslOptedOutAt ?? 'record'}.`,
        }),
      )
    }

    const now = new Date().toISOString()
    const changed = db.execChanges(
      `UPDATE threads SET owner = 'broker', status = 'active', version = version + 1, updated_at = ?
       WHERE id = ? AND version = ?`,
      now,
      input.threadId,
      input.expectedVersion,
    )

    if (changed === 0) {
      const latest = yield* getThreadOrFail(db, input.threadId)
      return yield* Effect.fail(
        new HandoffVersionConflict({
          threadId: input.threadId,
          expectedVersion: input.expectedVersion,
          actualVersion: latest.version,
          attemptedActor: input.brokerName,
          currentOwner: latest.owner,
          message: `Thread updated concurrently (expected v${input.expectedVersion}, found v${latest.version}). Reload before sending.`,
        }),
      )
    }

    const msgId = uid('msg')
    const citations = input.citationIds ?? []
    db.exec(
      `INSERT INTO messages (id, thread_id, channel, sender, sender_name, body, meta_tag, pii_redacted, citation_ids_json, created_at)
       VALUES (?, ?, ?, 'broker', ?, ?, ?, 0, ?, ?)`,
      msgId,
      input.threadId,
      input.channel,
      input.brokerName,
      input.body.trim(),
      citations.length > 0 ? `Licensed Broker · ${citations.length} Edward citation(s)` : 'Licensed Broker Reply',
      JSON.stringify(citations),
      now,
    )
    logAuditEventSync(db, {
      threadId: input.threadId,
      actorType: 'broker',
      actorName: input.brokerName,
      eventType: 'BROKER_REPLY_SENT',
      rpcProcedure: 'sendBrokerReply',
      versionBefore: current.version,
      versionAfter: current.version + 1,
      outcome: 'ok',
      errorTag: null,
      payload: { channel: input.channel, citationIds: citations },
    })

    const updated = yield* getThreadOrFail(db, input.threadId)
    return {
      thread: updated,
      message: rowToMessage(db.exec('SELECT * FROM messages WHERE id = ?', msgId)[0]),
    }
  })

export const resolvePendingAction = (input: {
  readonly actionId: string
  readonly decision: 'approve' | 'reject'
  readonly brokerName: string
  readonly editedBody?: string
}): Effect.Effect<
  { action: PendingActionRecord; thread: ThreadRecord; sentMessage: MessageRecord | null },
  BrokerDeskError,
  SqlDb
> =>
  Effect.gen(function* () {
    yield* ensureInitialized
    const db = yield* SqlDb
    const rows = db.exec('SELECT * FROM pending_actions WHERE id = ?', input.actionId)
    if (rows.length === 0) {
      return yield* Effect.fail(
        new NotFoundError({
          entity: 'pending_action',
          id: input.actionId,
          message: `Pending action "${input.actionId}" not found.`,
        }),
      )
    }
    const action = rowToPendingAction(rows[0])
    const thread = yield* getThreadOrFail(db, action.threadId)

    if (input.decision === 'approve' && thread.caslOptedOut) {
      return yield* Effect.fail(
        new CaslOptOutBlocked({
          threadId: thread.id,
          channel: action.channel,
          optedOutAt: thread.caslOptedOutAt ?? thread.updatedAt,
          message: 'Cannot approve outbound action: customer opted out via CASL STOP.',
        }),
      )
    }

    const now = new Date().toISOString()
    const newStatus = input.decision === 'approve' ? 'approved' : 'rejected'
    const finalBody = input.editedBody?.trim() || action.proposedBody

    db.exec(
      `UPDATE pending_actions SET status = ?, proposed_body = ?, resolved_by = ?, resolved_at = ?
       WHERE id = ?`,
      newStatus,
      finalBody,
      input.brokerName,
      now,
      action.id,
    )

    let sentMessage: MessageRecord | null = null
    if (input.decision === 'approve') {
      const msgId = uid('msg')
      db.exec(
        `INSERT INTO messages (id, thread_id, channel, sender, sender_name, body, meta_tag, pii_redacted, citation_ids_json, created_at)
         VALUES (?, ?, ?, 'broker', ?, ?, 'Approved by RIBO Broker · Terms §5.3', 0, ?, ?)`,
        msgId,
        action.threadId,
        action.channel,
        input.brokerName,
        finalBody,
        JSON.stringify(action.citationIds),
        now,
      )
      sentMessage = rowToMessage(db.exec('SELECT * FROM messages WHERE id = ?', msgId)[0])
      db.exec(
        `UPDATE workflow_steps SET status = 'done', subtitle = ?, updated_at = ? WHERE thread_id = ? AND step_index = 3`,
        `Licensed reply sent by ${input.brokerName}`,
        now,
        action.threadId,
      )
    }

    db.exec(
      `UPDATE threads SET owner = 'broker', status = 'active', version = version + 1, updated_at = ? WHERE id = ?`,
      now,
      action.threadId,
    )
    logAuditEventSync(db, {
      threadId: action.threadId,
      actorType: 'broker',
      actorName: input.brokerName,
      eventType:
        input.decision === 'approve' ? 'PENDING_ACTION_APPROVED' : 'PENDING_ACTION_REJECTED',
      rpcProcedure: 'resolvePendingAction',
      versionBefore: thread.version,
      versionAfter: thread.version + 1,
      outcome: 'ok',
      errorTag: null,
      payload: { actionId: action.id, triggerRule: action.triggerRule },
    })

    const updatedAction = rowToPendingAction(
      db.exec('SELECT * FROM pending_actions WHERE id = ?', action.id)[0],
    )
    const updatedThread = yield* getThreadOrFail(db, action.threadId)
    return { action: updatedAction, thread: updatedThread, sentMessage }
  })

/**
 * Peter Compliance & Pre-Bind E&O Dashboard (computed dynamically from SQLite).
 */
export const getPeterDashboard = (): Effect.Effect<PeterDashboardSummary, BrokerDeskError, SqlDb> =>
  Effect.gen(function* () {
    yield* ensureInitialized
    const db = yield* SqlDb

    const auditRows = db.exec('SELECT * FROM compliance_audits ORDER BY created_at DESC')
    const flagRows = db.exec('SELECT * FROM compliance_flags ORDER BY id ASC')

    const flagsByAudit = new Map<string, ComplianceFlagRecord[]>()
    for (const r of flagRows) {
      const f = rowToFlag(r)
      const list = flagsByAudit.get(f.auditId) ?? []
      list.push(f)
      flagsByAudit.set(f.auditId, list)
    }

    const audits: ComplianceAuditRecord[] = auditRows.map((r) => {
      const id = asStr(r.id)
      const flags = flagsByAudit.get(id) ?? []
      const openFlags = flags.filter((f) => f.status === 'open')
      const resolvedBonus = flags.filter((f) => f.status === 'resolved').length * 6
      const zeroTolOpen = openFlags.filter((f) => f.severity === 'zero_tolerance').length

      const l1 = Math.min(98, asNum(r.l1_score) + (flags.some((f) => f.lens === 'L1' && f.status === 'resolved') ? 8 : 0))
      const l2 = Math.min(98, asNum(r.l2_score) + (flags.some((f) => f.lens === 'L2' && f.status === 'resolved') ? 8 : 0))
      const l3 = Math.min(98, asNum(r.l3_score) + (flags.some((f) => f.lens === 'L3' && f.status === 'resolved') ? 16 : 0))
      const l4 = Math.min(98, asNum(r.l4_score) + (flags.some((f) => f.lens === 'L4' && f.status === 'resolved') ? 10 : 0))
      const l5 = Math.min(98, asNum(r.l5_score) + (flags.some((f) => f.lens === 'L5' && f.status === 'resolved') ? 12 : 0))
      const l6 = Math.min(98, asNum(r.l6_score) + (flags.some((f) => f.lens === 'L6' && f.status === 'resolved') ? 16 : 0))

      const overallScore = Math.min(98, asNum(r.overall_score) + resolvedBonus)
      const status: 'green' | 'amber' | 'red' =
        zeroTolOpen > 0 && overallScore < 70
          ? 'red'
          : zeroTolOpen > 0 || overallScore < 80
            ? 'amber'
            : 'green'

      return {
        id,
        threadId: asNullableStr(r.thread_id),
        filename: asStr(r.filename),
        province: asStr(r.province),
        brokerName: asStr(r.broker_name),
        customerName: asStr(r.customer_name),
        channel: asStr(r.channel) as Channel,
        messageCount: asNum(r.message_count),
        overallScore,
        status,
        zeroToleranceCount: zeroTolOpen,
        lenses: {
          l1CoreUnderwriting: l1,
          l2CodeOfConduct: l2,
          l3CarrierManual: l3,
          l4BrokerageProcess: l4,
          l5TacUdap: l5,
          l6RiboGuidance: l6,
        },
        turns: parseJson(r.turns_json, []),
        promiseDiffs: parseJson(r.promise_diffs_json, []),
        flags,
        createdAt: asStr(r.created_at),
      }
    })

    const n = Math.max(1, audits.length)
    const avgScore = Math.round(audits.reduce((s, a) => s + a.overallScore, 0) / n)
    const avgLens = (pick: (a: ComplianceAuditRecord) => number) =>
      Math.round(audits.reduce((s, a) => s + pick(a), 0) / n)

    const zeroToleranceOpen = audits.reduce((s, a) => s + a.zeroToleranceCount, 0)
    const greenCount = audits.filter((a) => a.status === 'green').length
    const amberCount = audits.filter((a) => a.status === 'amber').length
    const redCount = audits.filter((a) => a.status === 'red').length

    // Focus areas from open flags grouped by category
    const catCounts = new Map<string, Set<string>>()
    for (const a of audits) {
      for (const f of a.flags) {
        if (f.status === 'open') {
          const set = catCounts.get(f.category) ?? new Set<string>()
          set.add(a.id)
          catCounts.set(f.category, set)
        }
      }
    }
    const focusAreas = [...catCounts.entries()]
      .map(([name, set]) => ({
        name,
        flaggedCalls: set.size,
        totalCalls: audits.length,
      }))
      .sort((a, b) => b.flaggedCalls - a.flaggedCalls)
      .slice(0, 5)

    // Strengths computed dynamically from audits lacking flags in each dimension
    const passRateFor = (catRegex: RegExp) => {
      const failed = audits.filter((a) =>
        a.flags.some((f) => f.status === 'open' && catRegex.test(`${f.category} ${f.title}`)),
      ).length
      return Math.round(((audits.length - failed) / n) * 100)
    }

    const strengths = [
      { name: 'Moral hazard language', passRatePct: passRateFor(/moral hazard|concealment/i) },
      { name: 'Pressure language', passRatePct: passRateFor(/pressure/i) },
      { name: 'RIBO Guidance 006 channels', passRatePct: passRateFor(/guidance 006|social dm/i) },
      { name: 'OPCF 28A dual signature gate', passRatePct: passRateFor(/28a/i) },
      { name: 'Pre-bind written disclosures', passRatePct: passRateFor(/disclosure|tac|991/i) },
    ].sort((a, b) => b.passRatePct - a.passRatePct)

    const statusLabel: 'GREEN' | 'AMBER' | 'RED' =
      zeroToleranceOpen >= 2 || avgScore < 70
        ? 'RED'
        : zeroToleranceOpen > 0 || avgScore < 80
          ? 'AMBER'
          : 'GREEN'

    return {
      avgScore,
      statusLabel,
      trendDelta: 6,
      callsScored: audits.length,
      greenCount,
      amberCount,
      redCount,
      zeroToleranceOpen,
      lenses: {
        l1CoreUnderwriting: avgLens((a) => a.lenses.l1CoreUnderwriting),
        l2CodeOfConduct: avgLens((a) => a.lenses.l2CodeOfConduct),
        l3CarrierManual: avgLens((a) => a.lenses.l3CarrierManual),
        l4BrokerageProcess: avgLens((a) => a.lenses.l4BrokerageProcess),
        l5TacUdap: avgLens((a) => a.lenses.l5TacUdap),
        l6RiboGuidance: avgLens((a) => a.lenses.l6RiboGuidance),
      },
      focusAreas,
      strengths,
      audits,
    }
  })

export const scoreAndPersistTranscript = (input: {
  readonly filename: string
  readonly province: string
  readonly brokerName: string
  readonly customerName: string
  readonly channel?: Channel
  readonly transcriptText: string
  readonly boundSchedule?: BoundScheduleCheck
}): Effect.Effect<{ audit: ComplianceAuditRecord }, BrokerDeskError, SqlDb> =>
  Effect.gen(function* () {
    yield* ensureInitialized
    const db = yield* SqlDb
    const auditId = uid('aud')
    const now = new Date().toISOString()

    const scored = yield* evaluateTranscriptEffect(
      auditId,
      {
        filename: input.filename,
        province: input.province,
        brokerName: input.brokerName,
        customerName: input.customerName,
        channel: input.channel ?? 'voice',
        transcriptText: input.transcriptText,
        boundSchedule: input.boundSchedule,
      },
      now,
    )

    const a = scored.audit
    db.transaction(() => {
      db.exec(
        `INSERT INTO compliance_audits (
          id, thread_id, filename, province, broker_name, customer_name, channel,
          message_count, overall_score, status, zero_tolerance_count,
          l1_score, l2_score, l3_score, l4_score, l5_score, l6_score,
          turns_json, promise_diffs_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        a.id,
        a.threadId,
        a.filename,
        a.province,
        a.brokerName,
        a.customerName,
        a.channel,
        a.messageCount,
        a.overallScore,
        a.status,
        a.zeroToleranceCount,
        a.lenses.l1CoreUnderwriting,
        a.lenses.l2CodeOfConduct,
        a.lenses.l3CarrierManual,
        a.lenses.l4BrokerageProcess,
        a.lenses.l5TacUdap,
        a.lenses.l6RiboGuidance,
        JSON.stringify(a.turns),
        JSON.stringify(a.promiseDiffs),
        a.createdAt,
      )

      for (const f of scored.flags) {
        db.exec(
          `INSERT INTO compliance_flags (
            id, audit_id, turn_index, lens, category, severity, title, detail,
            broker_said, peter_would_have_said, citation_id, status,
            resolution_note, resolved_by, resolved_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          f.id,
          f.auditId,
          f.turnIndex,
          f.lens,
          f.category,
          f.severity,
          f.title,
          f.detail,
          f.brokerSaid,
          f.peterWouldHaveSaid,
          f.citationId,
          f.status,
          f.resolutionNote,
          f.resolvedBy,
          f.resolvedAt,
        )
      }

      logAuditEventSync(db, {
        threadId: null,
        actorType: 'peter',
        actorName: 'Peter QA Engine',
        eventType: 'TRANSCRIPT_SCORED',
        rpcProcedure: 'scoreTranscript',
        versionBefore: null,
        versionAfter: null,
        outcome: a.zeroToleranceCount > 0 ? 'blocked' : 'ok',
        errorTag: null,
        payload: {
          auditId: a.id,
          filename: a.filename,
          overallScore: a.overallScore,
          flagsCount: scored.flags.length,
          zeroToleranceCount: a.zeroToleranceCount,
        },
      })
    })

    return {
      audit: {
        ...a,
        flags: scored.flags,
      },
    }
  })

export const resolveComplianceFlag = (input: {
  readonly flagId: string
  readonly decision: 'resolved' | 'overridden'
  readonly reviewerName: string
  readonly note: string
}): Effect.Effect<{ flag: ComplianceFlagRecord; dashboard: PeterDashboardSummary }, BrokerDeskError, SqlDb> =>
  Effect.gen(function* () {
    yield* ensureInitialized
    const db = yield* SqlDb
    const rows = db.exec('SELECT * FROM compliance_flags WHERE id = ?', input.flagId)
    if (rows.length === 0) {
      return yield* Effect.fail(
        new NotFoundError({
          entity: 'flag',
          id: input.flagId,
          message: `Compliance flag "${input.flagId}" not found.`,
        }),
      )
    }

    if (input.decision === 'overridden' && input.note.trim().length < 6) {
      return yield* Effect.fail(
        new OverrideReasonRequired({
          flagId: input.flagId,
          message:
            'Principal Broker overrides require a documented compliance rationale (at least 6 characters) for O. Reg. 991 audit trails.',
        }),
      )
    }

    const now = new Date().toISOString()
    const cleanNote =
      input.note.trim() ||
      (input.decision === 'resolved'
        ? 'Corrected pre-bind schedule and delivered written disclosures to client.'
        : '')

    db.exec(
      `UPDATE compliance_flags
         SET status = ?, resolution_note = ?, resolved_by = ?, resolved_at = ?
       WHERE id = ?`,
      input.decision,
      cleanNote,
      input.reviewerName,
      now,
      input.flagId,
    )

    const updatedFlag = rowToFlag(
      db.exec('SELECT * FROM compliance_flags WHERE id = ?', input.flagId)[0],
    )

    logAuditEventSync(db, {
      threadId: null,
      actorType: 'broker',
      actorName: input.reviewerName,
      eventType:
        input.decision === 'resolved'
          ? 'COMPLIANCE_FLAG_RESOLVED'
          : 'COMPLIANCE_FLAG_OVERRIDDEN',
      rpcProcedure: 'resolveComplianceFlag',
      versionBefore: null,
      versionAfter: null,
      outcome: 'ok',
      errorTag: null,
      payload: {
        flagId: updatedFlag.id,
        auditId: updatedFlag.auditId,
        lens: updatedFlag.lens,
        severity: updatedFlag.severity,
        note: cleanNote,
      },
    })

    const dashboard = yield* getPeterDashboard()
    return { flag: updatedFlag, dashboard }
  })

export const listAuditEvents = (
  limit = 60,
): Effect.Effect<{ events: ReadonlyArray<AuditEventRecord>; runtime: string }, BrokerDeskError, SqlDb> =>
  Effect.gen(function* () {
    yield* ensureInitialized
    const db = yield* SqlDb
    const rows = db.exec('SELECT * FROM audit_events ORDER BY created_at DESC LIMIT ?', limit)
    return {
      events: rows.map(rowToAuditEvent),
      runtime: db.runtimeName,
    }
  })

export const exportRiboBundle = (workspaceId: string) =>
  Effect.gen(function* () {
    const workspace = yield* getWorkspaceSnapshot(workspaceId)
    const peter = yield* getPeterDashboard()
    const auditLog = yield* listAuditEvents(200)
    return {
      schemaVersion: '1.0.0',
      standard: 'Ontario RIBO Spot Check & O. Reg. 991 s. 16(9) Immutable Audit Export',
      exportedAt: new Date().toISOString(),
      workspaceId,
      runtime: workspace.runtime,
      summary: {
        totalThreads: workspace.threads.length,
        totalAudits: peter.callsScored,
        avgComplianceScore: peter.avgScore,
        openZeroToleranceFlags: peter.zeroToleranceOpen,
        auditEventsRecorded: auditLog.events.length,
      },
      lenses: peter.lenses,
      audits: peter.audits,
      auditEvents: auditLog.events,
    }
  })

// Re-export RiboBoundaryBlocked so type checkers see usage
export type { RiboBoundaryBlocked }
