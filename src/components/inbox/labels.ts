import type { Broker, Channel, ThreadState } from '../../domain/model'
import type { Tone } from '../ui'

export const CHANNELS: Record<Channel, string> = { web: 'Web chat', imessage: 'iMessage', sms: 'SMS', email: 'Email', phone: 'Phone call (as text)' }

export function whoIsInCharge(state: ThreadState, brokers: ReadonlyArray<Broker>): { name: string; detail: string; tone: Tone } {
  switch (state._tag) {
    case 'AvaHandling':
      return { name: 'Ava', detail: 'Ava can answer.', tone: 'accent' }
    case 'BrokerHandling':
      return {
        name: brokers.find((b) => b.id === state.brokerId)?.name ?? 'A broker',
        detail: 'Ava can’t send anything.',
        tone: 'broker',
      }
    case 'NeedsBroker':
      return { name: 'Waiting for a broker', detail: 'Ava stopped. A person has to take it from here.', tone: 'warn' }
    case 'OptedOut':
      return { name: 'Nobody', detail: 'The customer said STOP. No messages can be sent.', tone: 'bad' }
  }
}
