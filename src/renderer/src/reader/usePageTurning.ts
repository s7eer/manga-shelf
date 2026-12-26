import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from 'react'
import { allTurned, asTurn, readTurned, turnAt, withTurn, type Turn } from '../../../shared/turned-pages'
import type { Chapter, Series } from '../../../shared/types'
import { ACTION_NOTICE_MS, dropNotice, showNotice } from '../components/Notices'
import type { NoticeAction } from '../components/notice-action'
import { addressesOf, pageTurns } from '../state/page-turns'
import type { PageReader } from '../translate/page-image'
import { pageUnderMouse, type PageOf } from './mouse-place'

/**
 * What the library knows of turned pages is there before any page of the work is shown. `open`: the chapter that is read, where its address is not
 * the one the library has for it.
 */
export function useKeptTurns(series: Series | undefined, open?: { url: string; chapter: Chapter | undefined }): void {
  const { url, chapter } = open ?? {}
  useMemo(() => {
    if (series) pageTurns.read(series.id, [...addressesOf(series), ...(url && chapter?.turned ? [[url, chapter] as const] : [])])
  }, [series, url, chapter])
  // Whoever is not drawn anew with the reader hears of it before anything is on the screen.
  useLayoutEffect(() => pageTurns.tell())
}

interface Options {
  viewport: RefObject<HTMLElement | null>
  readerOf(chapter: string | null): PageReader | null
  /** The pages that are open, the one that is read first before the other. */
  pages: readonly number[]
  /** A name for a chapter in the edition it is read in, null for the one that is open: Undo still means it when another one is open. */
  nameOf(chapter: string | null): string
  /** Keeps it with the chapter of that name. Answers with the work, or null while the chapter has no place in the library. */
  keep(name: string, pageCount: number, turned: string): string | null
  /** The chapter that is open has a place now. */
  hasPlace: boolean
  /** That page is the one that is meant: it stays on the screen, also when it stands alone now. */
  follow(page: PageOf): void
}

export interface PageTurning {
  /** R: the page under the mouse, or the one that is open; so many quarters to the right. */
  turnOpen(by: 1 | -1): void
  turn(page: PageOf): void
  isTurned(page: PageOf): boolean
  putBack(page: PageOf): void
}

const NOTICE = 'page-turned'
/** The notice about it still stands there. */
const isRecent = (at: number): boolean => Date.now() - at < ACTION_NOTICE_MS

/** Turning the pages that were scanned the wrong way round: one page, and from the notice about it the whole chapter. */
export function usePageTurning(options: Options): PageTurning {
  const latest = useRef(options)
  latest.current = options
  /** Presses on one page that follow each other are one change: Undo takes all of them back. */
  const last = useRef<{ url: string; page: number; before: string; now: string; at: number } | null>(null)

  // Something was turned before the chapter had a place to keep it in.
  const { hasPlace } = options, reader = options.readerOf(null), url = reader?.sourceUrl
  useEffect(() => {
    if (!hasPlace || !reader || !pageTurns.isEarly(reader.sourceUrl)) return
    const turned = readTurned(pageTurns.of(reader.sourceUrl), reader.pageCount)
    if (turned) pageTurns.choose(reader.sourceUrl, turned, latest.current.keep(latest.current.nameOf(null), reader.pageCount, turned))
  }, [hasPlace, url]) // eslint-disable-line react-hooks/exhaustive-deps

  const set = useCallback(({ sourceUrl, pageCount }: PageReader, name: string, turned: string) => {
    pageTurns.choose(sourceUrl, turned, latest.current.keep(name, pageCount, turned))
  }, [])

  const change = useCallback((at: PageOf, turnFrom: (now: Turn) => Turn, words: string) => {
    const reader = latest.current.readerOf(at.chapter)
    if (!reader || at.page < 1 || at.page > reader.pageCount) return
    const { sourceUrl, pageCount } = reader, { page } = at, name = latest.current.nameOf(at.chapter)
    const old = readTurned(pageTurns.of(sourceUrl), pageCount) ?? '', turn = turnFrom(turnAt(old, page)), now = withTurn(old, pageCount, page, turn)
    const goesOn = last.current?.url === sourceUrl && last.current.page === page && last.current.now === old && isRecent(last.current.at)
    const before = goesOn ? last.current!.before : old
    last.current = { url: sourceUrl, page, before, now, at: Date.now() }
    set(reader, name, now)
    latest.current.follow(at)
    // All the way round: there is nothing left to say.
    if (now === before) { dropNotice(NOTICE); return }
    const undo = (value: string): NoticeAction => ({ label: 'Undo', run: () => { last.current = null; set(reader, name, value) } })
    const all = allTurned(pageCount, turn)
    const whole: NoticeAction = { label: 'Whole chapter', run: () => {
      last.current = null
      set(reader, name, all)
      showNotice(turn ? 'All pages rotated.' : 'All pages put back.', [undo(now)], NOTICE)
    } }
    showNotice(words, [...(all === now ? [] : [whole]), undo(before)], NOTICE)
  }, [set])

  return useMemo(() => {
    const turn = (page: PageOf, by: 1 | -1 = 1): void => change(page, (now) => asTurn(now + by), 'Page rotated.')
    return {
      turn,
      turnOpen(by) {
        const { viewport, pages, readerOf } = latest.current
        // Whoever goes on turning means the same page, also when its neighbour is back beside it.
        const again = last.current && isRecent(last.current.at) && last.current.url === readerOf(null)?.sourceUrl && pages.includes(last.current.page) ? last.current.page : pages[0]
        const meant = pageUnderMouse(viewport.current) ?? (again ? { page: again, chapter: null } : null)
        if (meant) turn(meant, by)
      },
      isTurned: ({ page, chapter }) => { const reader = latest.current.readerOf(chapter); return !!reader && pageTurns.at(reader.sourceUrl, page) > 0 },
      putBack: (page) => change(page, () => 0, 'Page put back.')
    }
  }, [change])
}
