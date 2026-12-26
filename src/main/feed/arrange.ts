/**
 * What stands on the page, and in which order. Popular: readers and marks, what the sites have among their most read, and
 * how new the last chapter is. New: the last chapter alone. What the numbers do is told in docs/feed.md. Pure.
 */
import { FEED_KINDS, type FeedAsk, type FeedKind, type FeedPlace, type FeedWork } from '../../shared/feed'
import type { WorkKind } from '../../shared/kinds'
import type { SourceId, SourceInfo } from '../../shared/sources'
import { workKey } from '../../shared/title-key'
import { isDoubtful, keptOut, type OutReason } from './kept-out'
import { isSamePage, nobody, type Own } from './own'
import { MOST_READ, reached, type Listed } from './site-lists'
import { isEdition, plainName } from './names'
import type { Entry, Work } from './works'

/** What AniList says of a work by its number. `art`: its wide picture. */
export interface AniListFacts { adult: boolean; ecchi: boolean; readers: number; kind: WorkKind | null; art?: string }
/** What MangaUpdates says of a work by its name. Null = it has none of that name. */
export interface UpdatesFacts { adult: boolean; kind: WorkKind | null }

export interface Asked {
  aniList(number: number): AniListFacts | null
  /** It has not answered about anything of this number yet, and is going to. */
  waitsFor?(number: number): boolean
  updates(title: string): UpdatesFacts | null
  /** Nobody has a table of works and their readers: what the sites have among their most read decides, as it does with novels. */
  readonly byLists?: boolean
}

/** A work with everything that is known of it. */
export interface Judged {
  work: Work
  kind: FeedKind | null
  known: boolean
  out: OutReason | null
  fame: number
  art?: string
}

const DAY = 86_400_000
/** What nobody knows counts as if so many people read it. */
const LEAST_READERS = 100
const UNKNOWN_MARK = -0.5
/** A chapter that is older than this takes nothing more away. */
const MOST_DAYS = 12
const A_DAY_COSTS = 0.1

/** From 1 for the first place of a site down to 0. */
const height = (work: Work): number => (work.mostRead ? Math.max(0, 1 - (work.bestPlace + 1) / MOST_READ) : 0)

/** By the lists of the sites alone: from 5 for the first place of one down to 2. */
const placeAmongMostRead = (work: Work): number => (work.mostRead ? 2 + 3 * height(work) + 0.3 * (work.mostRead - 1) : 2 + UNKNOWN_MARK)

/** How well known a work is, as a power of ten. `byLists`: as in Asked. */
export function fameOf(work: Work, byLists = false): number {
  const { known, mostRead } = work
  // Nobody counts the readers of novels: the lists of their own sites decide.
  if (work.novel) return placeAmongMostRead(work)
  const byReaders = Math.log10(Math.max(LEAST_READERS, known?.weight ?? 0)) + (known ? Math.max(-1.5, known.mark - 8.5) : UNKNOWN_MARK) + 0.3 * mostRead + 0.3 * height(work)
  return byLists ? Math.max(byReaders, placeAmongMostRead(work)) : byReaders
}

const isFeedKind = (kind: WorkKind | null | undefined): kind is FeedKind => FEED_KINDS.includes(kind as FeedKind)
const isOutByTable = (known: Work['known']): boolean => keptOut({ work: known, sites: [], mostRead: 0 }) !== null

export function judge(work: Work, asked: Asked, own: Own = nobody): Judged {
  const { known, entries, novel, mostRead } = work
  const aniList = known?.aniList ? asked.aniList(known.aniList) : null
  const says = entries.some(({ item }) => item.genres?.length || item.rating)
  const updates = novel || known || says ? null : asked.updates(entries[0].title)
  const words = entries.map(({ item }) => item)
  const kinds: (WorkKind | null | undefined)[] = novel ? ['novel'] : [known?.kind, ...entries.map((entry) => entry.kind), aniList?.kind, updates?.kind, ...words.map((item) => item.kind)]
  return {
    work, kind: kinds.find(isFeedKind) ?? null, known: novel || !!known || says || !!updates || (!!asked.byLists && mostRead > 0), fame: fameOf(work, asked.byLists), art: aniList?.art,
    out: own.has(work) ? null : keptOut({
      work: known, sites: words, aniList, mostRead, updatesAdult: updates?.adult,
      doubtful: isOutByTable(known) && entries.some(({ shares }) => shares.some((one) => !isOutByTable(one))),
      blocked: entries.some((entry) => entry.blocked)
    }) ?? (isDoubtful({ work: known, mostRead }) && asked.waitsFor?.(known!.aniList!) ? 'unasked' : null)
  }
}

export interface Sites { info(id: SourceId): SourceInfo | undefined }

/** The one language a work is read in at a site. A site with many can have it in both that can be chosen. */
const languageOf = ({ languages }: Listed, info: SourceInfo | undefined): SourceInfo['language'] =>
  (info?.language === 'multi' && languages?.length === 1 ? (languages[0] as 'ar' | 'en') : info?.language ?? 'multi')

/**
 * A site with many languages that does not say which ones a work is in has it in English, nearly always. And the newest
 * chapter of a work that is there in both languages is the English one: such sites get few Arabic chapters.
 */
const isIn = ({ language, order }: FeedAsk, { languages = ['en'], sourceId }: Listed, sites: Sites): boolean => {
  const own = sites.info(sourceId)?.language
  if (!language || own === language) return true
  return own === 'multi' && languages.includes(language) && !(order === 'new' && language === 'ar' && languages.length > 1)
}
const isChosen = (id: SourceId, ask: FeedAsk, sites: Sites): boolean => !!sites.info(id) && (!ask.sites || ask.sites.includes(id))
/** The entries this page is about: of the sites that are chosen, in the language that is chosen. */
const fitting = (work: Work, ask: FeedAsk, sites: Sites): Entry[] => work.entries.filter(({ item }) => isChosen(item.sourceId, ask, sites) && isIn(ask, item, sites))
const newest = (entries: readonly Entry[]): number => Math.max(0, ...entries.map(({ item }) => item.time ?? 0))
/** Only its place in a list of the newest speaks for its time. */
const isGuess = ({ item }: Entry): boolean => !item.latestAt && !item.sure
/** The entries whose time counts: a guess does not beat a time that is known, unless it stands for a later chapter than all of those. */
function timely(entries: readonly Entry[]): readonly Entry[] {
  const sure = entries.filter((entry) => !isGuess(entry))
  if (!sure.length || sure.length === entries.length) return entries
  const furthest = Math.max(...sure.map(({ item }) => reached(item) || Infinity))
  return entries.filter((entry) => !isGuess(entry) || reached(entry.item) > furthest)
}

/**
 * Each site once, with the better of its entries, and the one that is opened first: where the work is being read, else in the
 * chosen language, else where the newest chapter is. Among the newest works that is the one that came last, among the popular
 * ones the one with the highest number.
 */
function placed(work: Work, ask: FeedAsk, sites: Sites, own: Own): Entry[] {
  const reads = own.placeOf(work)
  const fits = new Set(fitting(work, ask, sites))
  const counts = new Set(timely([...fits]))
  const rank = (entry: Entry): number => (reads && isSamePage(entry.item.url, reads.url) ? 4 : 0) + (fits.has(entry) ? 2 : 0) + (isEdition(entry.item.title) ? 0 : 1)
  const later = (a: Entry, b: Entry): number => Number(counts.has(b)) - Number(counts.has(a)) || (b.item.time ?? 0) - (a.item.time ?? 0)
  // Of what one site has of it the newest is taken: "s2" ended with a higher number than "s3" has come to.
  const best = new Map<SourceId, Entry>()
  for (const entry of work.entries) {
    const { sourceId } = entry.item
    const old = best.get(sourceId)
    if (!isChosen(sourceId, ask, sites)) continue
    if (!old || rank(entry) > rank(old) || (rank(entry) === rank(old) && later(old, entry) > 0)) best.set(sourceId, entry)
  }
  const number = new Map([...best.values()].map((entry) => [entry, ask.order === 'popular' ? reached(entry.item) : 0]))
  return [...best.values()].sort((a, b) => rank(b) - rank(a) || number.get(b)! - number.get(a)! || later(a, b))
}

/** A work on the page: where it is there, the first place first, and when its newest chapter came. 0 = nobody knows. */
export interface Shown { one: Judged; entries: Entry[]; time: number }

/** What stands on the page, the first first. */
export function arrange(works: readonly Judged[], ask: FeedAsk, sites: Sites, now: number, own: Own = nobody): Shown[] {
  const shown = works.flatMap((one) => {
    if (one.out || (ask.kind && one.kind !== ask.kind)) return []
    const fits = fitting(one.work, ask, sites)
    if (!fits.length) return []
    const entries = placed(one.work, ask, sites, own)
    const counts = ask.order === 'new' ? timely(fits) : fits
    // Among the newest it stands where its first place puts it: who reads it there has nothing of a chapter on another site.
    const time = Math.min(now, (ask.order === 'new' && (counts.includes(entries[0]) || !isGuess(entries[0])) && entries[0].item.time) || newest(counts))
    const hot = one.fame - A_DAY_COSTS * (time ? Math.min(MOST_DAYS, (now - time) / DAY) : MOST_DAYS)
    // What nobody can date is no news. Where its site is chosen it stands behind everything else.
    return ask.order === 'new' && !time && !ask.sites ? [] : [{ one, entries, time, hot }]
  })
  const byId = (a: Judged, b: Judged): number => (a.work.id < b.work.id ? -1 : 1)
  return shown.sort((a, b) => (ask.order === 'new' ? b.time - a.time : 0) || b.hot - a.hot || byId(a.one, b.one))
}

/** Of a chapter that was sold its site only says when it was put there. Everybody can read it since a later day (see `timedFirst`). */
const placeOf = (item: Listed, sites: Sites): FeedPlace => ({
  sourceId: item.sourceId, url: item.url, language: languageOf(item, sites.info(item.sourceId)), latestChapter: item.latestChapter,
  ...(item.latestAt && !(item.time && item.time > item.latestAt) ? { latestAt: item.latestAt } : {})
})

const TONES = /[\u0101\u0113\u012b\u014d\u016b\u01ce\u011b\u01d0\u01d2\u01d4\u01d6\u01d8\u01da\u01dc]/i
/** What a site calls it. Nobody looks for Chinese with its tones ("Huǒfèng Liáoyuán"): there its English name counts. */
function calledBy({ item, title }: Entry): { name: string; key: string } {
  const english = item.kind === 'manhua' && TONES.test(item.title) ? item.names?.find((name) => /^[ -~’]+$/.test(name)) : undefined
  return english ? { name: english, key: workKey(english) } : { name: item.title, key: title }
}

/** What most of its sites call it. Among as many, the name without additions and not in capitals, then the one of the first site. */
function titleOf({ entries }: Work, first: Entry): string {
  const names = entries.map(calledBy)
  const count = new Map<string, number>()
  for (const { key } of names) count.set(key, (count.get(key) ?? 0) + 1)
  const isPlain = ({ name }: { name: string }): boolean => plainName(name) === name && !(name === name.toUpperCase() && /[A-Z]{4}/.test(name))
  return [names[entries.indexOf(first)], ...names].reduce((best, one) => {
    const more = count.get(one.key)! - count.get(best.key)!
    return more > 0 || (more === 0 && isPlain(one) && !isPlain(best)) ? one : best
  }).name
}

const hostOf = (url: string): string => { try { return new URL(url).host.replace(/^www\./, '') } catch { return url } }

/** The work for the window. */
export function shownAs({ one: { work, kind, known, fame, art }, entries, time }: Shown, ask: FeedAsk, sites: Sites, own: Own = nobody): FeedWork {
  const places = entries.map(({ item }) => placeOf(item, sites))
  const reads = own.placeOf(work)
  if (reads && isChosen(reads.sourceId, ask, sites)) {
    // The library knows it by its own address. Where that is not listed now, nothing is known of its chapters. An address on
    // another host is from before the site moved, and leads nowhere.
    const listed = places.find((place) => place.sourceId === reads.sourceId), hasMoved = !!listed && hostOf(listed.url) !== hostOf(reads.url)
    const here = hasMoved ? listed : places.find((place) => isSamePage(place.url, reads.url)) ?? { language: sites.info(reads.sourceId)!.language, latestChapter: null }
    places.splice(0, places.length, { ...here, ...(hasMoved ? { sourceId: listed.sourceId, url: listed.url } : reads) }, ...places.filter((place) => place.sourceId !== reads.sourceId))
  }
  const [{ latestChapter, latestAt }] = places
  const seriesId = own.seriesOf(work)
  return {
    id: work.id, title: titleOf(work, entries[0]), thumbnail: entries.find(({ item }) => item.thumbnail)?.item.thumbnail ?? null, ...(art ? { art } : {}), ...(kind ? { kind } : {}), places,
    latestChapter, ...(latestAt ? { latestAt } : {}), ...(time ? { time } : {}), fame: Math.round(fame * 100) / 100, known, ...(seriesId ? { seriesId } : {})
  }
}
