const COOKIE = 'bd_visitor'
/** Set by the server on every request, so a value sent by a browser is always replaced. */
export const NETWORK_HEADER = 'x-visitor-network'

/** A short daily fingerprint of the network address. The address itself is never stored. */
export async function networkOf(request: Request): Promise<string> {
  const address = request.headers.get('cf-connecting-ip') ?? 'local'
  const day = new Date().toISOString().slice(0, 10)
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`broker-desk ${day} ${networkPart(address)}`))
  return [...new Uint8Array(hash).slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** One home gets a whole IPv6 /64, so only that part counts. */
function networkPart(address: string): string {
  if (!address.includes(':')) return address
  const [head = '', tail] = address.split('::')
  const left = head === '' ? [] : head.split(':')
  const right = tail === undefined || tail === '' ? [] : tail.split(':')
  const zeros = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length)
  return [...left, ...Array<string>(zeros).fill('0'), ...right].slice(0, 4).join(':')
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

/**
 * No login, so every visitor gets a private copy instead. The id is random, lives
 * in a cookie scripts can't read, and can't be set through the URL.
 * Lax, not Strict: with Strict, opening the site from an email link would look like a
 * first visit and replace the copy. Other sites still can't POST (see checkRequest).
 */
export function visitorFrom(request: Request): string | null {
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const [name, value] = part.trim().split('=')
    if (name === COOKIE && value !== undefined && UUID.test(value)) return value
  }
  return null
}

export function visitorCookie(url: URL): string {
  const secure = url.protocol === 'https:' ? '; Secure' : ''
  return `${COOKIE}=${crypto.randomUUID()}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000${secure}`
}

/** Checks that need no database. Null means the request may continue. */
export function checkRequest(request: Request, url: URL): { status: number; tag: string; message: string } | null {
  if (/^\/api\/(?:office\/)?rpc\//.test(url.pathname)) {
    if (request.method !== 'POST') return { status: 405, tag: 'MethodNotAllowed', message: 'Use POST.' }
    if (!(request.headers.get('content-type') ?? '').startsWith('application/json')) {
      return { status: 415, tag: 'WrongType', message: 'Send JSON.' }
    }
  }
  const origin = request.headers.get('origin')
  if (origin !== null && origin !== url.origin) {
    return { status: 403, tag: 'WrongOrigin', message: 'Requests from other sites are not allowed.' }
  }
  return null
}
