declare namespace Cloudflare {
  interface GlobalProps {
    mainModule: typeof import('../server')
    durableNamespaces: 'BrokerWorkspaceDO'
  }
}
