/**
 * Questions to many sites at once. Each answers at its own pace, and what is known so
 * far is told after every answer. No React: the hooks around it are in all-sites.ts.
 */
import { unlocked } from '../../../shared/chapter-order'
import type { SourceChapter, SourceId, SourceInfo, SourceMangaDetails, SourceMangaSummary } from '../../../shared/sources'
import { workKey } from '../../../shared/title-key'
import type { WebOrigin } from '../../../shared/web-series'
import { findWorks } from '../library/find-works'
import { namesInTitle } from '../sites/names-in-title'
import { isBeside, latinName, otherNamesOf, relevance, tellsApart, type SiteAnswer, type SiteAnswers } from './all-sites-merge'

type Site = Pick<SourceInfo, 'id' | 'novels'>
export type AskSite = (site: SourceId, query: string) => Promise<SiteAnswer>

/* ---------- the search over every site ---------- */

export interface Asked {
  /** What was typed, and the same name in Latin letters once a site has told it. */
  queries: string[]
  /** In the order they came. */
  answers: SiteAnswers
  /** Sites that have said all they will. */
  settled: number
  /** The others: they are still being asked. */
  open: SourceId[]
}

const ARABIC = /\p{Script=Arabic}/u
/** This one knows a work by its name in every language. */
/** Without an answer from there, or from everybody, the name is taken from what has come by then. */
const LONGEST_WAIT_MS = 6000

/**
 * Asks every site for what was typed. A name in Arabic is known to few of them: the others are asked once more for the
 * Latin one, as soon as it is known. Answers a function that stops it. `before`: how far it was; then only the sites that did not
 * answer are asked.
 */
export function askEverywhere(sites: readonly Site[], typed: string, ask: AskSite, tell: (asked: Asked) => void, before?: Asked): () => void {
  let stopped = false
  let latin: string | null = before?.queries[1] ?? null
  let answers: SiteAnswers = Object.fromEntries(Object.entries(before?.answers ?? {}).filter(([, answer]) => answer && 'items' in answer))
  const due = sites.filter(({ id }) => !answers[id])
  let ready = !due.some((site) => site.id === KNOWS_NAMES)
  const settled = new Set<SourceId>()
  /** Sites with comics that found none by the Arabic name. */
  const waiting = new Set<SourceId>()

  const note = (id: SourceId, answer: SiteAnswer): void => {
    // At the end: a site that comes in late never moves the ones already shown.
    const { [id]: _, ...others } = answers
    answers = { ...others, [id]: answer }
  }
  const say = (): void => { if (!stopped) tell({ queries: latin ? [typed, latin] : [typed], answers, settled: settled.size, open: sites.flatMap(({ id }) => (settled.has(id) ? [] : [id])) }) }
  const isKnown = (item: SourceMangaSummary): boolean => item.kind !== 'novel' && relevance([item.title, ...otherNamesOf(item)], typed) > 0
  const missesIt = (site: Site, answer: SiteAnswer): boolean => ARABIC.test(typed) && !site.novels && 'items' in answer && !answer.items.some(isKnown)

  const askAgain = (): void => {
    const all = Object.keys(answers).length === sites.length
    if (ready || all) latin ??= latinName(typed, Object.keys(answers) as SourceId[], answers)
    if (!latin && !all) return
    for (const id of waiting) {
      waiting.delete(id)
      if (!latin) { settled.add(id); continue }
      void ask(id, latin).then((answer) => {
        if ('items' in answer && answer.items.length) note(id, answer)
        settled.add(id)
        say()
      })
    }
  }
  const timer = setTimeout(() => { ready = true; askAgain(); say() }, LONGEST_WAIT_MS)
  for (const site of sites) { const answer = answers[site.id]; if (answer) (!latin && missesIt(site, answer) ? waiting : settled).add(site.id) }
  say()
  for (const site of due) void ask(site.id, typed).then((answer) => {
    if (stopped) return
    note(site.id, answer)
    if (missesIt(site, answer)) waiting.add(site.id)
    else settled.add(site.id)
    ready ||= site.id === KNOWS_NAMES
    askAgain()
    say()
  })
  return () => { stopped = true; clearTimeout(timer) }
}

/* ---------- one work on the other sites ---------- */

export interface OtherPlace {
  source: SourceInfo
  /** The one its chapters are in ("ar"), or 'multi'. */
  language: string
  /** Its page there. */
  work: SourceMangaDetails
  /** The chapter being read, when this site has it. */
  same: SourceChapter | null
  /** It was read there before it came here (shared/move-work.ts). */
  before?: true
}

export interface Elsewhere {
  /** Places that have the chapter first, of these the ones in the same language, then those with more chapters. */
  places: OtherPlace[]
  /** Works there that are only called alike: a person can say whether it is the same. Known at the end. */
  alike: { source: SourceInfo; item: SourceMangaSummary }[]
  /** Sites that did not answer. */
  silent: SourceInfo[]
}

export interface WantedWork {
  title: string
  /** What else it is called. */
  names: readonly string[]
  /** The chapter being read. */
  chapter: number | null
  /** Of the site it is read on. */
  language?: SourceInfo['language']
  novel: boolean
  /** Its page that is open: on its own site it is looked for under another address. */
  url?: string
  /** Where it was read before: that page is known. */
  before?: WebOrigin['before']
}

/** So many other names are tried on a site that does not know the first one. */
const MORE_NAMES = 2

/** The same work among what a site found: what is called so, then what has a name in common with it. */
function sameWork(items: readonly SourceMangaSummary[], { title, names, novel }: WantedWork): SourceMangaSummary[] {
  const fit = items.filter((item) => (item.kind === 'novel') === novel)
  const keys = new Set([title, ...names].filter(tellsApart).map(workKey))
  const called = fit.filter((item) => workKey(item.title) === workKey(title))
  // The coloured edition is another work, though it has the name of the first among its own.
  return [...called, ...fit.filter((item) => !called.includes(item) && isBeside(item.title) === isBeside(title) && [...namesInTitle(item.title), ...otherNamesOf(item)].some((name) => tellsApart(name) && keys.has(workKey(name))))]
}

/** Looks for a work on these sites, by its name and by the ones that turn up on the way. */
export async function findElsewhere(
  sites: readonly SourceInfo[], wanted: WantedWork, ask: AskSite, read: (site: SourceId, url: string) => Promise<SourceMangaDetails | null>, tell: (found: Elsewhere) => void
): Promise<void> {
  let places: OtherPlace[] = []
  const silent = new Set<SourceInfo>()
  const learned: string[] = [...wanted.names]
  /** Sites that do not have it under the names so far, with what they answered. */
  const missing = new Map<SourceInfo, SourceMangaSummary[]>()
  const say = (alike: Elsewhere['alike'] = []): void => tell({ places, alike, silent: [...silent] })

  /** One work that has a chapter to read. */
  const open = async (source: SourceInfo, url: string, before?: true): Promise<boolean> => {
    const work = await read(source.id, url)
    if (!work || !unlocked(work.chapters).length) return false
    const same = wanted.chapter === null ? null : work.chapters.find((entry) => entry.number === wanted.chapter && !entry.locked) ?? null
    const language = work.chapters.find((entry) => entry.language)?.language ?? source.language
    const fits = (place: OtherPlace): number => (!place.same ? 0 : place.language === wanted.language ? 2 : 1)
    places = [...places, { source, language, work, same, ...(before ? { before } : {}) }].sort((a, b) => fits(b) - fits(a) || b.work.chapters.length - a.work.chapters.length)
    say()
    return true
  }

  const look = async (source: SourceInfo, query: string): Promise<void> => {
    const answer = await ask(source.id, query)
    if ('failed' in answer) { silent.add(source); return }
    silent.delete(source)
    const items = answer.items.filter((item) => item.url !== wanted.url)
    const matches = sameWork(items, { ...wanted, names: learned })
    if (!matches.length) { missing.set(source, [...(missing.get(source) ?? []), ...items]); return }
    missing.delete(source)
    // A site can have it twice, and one of them without a chapter.
    for (const match of matches.slice(0, 2)) {
      if (!isBeside(match.title)) learned.push(match.title, ...(match.names ?? []))
      if (await open(source, match.url)) return
    }
  }

  const { before } = wanted
  await Promise.all(sites.map(async (source) => (before?.sourceId === source.id && await open(source, before.url, true)) || look(source, wanted.title)))
  const tried = new Set([workKey(wanted.title)])
  const untried = (fits: (name: string) => boolean): string | undefined => learned.find((entry) => !tried.has(workKey(entry)) && tellsApart(entry) && fits(entry))
  for (let more = 0; more < MORE_NAMES && missing.size; more++) {
    const latin = untried((name) => !/(?!\p{Script=Latin})\p{L}/u.test(name))
    // Some Arabic sites only write the Arabic name.
    const arabic = more > 0 || !latin ? untried((name) => ARABIC.test(name)) : undefined
    for (const name of [latin, arabic]) if (name) tried.add(workKey(name))
    await Promise.all([...missing.keys()].map((source) => { const name = (source.language === 'ar' && arabic) || latin; return name && look(source, name) }))
  }
  say([...missing].flatMap(([source, items]) => {
    const [item] = findWorks(items.filter((entry) => (entry.kind === 'novel') === wanted.novel), wanted.title, (entry) => [entry.title])
    return item ? [{ source, item }] : []
  }))
}
