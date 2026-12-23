import { Cause, Effect, Exit, Option, Schema } from 'effect'
import { contract, isProcedure, type Input, type Output, type Procedure } from './contract'
import * as Desk from './desk'
import { HTTP_STATUS, InvalidInput, type DeskError } from './errors'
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

/** `run` is the runtime's runPromiseExit, so an expected error and a crash stay separate. */
export async function handleRpc(
  run: <A>(effect: Effect.Effect<A, DeskError, SqlDb>) => Promise<Exit.Exit<A, DeskError>>,
  name: string,
  raw: unknown,
): Promise<HttpResult> {
  if (!isProcedure(name)) return failure(404, 'NotFound', 'Unknown request.')
  const exit = await run(callProcedure(name, raw))
  return Exit.match(exit, {
    onSuccess: (data) => ({ status: 200, body: { ok: true, data }, changed: contract[name].mutates }),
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
}
