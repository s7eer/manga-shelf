/** The next chapters of what is being read on sites, as far as they are here already. The main process gets them (main/keep-ahead.ts). */
import { useEffect, useState } from 'react'
import type { AheadState } from '../../../shared/keep-ahead'
import { hasBackend } from './library'

/** Null until the main process has answered. */
export function useKeepAhead(): AheadState | null {
  const [state, setState] = useState<AheadState | null>(null)
  useEffect(() => {
    if (!hasBackend()) return
    let left = false
    const off = window.mangaShelf.onKeepAhead(setState)
    void window.mangaShelf.getKeepAhead().then((now) => { if (!left) setState(now) }).catch(() => undefined)
    return () => { left = true; off() }
  }, [])
  return state
}
