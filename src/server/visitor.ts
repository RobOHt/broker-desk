const COOKIE = 'bd_visitor'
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
  if (url.pathname.startsWith('/api/rpc/')) {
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
