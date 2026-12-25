/** The person's own works, each with its AniList entry as soon as that is known. */
import { useEffect, useMemo, useState } from 'react'
import type { CalendarWork } from '../../../shared/calendar/work'
import { lookupNumbers, lookupTitle } from '../../../shared/web-series'
import { sameWork } from '../home/key-art'
import { calendarNow, useCalendarSnapshot } from '../state/calendar'
import { isGone } from '../state/gone-pages'
import { hasBackend, useLibrary } from '../state/library'
import { isSiteThere, useSourceList } from '../state/sources'
import { identified, ownWorks, type OwnWork } from './own-works'

const NONE: readonly CalendarWork[] = []

/** What AniList was asked for by name since the start, by the work's key. The main process keeps its answers for a week. */
const named = new Map<string, number | null>()

/** The works as they are known at this moment, also outside of a component: the page and the bells go by the same. */
export const ownWorksNow = (library: Parameters<typeof ownWorks>[0]): OwnWork[] => identified(ownWorks(library, named, (site, page) => isSiteThere(site) && !isGone(page)), calendarNow()?.works ?? NONE)

/** From the library, from the famous works by its name, or, with `ask`, from AniList itself, one after the other. */
export function useOwnWorks(ask: boolean): OwnWork[] {
  const { library } = useLibrary()
  const known = useCalendarSnapshot()?.works
  const { sources } = useSourceList()
  const [turn, again] = useState(0)
  const works = useMemo(() => ownWorksNow(library), [library.series, library.followed, known, sources, turn]) // eslint-disable-line react-hooks/exhaustive-deps

  const strangers = works.filter(({ key, id, kept }) => id === null && kept && !named.has(key))
  const waiting = strangers.map(({ key }) => key).join('\n')
  useEffect(() => {
    if (!ask || !waiting || !hasBackend()) return
    let gone = false
    void (async () => {
      for (const { key, series, names } of strangers) {
        const query = series ? { title: lookupTitle(series), chapterNumbers: lookupNumbers(series) } : { title: names.at(-1)! }
        const found = await window.mangaShelf.lookupAniList(query).catch(() => null)
        // No answer is no answer: asked again the next time the page is opened.
        if (gone || !found?.ok) return
        named.set(key, (found.value.match ?? sameWork(names, found.value.candidates))?.id ?? null)
      }
      again((count) => count + 1)
    })()
    return () => { gone = true }
  }, [ask, waiting]) // eslint-disable-line react-hooks/exhaustive-deps
  return works
}
