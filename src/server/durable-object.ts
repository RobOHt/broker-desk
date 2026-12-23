import { DurableObject } from 'cloudflare:workers'
import { handleRpcHttpRequest } from '../domain/rpc-router'
import { createCloudflareSqlAdapter } from '../domain/sql-adapter'

export interface WorkerEnv {
  BROKER_WORKSPACE: DurableObjectNamespace
}

export class BrokerWorkspaceDO extends DurableObject<WorkerEnv> {
  private readonly sseClients = new Set<WritableStreamDefaultWriter<Uint8Array>>()
  private readonly encoder = new TextEncoder()

  private broadcast(eventName: string, payload: Record<string, unknown>): void {
    const chunk = this.encoder.encode(
      `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`,
    )
    for (const writer of this.sseClients) {
      writer.write(chunk).catch(() => {
        this.sseClients.delete(writer)
      })
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const workspaceId =
      request.headers.get('x-workspace-id') ||
      url.searchParams.get('ws') ||
      'demo-brokerage-on'

    if (url.pathname === '/api/health') {
      return Response.json({
        ok: true,
        service: 'broker-desk',
        runtime: 'Cloudflare Workers + SQLite Durable Object',
        workspaceId,
        timestamp: new Date().toISOString(),
      })
    }

    if (url.pathname === '/api/events') {
      const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
      const writer = writable.getWriter()
      this.sseClients.add(writer)

      const hello = this.encoder.encode(
        `event: connected\ndata: ${JSON.stringify({ workspaceId, runtime: 'Cloudflare DO SQLite' })}\n\n`,
      )
      writer.write(hello).catch(() => {
        this.sseClients.delete(writer)
      })

      request.signal.addEventListener('abort', () => {
        this.sseClients.delete(writer)
        writer.close().catch(() => {})
      })

      return new Response(readable, {
        headers: {
          'content-type': 'text/event-stream',
          'cache-control': 'no-cache',
          connection: 'keep-alive',
        },
      })
    }

    const rpcMatch = url.pathname.match(/^\/api\/rpc\/([A-Za-z0-9_]+)$/)
    if (rpcMatch) {
      const procedure = rpcMatch[1]
      let body: unknown = {}
      if (request.method === 'POST') {
        const text = await request.text()
        if (text.trim().length > 0) {
          try {
            body = JSON.parse(text)
          } catch {
            return Response.json(
              {
                ok: false,
                error: {
                  tag: 'ValidationError',
                  httpStatus: 400,
                  message: 'Malformed JSON body.',
                  details: { procedure },
                },
              },
              { status: 400 },
            )
          }
        }
      }

      const executor = createCloudflareSqlAdapter(this.ctx.storage)
      const result = await handleRpcHttpRequest(executor, procedure, body, workspaceId)

      if (result.mutated) {
        this.broadcast('workspace_updated', {
          procedure,
          status: result.status,
          at: new Date().toISOString(),
        })
      }

      return Response.json(result.body, { status: result.status })
    }

    return Response.json(
      { ok: false, error: { tag: 'NotFoundError', message: 'Unknown API route' } },
      { status: 404 },
    )
  }
}
