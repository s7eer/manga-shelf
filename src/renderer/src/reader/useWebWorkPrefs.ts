import { useCallback, useEffect, useState } from 'react'
import type { ReadingDirection } from '../../../shared/types'

/** Per-work reading settings of the web reader (the library keeps the same two per series). */
export interface WebWorkPrefs {
  direction: ReadingDirection
  /** Shift the spread pairing by one page. */
  offset: boolean
}

const DEFAULTS: WebWorkPrefs = { direction: 'rtl', offset: false }
const KEY_PREFIX = 'manga-shelf.web-work.'

function read(workUrl: string): WebWorkPrefs {
  try {
    const raw = window.localStorage.getItem(KEY_PREFIX + workUrl)
    if (!raw) return DEFAULTS
    const value = JSON.parse(raw) as Partial<WebWorkPrefs>
    return {
      direction: value.direction === 'ltr' ? 'ltr' : 'rtl',
      offset: value.offset === true
    }
  } catch {
    return DEFAULTS
  }
}

/**
 * Reading direction and spread offset for one web work. A library series keeps
 * these on the series itself; web works are not in the library, so they are
 * remembered in this window's storage, keyed by the work's URL. Right to left
 * by default, like a new library series.
 */
export function useWebWorkPrefs(workUrl: string): [WebWorkPrefs, (patch: Partial<WebWorkPrefs>) => void] {
  const [prefs, setPrefs] = useState<WebWorkPrefs>(() => read(workUrl))
  useEffect(() => { setPrefs(read(workUrl)) }, [workUrl])
  const update = useCallback((patch: Partial<WebWorkPrefs>) => {
    setPrefs((old) => {
      const next = { ...old, ...patch }
      try {
        window.localStorage.setItem(KEY_PREFIX + workUrl, JSON.stringify(next))
      } catch {
        // Storage can be unavailable; the setting still applies for this visit.
      }
      return next
    })
  }, [workUrl])
  return [prefs, update]
}
