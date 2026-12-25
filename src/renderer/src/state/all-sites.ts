/**
 * One search over every site. Sites answer at their own pace, so results grow
 * as they arrive; the same work found on several sites becomes one entry.
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { hasNovels, type SourceId, type SourceInfo } from '../../../shared/sources'
import { mergeResults, type FoundWork, type SiteAnswer } from './all-sites-merge'
import { askEverywhere, findElsewhere, type Asked, type Elsewhere, type WantedWork } from './ask-sites'

export interface AllSitesSearch {
  query: string
  results: FoundWork[]
  asked: number
  answered: number
  /** Sites that answered with at least one work. */
  had: number
  failed: SourceInfo[]
  search(query: string): void
}

const askSite = (only?: 'novel') => (site: SourceId, query: string): Promise<SiteAnswer> =>
  window.mangaShelf.searchSource(site, query, only)
    .then((result): SiteAnswer => (result.ok ? { items: result.value.items } : result.error === 'not-found' ? { items: [] } : { failed: true }))
    .catch((): SiteAnswer => ({ failed: true }))

/** The last search. It goes on while a work is looked at, so coming back shows all that was found meanwhile. */
let last: Asked | null = null
let stop = (): void => {}
const listeners = new Set<() => void>()
const show = (asked: Asked | null): void => {
  last = asked
  for (const listener of listeners) listener()
}
const listen = (listener: () => void): (() => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }

export function useAllSitesSearch(sources: SourceInfo[]): AllSitesSearch {
  const asked = useSyncExternalStore(listen, () => last)
  const able = useMemo(() => sources.filter((source) => source.hasSearch), [sources])
  const search = useCallback((next: string) => {
    const words = next.trim()
    stop()
    show(words ? { queries: [words], answers: {}, settled: 0 } : null)
    if (words) stop = askEverywhere(able, words, askSite(), show)
  }, [able])
  const results = useMemo(() => (asked ? mergeResults(asked.queries, Object.keys(asked.answers) as SourceId[], asked.answers) : []), [asked])
  const answers = Object.values(asked?.answers ?? {})
  return {
    query: asked?.queries[0] ?? '',
    results,
    asked: asked ? able.length : 0,
    answered: asked?.settled ?? 0,
    had: answers.filter((answer) => answer && 'items' in answer && answer.items.length > 0).length,
    failed: able.filter((source) => { const answer = asked?.answers[source.id]; return !!answer && 'failed' in answer }),
    search
  }
}

/** The same work on the other sites, with its chapter list. A novel is only found among novels. */
export function useOtherSites(sources: SourceInfo[], from: SourceId, work: WantedWork): Elsewhere & { state: 'idle' | 'looking' | 'done'; look(): void } {
  const [found, setFound] = useState<Elsewhere>({ places: [], silent: [] })
  const [state, setState] = useState<'idle' | 'looking' | 'done'>('idle')
  const run = useRef(0)
  useEffect(() => () => { run.current++ }, [])
  useEffect(() => { run.current++; setFound({ places: [], silent: [] }); setState('idle') }, [work.title, from])

  const look = (): void => {
    const id = ++run.current
    setFound({ places: [], silent: [] })
    setState('looking')
    const read = (site: SourceId, url: string) => window.mangaShelf.sourceManga(site, url).then((reply) => (reply.ok ? reply.value : null)).catch(() => null)
    // Nobody who has only novels is asked for a comic, nor the other way round.
    const able = sources.filter((source) => source.hasSearch && source.id !== from && (work.novel ? hasNovels(source) : !source.novels))
    void findElsewhere(able, work, askSite(work.novel ? 'novel' : undefined), read, (next) => { if (run.current === id) setFound(next) })
      .finally(() => { if (run.current === id) setState('done') })
  }
  return { ...found, state, look }
}
