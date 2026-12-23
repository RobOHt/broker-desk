import * as stylex from '@stylexjs/stylex'
import { useState, type FormEvent, type KeyboardEvent } from 'react'
import type { Broker, BrokerId, Channel, ThreadView } from '../../domain/model'
import { Button, Card, Select, TextArea } from '../ui'
import { CHANNELS } from './labels'

const s = stylex.create({
  form: { display: 'flex', flexDirection: 'column', gap: 10 },
  row: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 10 },
  tries: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  hint: { margin: 0, fontSize: 14 },
})

const TYPED: ReadonlyArray<Channel> = ['imessage', 'sms', 'email']

export function Composer(props: {
  /** The signed-in desk: you are one or the other, and there is one channel. */
  as?: 'customer' | 'broker'
  view: ThreadView
  brokers: ReadonlyArray<Broker>
  acting: BrokerId
  onCustomer: (channel: Channel, body: string) => Promise<boolean>
  onBroker: (body: string) => Promise<boolean>
}) {
  const { thread } = props.view
  const [picked, setFrom] = useState<'customer' | 'broker'>('customer')
  const from = props.as ?? picked
  const [channel, setChannel] = useState<Channel>(thread.channel)
  const [body, setBody] = useState('')
  const [sending, setSending] = useState(false)
  const broker = props.brokers.find((b) => b.id === props.acting)
  const inCharge = thread.state._tag === 'BrokerHandling' && thread.state.brokerId === props.acting
  const allowed = from === 'customer' || inCharge

  const deliver = async (text: string, typed: boolean) => {
    if (!allowed || sending || text.trim() === '') return
    setSending(true)
    if (typed) setBody('')
    const ok = await (from === 'customer' ? props.onCustomer(channel, text) : props.onBroker(text))
    setSending(false)
    // Put it back if it didn't go out, unless something new was typed meanwhile.
    if (!ok && typed) setBody((now) => (now === '' ? text : now))
  }
  const send = (event: FormEvent) => {
    event.preventDefault()
    void deliver(body, true)
  }
  /** Return sends. Shift and return makes a new line. Return also picks a word in some keyboards, so not then. */
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    void deliver(body, true)
  }
  // Offer the code only once Ava has really sent it.
  const code = thread.request._tag === 'AwaitingCode' ? thread.request.code : null
  const codeSent = code !== null && props.view.messages.some((m) => m.sender === 'ava' && m.body.includes(`YES ${code}`))
  const tries =
    thread.scenarioId !== null || from !== 'customer'
      ? []
      : codeSent
        ? props.as === undefined
          ? [`YES ${code}`, 'YES 0000', 'yes', 'Never mind']
          : [`YES ${code}`, 'Never mind']
        : ['I moved to a new place', 'I bought a new car', 'Change my payment date', 'Take my ex off my policy']

  return (
    <Card title={props.as === undefined ? 'Try your own message' : props.as === 'broker' ? 'Reply as the broker' : 'Your message'}>
      <form onSubmit={send} {...stylex.props(s.form)}>
        {props.as === undefined && <div {...stylex.props(s.row)}>
          <Select label="Write as" value={from} onChange={(e) => setFrom(e.target.value === 'broker' ? 'broker' : 'customer')}>
            <option value="customer">{thread.customerName.split(' ')[0]} (customer)</option>
            <option value="broker">{broker?.name.split(' ')[0] ?? 'Broker'} (broker)</option>
          </Select>
          {from === 'customer' && (
            <Select label="Send by" value={channel} onChange={(e) => setChannel(TYPED.find((c) => c === e.target.value) ?? 'imessage')}>
              {TYPED.map((c) => (
                <option key={c} value={c}>{CHANNELS[c]}</option>
              ))}
            </Select>
          )}
        </div>}
        <TextArea label="Message" rows={2} maxLength={1000} value={body} enterKeyHint="send" onKeyDown={onKeyDown} onChange={(e) => setBody(e.target.value)} />
        {!allowed && <p {...stylex.props(s.hint)}>Take over the chat first.</p>}
        <div>
          <Button type="submit" disabled={!allowed || sending || body.trim() === ''}>Send</Button>
        </div>
        {thread.scenarioId === null && from === 'customer' && (
          <p {...stylex.props(s.hint)}>{props.as === undefined ? 'Ava is a real AI here. Please don’t type private details.' : 'This is a demo. Anyone can sign in as a broker and read this chat, so please don’t type anything private.'}</p>
        )}
        {tries.length > 0 && (
          <div {...stylex.props(s.tries)}>
            <span {...stylex.props(s.hint)}>Or tap one:</span>
            {tries.map((text) => (
              <Button key={text} disabled={sending} onClick={() => void deliver(text, false)}>{text}</Button>
            ))}
          </div>
        )}
      </form>
    </Card>
  )
}
