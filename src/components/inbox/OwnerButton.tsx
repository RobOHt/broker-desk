import type { Broker, BrokerId, ThreadState } from '../../domain/model'
import { Button } from '../ui'

export interface OwnerActions {
  readonly brokers: ReadonlyArray<Broker>
  readonly acting: BrokerId
  readonly onTakeOver: () => void
  readonly onHandBack: () => void
}

/** Take the chat, or give it back. Nothing to press once the customer opted out. */
export function OwnerButton({ state, brokers, acting, onTakeOver, onHandBack }: OwnerActions & { state: ThreadState }) {
  if (state._tag === 'OptedOut') return null
  if (state._tag === 'BrokerHandling' && state.brokerId === acting) return <Button onClick={onHandBack}>Give back to Ava</Button>
  const me = brokers.find((b) => b.id === acting)
  return (
    <Button kind="primary" onClick={onTakeOver}>
      Take over as {me?.name.split(' ')[0]}
    </Button>
  )
}
