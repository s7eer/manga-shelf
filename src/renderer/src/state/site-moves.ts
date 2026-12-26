/**
 * A site that has another address (shared/site-moves.ts) takes along what is followed and read there: in the library, and on the pages
 * on the way back. While the app starts, the main process does that to the library itself.
 */
import { useCallback, useEffect } from 'react'
import { movedUrl } from '../../../shared/site-moves'
import type { SourceId } from '../../../shared/sources'
import { showNotice } from '../components/Notices'
import { doneWords } from '../sites/list-words'
import { forgetSite } from '../sites/site-pages'
import { useLibrary } from './library'
import { useNav, type Route } from './nav'
import { whenTaken } from './site-lists'

/** Without `former` addresses somebody has typed the new one, and it is everything of the site that goes along. */
interface Moved {
  id: SourceId
  baseUrl: string
  former?: string[]
}

function movedRoute(route: Route, { id, baseUrl, former }: Moved): Route {
  const at = (url: string): string => movedUrl(url, baseUrl, former)
  if (route.name === 'source-manga' && route.sourceId === id) return { ...route, url: at(route.url) }
  if (route.name === 'source-reader' && route.sourceId === id) return { ...route, mangaUrl: at(route.mangaUrl), chapterUrl: at(route.chapterUrl) }
  return route
}

export function useGoAlong(): (moves: readonly Moved[]) => void {
  const { goAlong, moveFollowedSite } = useLibrary()
  const { rewrite } = useNav()
  return useCallback((moves) => {
    if (!moves.length) return
    for (const { id, baseUrl, former } of moves) {
      forgetSite(id)
      if (!former) moveFollowedSite(id, baseUrl)
    }
    const known = moves.flatMap(({ id, baseUrl, former }) => (former ? [{ id, baseUrl, former }] : []))
    if (known.length) goAlong(known)
    rewrite((route) => moves.reduce(movedRoute, route))
  }, [goAlong, moveFollowedSite, rewrite])
}

/** Used once, by the app: sites are taken out of a list also while somebody has gone on to another page. */
export function useListedSites(): void {
  const goAlong = useGoAlong()
  useEffect(() => whenTaken(({ taken, moves, changed, error }, { rows, states }, isWatched) => {
    for (const id of taken) forgetSite(id)
    goAlong(moves)
    // What a site listed so far was read in the way it had before.
    if (changed?.length) void window.mangaShelf.refreshFeed(changed).catch(() => undefined)
    if (!isWatched) showNotice([doneWords(rows, states), error].filter(Boolean).join(' '))
  }), [goAlong])
}
