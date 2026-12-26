/**
 * Sites that have another address (shared/site-moves.ts). The main process tells when a new list of sites is there, and it
 * counts as soon as nobody is in the middle of a chapter: also in a reader whose chapter did not come, which opens it anew
 * then, and when somebody asks for a chapter once more. The window goes along: what is followed and read there, and the pages
 * on the way back. While the app starts, the main process does that to the library itself.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { movedUrl, type SiteMove } from '../../../shared/site-moves'
import type { Library } from '../../../shared/types'
import { forgetSite } from '../sites/site-pages'
import { sayLastWords } from './last-words'
import { hasBackend, useLibrary } from './library'
import { isReading, useNav, type Route } from './nav'

function movedRoute(route: Route, { id, baseUrl, former }: SiteMove): Route {
  const at = (url: string): string => movedUrl(url, baseUrl, former)
  if (route.name === 'source-manga' && route.sourceId === id) return { ...route, url: at(route.url) }
  if (route.name === 'source-reader' && route.sourceId === id) return { ...route, mangaUrl: at(route.mangaUrl), chapterUrl: at(route.chapterUrl) }
  return route
}

/** The same reader where somebody is in it now: the place it has just kept. Of a work whose site stays where it is it is not asked. */
function atPlace(route: Route, { series, progress }: Library, moves: readonly SiteMove[]): Route {
  const work = series.find((one) => (route.name === 'novel' ? one.id === route.seriesId : route.name === 'source-reader' && one.web?.url === route.mangaUrl))
  const place = work && moves.some(({ id }) => id === work.web?.sourceId) ? progress[work.id] : undefined
  const chapter = work?.chapters.find(({ key }) => key === place?.chapterKey)
  if (!place || !chapter) return route
  return route.name === 'novel' ? { ...route, chapterKey: chapter.key, paragraph: place.page }
    : route.name === 'source-reader' ? { ...route, chapterUrl: chapter.file, page: place.page } : route
}

/** Readers that have nothing to show. */
let empty = 0
const listeners = new Set<() => void>()
const listen = (listener: () => void): (() => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
function count(by: 1 | -1): void {
  empty += by
  for (const listener of listeners) listener()
}

/** Said by a reader: its chapter did not come, and nothing else is there to be read. */
export function useEmptyReader(isEmpty: boolean): void {
  useEffect(() => {
    if (!isEmpty) return
    count(1)
    return () => count(-1)
  }, [isEmpty])
}

let askAgain = (): void => {}
/** "Try again" was pressed for the next chapter, under one that is there: a list that waits counts now, and the reader opens anew where it was. */
export const triedAgain = (): void => askAgain()

/** Used once, by the app. */
export function useSiteMoves(): void {
  const { library, ready, goAlong } = useLibrary()
  const { entry, rewrite } = useNav()
  /** From the beginning: one can have come before anybody listened. */
  const [waits, setWaits] = useState(true)
  const isEmpty = useSyncExternalStore(listen, () => empty > 0)
  const isFree = ready && (isEmpty || !isReading(entry.route))

  const latest = useRef(library)
  latest.current = library

  /** `isOpen`: somebody is reading. The reader keeps its place first, and goes on there. */
  const take = useCallback((isOpen: boolean): void => {
    setWaits(false)
    void window.mangaShelf.takeSiteList().then((moves) => {
      if (!moves.length) return
      if (isOpen) sayLastWords()
      const before = latest.current
      for (const { id } of moves) forgetSite(id)
      goAlong(moves)
      rewrite((route) => moves.reduce(movedRoute, isOpen ? atPlace(route, before, moves) : route))
    }).catch((error) => console.error('The new list of sites could not be used', error))
  }, [goAlong, rewrite])

  useEffect(() => (hasBackend() ? window.mangaShelf.onSiteList(() => setWaits(true)) : undefined), [])
  useEffect(() => { if (waits && isFree && hasBackend()) take(false) }, [waits, isFree, take])
  useEffect(() => {
    askAgain = () => { if (waits && ready && hasBackend()) take(true) }
    return () => { askAgain = () => {} }
  }, [waits, ready, take])
}
