import { HeadContent, Outlet, Scripts, createRootRoute } from '@tanstack/react-router'
import * as stylex from '@stylexjs/stylex'
import globalCss from '../styles/global.css?url'
import { colors } from '../styles/tokens.stylex'

const s = stylex.create({ body: { backgroundColor: colors.canvas, color: colors.text } })

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'BrokerDesk demo' },
    ],
    links: [
      { rel: 'stylesheet', href: globalCss },
      {
        rel: 'icon',
        href: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' rx='8' fill='%23b8480f'/><path d='M8 10h16v10H14l-6 4z' fill='white'/></svg>",
      },
    ],
  }),
  component: RootDocument,
})

function RootDocument() {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body {...stylex.props(s.body)}>
        <Outlet />
        <Scripts />
      </body>
    </html>
  )
}
