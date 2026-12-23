import { Option, Schema } from 'effect'
import {
  ErrorBody,
  contract,
  officeContract,
  type Input,
  type OfficeInput,
  type OfficeOutput,
  type OfficeProcedure,
  type Output,
  type Procedure,
} from '../domain/contract'

export type Reply<P extends Procedure> =
  | { readonly ok: true; readonly data: Output<P> }
  | { readonly ok: false; readonly tag: string; readonly message: string }

const TIMEOUT_MS = 10_000
const decodeError = Schema.decodeUnknownOption(ErrorBody)

const problem = (tag: string, message: string) => ({ ok: false, tag, message }) as const

/** Never throws. A bad network, a broken page and a refusal all come back as a message. */
async function send<T>(path: string, input: unknown, output: Schema.Codec<T, unknown>): Promise<{ readonly ok: true; readonly data: T } | ReturnType<typeof problem>> {
  let json: unknown
  try {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    json = await response.json()
  } catch {
    return problem('Network', 'Can’t reach the server. Check your connection and try again.')
  }
  const error = decodeError(json)
  if (Option.isSome(error)) return problem(error.value.error.tag, error.value.error.message)
  const decoded = Schema.decodeUnknownOption(Schema.Struct({ ok: Schema.Literal(true), data: output }))(json)
  return Option.isSome(decoded)
    ? { ok: true, data: decoded.value.data as T }
    : problem('BadReply', 'The server sent something this page doesn’t understand. Try reloading.')
}

/** The examples: this visitor's private copy. */
export const call = <P extends Procedure>(name: P, input: Input<P>): Promise<Reply<P>> =>
  send(`/api/rpc/${name}`, input, contract[name].output as unknown as Schema.Codec<Output<P>, unknown>)

export type OfficeReply<P extends OfficeProcedure> =
  | { readonly ok: true; readonly data: OfficeOutput<P> }
  | { readonly ok: false; readonly tag: string; readonly message: string }

/** The shared office. Needs a sign-in. */
export const callOffice = <P extends OfficeProcedure>(name: P, input: OfficeInput<P>): Promise<OfficeReply<P>> =>
  send(`/api/office/rpc/${name}`, input, officeContract[name].output as unknown as Schema.Codec<OfficeOutput<P>, unknown>)

/** For route loaders, where a failure should show the error screen. */
export async function load<P extends Procedure>(name: P, input: Input<P>): Promise<Output<P>> {
  const reply = await call(name, input)
  if (!reply.ok) throw new Error(reply.message)
  return reply.data
}
