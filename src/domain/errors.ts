import { Schema } from 'effect'

/* Expected refusals. Anything else is a defect and becomes a plain 500. */

export class VersionConflict extends Schema.TaggedError<VersionConflict>()('VersionConflict', {
  expected: Schema.Int,
  actual: Schema.Int,
  message: Schema.String,
}) {}

export class CustomerOptedOut extends Schema.TaggedError<CustomerOptedOut>()('CustomerOptedOut', {
  message: Schema.String,
}) {}

export class NotYourChat extends Schema.TaggedError<NotYourChat>()('NotYourChat', {
  message: Schema.String,
}) {}

export class AlreadyResolved extends Schema.TaggedError<AlreadyResolved>()('AlreadyResolved', {
  message: Schema.String,
}) {}

export class UnknownBroker extends Schema.TaggedError<UnknownBroker>()('UnknownBroker', {
  message: Schema.String,
}) {}

export class NotFound extends Schema.TaggedError<NotFound>()('NotFound', {
  message: Schema.String,
}) {}

export class ReasonRequired extends Schema.TaggedError<ReasonRequired>()('ReasonRequired', {
  message: Schema.String,
}) {}

export class LimitReached extends Schema.TaggedError<LimitReached>()('LimitReached', {
  message: Schema.String,
}) {}

export class InvalidInput extends Schema.TaggedError<InvalidInput>()('InvalidInput', {
  message: Schema.String,
}) {}

export type DeskError =
  | VersionConflict
  | CustomerOptedOut
  | NotYourChat
  | AlreadyResolved
  | UnknownBroker
  | NotFound
  | ReasonRequired
  | LimitReached
  | InvalidInput

/* The Record type makes a missing or extra status a compile error. */
export const HTTP_STATUS: Record<DeskError['_tag'], number> = {
  VersionConflict: 409,
  CustomerOptedOut: 403,
  NotYourChat: 403,
  AlreadyResolved: 409,
  UnknownBroker: 403,
  NotFound: 404,
  ReasonRequired: 400,
  LimitReached: 429,
  InvalidInput: 400,
}
