/**
 * The other sites of a work whose page is open. What is known is there at once; who was not asked for a while is asked once the
 * page is calm, a few sites at a time, and nobody is asked any more when the page is left. What is found comes in one piece,
 * and who answers late stands at the end: nothing that somebody looks at moves.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { hasNovels, type SourceId, type SourceInfo, type SourceMangaDetails, type SourceMangaSummary } from '../../../shared/sources'
import { askedSoon, isAt, isFresh, isWithout, notePlaces, placeOf, placesOf, type KnownPlace, type KnownWork } from '../site-work/places'
import type { SiteAnswer } from './all-sites-merge'
import { findElsewhere, type WantedWork } from './ask-sites'
import { askPage } from './work-pages'

/** The page has to stay open this long before other sites are asked. */
const CALM_MS = 700
/** So long is waited for all of them before the first ones are shown. */
const TOGETHER_MS = 2500
const AT_ONCE = 5

export interface WorkPlaces {
  /** Where it is, also the page that is open, in the order they came to be known. */
  places: KnownPlace[]
  /** Works that are only called alike, on sites that do not have this one. */
  alike: { source: SourceInfo; item: SourceMangaSummary }[]
  /** Sites that did not answer. */
  silent: SourceInfo[]
  /** `looking`: somebody was asked, and nothing of it is shown yet. `some`: the first ones are, and others are still asked. */
  state: 'waiting' | 'looking' | 'some' | 'done'
  /** How many sites could have it. */
  asks: number
  /** Ask the silent ones again, or all of them for another name. */
  look(name?: string): void
}

export interface PlacesWanted extends Omit<WantedWork, 'chapter' | 'url'> {
  sourceId: SourceId
  url: string
  /** What the page itself has. `isAnswer`: its site says so now, and not only the library. */
  work: SourceMangaDetails | null
  isAnswer: boolean
  /** Its page is gone from its site: it may stand there under another address. */
  gone: boolean
  /** Nobody is asked before: the page itself comes first. */
  ready: boolean
}

type Found = Pick<WorkPlaces, 'alike' | 'silent' | 'state'>
const NOTHING: Found = { alike: [], silent: [], state: 'waiting' }
/** What was only called alike, by the page of the work: offered again without asking anybody, while the window is open. */
const offered = new Map<string, WorkPlaces['alike']>()

/** The other places of a work that can be opened: their site is still here, and at that address. */
const othersOf = ({ places }: KnownWork, url: string, sources: readonly SourceInfo[]): KnownPlace[] =>
  places.filter((place) => place.url !== url && sources.some((source) => source.id === place.sourceId && isAt(place.url, source)))

/** So many questions are on their way at the same time, and none begins once the page was left. */
function inTurn(isLeft: () => boolean): <T>(work: () => Promise<T>, left: T) => Promise<T> {
  let busy = 0
  const waiting: (() => void)[] = []
  return async (work, left) => {
    if (busy >= AT_ONCE) await new Promise<void>((go) => { waiting.push(go) })
    busy++
    try { return isLeft() ? left : await work() } finally { busy--; waiting.shift()?.() }
  }
}

export function useWorkPlaces(sources: readonly SourceInfo[], wanted: PlacesWanted): WorkPlaces {
  const { url, sourceId, work, isAnswer, ready, gone, novel } = wanted
  const [known, setKnown] = useState<KnownWork>(() => placesOf(url))
  const [found, setFound] = useState<Found>(NOTHING)
  const latest = useRef(wanted)
  latest.current = wanted
  const run = useRef(0)
  useEffect(() => () => { run.current++ }, [])

  // The page that is open is one of them.
  const own = useMemo(() => (work ? placeOf(work, sources.find((source) => source.id === sourceId) ?? null, Date.now()) : null), [work, sources, sourceId])
  useEffect(() => { if (own && isAnswer) notePlaces(own.url, { places: [own], without: {} }) }, [own, isAnswer])

  const fit = useMemo(() => sources.filter((source) => source.hasSearch && !source.closed && (gone || source.id !== sourceId) && (novel ? hasNovels(source) : !source.novels)), [sources, gone, sourceId, novel])
  const ask = useCallback(async (sites: readonly SourceInfo[], stale: readonly KnownPlace[], name?: string): Promise<void> => {
    const id = ++run.current, isLeft = (): boolean => run.current !== id, turn = inTurn(isLeft), { title, names, language, before } = latest.current
    // What the sites that are not asked now said before still counts.
    const asked = new Set<SourceId>(), said = (offered.get(url) ?? []).filter(({ source }) => !sites.some((site) => site.id === source.id))
    setFound({ ...NOTHING, state: 'looking' })
    let fresh: KnownWork = { places: [], without: {} }, lost: string[] = [], alike = said, silent: SourceInfo[] = [], late = false
    const show = (state: Found['state']): void => {
      const now = notePlaces(url, fresh, lost)
      if (isLeft()) return
      setKnown(now)
      setFound({ alike, silent, state })
    }
    const some = (): void => { if (fresh.places.length) show('some') }
    const timer = window.setTimeout(() => { late = true; some() }, TOGETHER_MS)
    const read = (site: SourceId, page: string): Promise<SourceMangaDetails | null> => turn(async () => {
      const reply = await askPage(site, page).catch(() => null)
      if (reply && !reply.ok && reply.error === 'not-found') lost = [...lost, page]
      return reply?.ok ? reply.value : null
    }, null)
    const siteOf = (site: SourceId): SourceInfo | null => sources.find((source) => source.id === site) ?? null
    const take = (pages: readonly SourceMangaDetails[]): void => {
      const now = Date.now(), places = pages.map((page) => placeOf(page, siteOf(page.sourceId), now))
      fresh = { ...fresh, places: [...fresh.places.filter((place) => !places.some((other) => other.url === place.url)), ...places] }
      if (late || isLeft()) some()
    }
    const search = (site: SourceId, query: string): Promise<SiteAnswer> => {
      asked.add(site)
      return turn(async (): Promise<SiteAnswer> => {
        const reply = await window.mangaShelf.searchSource(site, query, novel ? 'novel' : undefined).catch(() => null)
        return reply?.ok ? { items: reply.value.items } : reply?.error === 'not-found' ? { items: [] } : { failed: true }
      }, { failed: true })
    }
    await Promise.all([
      ...stale.map(async (place) => { const page = await read(place.sourceId, place.url); if (page) take([page]) }),
      sites.length ? findElsewhere(sites, { title: name ?? title, names: name ? [title, ...names] : names, language, before, novel, url, chapter: null }, search, read, (now) => {
        silent = now.silent
        alike = [...said, ...now.alike]
        take(now.places.map((place) => place.work))
      }).catch(() => {}) : null
    ])
    window.clearTimeout(timer)
    if (isLeft()) return
    const has = new Set(fresh.places.map((place) => place.sourceId)), now = Date.now(), none = [...asked].filter((site) => !has.has(site) && !silent.some((source) => source.id === site))
    // Nobody has it: then what is called alike is wanted after a restart as well.
    const isAlike = (site: SourceId): boolean => !othersOf(placesOf(url), url, sources).length && !has.size && alike.some(({ source }) => source.id === site)
    fresh = { ...fresh, without: Object.fromEntries(none.map((site) => [site, isAlike(site) ? askedSoon(now) : now])) }
    offered.set(url, alike)
    show('done')
  }, [novel, sources, url])

  const started = useRef(false)
  useEffect(() => {
    if (!ready || !sources.length || started.current) return
    const timer = window.setTimeout(() => {
      started.current = true
      const now = Date.now(), all = placesOf(url), others = othersOf(all, url, sources), has = new Set(others.map((place) => place.sourceId))
      const stale = others.filter((place) => !isFresh(place, now))
      const sites = fit.filter((source) => !has.has(source.id) && !isWithout(all, source.id, now))
      if (sites.length || stale.length) void ask(sites, stale)
      else setFound({ ...NOTHING, alike: offered.get(url) ?? [], state: 'done' })
    }, CALM_MS)
    return () => window.clearTimeout(timer)
  }, [ready, sources, fit, url, ask])

  const look = useCallback((name?: string): void => {
    const has = new Set(othersOf(placesOf(url), url, sources).map((place) => place.sourceId))
    const again = found.silent.length && !name ? found.silent : fit
    void ask(again.filter((source) => !has.has(source.id)), [], name?.trim() || undefined)
  }, [ask, fit, found.silent, url, sources])

  const places = useMemo(() => {
    const others = othersOf(known, url, sources)
    return own ? [own, ...others] : [...known.places.filter((place) => place.url === url), ...others]
  }, [known, own, url, sources])
  return { places, ...found, asks: fit.length, look }
}
