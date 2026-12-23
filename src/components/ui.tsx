import * as stylex from '@stylexjs/stylex'
import type { StyleXStyles } from '@stylexjs/stylex'
import { useId, type ComponentProps, type ReactNode } from 'react'
import { colors, radii } from '../styles/tokens.stylex'

/* Shared pieces. Colours and spacing live here, not in the pages. */

const s = stylex.create({
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.border,
    borderRadius: radii.large,
    padding: 16,
    minWidth: 0,
  },
  cardTitle: { fontSize: 15, fontWeight: 650, margin: 0, marginBottom: 10 },
  button: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 40,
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
  banner: { borderRadius: radii.small, padding: 12, fontSize: 15 },
  field: { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 },
  label: { fontSize: 14, fontWeight: 600 },
  control: {
    width: '100%',
    minHeight: 40,
    paddingInline: 10,
    paddingBlock: 8,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.border,
    borderRadius: radii.small,
    backgroundColor: colors.surface,
  },
  area: { resize: 'vertical' },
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

export const Banner = (props: { tone: Tone; children: ReactNode }) => (
  <div role={props.tone === 'bad' ? 'alert' : 'status'} {...stylex.props(s.banner, s[props.tone])}>
    {props.children}
  </div>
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
