/**
 * The pages of works a site listed, kept for a while: coming back to Sites, or to
 * a site seen a minute ago, shows them at once and in the same place.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { SourceId } from '../../../shared/sources'
import { hasBackend } from '../state/library'
import { joinPages, type SitePages } from './join-pages'
import { forgetArt } from './site-art'

const KEEP_MS = 10 * 60_000

/** `shut`: the site was there, and keeps the app out. `closed`: for good. `movedTo`: it leads to this address now. `certificate`: it cannot prove it is the real one. */
interface Trouble { error: string; shut: boolean; closed?: boolean; movedTo?: string; certificate?: boolean }
type Answer = { pages: SitePages } | Trouble

const kept = new Map<string, SitePages>()
/** Requests on their way, so the strip and the grid never ask a site for the same page twice. */
const asked = new Map<string, Promise<Answer>>()
/** The novels of a site that has both, or everything there. */
type Only = 'novel' | undefined
const keyOf = (site: SourceId, query: string, only: Only): string => `${site} ${only ?? ''}|${query}`

const known = (key: string): SitePages | null => {
  const pages = kept.get(key)
  return pages && Date.now() - pages.at < KEEP_MS ? pages : null
}

/** Forget a site that was moved or removed. */
export function forgetSite(site: SourceId): void {
  for (const key of kept.keys()) if (key.startsWith(`${site} `)) kept.delete(key)
  forgetArt(site)
}

/** The first page of a site, or the one after what is known. */
export function loadPage(site: SourceId, query = '', next = false, only?: Only): Promise<Answer> {
  const key = keyOf(site, query, only)
  const old = known(key)
  if (old && !next) return Promise.resolve({ pages: old })
  const running = asked.get(key)
  if (running) return running
  const page = next && old ? old.page + 1 : 1
  const request = (query ? window.mangaShelf.searchSource(site, query, only, page) : window.mangaShelf.browseSource(site, page, only))
    .then((result): Answer => {
      if (!result.ok) return { error: result.message, shut: result.error === 'human-check' || result.error === 'refused', closed: result.error === 'closed', movedTo: result.movedTo, certificate: result.error === 'certificate' }
      const pages = joinPages(page > 1 ? old : null, result.value.items, page, result.value.hasMore, Date.now())
      kept.set(key, pages)
      return { pages }
    })
    .catch((cause): Answer => ({ error: cause instanceof Error ? cause.message : 'The site could not be reached.', shut: false }))
    .finally(() => asked.delete(key))
  asked.set(key, request)
  return request
}

/** What one site has: its newest works, or what it found for `query`. */
export function useSitePages(site: SourceId | null, query: string, only?: Only) {
  const key = site && keyOf(site, query, only)
  const [state, setState] = useState<{ key: string | null; pages: SitePages | null; trouble: Trouble | null; busy: boolean }>(
    () => ({ key, pages: key ? known(key) : null, trouble: null, busy: false }))
  /** Counts the requests: only the last one may change the page. An answer can come before the next render does. */
  const run = useRef(0)

  const load = useCallback(async (next: boolean) => {
    if (!site || !hasBackend()) return
    const mine = keyOf(site, query, only)
    const id = ++run.current
    const before = known(mine)
    setState({ key: mine, pages: before, trouble: null, busy: next || !before })
    if (before && !next) return
    const answer = await loadPage(site, query, next, only)
    if (run.current !== id) return
    setState({ key: mine, busy: false, ...('pages' in answer ? { pages: answer.pages, trouble: null } : { pages: before, trouble: answer }) })
  }, [site, query, only])

  useEffect(() => { void load(false); return () => { run.current++ } }, [load])

  // Until the effect ran for a new site, the old site's works must not show under its name.
  const now = state.key === key ? state : { key, pages: key ? known(key) : null, trouble: null, busy: true }
  return { ...now, showMore: () => void load(true), retry: () => void load(false) }
}
