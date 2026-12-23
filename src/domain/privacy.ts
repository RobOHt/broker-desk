/**
 * Masks licence and card numbers. Every inbound message goes through here
 * BEFORE any decision is made, so an unmasked number never reaches storage.
 *
 * The patterns are built per call. A shared /g regex keeps `lastIndex` between
 * calls and can silently skip matches.
 */
export type PiiKind = 'licence' | 'card'

export interface MaskResult {
  readonly text: string
  readonly found: ReadonlyArray<PiiKind>
}

const SEP = '[\\s.\\-]*'

// Ontario licence: one letter then 14 digits, usually written A1234-56789-01234.
const licencePattern = () =>
  new RegExp(`\\b([a-z])${SEP}(\\d{4})${SEP}(\\d{5})${SEP}(\\d{5})\\b`, 'gi')

// Payment card: 13 to 19 digits with optional separators.
const cardPattern = () => /\b\d(?:[\s.-]*\d){12,18}\b/g

export function maskPii(raw: string): MaskResult {
  const found = new Set<PiiKind>()
  const text = raw
    .replace(licencePattern(), (_match, letter: string, _a, _b, last: string) => {
      found.add('licence')
      return `${letter.toUpperCase()}••••-•••••-••${last.slice(-3)}`
    })
    .replace(cardPattern(), (match) => {
      found.add('card')
      return `•••• •••• •••• ${match.replace(/\D/g, '').slice(-4)}`
    })
  return { text, found: [...found] }
}
