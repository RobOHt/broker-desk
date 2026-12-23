import * as stylex from '@stylexjs/stylex'

export const colors = stylex.defineVars({
  bgCanvas: '#faf9f7',
  bgSurface: '#ffffff',
  bgSubtle: '#f5f3ef',
  bgHover: '#f0ede7',
  border: '#e7e4de',
  borderStrong: '#d4cfc6',
  textPrimary: '#18181b',
  textSecondary: '#52525b',
  textMuted: '#71717a',
  coral: '#ef7025',
  coralHover: '#d85f18',
  coralSoft: '#fff3ec',
  coralBorder: '#f8cfb7',
  green: '#15803d',
  greenSoft: '#ecfdf3',
  greenBorder: '#bbf7d0',
  amber: '#b45309',
  amberSoft: '#fffbeb',
  amberBorder: '#fde68a',
  red: '#b91c1c',
  redSoft: '#fef2f2',
  redBorder: '#fecaca',
  blue: '#0b74e8',
  blueSoft: '#eff6ff',
  blueBorder: '#bfdbfe',
  teal: '#0f766e',
  tealSoft: '#f0fdfa',
  tealBorder: '#99f6e4',
})

export const radii = stylex.defineVars({
  sm: '6px',
  md: '10px',
  lg: '14px',
  pill: '9999px',
})

export const fonts = stylex.defineVars({
  sans: '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  mono: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
})
