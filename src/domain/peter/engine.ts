import { LENSES, type BoundSchedule, type Channel, type Flag, type Lens, type Score, type Turn } from '../model'
import { RULES, type CallContext, type Hit, type Rule } from './rules'

const SPEAKERS: Record<string, Turn['speaker']> = {
  customer: 'customer',
  client: 'customer',
  caller: 'customer',
  insured: 'customer',
  broker: 'broker',
  agent: 'broker',
  csr: 'broker',
  advisor: 'broker',
}

/** A line without a name continues the line above. We don't guess who is speaking. */
export function parseTranscript(raw: string): ReadonlyArray<Turn> {
  const turns: Array<Turn> = []
  for (const line of raw.split(/\r?\n/)) {
    const text = line.trim()
    if (text === '') continue
    const named = /^([a-z]+)\s*:\s*(.+)$/i.exec(text)
    const speaker = named === null ? undefined : SPEAKERS[(named[1] ?? '').toLowerCase()]
    const last = turns[turns.length - 1]
    if (speaker !== undefined && named !== null) {
      turns.push({ index: turns.length, speaker, text: named[2] ?? '' })
    } else if (last !== undefined) {
      turns[turns.length - 1] = { ...last, text: `${last.text} ${text}` }
    } else {
      turns.push({ index: 0, speaker: 'unknown', text })
    }
  }
  return turns
}

export interface Finding {
  readonly rule: Rule
  readonly hit: Hit
}

export function evaluateCall(
  turns: ReadonlyArray<Turn>,
  channel: Channel,
  schedule: BoundSchedule | null,
): ReadonlyArray<Finding> {
  // Curly quotes are normalised so "don’t" and "don't" both match.
  const clean = turns.map((t) => ({ ...t, text: t.text.replace(/[’‘]/g, "'") }))
  const join = (speaker: Turn['speaker'] | null) =>
    clean.filter((t) => speaker === null || t.speaker === speaker).map((t) => t.text).join('\n')
  const call: CallContext = {
    turns: clean,
    channel,
    schedule,
    all: join(null),
    broker: join('broker'),
    customer: join('customer'),
  }
  return RULES.flatMap((rule) => {
    const hit = rule.check(call)
    return hit === null ? [] : [{ rule, hit }]
  })
}

const POINTS = new Map(RULES.map((r) => [r.id, r.points]))

/**
 * The only scoring function. Each lens starts at 100 and loses points for every
 * OPEN flag. The overall number is always the average of the six lenses.
 */
export function scoreFlags(flags: ReadonlyArray<Pick<Flag, 'ruleId' | 'lens' | 'severity' | 'status'>>): Score {
  const open = flags.filter((f) => f.status === 'open')
  const lens = (key: Lens) =>
    Math.max(0, 100 - open.filter((f) => f.lens === key).reduce((sum, f) => sum + (POINTS.get(f.ruleId) ?? 0), 0))
  const lenses = { L1: lens('L1'), L2: lens('L2'), L3: lens('L3'), L4: lens('L4'), L5: lens('L5'), L6: lens('L6') }
  const openMustFix = open.filter((f) => f.severity === 'must_fix').length
  return {
    lenses,
    overall: Math.round(LENSES.reduce((sum, key) => sum + lenses[key], 0) / LENSES.length),
    status: openMustFix > 0 ? 'red' : open.length > 0 ? 'amber' : 'green',
    openMustFix,
    open: open.length,
  }
}
