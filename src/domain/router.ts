import { Cause, Effect, Exit, Option, Schema } from 'effect'
import {
  contract,
  isProcedure,
  officeContract,
  type Input,
  type OfficeInput,
  type OfficeOutput,
  type OfficeProcedure,
  type Output,
  type Procedure,
} from './contract'
import * as Desk from './desk'
import { HTTP_STATUS, InvalidInput, type DeskError } from './errors'
import type { Person } from './model'
import { isOfficeProcedure, officeCall } from './office'
import * as Peter from './peter/service'
import type { SqlDb } from './sql'

/* A missing handler, or one with the wrong input or output, does not compile. */
const handlers: { readonly [P in Procedure]: (input: Input<P>) => Effect.Effect<Output<P>, DeskError, SqlDb> } = {
  getWorkspace: () => Desk.getWorkspace,
  getThread: Desk.getThread,
  startScenario: Desk.startScenario,
  customerMessage: Desk.customerMessage,
  takeOver: Desk.takeOver,
  handBack: Desk.handBack,
  brokerReply: Desk.brokerReply,
  resolveApproval: Desk.resolveApproval,
  resolveRequest: Desk.resolveRequest,
  seePing: Desk.seePing,
  editProfile: Desk.editProfile,
  listCalls: () => Peter.listCalls,
  getCall: Peter.getCall,
  scoreCall: Peter.scoreCall,
  resolveFlag: Peter.resolveFlag,
  auditLog: () => Desk.auditLog,
  exportAudit: () => Desk.exportAudit,
}

function callProcedure<P extends Procedure>(name: P, raw: unknown): Effect.Effect<Output<P>, DeskError, SqlDb> {
  const input = contract[name].input as unknown as Schema.Codec<Input<P>, unknown>
  return Schema.decodeUnknownEffect(input)(raw).pipe(
    Effect.mapError(() => new InvalidInput({ message: 'Something in that request is missing or too long.' })),
    Effect.flatMap((decoded) => handlers[name](decoded)),
  )
}

export interface HttpResult {
  readonly status: number
  readonly body: unknown
  /** True only when the request really changed something. */
  readonly changed: boolean
}

const failure = (status: number, tag: string, message: string): HttpResult => ({
  status,
  body: { ok: false, error: { tag, message } },
  changed: false,
})

export type Run = <A>(effect: Effect.Effect<A, DeskError, SqlDb>) => Promise<Exit.Exit<A, DeskError>>

const respond = (exit: Exit.Exit<unknown, DeskError>, name: string, mutates: boolean): HttpResult =>
  Exit.match(exit, {
    onSuccess: (data) => ({ status: 200, body: { ok: true, data }, changed: mutates }),
    onFailure: (cause) =>
      Option.match(Cause.findErrorOption(cause), {
        onSome: (error) => failure(HTTP_STATUS[error._tag], error._tag, error.message),
        onNone: () => {
          // Details stay in the server log. The browser gets a fixed sentence.
          console.error(`Request ${name} crashed`, Cause.pretty(cause))
          return failure(500, 'Internal', 'Something broke on our side. Please try again.')
        },
      }),
  })

/** `run` is the runtime's runPromiseExit, so an expected error and a crash stay separate. */
export async function handleRpc(run: Run, name: string, raw: unknown): Promise<HttpResult> {
  if (!isProcedure(name)) return failure(404, 'NotFound', 'Unknown request.')
  return respond(await run(callProcedure(name, raw)), name, contract[name].mutates)
}

/** The same for people who signed in. `me` comes from the session. */
export async function handleOfficeRpc(run: Run, me: Person | null, name: string, raw: unknown): Promise<HttpResult> {
  if (!isOfficeProcedure(name)) return failure(404, 'NotFound', 'Unknown request.')
  return respond(await run(callOffice(me, name, raw)), name, officeContract[name].mutates)
}

function callOffice<P extends OfficeProcedure>(me: Person | null, name: P, raw: unknown): Effect.Effect<OfficeOutput<P>, DeskError, SqlDb> {
  const input = officeContract[name].input as unknown as Schema.Codec<OfficeInput<P>, unknown>
  return Schema.decodeUnknownEffect(input)(raw).pipe(
    Effect.mapError(() => new InvalidInput({ message: 'Something in that request is missing or too long.' })),
    Effect.flatMap((decoded) => officeCall(me, name, decoded)),
  )
}
