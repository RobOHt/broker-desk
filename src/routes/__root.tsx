import { HeadContent, Outlet, Scripts, createRootRoute } from '@tanstack/react-router'
import globalCss from '../styles/global.css?url'

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'BrokerDesk — Omnichannel Broker Workspace & Pre-Bind E&O QA' },
    ],
    links: [{ rel: 'stylesheet', href: globalCss }],
  }),
  component: RootDocument,
})

function RootDocument() {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        <Outlet />
        <Scripts />
      </body>
    </html>
  )
}
