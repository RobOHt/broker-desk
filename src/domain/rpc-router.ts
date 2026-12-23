import { Effect, Schema } from 'effect'
import {
  ValidationError,
  serializeDomainError,
  type BrokerDeskError,
} from './errors'
import {
  ReleaseToAvaInput,
  ResolveComplianceFlagInput,
  ResolvePendingActionInput,
  ScoreTranscriptInput,
  SendBrokerReplyInput,
  SendCustomerMessageInput,
  SimulateRaceInput,
  TakeoverThreadInput,
} from './schemas'
import type { SqlExecutor } from './sql-adapter'
import {
  exportRiboBundle,
  getPeterDashboard,
  getWorkspaceSnapshot,
  listAuditEvents,
  makeSqlDbLayer,
  releaseToAva,
  resetWorkspace,
  resolveComplianceFlag,
  resolvePendingAction,
  scoreAndPersistTranscript,
  sendBrokerReply,
  sendCustomerMessage,
  simulateRaceCondition,
  takeoverThread,
  type SqlDb,
} from './workspace-service'

function decodeInput<A, I>(
  procedure: string,
  schema: Schema.Schema<A, I>,
  raw: unknown,
): Effect.Effect<A, ValidationError> {
  return Schema.decodeUnknown(schema)(raw).pipe(
    Effect.mapError(
      (err) =>
        new ValidationError({
          procedure,
          message: `Invalid RPC input for "${procedure}": ${String(err)}`,
        }),
    ),
  )
}

export function dispatchRpcProcedure(
  procedure: string,
  rawBody: unknown,
  workspaceId: string,
): Effect.Effect<unknown, BrokerDeskError, SqlDb> {
  switch (procedure) {
    case 'getWorkspace':
      return getWorkspaceSnapshot(workspaceId)

    case 'takeoverThread':
      return decodeInput(procedure, TakeoverThreadInput, rawBody).pipe(
        Effect.flatMap(takeoverThread),
      )

    case 'releaseToAva':
      return decodeInput(procedure, ReleaseToAvaInput, rawBody).pipe(
        Effect.flatMap(releaseToAva),
      )

    case 'simulateRace':
      return decodeInput(procedure, SimulateRaceInput, rawBody).pipe(
        Effect.flatMap(simulateRaceCondition),
      )

    case 'sendCustomerMessage':
      return decodeInput(procedure, SendCustomerMessageInput, rawBody).pipe(
        Effect.flatMap(sendCustomerMessage),
      )

    case 'sendBrokerReply':
      return decodeInput(procedure, SendBrokerReplyInput, rawBody).pipe(
        Effect.flatMap(sendBrokerReply),
      )

    case 'resolvePendingAction':
      return decodeInput(procedure, ResolvePendingActionInput, rawBody).pipe(
        Effect.flatMap(resolvePendingAction),
      )

    case 'getPeterDashboard':
      return getPeterDashboard()

    case 'scoreTranscript':
      return decodeInput(procedure, ScoreTranscriptInput, rawBody).pipe(
        Effect.flatMap(scoreAndPersistTranscript),
      )

    case 'resolveComplianceFlag':
      return decodeInput(procedure, ResolveComplianceFlagInput, rawBody).pipe(
        Effect.flatMap(resolveComplianceFlag),
      )

    case 'listAuditEvents':
      return listAuditEvents(80)

    case 'exportRiboBundle':
      return exportRiboBundle(workspaceId)

    case 'resetWorkspace':
      return resetWorkspace(workspaceId)

    default:
      return Effect.fail(
        new ValidationError({
          procedure,
          message: `Unknown RPC procedure "${procedure}".`,
        }),
      )
  }
}

export interface RpcHttpResult {
  readonly status: number
  readonly body: unknown
  readonly mutated: boolean
}

const MUTATING_PROCEDURES = new Set([
  'takeoverThread',
  'releaseToAva',
  'simulateRace',
  'sendCustomerMessage',
  'sendBrokerReply',
  'resolvePendingAction',
  'scoreTranscript',
  'resolveComplianceFlag',
  'resetWorkspace',
])

export async function handleRpcHttpRequest(
  executor: SqlExecutor,
  procedure: string,
  rawBody: unknown,
  workspaceId: string,
): Promise<RpcHttpResult> {
  const startedAt = Date.now()
  const program = dispatchRpcProcedure(procedure, rawBody, workspaceId).pipe(
    Effect.provide(makeSqlDbLayer(executor)),
    Effect.either,
  )

  const outcome = await Effect.runPromise(program)
  const durationMs = Date.now() - startedAt

  if (outcome._tag === 'Left') {
    const serialized = serializeDomainError(outcome.left)
    return {
      status: serialized.status,
      body: {
        ...serialized.body,
        meta: { procedure, durationMs, runtime: executor.runtimeName },
      },
      mutated: MUTATING_PROCEDURES.has(procedure),
    }
  }

  return {
    status: 200,
    body: {
      ok: true,
      data: outcome.right,
      meta: { procedure, durationMs, runtime: executor.runtimeName },
    },
    mutated: MUTATING_PROCEDURES.has(procedure),
  }
}
