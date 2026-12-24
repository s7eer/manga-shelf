import { useCallback, useEffect, useRef, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { beforeLastSave } from '../state/last-words'
import type { StripApi } from './ChapterStrip'
import { roundShare, type Place } from './strip-math'

/** The place is kept once the strip has rested this long. */
const REST_MS = 900
/** Somebody who reads on without a pause loses no more than this when the PC goes off. Every change writes the whole library, so not more often. */
const EVERY_MS = 8000

interface Options {
  strip: RefObject<StripApi | null>
  /** A chapter is read downwards. In another view the pages say themselves where reading is. */
  downwards: boolean
  /** Write it into the library. False while the chapter is not in there: the place is offered again. */
  save(chapter: string, place: { page: number; share?: number }): boolean
}

export interface StripPlace {
  /** The strip says where it is, and whether it rests there. */
  tell(at: Place, resting: boolean): void
  /** Write it down now. */
  keep(): void
  /** How far down this page the strip was when it was left for another view. */
  shareOf(chapter: string, page: number): number | undefined
}

/**
 * Keeps the place in a strip: when it has come to rest, now and then while somebody reads on, when the reader is left
 * and when the window closes.
 */
export function useStripPlace({ strip, downwards, save }: Options): StripPlace {
  const latest = useRef(save)
  latest.current = save
  /** The last place that was told; what is still to be kept of it when the strip is gone; and what is in the library. */
  const told = useRef<Place | null>(null)
  const waiting = useRef<Place | null>(null)
  const kept = useRef('')
  const timer = useRef(0)

  const keep = useCallback(() => {
    window.clearTimeout(timer.current)
    // On screen the strip knows it better than its last word was.
    const at = strip.current?.place() ?? waiting.current
    if (!at) return
    const share = roundShare(at.share)
    const mark = `${at.chapter}#${at.page}#${share}`
    if (mark !== kept.current && latest.current(at.chapter, { page: at.page, ...(share ? { share } : {}) })) kept.current = mark
  }, [strip])

  // Before the effect below: when the reader is left, the last place is kept and only then forgotten.
  useEffect(() => {
    const closing = beforeLastSave(() => flushSync(keep))
    return () => {
      closing()
      keep()
    }
  }, [keep])
  useEffect(() => {
    if (!downwards) return
    const every = window.setInterval(keep, EVERY_MS)
    return () => {
      window.clearInterval(every)
      window.clearTimeout(timer.current)
      waiting.current = null
      kept.current = ''
    }
  }, [downwards, keep])

  const tell = useCallback((at: Place, resting: boolean) => {
    told.current = waiting.current = at
    window.clearTimeout(timer.current)
    if (resting) timer.current = window.setTimeout(keep, REST_MS)
  }, [keep])
  const shareOf = useCallback((chapter: string, page: number) => (told.current?.chapter === chapter && told.current.page === page ? told.current.share : undefined), [])
  return { tell, keep, shareOf }
}
