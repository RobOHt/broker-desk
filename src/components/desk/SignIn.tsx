import * as stylex from '@stylexjs/stylex'
import { colors, radii } from '../../styles/tokens.stylex'
import { Shell } from '../Shell'
import { Banner, Card } from '../ui'

const s = stylex.create({
  page: { maxWidth: 520, marginInline: 'auto', marginBlock: 24, display: 'flex', flexDirection: 'column', gap: 12 },
  text: { marginTop: 0, color: colors.muted },
  choice: { marginTop: 14 },
  google: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    minHeight: 48,
    borderRadius: radii.small,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.border,
    backgroundColor: { default: colors.surface, ':hover': colors.subtle },
    color: colors.text,
    fontWeight: 600,
    textDecoration: 'none',
  },
  what: { marginTop: 6, marginBottom: 0, fontSize: 14, color: colors.muted },
})

const PROBLEMS: Record<string, string> = {
  cancelled: 'You cancelled the sign-in. Nothing was saved.',
  failed: 'Google sign-in didn’t work. Please try again.',
  setup: 'Sign-in isn’t switched on yet. The examples still work.',
}

const GoogleLogo = () => (
  <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.5 0 6.7 1.2 9.2 3.6l6.9-6.9C35.9 2.4 30.5 0 24 0 14.6 0 6.5 5.4 2.6 13.2l8 6.2C12.4 13.7 17.7 9.5 24 9.5z" />
    <path fill="#4285F4" d="M47 24.6c0-1.6-.1-3.1-.4-4.6H24v9h12.9c-.6 3-2.2 5.5-4.8 7.2l7.7 6C44.4 38 47 32 47 24.6z" />
    <path fill="#FBBC05" d="M10.5 28.6c-.5-1.5-.8-3-.8-4.6s.3-3.1.8-4.6l-8-6.2C.9 16.5 0 20.1 0 24s.9 7.5 2.6 10.8l7.9-6.2z" />
    <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.7-6c-2.2 1.4-4.9 2.3-8.2 2.3-6.3 0-11.6-4.2-13.5-9.9l-8 6.2C6.5 42.6 14.6 48 24 48z" />
  </svg>
)

/** Plain links, because the server sends the browser on to Google. */
const Choice = (props: { as: 'customer' | 'broker'; label: string; what: string }) => (
  <div {...stylex.props(s.choice)}>
    <a href={`/auth/google?as=${props.as}`} {...stylex.props(s.google)}>
      <GoogleLogo />
      {props.label}
    </a>
    <p {...stylex.props(s.what)}>{props.what}</p>
  </div>
)

export function SignIn({ problem }: { problem: string | undefined }) {
  return (
    <Shell>
      <div {...stylex.props(s.page)}>
        {problem !== undefined && <Banner tone={problem === 'cancelled' ? 'neutral' : 'bad'}>{PROBLEMS[problem] ?? PROBLEMS.failed}</Banner>}
        <Card title="Sign in to the live desk">
          <p {...stylex.props(s.text)}>Customers ask questions and Ava, the AI, answers. Brokers see every chat and can step in.</p>
          <Choice as="customer" label="Sign in with Google as a customer" what="Ask Ava something. You see only your own chat." />
          <Choice as="broker" label="Sign in with Google as a broker" what="See everyone who is asking, and take over any chat." />
        </Card>
        <Card title="Before you sign in">
          <p {...stylex.props(s.what)}>
            This is a demo. We save your Google name and an id, not your email. Anyone can sign in as a broker, so please don’t type anything private. What you type is sent to an AI service.
          </p>
        </Card>
      </div>
    </Shell>
  )
}
