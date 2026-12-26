/**
 * What AniList knows of a work whose page is open: its wide picture, who made it and since when, and what its readers also
 * liked. A work of the library mostly has it already; any other is asked for by name, once a week, and nothing is linked.
 * The page decides by this how it looks, so it waits a moment for it, and does not change its shape for an answer that comes later.
 * It is asked at the same time as the site of the work, which is often the slower one.
 */
import { useEffect, useRef, useState } from 'react'
import type { AniListAlike, AniListMedia, AniListMetadata, AniListMore } from '../../../shared/anilist'
import { isWithin } from '../../../shared/last-read'
import type { SourceMangaDetails } from '../../../shared/sources'
import type { Series } from '../../../shared/types'
import { lookupNumbers, lookupTitle } from '../../../shared/web-series'
import { sameWork } from '../home/key-art'
import { hasBackend } from '../state/library'
import type { MadeBy } from './story'

export interface WorkFacts extends MadeBy {
  banner: string | null
  /** In English, for a site that says nothing. */
  story: string | null
  names: string[]
  alike: AniListAlike[]
}
const NOTHING: WorkFacts = { banner: null, story: null, names: [], alike: [], people: [], since: null, status: null }

const KEY = 'manga-shelf:work-facts'
const MOST = 100
const WEEK = 7 * 24 * 60 * 60_000
/** So long the page waits for an answer before it takes its shape without one. */
const PATIENCE_MS = 1100
/** Stories are kept short: they only stand in. */
const MOST_LETTERS = 1500

type Kept = Record<string, { facts: WorkFacts; at: number }>
let kept: Kept | null = null
function known(): Kept {
  if (kept) return kept
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    kept = Object.fromEntries(Object.entries(typeof saved === 'object' && saved ? saved as Kept : {}).filter(([, entry]) => Array.isArray(entry?.facts?.alike) && Array.isArray(entry.facts.people) && Array.isArray(entry.facts.names) && Number.isFinite(entry.at)))
  } catch { kept = {} }
  return kept
}
function keep(url: string, facts: WorkFacts): void {
  const { [url]: _, ...others } = known()
  kept = Object.fromEntries(Object.entries({ ...others, [url]: { facts, at: Date.now() } }).slice(-MOST))
  try { localStorage.setItem(KEY, JSON.stringify(kept)) } catch { /* asked again next time */ }
}

function factsFrom(media: AniListMedia | AniListMetadata, more: AniListMore | null | undefined): WorkFacts {
  const makers = media.staff.filter(({ role }) => /story|art/i.test(role))
  return {
    banner: more?.bannerUrl ?? null, alike: more?.alike ?? [], people: makers.map(({ name }) => name), since: media.startYear, status: media.status, story: media.description?.slice(0, MOST_LETTERS) ?? null,
    names: [...new Set([media.english, media.romaji, media.title].filter((name): name is string => !!name))]
  }
}
/** Recommendations that were fetched before their marks were asked for say nothing about how good they are. */
const isWhole = ({ alike }: WorkFacts): boolean => !alike.length || alike.some(({ score }) => score !== undefined)

export interface WorkLookup {
  facts: WorkFacts
  /** False while it is worth waiting. */
  settled: boolean
}

export function useWorkFacts({ url, title, work, series, novel }: { url: string; title: string | null; work: SourceMangaDetails | null; series: Series | null; novel: boolean }): WorkLookup {
  const own = series?.anilist?.more ? factsFrom(series.anilist, series.anilist.more) : null
  const [state, setState] = useState<{ facts: WorkFacts | null; settled: boolean }>(() => ({ facts: known()[url]?.facts ?? null, settled: false }))
  /** What the page was drawn with first. A picture that comes later is for the next time. */
  const first = useRef<WorkFacts | null>(null)
  const latest = useRef({ title, work, series })
  latest.current = { title, work, series }
  const hasTitle = title !== null
  /** Whoever waits for the page of the work. */
  const waiting = useRef<(() => void)[]>([])
  useEffect(() => { if (work) waiting.current.splice(0).forEach((go) => go()) }, [work])

  // Asked as soon as it has a name, and not again when its page writes it in another way.
  useEffect(() => {
    if (!hasBackend() || !hasTitle || novel) return
    let left = false
    const timer = window.setTimeout(() => setState((old) => ({ ...old, settled: true })), PATIENCE_MS)
    const settle = (facts: WorkFacts | null): void => {
      if (facts) keep(url, facts)
      window.clearTimeout(timer)
      if (!left) setState((old) => ({ facts: facts ?? old.facts, settled: true }))
    }
    void (async () => {
      const { series: mine } = latest.current, entry = known()[url], linked = mine?.anilist
      if (entry && isWithin(entry.at, WEEK) && isWhole(entry.facts)) return settle(null)
      if ((await window.mangaShelf.getSettings().catch(() => null))?.autoLookupOnline === false) return settle(null)
      const ask = async (id: number): Promise<AniListMore | null> => window.mangaShelf.getAniListMore([id]).then((answer) => (answer.ok ? answer.value[String(id)] ?? null : null), () => null)
      if (linked) {
        const more = linked.more && isWhole(factsFrom(linked, linked.more)) ? linked.more : await ask(linked.id)
        return settle(more ? factsFrom(linked, more) : null)
      }
      let candidates: readonly AniListMedia[] = []
      const isCalled = (): AniListMedia | AniListMetadata | null => sameWork([latest.current.title!, ...(latest.current.work?.names ?? [])], candidates)
      /** Undefined = there was no answer, null = nobody of that name. */
      const find = async (name: string): Promise<AniListMedia | AniListMetadata | null | undefined> => {
        const chapters = (latest.current.work?.chapters ?? []).map(({ number }) => ({ number: number ?? Number.NaN })) as Series['chapters']
        const wanted = { title: name, web: { url } as Series['web'], chapters }
        const found = await window.mangaShelf.lookupAniList({ title: lookupTitle(wanted), chapterNumbers: lookupNumbers(wanted), keep: false }).catch(() => null)
        if (!found?.ok) return undefined
        candidates = found.value.candidates
        return found.value.match ?? isCalled()
      }
      const asked = latest.current.title!
      let media = await find(asked)
      if (media === null && !latest.current.work) {
        // The list it was opened from may cut its name, and only its page knows the others. A picture would come too late for this time.
        if (!left) setState((old) => ({ ...old, settled: true }))
        await new Promise<void>((go) => { waiting.current.push(go) })
        media = isCalled() ?? (latest.current.title !== asked && !left ? await find(latest.current.title!) : null)
      }
      if (media === undefined) return settle(null)
      // Nobody of that name: that is an answer as well.
      settle(media ? factsFrom(media, media.more ?? await ask(media.id)) : NOTHING)
    })()
    return () => { left = true; window.clearTimeout(timer) }
  }, [url, hasTitle, novel])

  const now = own && isWhole(own) ? own : state.facts ? { ...state.facts, ...(own ? { ...own, alike: isWhole(state.facts) ? state.facts.alike : [] } : {}) } : own
  const settled = novel || !!now || state.settled || !hasBackend()
  if (settled && hasTitle && !first.current) first.current = now ?? NOTHING
  const facts = now ?? NOTHING
  return { settled, facts: novel ? NOTHING : { ...facts, banner: first.current ? first.current.banner : facts.banner } }
}
