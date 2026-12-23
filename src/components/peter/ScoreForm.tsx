import * as stylex from '@stylexjs/stylex'
import { useState, type FormEvent } from 'react'
import type { Input } from '../../domain/contract'
import type { BoundSchedule } from '../../domain/model'
import { media } from '../../styles/tokens.stylex'
import { ALL_IN_ORDER, SAMPLE_CALLS } from '../../domain/peter/samples'
import { Button, Card, Select, TextArea, TextField } from '../ui'

const s = stylex.create({
  form: { display: 'flex', flexDirection: 'column', gap: 14 },
  row: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 },
  fieldset: { borderWidth: 0, margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 6 },
  legend: { fontSize: 14, fontWeight: 600, padding: 0, marginBottom: 6 },
  check: { display: 'flex', gap: 10, alignItems: 'center', minHeight: { default: 0, [media.narrow]: 44 } },
  box: { width: 18, height: 18, flexShrink: 0, margin: 0 },
  buttons: { display: 'flex', gap: 8 },
})

const FACTS: ReadonlyArray<readonly [keyof BoundSchedule, string]> = [
  ['overlandWaterBound', 'Flood coverage is on the policy'],
  ['sewerBackupBound', 'Sewer backup is on the policy'],
  ['coverageRejectionFormSigned', 'Customer signed for any coverage they turned down'],
  ['opcf28aDualSigned', 'Both people signed the excluded driver form'],
  ['tacDisclosureAtQuote', 'Written quote was sent with the quote'],
  ['commissionDisclosureBeforeQuote', 'Commission letter was sent before the quote'],
  ['unlicensedInsurerConsentRequired', 'The insurer is not licensed in Ontario'],
  ['unlicensedInsurerConsentSigned', 'Customer signed for an insurer not licensed in Ontario'],
]

export function ScoreForm(props: { onScore: (input: Input<'scoreCall'>) => Promise<void>; onCancel: () => void }) {
  const [customerName, setCustomerName] = useState('')
  const [brokerName, setBrokerName] = useState('')
  const [transcript, setTranscript] = useState('')
  const [known, setKnown] = useState(false)
  const [schedule, setSchedule] = useState<BoundSchedule>(ALL_IN_ORDER)
  const [busy, setBusy] = useState(false)

  const useSample = (id: string) => {
    const sample = SAMPLE_CALLS.find((x) => x.id === id)
    if (sample === undefined) return
    setCustomerName(sample.customerName)
    setBrokerName(sample.brokerName)
    setTranscript(sample.transcript)
    setSchedule(sample.schedule)
    setKnown(true)
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    await props.onScore({
      filename: 'pasted-call.txt',
      province: 'ON',
      customerName,
      brokerName,
      channel: 'phone',
      transcript,
      schedule: known ? schedule : null,
    })
    setBusy(false)
  }

  return (
    <Card title="Check a new call">
      <form onSubmit={(e) => void submit(e)} {...stylex.props(s.form)}>
        <Select label="Fill in an example" defaultValue="" onChange={(e) => useSample(e.target.value)}>
          <option value="" disabled>Choose one</option>
          {SAMPLE_CALLS.map((x) => (
            <option key={x.id} value={x.id}>{x.label}</option>
          ))}
        </Select>
        <div {...stylex.props(s.row)}>
          <TextField label="Customer" required maxLength={80} value={customerName} onChange={(e) => setCustomerName(e.target.value)} />
          <TextField label="Broker" required maxLength={80} value={brokerName} onChange={(e) => setBrokerName(e.target.value)} />
        </div>
        <TextArea
          label="What was said (start lines with Customer: or Broker:)"
          required
          rows={9}
          maxLength={20000}
          value={transcript}
          onChange={(e) => setTranscript(e.target.value)}
        />
        <label {...stylex.props(s.check)}>
          <input type="checkbox" {...stylex.props(s.box)} checked={known} onChange={(e) => setKnown(e.target.checked)} />
          I know what is on the policy
        </label>
        {known && (
          <fieldset {...stylex.props(s.fieldset)}>
            <legend {...stylex.props(s.legend)}>Tick what is true</legend>
            {FACTS.map(([key, label]) => (
              <label key={key} {...stylex.props(s.check)}>
                <input type="checkbox" {...stylex.props(s.box)} checked={schedule[key]} onChange={(e) => setSchedule({ ...schedule, [key]: e.target.checked })} />
                {label}
              </label>
            ))}
          </fieldset>
        )}
        <div {...stylex.props(s.buttons)}>
          <Button kind="primary" type="submit" disabled={busy}>Check this call</Button>
          <Button onClick={props.onCancel}>Cancel</Button>
        </div>
      </form>
    </Card>
  )
}
