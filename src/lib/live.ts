import { useEffect, useRef, useState } from 'react'

export type Connection = 'connecting' | 'live' | 'offline'
export interface Change {
  readonly threadId: string | null
  readonly version: number | null
}

/** Listens for changes made elsewhere, such as Ava finishing a reply. */
export function useLiveUpdates(onChange: (change: Change) => void, url = '/api/events', onReconnect?: () => void): Connection {
  const [connection, setConnection] = useState<Connection>('connecting')
  const latest = useRef({ onChange, onReconnect })
  useEffect(() => {
    latest.current = { onChange, onReconnect }
  })
  useEffect(() => {
    const source = new EventSource(url)
    let before = false
    source.addEventListener('ready', () => {
      setConnection('live')
      // Something may have changed while the connection was down.
      if (before) latest.current.onReconnect?.()
      before = true
    })
    source.addEventListener('changed', (event) => latest.current.onChange(JSON.parse(event.data as string) as Change))
    source.addEventListener('error', () => setConnection('offline'))
    return () => source.close()
  }, [url])
  return connection
}
