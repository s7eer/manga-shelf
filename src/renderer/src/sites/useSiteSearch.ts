/** The search of the page: on every site, or on the ones that are chosen. It belongs to one opening of the page, so opening a work and coming back lands on it. */
import { useEffect, useState } from 'react'
import type { SourceInfo } from '../../../shared/sources'
import { useAllSitesSearch, type AllSitesSearch } from '../state/all-sites'
import type { Choice } from './site-choice'

/** `everywhere`: every site is searched, whichever are chosen. */
interface Asked { query: string; everywhere: boolean }
const NOTHING: Asked = { query: '', everywhere: false }
let last = { entry: -1, asked: NOTHING }
/** The search that runs or is done: coming back does not ask again. */
let searched = ''

export interface SiteSearch {
  query: string
  /** The chosen sites it goes to, as far as they have a search; null = to every site. */
  some: SourceInfo[] | null
  /** The one site that is searched alone, page after page. */
  one: SourceInfo | null
  /** Where it is looked for, and what came of it. */
  searches: SourceInfo[]
  found: AllSitesSearch
  /** `everywhere` stays as it was where nothing is said. */
  search(query: string, everywhere?: boolean): void
}

export function useSiteSearch(entry: number, sources: SourceInfo[], choice: Choice): SiteSearch {
  const [asked, setAsked] = useState<Asked>(() => (last.entry === entry ? last.asked : NOTHING))
  useEffect(() => { last = { entry, asked } }, [entry, asked])
  const { query, everywhere } = asked
  const able = choice.sites && !everywhere ? sources.filter(({ id, hasSearch }) => hasSearch && choice.sites!.includes(id)) : [], some = able.length ? able : null
  const searches = some ?? sources, one = some?.length === 1 ? some[0] : null
  const found = useAllSitesSearch(searches), ids = searches.map(({ id }) => id).join()
  useEffect(() => {
    if (!query || one || !searches.length) return
    const wanted = `${query} ${ids}`
    if (wanted === searched && found.query === query) return
    searched = wanted
    found.search(query)
  }, [query, ids, !!one]) // eslint-disable-line react-hooks/exhaustive-deps
  return {
    query, some, one, searches, found,
    search: (next, all = everywhere && !!query) => {
      // The same words once more: somebody wants the sites to be asked again.
      if (next && next === query && all === everywhere && !one) found.search(next)
      setAsked({ query: next, everywhere: all && !!next })
      window.scrollTo(0, 0)
    }
  }
}
