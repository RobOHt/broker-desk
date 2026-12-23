import { useEffect, useRef, useState } from 'react'

export type Connection = 'connecting' | 'live' | 'offline'
export interface Change {
  readonly threadId: string | null
  readonly version: number | null
}

/** Listens for changes made elsewhere, such as Ava finishing a reply. */
export function useLiveUpdates(onChange: (change: Change) => void): Connection {
  const [connection, setConnection] = useState<Connection>('connecting')
  const latest = useRef(onChange)
  useEffect(() => {
    latest.current = onChange
  })
  useEffect(() => {
    const source = new EventSource('/api/events')
    source.addEventListener('ready', () => setConnection('live'))
    source.addEventListener('changed', (event) => latest.current(JSON.parse(event.data as string) as Change))
    source.addEventListener('error', () => setConnection('offline'))
    return () => source.close()
  }, [])
  return connection
}
