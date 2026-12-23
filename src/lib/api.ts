import { Option, Schema } from 'effect'
import { ErrorBody, contract, type Input, type Output, type Procedure } from '../domain/contract'

export type Reply<P extends Procedure> =
  | { readonly ok: true; readonly data: Output<P> }
  | { readonly ok: false; readonly tag: string; readonly message: string }

const TIMEOUT_MS = 10_000
const decodeError = Schema.decodeUnknownOption(ErrorBody)

const problem = (tag: string, message: string) => ({ ok: false, tag, message }) as const

/** Never throws. A bad network, a broken page and a refusal all come back as a message. */
export async function call<P extends Procedure>(name: P, input: Input<P>): Promise<Reply<P>> {
  let json: unknown
  try {
    const response = await fetch(`/api/rpc/${name}`, {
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

  const output = contract[name].output as unknown as Schema.Codec<Output<P>, unknown>
  const decoded = Schema.decodeUnknownOption(Schema.Struct({ ok: Schema.Literal(true), data: output }))(json)
  return Option.isSome(decoded)
    ? { ok: true, data: decoded.value.data as Output<P> }
    : problem('BadReply', 'The server sent something this page doesn’t understand. Try reloading.')
}

/** For route loaders, where a failure should show the error screen. */
export async function load<P extends Procedure>(name: P, input: Input<P>): Promise<Output<P>> {
  const reply = await call(name, input)
  if (!reply.ok) throw new Error(reply.message)
  return reply.data
}
