import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Progress, Series, Spot } from '../../../shared/types'
import { wayBack, type WayBack } from '../../../shared/way-back'
import { isSamePlace, Whereabouts, type Manner } from '../../../shared/whereabouts'
import type { PageView } from '../../../shared/work-view'
import { readSet, useLibrary } from '../state/library'

export interface ReadingPlace {
  /** This is on the screen. It is written into the library with `keep`. `percent`: what the reader itself says of it, where it counts so. */
  at(spot: Spot, percent?: number): void
  /** Write the place down, unless somebody is only looking around: then it stays as it is. */
  keep(): void
  /** Somebody goes to a chapter, or without one to another part of this one. Called before anything is shown there. */
  jump(chapterKey?: string): void
  failed(chapterKey: string): void
  /** This chapter is turned on into, and may still be on its way: the way back is named from there. */
  turnedTo(chapterKey?: string): void
  /** So many windows went by, downwards. */
  scrolled(windows: number): void
  /** The chapter was read to its end. */
  finished(chapterKey: string): void
  /** Where a chapter opens that is chosen in a list: where reading stopped in it, if the way back leads there. */
  openAt(chapterKey: string): Spot | null
  /** The way back, while there is one. */
  back: WayBack | null
}

const placeName = ({ chapterKey, page, share = 0 }: Spot): string => `${page} ${share} ${chapterKey}`

export const mannerOf = ({ mode, strip }: Pick<PageView, 'mode' | 'strip'>): Manner => (mode !== 'vertical' ? 'turned' : strip ? 'strip' : 'scrolled')

/**
 * The place of the work that is open, for all three readers: what the library keeps of it, and the way back to it
 * (shared/whereabouts.ts has the rules). A work that is not in the library yet has none.
 */
export function useWhereabouts(series: Series | undefined, manner: Manner): ReadingPlace {
  const { library, setProgress } = useLibrary()
  const id = series?.id
  const list = id && library.read[id]
  const read = useMemo(() => (id ? readSet(library, id) : new Set<string>()), [id, list]) // eslint-disable-line react-hooks/exhaustive-deps
  const latest = useRef({ series, library, read, manner })
  latest.current = { series, library, read, manner }

  const known = useRef<{ id: string; where: Whereabouts } | null>(null)
  const [back, setBack] = useState<WayBack | null>(null)
  const offered = useRef<Spot | null>(null)
  const here = useRef('')
  const written = useRef<Omit<Progress, 'updatedAt'> | null>(null)
  /** What the reader said of the places it showed, by placeName. */
  const percents = useRef(new Map<string, number>())

  /** Begins with the place the library had when the reader opened. */
  const now = useCallback((): Whereabouts | null => {
    const { series: work, library: from, manner: by } = latest.current
    if (!work) return null
    if (known.current?.id !== work.id) {
      const reading = () => ({ work: latest.current.series ?? work, read: latest.current.read })
      known.current = { id: work.id, where: new Whereabouts(from.progress[work.id], reading, by) }
    }
    known.current.where.manner = by
    return known.current.where
  }, [])

  /** Say anew where the way leads. While a strip runs this is asked on every frame, so nothing is worked out unless it is another place. */
  const say = useCallback((again = false) => {
    const { series: work, read: done, manner: by } = latest.current
    const offer = known.current?.where.offer ?? null
    if (offer === offered.current && !again) return
    offered.current = offer
    const way = offer && work ? wayBack(work, offer, done, { chapterKey: here.current, manner: by, percent: percents.current.get(placeName(offer)) }) : null
    setBack((old) => (JSON.stringify(old) === JSON.stringify(way) ? old : way))
  }, [])
  // Pages were counted, or the reader shows them in another way: the same place has other words.
  useEffect(() => say(true), [series?.chapters, read, manner, say])

  const turnedTo = useCallback((chapterKey?: string) => {
    if (chapterKey) here.current = chapterKey
    say(true)
  }, [say])

  const actions = useMemo(() => ({
    turnedTo,
    at(spot: Spot, percent?: number): void {
      if (percent !== undefined) percents.current.set(placeName(spot), percent)
      const moved = here.current !== spot.chapterKey
      here.current = spot.chapterKey
      now()?.at(spot, performance.now())
      say(moved)
    },
    keep(): void {
      const { series: work, library: from } = latest.current
      const where = now()
      const place = where?.kept
      if (!work || !place) return
      const old = from.progress[work.id]
      const isThere = !!old && isSamePlace(old, place)
      // Written already, and something else has changed it since: that stands, or a reader that closes would put the old place back.
      if (!isThere && written.current && isSamePlace(written.current, place)) return
      if (where.isLooking && isThere) return
      written.current = place
      setProgress(work.id, place)
    },
    jump(chapterKey?: string): void {
      now()?.jump(chapterKey)
      turnedTo(chapterKey)
    },
    failed(chapterKey: string): void {
      now()?.failed(chapterKey)
      say(true)
    },
    scrolled(windows: number): void {
      now()?.scrolled(windows, performance.now())
      say()
    },
    finished(chapterKey: string): void {
      now()?.finished(chapterKey)
      say()
    },
    openAt: (chapterKey: string): Spot | null => now()?.openAt(chapterKey) ?? null
  }), [now, say, turnedTo, setProgress])
  return useMemo(() => ({ ...actions, back }), [actions, back])
}
