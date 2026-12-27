/** The next chapters of what is being read on sites, as far as they are here already. The main process gets them (main/keep-ahead.ts). */
import { useEffect, useState } from 'react'
import type { AheadState } from '../../../shared/keep-ahead'
import { firstReading } from './first-reading'
import { hasBackend } from './library'

/** Null until the main process has answered. */
export function useKeepAhead(): AheadState | null {
  const [state, setState] = useState<AheadState | null>(null)
  useEffect(() => {
    if (!hasBackend()) return
    const reading = firstReading(setState)
    const off = window.mangaShelf.onKeepAhead(reading.heard)
    void window.mangaShelf.getKeepAhead().then(reading.answered).catch(() => undefined)
    return () => { reading.stop(); off() }
  }, [])
  return state
}
