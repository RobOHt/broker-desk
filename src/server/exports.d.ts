declare namespace Cloudflare {
  interface GlobalProps {
    mainModule: typeof import('../server')
    durableNamespaces: 'BrokerWorkspaceDO' | 'AiBudgetDO' | 'OfficeDO'
  }
  interface Env {
    /** Without it there is no AI, and only the fixed example lines work. */
    readonly OPENROUTER_API_KEY?: string
    /** Both missing means nobody can sign in. The examples still work. */
    readonly GOOGLE_CLIENT_ID?: string
    readonly GOOGLE_CLIENT_SECRET?: string
    readonly REQUEST_LIMIT: RateLimit
  }
}
