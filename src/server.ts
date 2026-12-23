import { env, exports } from 'cloudflare:workers'
import { createStartHandler, defaultStreamHandler } from '@tanstack/react-start/server'
import { AiBudgetDO } from './server/ai-budget'
import { endSession, finishAppSignIn, finishSignIn, hashToken, sessionToken, startSignIn } from './server/auth'
import { refuse } from './server/desk-object'
import { BrokerWorkspaceDO } from './server/durable-object'
import { OfficeDO, SESSION_HEADER } from './server/office-object'
import { checkRequest, NETWORK_HEADER, networkOf, visitorCookie, visitorFrom } from './server/visitor'

export { AiBudgetDO, BrokerWorkspaceDO, OfficeDO }

const page = createStartHandler(defaultStreamHandler)
const office = () => exports.OfficeDO.getByName('office')

async function signInPages(request: Request, url: URL): Promise<Response> {
  const keys = { id: env.GOOGLE_CLIENT_ID ?? '', secret: env.GOOGLE_CLIENT_SECRET ?? '' }
  if (url.pathname === '/auth/google' && request.method === 'GET') return startSignIn(url, keys)
  if (url.pathname === '/auth/callback' && request.method === 'GET') {
    return finishSignIn(
      request,
      url,
      keys,
      (hash, person) => office().signIn(hash, person),
      (hash, challenge, person) => office().saveAppCode(hash, challenge, person),
    )
  }
  if (url.pathname === '/auth/app' && request.method === 'POST') {
    const session = await finishAppSignIn(request, (code, challenge, hash) => office().signInApp(code, challenge, hash))
    return session === null ? refuse(401, 'SignedOut', 'That sign-in didn’t work. Please try again.') : Response.json({ ok: true, data: session }, { headers: { 'cache-control': 'no-store' } })
  }
  // POST only, and only from this site, so a link elsewhere can't sign you out.
  if (url.pathname === '/auth/sign-out' && request.method === 'POST') return endSession(request, url, (hash) => office().signOut(hash))
  return refuse(404, 'NotFound', 'Unknown page.')
}

export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === '/api/health') return Response.json({ ok: true, service: 'broker-desk' })

    const visitor = visitorFrom(request)
    const isApi = url.pathname.startsWith('/api/')
    if (isApi || url.pathname.startsWith('/auth/')) {
      const problem = checkRequest(request, url)
      if (problem !== null) return refuse(problem.status, problem.tag, problem.message)
      const network = await networkOf(request)
      const { success } = await env.REQUEST_LIMIT.limit({ key: network })
      if (!success) return refuse(429, 'TooManyRequests', 'That is a lot of requests. Please wait a minute.')
      if (!isApi) return signInPages(request, url)

      const forwarded = new Request(request)
      forwarded.headers.set(NETWORK_HEADER, network)
      if (url.pathname.startsWith('/api/office/')) {
        const token = sessionToken(request)
        if (token === null) return refuse(401, 'SignedOut', 'Please sign in first.')
        forwarded.headers.set(SESSION_HEADER, await hashToken(token))
        return office().fetch(forwarded)
      }
      if (visitor === null) return refuse(401, 'NoVisitor', 'Open the page first. This demo needs one cookie to keep your copy private.')
      return exports.BrokerWorkspaceDO.getByName(`visitor:${visitor}`).fetch(forwarded)
    }

    const response = await page(request)
    if (visitor !== null) return response
    const withCookie = new Response(response.body, response)
    withCookie.headers.append('set-cookie', visitorCookie(url))
    return withCookie
  },
}
