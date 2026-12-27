import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { buildSteps, isTogether, keepTogether, shiftPairs, stepIndexForPage, type Step, type StepOptions } from '../../../shared/spreads'

interface Options extends Omit<StepOptions, 'pairedFrom'> {
  /** The open chapter, and which edition of it. */
  chapter: string
  /** 0 while nothing is known of it. */
  pageCount: number
  /** As the pages are seen: one that is turned by a quarter can be wide. */
  wide: ReadonlySet<number>
  /** How they are turned. Whoever turns a page wants to see at once how they lie then. */
  turned?: string
  /** The page that is open; behind the last one it is the card of the end. */
  page: number
  goTo(page: number): void
  /** Its pages are on the screen. Until then they may still find their places. */
  shown: boolean
  /** Where its pairs were shifted, as it is kept with the chapter; undefined while the chapter is not kept anywhere. */
  kept: readonly number[] | undefined
  keep(pairedFrom: number[]): void
}

export interface Pairs {
  steps: Step[]
  /** The next page is shown as it lay in these steps: a turn was drawn from them, whatever has become known meanwhile. */
  goBy(steps: readonly Step[]): void
  /** Shift the pairs by one, here in this chapter. The page that is read first stays on the screen. */
  shift(): void
}

const NONE: readonly number[] = []

/**
 * What lies side by side in the open chapter. More becomes known while somebody reads (a double page further on, the margins
 * of a page), and nothing they look at moves for it: the pages on the screen stay together until they are turned, and those
 * behind them lie as in the book.
 */
export function usePairs({ chapter, pageCount, wide, turned, page, goTo, shown, kept, keep, mode, offset, rtl, sides, foldCut }: Options): Pairs {
  /** What was shifted before the chapter had a place to keep it in. */
  const [early, setEarly] = useState<{ chapter: string; pairedFrom: number[] } | null>(null)
  const pairedFrom = kept ?? (early?.chapter === chapter ? early.pairedFrom : NONE)
  const options = useMemo((): StepOptions => ({ mode, offset, rtl, sides, foldCut, pairedFrom }), [mode, offset, rtl, sides, foldCut, pairedFrom])
  const book = useMemo(() => (pageCount ? buildSteps(pageCount, wide, options) : []), [pageCount, wide, options])

  const [, again] = useState(0)
  /** The steps that somebody moves through, and what a person chose for them: whoever chooses wants to see it at once. */
  const last = useRef<{ look: string; steps: readonly Step[] } | null>(null)
  const look = [chapter, pageCount, mode, offset, rtl, pairedFrom.join(), turned].join('|')
  const before = shown && last.current?.look === look ? last.current.steps : NONE_STEPS
  const here = page <= pageCount ? before[stepIndexForPage(before, page)]?.pages ?? NONE : NONE
  const stays = mode === 'spread' && here.includes(page) && !isTogether(book, here) && !(here.length > 1 && here.some((entry) => wide.has(entry)))
  const together = stays ? here.join() : ''
  const steps = useMemo(() => (together ? keepTogether(book, together.split(',').map(Number), wide) : book), [book, together, wide])
  useLayoutEffect(() => { last.current = shown && steps.length ? { look, steps } : null })

  /** The look being drawn now: a turn that began before somebody turned a page or chose other pairs goes by its old steps no more. */
  const nowLook = useRef(look)
  nowLook.current = look
  const goBy = useCallback((from: readonly Step[]) => { if (last.current && last.current.look === look && nowLook.current === look) last.current = { ...last.current, steps: from } }, [look])

  const latest = useRef({ steps, page, goTo, pageCount, wide, options, kept, keep, chapter })
  latest.current = { steps, page, goTo, pageCount, wide, options, kept, keep, chapter }
  /** The page that stayed at the last shift: whoever presses again and again goes to and fro there, and not back through the chapter. */
  const stayed = useRef('')
  const shift = useCallback(() => {
    const now = latest.current
    if (now.options.mode !== 'spread' || !now.pageCount) return
    const open = Math.min(now.pageCount, Math.max(1, now.page))
    const next = shiftPairs(now.steps, open, now.pageCount, now.wide, now.options)
    if (!next) return
    if (now.page <= now.pageCount && stayed.current !== `${now.chapter}|${now.page}`) {
      const first = now.steps[stepIndexForPage(now.steps, open)].pages[0]
      stayed.current = `${now.chapter}|${first}`
      now.goTo(first)
    }
    // Also when nothing has to be kept: then the pairs on the screen give way to those of the book.
    last.current = null
    again((count) => count + 1)
    if (now.kept) now.keep(next)
    else setEarly({ chapter: now.chapter, pairedFrom: next })
  }, [])
  // The chapter has a place now, for example in the library, where a work comes with its first chapter.
  useLayoutEffect(() => {
    if (!kept || early?.chapter !== chapter) return
    if (early.pairedFrom.length && !kept.length) keep(early.pairedFrom)
    setEarly(null)
  }, [kept, early, chapter, keep])

  return useMemo(() => ({ steps, goBy, shift }), [steps, goBy, shift])
}

const NONE_STEPS: readonly Step[] = []
