import * as stylex from '@stylexjs/stylex'

/** Dark mode follows the device setting. Every colour in the app comes from here. */
const DARK = '@media (prefers-color-scheme: dark)'

export const colors = stylex.defineVars({
  canvas: { default: '#f7f6f3', [DARK]: '#151413' },
  surface: { default: '#ffffff', [DARK]: '#1f1e1c' },
  subtle: { default: '#f1efea', [DARK]: '#2a2826' },
  border: { default: '#dedad2', [DARK]: '#3d3a36' },
  text: { default: '#1c1b1a', [DARK]: '#f1eee9' },
  muted: { default: '#5f5b55', [DARK]: '#b0aaa1' },
  accent: { default: '#b8480f', [DARK]: '#f2935c' },
  accentHover: { default: '#983a0a', [DARK]: '#f7ab7e' },
  onAccent: { default: '#ffffff', [DARK]: '#1f1206' },
  accentSoft: { default: '#fdf0e8', [DARK]: '#3a2519' },
  accentBorder: { default: '#eec3a8', [DARK]: '#70432a' },
  good: { default: '#17693a', [DARK]: '#7fd3a0' },
  goodSoft: { default: '#e9f6ee', [DARK]: '#1a3325' },
  warn: { default: '#8a5300', [DARK]: '#f0c063' },
  warnSoft: { default: '#fdf4dd', [DARK]: '#3a2e14' },
  bad: { default: '#a92318', [DARK]: '#ff9d92' },
  badSoft: { default: '#fdeeec', [DARK]: '#43201c' },
  broker: { default: '#1f56a8', [DARK]: '#9cc1f7' },
  brokerSoft: { default: '#eaf1fb', [DARK]: '#1c2c44' },
})

/** Below `narrow` there is one column: a list, then the thing you opened. */
export const media = stylex.defineConsts({
  narrow: '@media (max-width: 1080px)',
  phone: '@media (max-width: 700px)',
})

export const radii = stylex.defineVars({ small: '8px', large: '14px', pill: '999px' })
