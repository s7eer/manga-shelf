import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { wasSeen, withSides } from '../../../shared/page-sides'
import { hasDoublePage } from '../../../shared/spreads'
import { AbortedRender, pageRenderer } from '../pdf/renderer'
import { LOOK_HEIGHT, LOOK_WIDTH, seenSides } from '../pdf/page-sides'
import { isLight } from '../state/light'
import type { ChapterInfo } from './useChapter'

/** The first pages come first, and what is drawn ahead of them. */
const LOOK_AFTER_MS = 400
/** The page was turned: that goes before. */
const AGAIN_MS = 150
/** So many pages are looked at in one chapter; the others tell when they are drawn. */
const MOST = 60
const MOST_LIGHT = 12
/** Something was seen: it is written down once it has been quiet for so long. */
const KEEP_AFTER_MS = 1200

const never = (): (() => void) => () => {}
const none = (): number => 0

interface Options {
  info: ChapterInfo | null
  /** What is kept with the chapter, as long as it has as many pages as then. */
  kept: string | undefined
  /** Two pages lie side by side. Otherwise nobody has to know it. */
  pairs: boolean
  /** The first ones are on the screen. */
  shown: boolean
  /** The page that is open. */
  page: number
  keep(sides: string): void
}

/**
 * On which side of the book the pages of a chapter of files lay, as far as their margins say it (shared/page-sides.ts).
 * Pages tell it when they are drawn. Those further on are looked at as well, small and only while nothing else is drawn,
 * and never before the first ones are on the screen. A slow PC is spared that where a double page tells how the others lie.
 */
export function useFileSides({ info, kept, pairs, shown, page, keep }: Options): string | undefined {
  const version = useSyncExternalStore(pairs ? seenSides.subscribe : never, pairs ? seenSides.version : none)
  const url = info?.url
  const pageCount = info?.pageCount ?? 0
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` stands for what was seen.
  const sides = useMemo(() => (url && pageCount ? withSides(kept, pageCount, seenSides.of(url)) : undefined), [kept, url, pageCount, version])

  const latest = useRef({ sides, page })
  latest.current = { sides, page }

  const wide = info?.wide
  const looks = pairs && shown && !!info?.complete && !!wide && !(isLight() && hasDoublePage(pageCount, wide))
  useEffect(() => {
    if (!looks || !url || !wide) return
    let gone = false
    const nap = (ms: number): Promise<void> => new Promise((done) => { window.setTimeout(done, ms) })
    void (async () => {
      await nap(LOOK_AFTER_MS)
      const tried = new Set<number>()
      const most = Math.min(pageCount, isLight() ? MOST_LIGHT : MOST)
      while (!gone && tried.size < most) {
        const { sides: known, page: open } = latest.current
        // What comes next is wanted first, and then what lies behind.
        const next = Array.from({ length: pageCount }, (_, index) => (index + Math.max(1, open) - 1) % pageCount + 1).find((entry) => !tried.has(entry) && !wide.has(entry) && !wasSeen(known, entry) && !seenSides.of(url).has(entry))
        if (next === undefined) return
        if (pageRenderer.isBusy()) { await nap(AGAIN_MS); continue }
        try {
          (await pageRenderer.small(url, next, LOOK_WIDTH, LOOK_HEIGHT)).width = 0
          tried.add(next)
        } catch (error) {
          if (error instanceof AbortedRender) await nap(AGAIN_MS)
          else tried.add(next)
        }
      }
    })()
    return () => { gone = true }
  }, [looks, url, pageCount, wide])

  /** What was seen and not written down yet, for whoever leaves the chapter before that. */
  const untold = useRef<{ url: string; tell(): void } | null>(null)
  const isNews = pairs && !!sides && sides !== kept && /[LR-]/.test(sides)
  useEffect(() => {
    if (untold.current && untold.current.url !== url) untold.current.tell()
    if (!isNews || !url) return
    const tell = (): void => { untold.current = null; keep(sides) }
    untold.current = { url, tell }
    const timer = window.setTimeout(tell, KEEP_AFTER_MS)
    return () => window.clearTimeout(timer)
  }, [url, isNews, sides, keep])
  useEffect(() => () => untold.current?.tell(), [])
  return sides
}
