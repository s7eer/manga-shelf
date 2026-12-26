/** What a press on a strip does: a work of the reader's own goes on, its name and any other work lead to its page, and the right mouse button offers the rest. */
import { useCallback, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import type { FeedPlace, FeedWork } from '../../../shared/feed'
import { nextUpWords } from '../../../shared/next-up'
import type { MenuItem } from '../components/menu-item'
import { PopMenu, type MenuPlace } from '../components/PopMenu'
import { goOnRoute, workRoute } from '../library/work-route'
import { useLibrary } from '../state/library'
import { useNav, type ListedWork } from '../state/nav'
import { useOpenWebChapter } from '../state/web-library'
import type { StripWork } from '../strips/strip-rows'
import type { OwnWork, OwnWorks } from './own-works'

type Place = Pick<FeedPlace, 'sourceId' | 'url'>
export interface Presses {
  /** `work`: what stands on the page of it, so that its own page has a name and a cover at once. */
  openSite(place: Place, work: ListedWork): void
  openStrip(strip: StripWork, event: MouseEvent): void
  openMenu(strip: StripWork, event: MouseEvent): void
  /** The page of a work whose chapter is on its way. */
  opening: string | null
  /** The menu that is open. */
  menu: ReactNode
}

/** `byKey`: the works on the page that are not the reader's own. */
export function usePresses(own: OwnWorks, byKey: ReadonlyMap<string, FeedWork>, nameOf: (site: string) => string): Presses {
  const { openNews } = useLibrary()
  const { navigate } = useNav()
  const openWebChapter = useOpenWebChapter()
  const openSite = useCallback(({ sourceId, url }: Place, { title, thumbnail, kind }: ListedWork) => navigate({ name: 'source-manga', sourceId, url, listed: { title, thumbnail, kind } }), [navigate])

  const [opening, setOpening] = useState<string | null>(null), busy = useRef(false)
  const openOwn = useCallback(async (one: OwnWork): Promise<void> => {
    // On from the reader's own place: a new chapter far ahead of it would tell too much.
    if (one.series && one.next && one.next.step !== 'done') return navigate(goOnRoute(one.series, one.next))
    const chapter = one.news?.chapters[0]
    if (!chapter) return one.series ? navigate(workRoute(one.series)) : openSite(one, one)
    if (one.kind !== 'novel') return navigate({ name: 'source-reader', sourceId: one.sourceId, mangaUrl: one.url, chapterUrl: chapter.url, page: 1 })
    // The reader for novels reads from the library: one that is only followed is noted there first.
    if (busy.current) return
    busy.current = true
    setOpening(one.url)
    const answer = await window.mangaShelf.sourceManga(one.sourceId, one.url).catch(() => null)
    busy.current = false
    setOpening(null)
    if (!answer?.ok || !answer.value.chapters.some(({ url }) => url === chapter.url) || !openWebChapter(answer.value, chapter.url, 1)) openSite(one, one)
  }, [navigate, openSite, openWebChapter])

  const ownOf = useCallback((strip: StripWork) => (strip.key.startsWith('own ') ? own.of(strip.key.slice(4)) : null), [own])
  // As on Home: a picture goes on with the work, its name leads to its page.
  const openStrip = useCallback((strip: StripWork, event: MouseEvent) => {
    const mine = ownOf(strip), work = byKey.get(strip.key)
    if (mine && (event.target as Element).closest('strong')) openSite(mine, mine)
    else if (mine) void openOwn(mine)
    else if (work) openSite(work.places[0], work)
  }, [byKey, ownOf, openOwn, openSite])

  const [asked, setAsked] = useState<{ label: string; at: MenuPlace; items: MenuItem[] } | null>(null)
  const openMenu = useCallback((strip: StripWork, event: MouseEvent) => {
    const mine = ownOf(strip), work = byKey.get(strip.key)
    const items: MenuItem[] = mine
      ? [
          ...(mine.next && mine.next.step !== 'done' ? [{ label: nextUpWords(mine.next), run: () => void openOwn(mine) }] : []),
          { label: 'Open its page', run: () => openSite(mine, mine) },
          ...(mine.news ? [{ label: 'Mark as seen', run: () => openNews(mine.news!.chapters.map(({ url }) => url)) }] : [])
        ]
      // Every site that has it, with the chapter it has come to.
      : (work?.places ?? []).map((place) => ({ label: `${nameOf(place.sourceId)}${place.latestChapter && /^\d/.test(place.latestChapter) ? `, ${place.latestChapter}` : ''}`, run: () => openSite(place, work!) }))
    if (items.length) setAsked({ label: strip.name, at: { x: event.clientX, y: event.clientY }, items })
  }, [byKey, nameOf, openNews, openOwn, openSite, ownOf])
  return { openSite, openStrip, openMenu, opening, menu: asked && <PopMenu label={asked.label} at={asked.at} items={asked.items} onClose={() => setAsked(null)} /> }
}
