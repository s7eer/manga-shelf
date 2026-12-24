import { useEffect, useRef } from 'react'

/** Calls `again` when the network returns, as long as something is `waiting` for it. */
export function useNetworkReturn(waiting: boolean, again: () => void): void {
  const latest = useRef(again)
  latest.current = again
  useEffect(() => {
    if (!waiting) return
    const online = () => latest.current()
    window.addEventListener('online', online)
    return () => window.removeEventListener('online', online)
  }, [waiting])
}
