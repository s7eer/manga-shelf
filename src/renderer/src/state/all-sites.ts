/**
 * One search over every site. Sites answer at their own pace, so results grow
 * as they arrive; the same work found on several sites becomes one entry.
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { SourceId, SourceInfo } from '../../../shared/sources'
import type { FoundWork, SiteAnswer } from './all-sites-merge'
import { findElsewhere, type Elsewhere, type WantedWork } from './ask-sites'
import { SearchPage } from './search-page'

export interface AllSitesSearch {
  /** Which search this is, also when the same words are typed again. */
  turn: number
  query: string
  results: FoundWork[]
  /** The work that stands large; null while none is clear, or where none has the name. */
  best: FoundWork | null
  /** The others, in the order they stand in. */
  others: FoundWork[]
  /** Everything has its place: what comes later stands behind the rest. */
  still: boolean
  asked: number
  answered: number
  /** Sites that answered with at least one work. */
  had: number
  failed: SourceInfo[]
  /** Sites that are still being asked. */
  waiting: SourceInfo[]
  search(query: string): void
  /** Asks the sites that did not answer once more. */
  again(): void
  /** Another work stands large. */
  choose(key: string): void
  /** Nothing changes its place from now on. */
  hold(): void
  /** The page of a work is explicit: it is no longer among the results. */
  refuse(url: string): void
}

const askSite = (only?: 'novel') => (site: SourceId, query: string): Promise<SiteAnswer> =>
  window.mangaShelf.searchSource(site, query, only)
    .then((result): SiteAnswer => (result.ok ? { items: result.value.items } : result.error === 'not-found' ? { items: [] } : { failed: true }))
    .catch((): SiteAnswer => ({ failed: true }))

const page = new SearchPage(askSite())
const again = (): void => page.again(), choose = (key: string): void => page.choose(key), hold = (): void => page.hold(), refuse = (url: string): void => page.refuse(url)

export function useAllSitesSearch(sources: SourceInfo[]): AllSitesSearch {
  const now = useSyncExternalStore(page.listen, page.get)
  const search = useCallback((query: string) => page.search(sources.filter((source) => source.hasSearch && !source.closed), query), [sources])
  const found = useMemo(() => {
    const { turn = 0, query = '', sites = [], results = [], order, asked } = now ?? {}, answers = Object.values(asked?.answers ?? {}), works = new Map(results.map((work) => [work.key, work]))
    return {
      turn, query, results, best: works.get(order?.best ?? '') ?? null, others: order?.others.flatMap((key) => works.get(key) ?? []) ?? [], still: order?.still ?? false,
      asked: sites.length, answered: asked?.settled ?? 0,
      had: answers.filter((answer) => answer && 'items' in answer && answer.items.length > 0).length,
      failed: sites.filter((source) => { const answer = asked?.answers[source.id]; return !!answer && 'failed' in answer }),
      waiting: sites.filter(({ id }) => asked?.open.includes(id)),
      again, choose, hold, refuse
    }
  }, [now])
  return useMemo(() => ({ ...found, search }), [found, search])
}

const NOTHING: Elsewhere = { places: [], alike: [], silent: [] }

/** Where else a work is, on these sites. Nobody who has only novels is asked for a comic, nor the other way round: the names are often the same. */
export function useOtherSites(sources: SourceInfo[], wanted: WantedWork): Elsewhere & { state: 'idle' | 'looking' | 'done'; look(): void } {
  const [found, setFound] = useState<Elsewhere>(NOTHING)
  const [state, setState] = useState<'idle' | 'looking' | 'done'>('idle')
  const run = useRef(0)
  useEffect(() => () => { run.current++ }, [])
  useEffect(() => { run.current++; setFound(NOTHING); setState('idle') }, [wanted.url])

  const look = useCallback((): void => {
    const id = ++run.current
    setFound(NOTHING)
    setState('looking')
    const read = (site: SourceId, url: string) => window.mangaShelf.sourceManga(site, url).then((reply) => (reply.ok ? reply.value : null)).catch(() => null)
    void findElsewhere(sources, wanted, askSite(wanted.novel ? 'novel' : undefined), read, (next) => { if (run.current === id) setFound(next) })
      .finally(() => { if (run.current === id) setState('done') })
  }, [sources, wanted])
  return { ...found, state, look }
}
