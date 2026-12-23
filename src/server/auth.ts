import type { Role } from '../domain/model'

/* ------------------------------------------------------------------ *
 * Sign in with Google (OpenID Connect, authorization code with PKCE).
 * We ask only for a name and an id. No email, no contacts, no passwords.
 * ------------------------------------------------------------------ */

const GOOGLE = { authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token' }
const ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com'])
const ATTEMPT = 'bd_sign_in'
const SESSION = 'bd_session'
const TOKEN = /^[A-Za-z0-9_-]{43}$/

export interface GoogleKeys {
  readonly id: string
  readonly secret: string
}

const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
export const randomToken = () => base64url(crypto.getRandomValues(new Uint8Array(32)))
const sha256 = async (text: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
export const hashToken = async (token: string) => base64url(await sha256(token))

function cookie(request: Request, name: string): string | null {
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const [key, value] = part.trim().split('=')
    if (key === name && value !== undefined) return value
  }
  return null
}

const setCookie = (url: URL, name: string, value: string, path: string, seconds: number) =>
  `${name}=${value}; Path=${path}; HttpOnly; SameSite=Lax; Max-Age=${seconds}${url.protocol === 'https:' ? '; Secure' : ''}`

const redirect = (to: string, cookies: ReadonlyArray<string> = []) => {
  const headers = new Headers({ location: to, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' })
  for (const value of cookies) headers.append('set-cookie', value)
  return new Response(null, { status: 303, headers })
}

const problem = (why: 'cancelled' | 'failed' | 'setup', url: URL) => redirect(`/desk?problem=${why}`, [setCookie(url, ATTEMPT, '', '/auth', 0)])

export function sessionToken(request: Request): string | null {
  const value = cookie(request, SESSION)
  return value !== null && TOKEN.test(value) ? value : null
}

/** Step 1: remember this attempt in a short cookie, then go to Google. */
export async function startSignIn(url: URL, keys: GoogleKeys): Promise<Response> {
  if (keys.id === '' || keys.secret === '') return problem('setup', url)
  const role: Role = url.searchParams.get('as') === 'broker' ? 'broker' : 'customer'
  const [state, nonce, verifier] = [randomToken(), randomToken(), randomToken()]
  const to = new URL(GOOGLE.authorize)
  to.search = new URLSearchParams({
    client_id: keys.id,
    redirect_uri: `${url.origin}/auth/callback`,
    response_type: 'code',
    scope: 'openid profile',
    state,
    nonce,
    code_challenge: await hashToken(verifier),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString()
  return redirect(to.toString(), [setCookie(url, ATTEMPT, [state, nonce, verifier, role].join('.'), '/auth', 600)])
}

interface Claims {
  readonly iss?: unknown
  readonly aud?: unknown
  readonly exp?: unknown
  readonly nonce?: unknown
  readonly sub?: unknown
  readonly name?: unknown
}

function readClaims(idToken: unknown): Claims | null {
  try {
    const body = String(idToken).split('.')[1] ?? ''
    const bytes = Uint8Array.from(atob(body.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))
    return JSON.parse(new TextDecoder().decode(bytes)) as Claims
  } catch {
    return null
  }
}

/** Step 2: Google sent the person back. Anything unexpected ends the attempt. */
export async function finishSignIn(
  request: Request,
  url: URL,
  keys: GoogleKeys,
  save: (tokenHash: string, person: { id: string; name: string; role: Role }) => Promise<void>,
  options: { readonly fetcher?: typeof fetch; readonly now?: number } = {},
): Promise<Response> {
  const [state, nonce, verifier, role] = (cookie(request, ATTEMPT) ?? '').split('.')
  // Without this check, another site could sign you in to an account that isn't yours.
  if (!state || !nonce || !verifier || state !== url.searchParams.get('state')) return problem('failed', url)
  if (url.searchParams.has('error')) return problem('cancelled', url)
  const code = url.searchParams.get('code')
  if (code === null) return problem('failed', url)

  let idToken: unknown
  try {
    const response = await (options.fetcher ?? fetch)(GOOGLE.token, {
      method: 'POST',
      signal: AbortSignal.timeout(8000),
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        client_id: keys.id,
        client_secret: keys.secret,
        redirect_uri: `${url.origin}/auth/callback`,
        code_verifier: verifier,
      }),
    })
    if (!response.ok) {
      console.error('Google refused the sign-in', response.status, ((await response.json().catch(() => ({}))) as { error?: unknown }).error)
      return problem('failed', url)
    }
    idToken = ((await response.json()) as { id_token?: unknown }).id_token
  } catch (error) {
    console.error('Could not reach Google', error instanceof Error ? error.name : 'unknown')
    return problem('failed', url)
  }

  // The token came straight from Google over HTTPS, so its signature doesn't need a second check.
  const claims = readClaims(idToken)
  const now = options.now ?? Date.now()
  if (
    claims === null ||
    !ISSUERS.has(String(claims.iss)) ||
    claims.aud !== keys.id ||
    claims.nonce !== nonce ||
    typeof claims.exp !== 'number' ||
    claims.exp * 1000 <= now ||
    typeof claims.sub !== 'string' ||
    claims.sub === ''
  ) {
    console.error('Google sent a token that does not match this sign-in')
    return problem('failed', url)
  }
  const name = typeof claims.name === 'string' ? claims.name.trim().slice(0, 60) : ''
  const token = randomToken()
  await save(await hashToken(token), { id: `google-${claims.sub}`, name: name || 'Guest', role: role === 'broker' ? 'broker' : 'customer' })
  return redirect('/desk', [setCookie(url, ATTEMPT, '', '/auth', 0), setCookie(url, SESSION, token, '/', 7 * 24 * 60 * 60)])
}

export async function endSession(request: Request, url: URL, forget: (tokenHash: string) => Promise<void>): Promise<Response> {
  const token = sessionToken(request)
  if (token !== null) await forget(await hashToken(token))
  return redirect('/desk', [setCookie(url, SESSION, '', '/', 0)])
}
