declare namespace Cloudflare {
  interface GlobalProps {
    mainModule: typeof import('../server')
    durableNamespaces: 'BrokerWorkspaceDO' | 'AiBudgetDO'
  }
  interface Env {
    /** Missing or empty means Ava uses her script. */
    readonly OPENROUTER_API_KEY?: string
    readonly REQUEST_LIMIT: RateLimit
  }
}
