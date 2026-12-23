import { Data } from 'effect'

export class HandoffVersionConflict extends Data.TaggedError('HandoffVersionConflict')<{
  readonly threadId: string
  readonly expectedVersion: number
  readonly actualVersion: number
  readonly attemptedActor: string
  readonly currentOwner: string
  readonly message: string
}> {
  readonly httpStatus = 409 as const
}

export class RiboBoundaryBlocked extends Data.TaggedError('RiboBoundaryBlocked')<{
  readonly threadId: string
  readonly ruleCode: string
  readonly matchedTriggers: ReadonlyArray<string>
  readonly message: string
}> {
  readonly httpStatus = 403 as const
}

export class CaslOptOutBlocked extends Data.TaggedError('CaslOptOutBlocked')<{
  readonly threadId: string
  readonly channel: string
  readonly optedOutAt: string
  readonly message: string
}> {
  readonly httpStatus = 403 as const
}

export class PiiOverSmsBlocked extends Data.TaggedError('PiiOverSmsBlocked')<{
  readonly threadId: string
  readonly piiType: string
  readonly maskedPreview: string
  readonly message: string
}> {
  readonly httpStatus = 422 as const
}

export class ConfirmationCodeMismatch extends Data.TaggedError('ConfirmationCodeMismatch')<{
  readonly threadId: string
  readonly expectedHint: string
  readonly receivedText: string
  readonly message: string
}> {
  readonly httpStatus = 422 as const
}

export class OverrideReasonRequired extends Data.TaggedError('OverrideReasonRequired')<{
  readonly flagId: string
  readonly message: string
}> {
  readonly httpStatus = 400 as const
}

export class NotFoundError extends Data.TaggedError('NotFoundError')<{
  readonly entity: 'thread' | 'flag' | 'audit' | 'pending_action'
  readonly id: string
  readonly message: string
}> {
  readonly httpStatus = 404 as const
}

export class ValidationError extends Data.TaggedError('ValidationError')<{
  readonly procedure: string
  readonly message: string
}> {
  readonly httpStatus = 400 as const
}

export class SqlPersistenceError extends Data.TaggedError('SqlPersistenceError')<{
  readonly operation: string
  readonly cause: unknown
  readonly message: string
}> {
  readonly httpStatus = 500 as const
}

export type BrokerDeskError =
  | HandoffVersionConflict
  | RiboBoundaryBlocked
  | CaslOptOutBlocked
  | PiiOverSmsBlocked
  | ConfirmationCodeMismatch
  | OverrideReasonRequired
  | NotFoundError
  | ValidationError
  | SqlPersistenceError

export function serializeDomainError(err: BrokerDeskError): {
  status: number
  body: {
    ok: false
    error: {
      tag: BrokerDeskError['_tag']
      httpStatus: number
      message: string
      details: Record<string, unknown>
    }
  }
} {
  const { _tag, httpStatus, message, ...rest } = err as unknown as Record<string, unknown> & {
    _tag: BrokerDeskError['_tag']
    httpStatus: number
    message: string
  }
  const details: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(rest)) {
    if (k !== 'name' && k !== 'stack' && k !== 'cause') {
      details[k] = v
    }
  }
  return {
    status: httpStatus,
    body: {
      ok: false,
      error: {
        tag: _tag,
        httpStatus,
        message,
        details,
      },
    },
  }
}
