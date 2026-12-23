import * as stylex from '@stylexjs/stylex'
import type { StyleXStyles } from '@stylexjs/stylex'
import { Link, type LinkProps } from '@tanstack/react-router'
import { useId, type ComponentProps, type ReactNode } from 'react'
import { colors, media, radii } from '../styles/tokens.stylex'

/* Shared pieces. Colours and spacing live here, not in the pages. */

const s = stylex.create({
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.border,
    borderRadius: radii.large,
    padding: { default: 16, [media.phone]: 14 },
    minWidth: 0,
  },
  cardTitle: { fontSize: 15, fontWeight: 650, margin: 0, marginBottom: 10 },
  button: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 44,
    paddingInline: 14,
    borderRadius: radii.small,
    borderWidth: 1,
    borderStyle: 'solid',
    fontSize: 15,
    fontWeight: 600,
    cursor: { default: 'pointer', ':disabled': 'not-allowed' },
    opacity: { default: 1, ':disabled': 0.5 },
  },
  primary: {
    backgroundColor: { default: colors.accent, ':hover:not(:disabled)': colors.accentHover },
    borderColor: colors.accent,
    color: colors.onAccent,
  },
  plain: {
    backgroundColor: { default: colors.surface, ':hover:not(:disabled)': colors.subtle },
    borderColor: colors.border,
    color: colors.text,
  },
  badge: {
    display: 'inline-block',
    borderRadius: radii.pill,
    paddingInline: 9,
    paddingBlock: 2,
    fontSize: 13,
    fontWeight: 600,
    whiteSpace: 'nowrap',
  },
  neutral: { backgroundColor: colors.subtle, color: colors.muted },
  accent: { backgroundColor: colors.accentSoft, color: colors.accent },
  good: { backgroundColor: colors.goodSoft, color: colors.good },
  warn: { backgroundColor: colors.warnSoft, color: colors.warn },
  bad: { backgroundColor: colors.badSoft, color: colors.bad },
  broker: { backgroundColor: colors.brokerSoft, color: colors.broker },
  banner: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, borderRadius: radii.small, padding: 12, fontSize: 15 },
  // Last on the page and stuck to the bottom of the screen: always seen, never on top of the last button.
  error: { position: 'sticky', bottom: 12, zIndex: 1, marginTop: 12 },
  field: { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 },
  label: { fontSize: 14, fontWeight: 600 },
  control: {
    width: '100%',
    minHeight: 44,
    paddingInline: 10,
    paddingBlock: 8,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.border,
    borderRadius: radii.small,
    backgroundColor: colors.surface,
  },
  area: { resize: 'vertical' },
  back: {
    display: { default: 'none', [media.narrow]: 'flex' },
    alignSelf: 'flex-start',
    alignItems: 'center',
    minHeight: 44,
    marginBlock: -8,
    paddingRight: 12,
    color: colors.accent,
    fontWeight: 600,
    textDecoration: 'none',
  },
})

export type Tone = 'neutral' | 'accent' | 'good' | 'warn' | 'bad' | 'broker'

export function Card(props: { title?: string; children: ReactNode; style?: StyleXStyles }) {
  return (
    <section {...stylex.props(s.card, props.style)}>
      {props.title !== undefined && <h2 {...stylex.props(s.cardTitle)}>{props.title}</h2>}
      {props.children}
    </section>
  )
}

export function Button({ kind = 'plain', ...rest }: { kind?: 'primary' | 'plain' } & Omit<ComponentProps<'button'>, 'className' | 'style'>) {
  return <button type="button" {...rest} {...stylex.props(s.button, s[kind])} />
}

export const Badge = (props: { tone?: Tone; children: ReactNode }) => (
  <span {...stylex.props(s.badge, s[props.tone ?? 'neutral'])}>{props.children}</span>
)

export const Banner = (props: { tone: Tone; children: ReactNode; onClose?: () => void }) => (
  <div role={props.tone === 'bad' ? 'alert' : 'status'} {...stylex.props(s.banner, s[props.tone])}>
    <span>{props.children}</span>
    {props.onClose !== undefined && <Button onClick={props.onClose}>Close</Button>}
  </div>
)

/** `at` is the page the error belongs to. It goes away when you open something else. */
export interface PageError {
  readonly message: string
  readonly at: string | undefined
}

export const ErrorBar = ({ error, at, onClose }: { error: PageError | null; at?: string | undefined; onClose: () => void }) =>
  error !== null && error.at === at && (
    <div {...stylex.props(s.error)}>
      <Banner tone="bad" onClose={onClose}>{error.message}</Banner>
    </div>
  )

/** One-column screens only. On a wide screen the list is always next to the page. */
export const BackLink = ({ to, children }: { to: NonNullable<LinkProps['to']>; children: ReactNode }) => (
  <Link to={to} search={{}} {...stylex.props(s.back)}>
    ← {children}
  </Link>
)

type FieldProps<T extends 'input' | 'textarea' | 'select'> = { label: string } & Omit<ComponentProps<T>, 'className' | 'style' | 'id'>

export function TextField({ label, ...rest }: FieldProps<'input'>) {
  const id = useId()
  return (
    <div {...stylex.props(s.field)}>
      <label htmlFor={id} {...stylex.props(s.label)}>{label}</label>
      <input id={id} {...rest} {...stylex.props(s.control)} />
    </div>
  )
}

export function TextArea({ label, ...rest }: FieldProps<'textarea'>) {
  const id = useId()
  return (
    <div {...stylex.props(s.field)}>
      <label htmlFor={id} {...stylex.props(s.label)}>{label}</label>
      <textarea id={id} {...rest} {...stylex.props(s.control, s.area)} />
    </div>
  )
}

export function Select({ label, children, ...rest }: FieldProps<'select'>) {
  const id = useId()
  return (
    <div {...stylex.props(s.field)}>
      <label htmlFor={id} {...stylex.props(s.label)}>{label}</label>
      <select id={id} {...rest} {...stylex.props(s.control)}>{children}</select>
    </div>
  )
}
