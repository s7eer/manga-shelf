/** The work of a search that fits best: large, and under it every site that has it with the chapters it has. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { partRead } from '../../../shared/next-up'
import { hasNovels, type SourceInfo } from '../../../shared/sources'
import { chapterPageCount } from '../../../shared/variants'
import type { AllSitesSearch } from '../state/all-sites'
import type { FoundWork } from '../state/all-sites-merge'
import { useAniListFacts } from '../state/anilist-facts'
import { useNav } from '../state/nav'
import { useNetworkReturn } from '../state/network'
import { PagesThere } from '../state/pages-there'
import { readRoute } from '../state/web-library'
import type { Room } from '../strips/strip-rows'
import { choicesOf, FIRST, firstChoice, isGuess, lastOf, linesOf, MOSTLY, type Choice, type Place } from './chapters-there'
import { FoundPlaces, linesIn, type LanguageColumn } from './FoundPlaces'
import { FoundSpread } from './FoundSpread'
import { spreadOf } from './found-spread'
import { listedOf } from './listed'
import { shortName } from './names'
import type { Reading } from './reading'
import { useLetters } from './useLetters'

interface Props {
  work: FoundWork
  found: AllSitesSearch
  sources: SourceInfo[]
  /** The same work, where the reader is in the middle of it. */
  mine: Reading | undefined
  /** All it is called on its sites. */
  names: readonly string[]
  room: Room
  /** What the page keeps free at its right edge. */
  end: number
}

/** Sites in one language that are named while they are still being asked. */
const LOOKING = 2
/** Without news for so long the lines stay as they are. */
const QUIET_MS = 1500

const pages = new PagesThere((sourceId, url) => window.mangaShelf.sourceManga(sourceId, url))

/** How the work stands, kept while its page is looked at. */
interface Kept {
  turn: number
  key: string
  /** The lines and the buttons, once they stay as they are. */
  lines: readonly string[] | null
  choices: readonly Choice[] | null
  /** Most had come: how many chapters there are was no guess any more. */
  known: boolean
  room: number
  story: string | null
  /** All of the story is shown, and the lines of all sites. */
  whole: boolean
  all: boolean
}
let kept: Kept | null = null

/** Has nothing new come for a while? */
function useQuiet(news: string): boolean {
  const [quiet, setQuiet] = useState<string | null>(null)
  useEffect(() => {
    const timer = window.setTimeout(() => setQuiet(news), QUIET_MS)
    return () => window.clearTimeout(timer)
  }, [news])
  return quiet === news
}

/** What the sites say of it, as far as they have. A page that turned out to be explicit is no place to read. */
function usePlaces(work: FoundWork, sources: SourceInfo[]) {
  const there = useSyncExternalStore(pages.listen, pages.get)
  const places = useMemo(() => work.places.flatMap(({ sourceId, url }): Place[] => {
    const rank = sources.findIndex(({ id }) => id === sourceId), site = sources[rank], page = there.get(url), state = page?.state ?? 'asking'
    if (!site || state === 'refused') return []
    return [{ site, url, rank, state, stock: page?.stock ?? null, language: site.language !== 'multi' ? site.language : page?.language ?? (state === 'asking' ? null : MOSTLY) }]
  }), [work, sources, there])
  return { there, places }
}

export function BestWork({ work, found, sources, mine, names, room, end }: Props) {
  const { navigate } = useNav()
  const { turn, waiting, failed, still, again, hold, refuse } = found
  const { there, places } = usePlaces(work, sources)
  const home = mine?.series.web?.sourceId ?? null
  const told = useAniListFacts(work.key, names, mine?.series.anilist, still || !waiting.length)
  // AniList knows the comic of a novel, which began later and has other chapters.
  const facts = useMemo(() => (told && work.novel ? { ...told, since: null, ended: false, chapters: null } : told), [told, work.novel])
  const before = kept?.turn === turn && kept.key === work.key ? kept : null, [whole, setWhole] = useState(!!before?.whole), [all, setAll] = useState(!!before?.all)

  // A list that did not come is asked for again with every search, and whenever somebody comes back.
  useEffect(() => pages.forgetSilent(), [])
  // The site it is read on first, then one of each language in turn: their buttons are what people wait for.
  const addresses = places.map(({ url }) => url).join('\n')
  useEffect(() => {
    const place = (one: Place): number => (one.site.id === home ? -1 : places.filter(({ site }) => site.language === one.site.language).indexOf(one))
    pages.want([...places].sort((a, b) => place(a) - place(b)).map(({ site, url }) => ({ sourceId: site.id, url })))
    return () => pages.rest()
  }, [addresses, home]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { for (const { url } of work.places) if (there.get(url)?.state === 'refused') refuse(url) }, [work, there, refuse])
  useNetworkReturn(places.some(({ state }) => state === 'silent'), () => { pages.forgetSilent(); pages.want(places.map(({ site, url }) => ({ sourceId: site.id, url }))) })

  const asking = places.some(({ state }) => state === 'asking')
  const quiet = useQuiet(`${work.key} ${waiting.length} ${places.map(({ url, state }) => `${url} ${state}`).join()}`), calm = quiet || (!asking && (still || !waiting.length))
  const stocks = places.flatMap(({ stock }) => stock ?? []), count = facts?.ended ? facts.chapters : null, guess = !before?.known && isGuess(stocks, asking || facts === undefined || (waiting.length > 0 && !still), count)
  const sure = !guess && (calm || !asking || !!before?.known)
  /** What somebody points at. */
  const [held, setHeld] = useState({ lines: false, choices: false })
  const lines = linesOf(places, home, { before: before?.lines, calm }), known = choicesOf(places, home, before?.choices)
  const ordered = lines.flatMap((url) => places.find((place) => place.url === url) ?? [])
  // One more than anybody has: a site with 78 chapters does not have "all 78" of a work that may have 327.
  const last = lastOf(stocks, count) + Number(guess && stocks.length > 0)
  /** Reading goes on somewhere: that button leads, and the site it goes on at needs no other. */
  const goesOn = !!mine && mine.next.step !== 'done', choices = known.filter(({ place }) => !goesOn || !home || place?.site.id !== home)

  const columns = useMemo(() => {
    const fits = sources.filter((source) => source.hasSearch && !source.closed && (work.novel ? hasNovels(source) : !source.novels))
    const spoken = FIRST.filter((language) => fits.some((site) => site.language === language) || places.some((place) => place.language === language)), languages = spoken.length ? spoken : [MOSTLY]
    /** What is read there in another language, or in one nobody knows yet, stands with the English ones. */
    const columnOf = (language: string | null): string => (language && languages.includes(language) ? language : languages.at(-1)!)
    return languages.map((language): LanguageColumn => {
      const own = (site: SourceInfo): boolean => fits.includes(site) && columnOf(site.language) === language
      return { language, places: ordered.filter((place) => columnOf(place.language) === language), looking: waiting.filter(own).slice(0, LOOKING), silent: failed.filter(own) }
    })
  }, [sources, work.novel, places, lines.join('\n'), waiting, failed]) // eslint-disable-line react-hooks/exhaustive-deps
  // Something stands below from then on.
  const rows = Math.max(still ? before?.room ?? 0 : 0, ...columns.map((column) => linesIn(column, all)))

  // AniList tells it in English. Failing that a site does, an English one before the others.
  const said = [...ordered].sort((a, b) => Number(b.language === 'en') - Number(a.language === 'en')).flatMap(({ url }) => there.get(url) ?? [])
  const story = before?.story ?? facts?.story ?? (facts === undefined && !calm ? undefined : said.find((page) => page.story)?.story ?? (asking ? undefined : null))
  const siteSays = said.find((page) => page.by)?.by ?? null, by = work.novel ? siteSays ?? facts?.by ?? null : facts?.by ?? siteSays
  useLayoutEffect(() => {
    kept = { turn, key: work.key, lines: before?.lines || calm || held.lines ? lines : null, choices: before?.choices || calm || held.choices ? known : null, known: sure, room: rows, story: story ?? null, whole, all }
  })

  // Whoever points at something wants it to stay there.
  const pin = useCallback(({ target }: { target: EventTarget }) => {
    const on = (selector: string): boolean => (target as Element).closest(selector) !== null, lines = on('.found-line'), choices = on('.found-go')
    if (!lines && !choices) return
    hold()
    setHeld((was) => ((!lines || was.lines) && (!choices || was.choices) ? was : { lines: was.lines || lines, choices: was.choices || choices }))
  }, [hold])
  const showAll = useCallback(() => setAll(true), [])
  const askAgain = (): void => { pages.forgetSilent(); pages.want(places.map(({ site, url }) => ({ sourceId: site.id, url }))); again() }
  const open = useCallback((place: Place | null | undefined) => { if (place) navigate({ name: 'source-manga', sourceId: place.site.id, url: place.url, listed: listedOf(work) }) }, [navigate, work])
  // One of them may be gone from its site, or be tiny there: the one of AniList is large.
  const covers = useMemo(() => [...new Set([work.thumbnail, facts?.cover, ...work.places.map(({ thumbnail }) => thumbnail)])].flatMap((cover) => cover ?? []), [work, facts?.cover])
  const letters = useLetters(work.title), plan = useMemo(() => spreadOf(work.title, room, end), [work.title, room, end, letters]), first = firstChoice(choices) // eslint-disable-line react-hooks/exhaustive-deps
  const stands = useMemo(() => {
    if (!mine || !Number.isFinite(mine.chapter.number)) return null
    return { number: mine.chapter.number, inside: mine.next.step === 'resume' ? partRead(mine.progress, chapterPageCount(mine.chapter, mine.progress.variant)) : 1 }
  }, [mine])
  return (
    <div onPointerMove={calm ? undefined : pin} onFocus={pin}>
      <FoundSpread
        title={work.title} novel={work.novel} plan={plan} covers={covers} facts={facts} story={story} whole={whole} onWhole={setWhole} by={by}
        last={last} known={sure} choices={choices} first={goesOn ? -1 : first} mine={mine} home={home && shortName(sources.find(({ id }) => id === home)?.name ?? '')}
        onOpen={open} onLook={() => open((!goesOn && choices[first]?.place) || ordered[0])}
        onResume={() => { if (mine) navigate(readRoute(mine.series, mine.next.chapter.key, mine.next.page, mine.next.variant)) }}
      />
      <FoundPlaces columns={columns} last={last} place={stands} home={home} room={rows} onOpen={open} onAgain={waiting.length ? undefined : askAgain} all={all} onAll={showAll} />
    </div>
  )
}
