export interface LiveEvent {
  readonly threadId: string | null
  readonly version: number | null
}

const DEFAULT_CLIENTS = 8
const MAX_QUEUED = 32
const HEARTBEAT_MS = 20_000
const MAX_AGE_MS = 5 * 60_000

/** Server-sent events with a client limit, a queue limit and an age limit. */
export class LiveUpdates {
  constructor(private readonly maxClients = DEFAULT_CLIENTS) {}

  private readonly clients = new Set<{
    readonly wants: (event: LiveEvent) => boolean
    readonly send: (chunk: string) => void
    readonly close: () => void
  }>()

  /** `wants` decides, event by event, what this page may hear about. */
  open(wants: (event: LiveEvent) => boolean = () => true): Response {
    // The oldest page gives up its slot. The browser reconnects by itself if it is still open.
    if (this.clients.size >= this.maxClients) this.clients.values().next().value?.close()

    const encoder = new TextEncoder()
    let cleanUp = () => {}
    const stream = new ReadableStream<Uint8Array>(
      {
        start: (controller) => {
          const client = {
            wants,
            send: (chunk: string) => {
              // A page that stopped reading is dropped instead of filling memory.
              if ((controller.desiredSize ?? 0) <= 0) return client.close()
              controller.enqueue(encoder.encode(chunk))
            },
            close: () => {
              cleanUp()
              try {
                controller.close()
              } catch {
                // The browser already closed it.
              }
            },
          }
          const heartbeat = setInterval(() => client.send(': still here\n\n'), HEARTBEAT_MS)
          const expiry = setTimeout(() => client.close(), MAX_AGE_MS)
          cleanUp = () => {
            clearInterval(heartbeat)
            clearTimeout(expiry)
            this.clients.delete(client)
          }
          this.clients.add(client)
          client.send('retry: 1000\nevent: ready\ndata: {}\n\n')
        },
        cancel: () => cleanUp(),
      },
      { highWaterMark: MAX_QUEUED },
    )
    return new Response(stream, {
      headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' },
    })
  }

  publish(event: LiveEvent): void {
    for (const client of this.clients) if (client.wants(event)) client.send(`event: changed\ndata: ${JSON.stringify(event)}\n\n`)
  }
}
