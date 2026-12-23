import * as stylex from '@stylexjs/stylex'
import { SCENARIOS, type Scenario } from '../../domain/scenarios'
import { colors, media, radii } from '../../styles/tokens.stylex'
import { Card } from '../ui'

const s = stylex.create({
  group: { fontSize: 13, fontWeight: 600, color: colors.muted, margin: 0, marginTop: 14, marginBottom: 4 },
  first: { marginTop: 0 },
  list: { listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 2 },
  item: {
    width: '100%',
    textAlign: 'left',
    borderWidth: 0,
    borderRadius: radii.small,
    paddingInline: 10,
    paddingBlock: 9,
    minHeight: { default: 40, [media.narrow]: 44 },
    cursor: 'pointer',
    fontSize: 15,
    backgroundColor: { default: 'transparent', ':hover': colors.subtle },
  },
  active: { backgroundColor: colors.accentSoft, color: colors.accent, fontWeight: 600 },
})

const GROUPS: ReadonlyArray<Scenario['group']> = ['Who is in charge', 'Keeping people safe', 'Everyday']

export function ExampleList({ activeId, onStart }: { activeId: string | null; onStart: (id: string) => void }) {
  return (
    <Card title="Try an example">
      {GROUPS.map((group, i) => (
        <div key={group}>
          <h3 {...stylex.props(s.group, i === 0 && s.first)}>{group}</h3>
          <ul {...stylex.props(s.list)}>
            {SCENARIOS.filter((x) => x.group === group).map((x) => (
              <li key={x.id}>
                <button
                  type="button"
                  aria-current={x.id === activeId}
                  onClick={() => onStart(x.id)}
                  {...stylex.props(s.item, x.id === activeId && s.active)}
                >
                  {x.title}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </Card>
  )
}
