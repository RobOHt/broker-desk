import * as stylex from '@stylexjs/stylex'
import { useState, type FormEvent, type KeyboardEvent } from 'react'
import type { BrokerId, ThreadView } from '../../domain/model'
import { Button, Card, TextArea } from '../ui'

const s = stylex.create({
  form: { display: 'flex', flexDirection: 'column', gap: 10 },
  tries: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  hint: { margin: 0, fontSize: 14 },
})

export function Composer(props: {
  as: 'customer' | 'broker'
  view: ThreadView
  acting: BrokerId
  onCustomer: (body: string) => Promise<boolean>
  onBroker: (body: string) => Promise<boolean>
}) {
  const { thread } = props.view
  const from = props.as
  const [body, setBody] = useState('')
  const [sending, setSending] = useState(false)
  const inCharge = thread.state._tag === 'BrokerHandling' && thread.state.brokerId === props.acting
  const allowed = from === 'customer' || inCharge

  const deliver = async (text: string, typed: boolean) => {
    if (!allowed || sending || text.trim() === '') return
    setSending(true)
    if (typed) setBody('')
    const ok = await (from === 'customer' ? props.onCustomer(text) : props.onBroker(text))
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
  // Ideas for an empty chat, or one tap to confirm.
  const isNew = !props.view.messages.some((m) => m.sender === 'customer')
  const tries =
    from !== 'customer'
      ? []
      : codeSent
        ? [`YES ${code}`, 'Never mind']
        : isNew
          ? ['I moved to a new place', 'I bought a new car', 'I need proof of insurance', 'Can I talk to a broker?']
          : []

  return (
    <Card title={from === 'broker' ? 'Reply as the broker' : 'Your message'}>
      <form onSubmit={send} {...stylex.props(s.form)}>
        <TextArea label="Message" rows={2} maxLength={1000} value={body} enterKeyHint="send" onKeyDown={onKeyDown} onChange={(e) => setBody(e.target.value)} />
        {!allowed && <p {...stylex.props(s.hint)}>Take over the chat first.</p>}
        <div>
          <Button type="submit" disabled={!allowed || sending || body.trim() === ''}>Send</Button>
        </div>
        {isNew && from === 'customer' && <p {...stylex.props(s.hint)}>This is an early version. Anyone can sign in as a broker and read this chat, so please don’t type anything private.</p>}
        {tries.length > 0 && (
          <div {...stylex.props(s.tries)}>
            {tries.map((text) => (
              <Button key={text} disabled={sending} onClick={() => void deliver(text, false)}>{text}</Button>
            ))}
          </div>
        )}
      </form>
    </Card>
  )
}
