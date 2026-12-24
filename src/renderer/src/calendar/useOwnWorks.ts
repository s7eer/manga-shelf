/** The person's own works, each with its AniList entry as soon as that is known. */
import { useEffect, useMemo, useState } from 'react'
import { nameKey } from '../../../shared/title-key'
import { lookupNumbers, lookupTitle } from '../../../shared/web-series'
import { sameWork } from '../home/key-art'
import { useCalendarSnapshot } from '../state/calendar'
import { hasBackend, useLibrary } from '../state/library'
import { byName, ownWorks, type OwnWork } from './own-works'

/** What AniList was asked for by name since the start, by the work's key. The main process keeps its answers for a week. */
const named = new Map<string, number | null>()

/** The works as they are known at this moment, also outside of a component. */
export const ownWorksNow = (library: Parameters<typeof ownWorks>[0]): OwnWork[] => ownWorks(library, named)

/** From the library, from the famous works by its name, or, with `ask`, from AniList itself, one after the other. */
export function useOwnWorks(ask: boolean): OwnWork[] {
  const { library } = useLibrary()
  const known = useCalendarSnapshot()?.works
  const [turn, again] = useState(0)
  const works = useMemo(() => {
    const names = byName(known ?? [])
    return ownWorksNow(library).map((work) => {
      const id = work.id ?? work.names.map((name) => names.get(nameKey(name))).find((found) => found !== undefined)
      return id === undefined || id === work.id ? work : { ...work, id }
    })
  }, [library.series, library.followed, known, turn]) // eslint-disable-line react-hooks/exhaustive-deps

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
