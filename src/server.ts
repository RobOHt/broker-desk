import { env, exports } from 'cloudflare:workers'
import { createStartHandler, defaultStreamHandler } from '@tanstack/react-start/server'
import { AiBudgetDO } from './server/ai-budget'
import { BrokerWorkspaceDO } from './server/durable-object'
import { checkRequest, NETWORK_HEADER, networkOf, visitorCookie, visitorFrom } from './server/visitor'

export { AiBudgetDO, BrokerWorkspaceDO }

const page = createStartHandler(defaultStreamHandler)

const refuse = (status: number, tag: string, message: string) =>
  Response.json({ ok: false, error: { tag, message } }, { status })

export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === '/api/health') return Response.json({ ok: true, service: 'broker-desk' })

    const visitor = visitorFrom(request)
    if (url.pathname.startsWith('/api/')) {
      const problem = checkRequest(request, url)
      if (problem !== null) return refuse(problem.status, problem.tag, problem.message)
      if (visitor === null) return refuse(401, 'NoVisitor', 'Open the page first. This demo needs one cookie to keep your copy private.')
      const network = await networkOf(request)
      const { success } = await env.REQUEST_LIMIT.limit({ key: network })
      if (!success) return refuse(429, 'TooManyRequests', 'That is a lot of requests. Please wait a minute.')
      const forwarded = new Request(request)
      forwarded.headers.set(NETWORK_HEADER, network)
      return exports.BrokerWorkspaceDO.getByName(`visitor:${visitor}`).fetch(forwarded)
    }

    const response = await page(request)
    if (visitor !== null) return response
    const withCookie = new Response(response.body, response)
    withCookie.headers.append('set-cookie', visitorCookie(url))
    return withCookie
  },
}
