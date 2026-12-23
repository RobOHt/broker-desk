import {
  createStartHandler,
  defaultStreamHandler,
} from '@tanstack/react-start/server'
import { BrokerWorkspaceDO, type WorkerEnv } from './server/durable-object'

export { BrokerWorkspaceDO }

const startFetch = createStartHandler(defaultStreamHandler)

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname.startsWith('/api/')) {
      const workspaceId =
        request.headers.get('x-workspace-id') ||
        url.searchParams.get('ws') ||
        'demo-brokerage-on'
      const id = env.BROKER_WORKSPACE.idFromName(workspaceId)
      return env.BROKER_WORKSPACE.get(id).fetch(request)
    }
    return startFetch(request)
  },
}
