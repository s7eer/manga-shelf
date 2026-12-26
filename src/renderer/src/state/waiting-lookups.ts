/**
 * Works whose covers and information nobody has looked for yet: there was no connection when they were added, or the app
 * was closed a moment later. They were never asked about again. Now they are remembered, across starts too, and looked up
 * after the start, when the connection is back, and now and then while a site wants to be left alone.
 */
import { useEffect, useRef, type RefObject } from 'react'
import { isNovel } from '../../../shared/kinds'
import type { Library } from '../../../shared/types'
import { looksUp } from './looks-up'

const KEY = 'manga-shelf:lookups-waiting'
/** The start itself, and the reader who wants to go on at once, come first. */
const AFTER_START_MS = 6_000
const NOW_AND_THEN_MS = 15 * 60_000

/** What is still wanted: everything there is online, or only what AniList says, because the rest was found or chosen by hand. */
export type Wanted = 'all' | 'info'

function waiting(): Record<string, Wanted> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? Object.fromEntries(Object.entries(raw).map(([id, wanted]) => [id, wanted === 'info' ? 'info' : 'all'])) : {}
  } catch {
    return {}
  }
}
function keep(works: Record<string, Wanted>): void {
  try { localStorage.setItem(KEY, JSON.stringify(works)) } catch { /* it is looked up this time, or not at all */ }
}
/** A work that is to be looked up, behind those that wait already: one that always fails holds up none of them. */
export const noteWaiting = (id: string, wanted: Wanted = 'all'): void => { const { [id]: _before, ...others } = waiting(); keep({ ...others, [id]: wanted }) }
/** Somebody has answered, and be it that nobody knows the work. */
export const noteAnswered = (id: string): void => { const { [id]: _answered, ...others } = waiting(); keep(others) }

/** `look`: gets the works that still wait, by what is wanted, and looks them up one after the other. */
export function useWaitingLookups(ready: boolean, library: RefObject<Library>, look: (works: Record<Wanted, string[]>) => void): void {
  const latest = useRef(look)
  latest.current = look
  useEffect(() => {
    if (!ready || !window.mangaShelf) return
    const again = async (): Promise<void> => {
      if (!Object.keys(waiting()).length || !await looksUp()) return
      const { series } = library.current
      const still = Object.entries(waiting()).filter(([id]) => series.some((work) => work.id === id && !isNovel(work)))
      keep(Object.fromEntries(still))
      const of = (wanted: Wanted): string[] => still.flatMap(([id, what]) => (what === wanted ? [id] : []))
      if (still.length) latest.current({ all: of('all'), info: of('info') })
    }
    const start = window.setTimeout(() => void again(), AFTER_START_MS)
    const timer = window.setInterval(() => void again(), NOW_AND_THEN_MS)
    const online = (): void => void again()
    window.addEventListener('online', online)
    return () => { window.clearTimeout(start); window.clearInterval(timer); window.removeEventListener('online', online) }
  }, [ready, library])
}
