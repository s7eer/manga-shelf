/**
 * A work that is read on one site goes to another one, because the first is gone or has stopped.
 *
 * It stays the same work: its chapters keep their keys and only get other addresses, and everything
 * that hangs on the keys (place, marks, bookmarks, volumes, covers, view) stays by itself. What the
 * other site does not have waits in `series.away` when somebody was in it, with its marks, and is back
 * when a site brings it. Pure: the window shows the plan first (MoveDialog.tsx), then the library applies it.
 */
import { MOST_AWAY } from './away-chapters'
import { matchChapters, type ChapterMatch, type Cut, type MatchOptions } from './chapter-match'
import { normalizeAliases } from './download-folders'
import { betterKind, isNovel, kindFromPage } from './kinds'
import { seasonOf, unlocked, wordsOf } from './chapter-order'
import { seenMarks, type NewChapter } from './new-chapters'
import { withoutReadNews } from './news'
import { nextUp, partRead, type NextUp } from './next-up'
import { readTurned } from './turned-pages'
import type { FollowedWork, SourceChapter, SourceMangaDetails } from './sources'
import { nameKey } from './title-key'
import type { Bookmark, Chapter, Library, Progress, Series } from './types'
import { mergeWebChapters, nameFromUrl, putBack, type WebOrigin } from './web-series'

export interface WorkMove {
  /** The page of the work on the site it is read or followed on now. */
  from: string
  /** The work on the other site, as its page says it. */
  to: SourceMangaDetails
  /** A person showed one chapter that is the same. */
  anchor?: MatchOptions['anchor']
  /** How many pages chapters have there, by address, as far as they were asked for. */
  pages?: Readonly<Record<string, number>>
  /** Addresses of the chapters that are saved on this computer. */
  saved?: readonly string[]
}

export interface MovePlan {
  move: WorkMove
  /** The work as it is now, and as it will be. */
  old: Series
  series: Series
  /** The library has it from the other site as well: both become one. */
  twin?: Series
  match: ChapterMatch
  /** Keys of the twin's chapters → the keys they have from now on. */
  twinKeys: ReadonlyMap<string, string>
}

/** Pages of the translators at the beginning or the end. More of them, and the pictures are cut in another way. */
const FEW_PAGES = 3

type Spot = Pick<Progress, 'page' | 'share'>
const within = (value: number, last: number): number => Math.min(Math.max(1, value), Math.max(1, last))

/**
 * The same place in a chapter that has another number of pages there. With a page or two more or less it is the
 * same page, or one a little before it: nobody should miss one. A strip that is cut otherwise is as far read as before.
 */
export function samePage({ page, share }: Spot, here: number | undefined, there: number | undefined): Spot {
  const spot = (at: number, part = share): Spot => ({ page: at, ...(part === undefined ? {} : { share: part }) })
  if (!there) return spot(page)
  if (!here || here === there) return spot(within(page, there))
  if (page >= here && (share ?? 1) >= 0.9) return spot(there)
  if (Math.abs(here - there) <= Math.min(FEW_PAGES, here / 4)) return spot(within(page - Math.max(0, here - there), there))
  return spread((page - 1 + (share ?? 0)) / here, there, share !== undefined)
}

/** So far into a chapter of so many pages. */
function spread(part: number, pages: number, shares: boolean): Spot {
  const at = Math.min(part * pages, pages)
  const page = within(Math.floor(at) + 1, pages)
  return { page, ...(shares ? { share: Math.max(0, Math.min(1, Math.round((at - page + 1) * 10_000) / 10_000)) } : {}) }
}

/** A piece with so much of the pages of a whole chapter is that chapter, and what comes after it is an extra. */
const ALL_OF_IT = 0.75

/** Where a spot in a chapter that is in other pieces there lies: in which of them, and where in it. */
function acrossCut({ here, there, copies }: Cut, key: string, { page, share }: Spot, pages: number | undefined): { chapter: SourceChapter; at(count: number | undefined): Spot } {
  const index = here.indexOf(key)
  if (copies) return { chapter: there[Math.min(index, there.length - 1)], at: (count) => samePage({ page, share }, pages, count) }
  const part = !pages ? 0 : page >= pages && share === undefined ? 1 : (page - 1 + (share ?? 0)) / pages
  const at = ((index + Math.min(1, part)) / here.length) * there.length
  const piece = Math.min(there.length - 1, Math.floor(at + 1e-9))
  return {
    chapter: there[piece],
    at: (count) => {
      if (!count) return { page: 1, ...(share === undefined ? {} : { share: 0 }) }
      const isWhole = index === 0 && there.length === 1 && !!pages && pages >= count * ALL_OF_IT
      return isWhole ? samePage({ page, share }, pages, count) : spread(at - piece, count, share !== undefined)
    }
  }
}

/** A chapter there, and where in it one goes on once it is known how many pages it has. */
export interface Target {
  key: string
  chapter: SourceChapter
  at(pages: number | undefined): Spot
}

type Matched = Pick<MovePlan, 'old' | 'series' | 'match'>
type SpotIn = Spot & { chapterKey: string }

/** Where a place or a bookmark goes. Null: it stays as it is, because its chapter waits, or because its pages are saved here and stay the same. */
export function targetOf(plan: Matched, spot: SpotIn): Target | null {
  const [saved, now] = [plan.old, plan.series].map(({ chapters }) => chapters.find((entry) => entry.key === spot.chapterKey)?.absolutePath)
  return saved && now === saved ? null : sameThere(plan, spot)
}

/** The same spot on the other site, also when its pages are saved here: two of them side by side show whether the chapters are the same. Null = that site does not have it. */
export function sameThere({ old, series, match }: Matched, spot: SpotIn): Target | null {
  const chapter = old.chapters.find((entry) => entry.key === spot.chapterKey)
  const now = series.chapters.find((entry) => entry.key === spot.chapterKey)
  if (!chapter) return null
  // Of files that are ours the number of pages says nothing about the other site.
  const count = now?.absolutePath && now.absolutePath === chapter.absolutePath ? undefined : now?.pageCount
  const same = match.same.get(chapter.key)
  if (same) return { key: chapter.key, chapter: same, at: (pages) => samePage(spot, chapter.pageCount, pages ?? count) }
  const cut = match.cut.find(({ here }) => here.includes(chapter.key))
  if (!cut) return null
  const found = acrossCut(cut, chapter.key, spot, chapter.pageCount)
  return { ...found, key: series.chapters.find((entry) => entry.file === found.chapter.url)!.key }
}

/**
 * What opens there in place of a chapter that did not open here: the `same` one, or the next one after it that the other
 * site has. Null when it has not come so far.
 */
export function opensThere(plan: Matched, wanted: SpotIn, pages: WorkMove['pages'] = {}): { chapter: Chapter; page: number; same: boolean } | null {
  const { old, series, match } = plan
  const found = (target: Target, same: boolean) => ({ chapter: series.chapters.find(({ key }) => key === target.key)!, page: target.at(pages[target.chapter.url]).page, same })
  const target = sameThere(plan, wanted)
  if (target) return found(target, true)
  for (const { key } of old.chapters.slice(old.chapters.findIndex((chapter) => chapter.key === wanted.chapterKey) + 1)) {
    const next = sameThere(plan, { chapterKey: key, page: 1 })
    if (next) return found(next, false)
  }
  // Whatever it has after all that is known here.
  const chapter = series.chapters[series.chapters.findLastIndex(({ key }) => match.same.has(key)) + 1]
  return chapter && match.same.size ? { chapter, page: 1, same: false } : null
}

/** Its chapters with the ones that wait among them, by their numbers: the other site may have those. */
function withWaiting({ chapters, away = [] }: Series): Chapter[] {
  const all = [...chapters]
  for (const waits of away) {
    const at = Number.isNaN(waits.number) ? -1 : all.findIndex(({ number }) => number > waits.number)
    all.splice(at < 0 ? all.length : at, 0, waits)
  }
  return all
}

/** Where the numbers of the other site run differently, those of the chapters that wait are brought into step: reading goes on after them. */
function inStep(all: readonly Chapter[], match: ChapterMatch): Chapter[] {
  let shift = 0
  return all.map((chapter) => {
    const other = match.same.get(chapter.key)?.number
    if (other !== undefined && other !== null && !Number.isNaN(chapter.number)) shift = Math.floor(other) - Math.floor(chapter.number)
    return shift ? { ...chapter, number: chapter.number + shift } : chapter
  })
}

/**
 * A split that somebody typed counts by the numbers they saw. Where all of them run higher or lower there, its first
 * volumes hold so many more or fewer. One that was found online goes by the numbers of the books.
 */
function splitInStep({ volumeMap, volumeMapSource = 'manual' }: Series, all: readonly Chapter[], match: ChapterMatch): number[] | null {
  if (!volumeMap?.length || volumeMapSource !== 'manual') return volumeMap
  const steps = new Set(all.flatMap(({ key, number }) => { const other = match.same.get(key)?.number; return Number.isInteger(number) && Number.isInteger(other) ? [other! - number] : [] }))
  let left = steps.size === 1 ? [...steps][0] : 0
  if (!left) return volumeMap
  return volumeMap.map((size) => {
    const now = Math.max(0, size + left)
    left = left > 0 ? 0 : Math.min(0, size + left)
    return now
  })
}

/** Listed again: it needs no word of its own to stay. */
const withoutKept = ({ kept: _kept, ...chapter }: Chapter): Chapter => chapter

/** What the library will be told, or null when there is nothing to move: no such work, the same page, or a novel and a comic. */
export function planMove(library: Library, move: WorkMove, now = Date.now()): MovePlan | null {
  const { from, to, anchor, pages = {} } = move
  const old = library.series.find((series) => series.web?.url === from)
  const novel = to.kind === 'novel'
  if (!old || from === to.url || isNovel(old) !== novel || !unlocked(to.chapters).length) return null
  const twin = library.series.find((series) => series !== old && series.web?.url === to.url)
  const all = withWaiting(old)
  // What the site calls it says how its list counts ("S2"); the title here may come from another site, or from the reader.
  const names = (title: string, url: string): string => `${title} ${nameFromUrl(url) ?? ''}`
  const shown = anchor ?? shownBefore(old, all, to)
  const match = matchChapters({ title: names(old.web!.title ?? old.title, from), chapters: all }, { title: names(to.title, to.url), chapters: to.chapters }, { novel, anchor: shown })

  // The list of the other site, with our keys where a chapter is ours. No other chapter may get one of them.
  const byKey = new Map(all.map((chapter) => [chapter.key, chapter]))
  const own = new Map([...match.same].map(([key, chapter]) => [chapter.url, byKey.get(key)!]))
  const kept = twin ? { held: new Set([...placesIn(library.progress[twin.id]), ...(library.bookmarks[twin.id] ?? []).map((entry) => entry.chapterKey)]), read: new Set(library.read[twin.id]) } : {}
  const taken = new Set(byKey.keys())
  const saved = new Set(move.saved)
  const twinKeys = new Map<string, string>()
  const listed = mergeWebChapters(twin?.chapters ?? [], to.chapters, { novel, ...kept, waiting: twin?.away }).chapters.map((chapter): Chapter => {
    const ours = own.get(chapter.file)
    let { key } = ours ?? chapter
    if (!ours) {
      for (let count = 2; taken.has(key); count++) key = `${chapter.key}~${count}`
      taken.add(key)
    }
    if (twin) twinKeys.set(chapter.key, key)
    const { turned: twinTurned, ...rest } = chapter
    // Saved from the other site already; else saved from ours: the same files under another address.
    if (chapter.absolutePath) {
      const count = chapter.pageCount ?? pages[chapter.file]
      const turned = readTurned(twinTurned, count) ?? readTurned(ours?.turned, count)
      return { ...rest, key, ...(turned ? { turned } : {}) }
    }
    if (ours?.absolutePath) return { ...withoutKept(ours), number: chapter.number, label: chapter.label, file: chapter.file }
    // The text of a novel leaves no file here that would say that it is saved.
    const isText = novel && !!ours && saved.has(ours.file)
    const count = pages[chapter.file] ?? chapter.pageCount
    // As many pages as here, as far as anybody knows: turned pages say for how many they are (turned-pages.ts).
    const turned = readTurned(twinTurned, count) ?? readTurned(ours?.turned, count)
    return { ...rest, key, ...(isText ? { kept: true as const } : {}), ...(count ? { pageCount: count } : {}), ...(turned ? { turned } : {}) }
  })
  const here = new Set(listed.map((chapter) => chapter.key))
  const stepped = inStep(all, match)
  const left = stepped.filter((chapter) => !here.has(chapter.key))
  const stays = left.filter((chapter) => chapter.absolutePath || saved.has(chapter.file))
  const theirs = twin?.away ? stillWaiting(twin.away, { all, stepped, left, match }, twinKeys, taken) : []
  // Nothing is lost with a chapter that nobody opened: when a site brings it, it is in its list.
  const touched = new Set([...touchedIn(library, old.id), ...(twin ? touchedIn(library, twin.id) : []).flatMap((key) => twinKeys.get(key) ?? [])])
  const away = [...left.filter((chapter) => touched.has(chapter.key) && !stays.includes(chapter)), ...theirs].slice(0, MOST_AWAY)
  // No fresh list may take them away: a drive with chapters can be away for a day.
  const chapters = putBack(listed, stepped, stays).map((chapter) => (stays.includes(chapter) ? { ...chapter, kept: true as const } : chapter))
  const back = shown && match.same.has(shown.key) ? { shown: { key: shown.key, url: byKey.get(shown.key)!.file } } : {}
  return { move, old, series: movedSeries(old, twin, to, { chapters, away, twinKeys, volumeMap: splitInStep(old, all, match), before: { at: now, ...back } }), ...(twin ? { twin } : {}), match, twinKeys }
}

/** Keys of the chapters with a place, a read mark or a bookmark in them. */
const touchedIn = ({ progress, read, bookmarks }: Library, id: string): string[] => [...placesIn(progress[id]), ...(read[id] ?? []), ...(bookmarks[id] ?? []).map((entry) => entry.chapterKey)]

/** The chapters of the old work: all of them, the same with the numbers of the other site, and those of them that it does not list. */
interface Ours { all: readonly Chapter[]; stepped: readonly Chapter[]; left: readonly Chapter[]; match: ChapterMatch }

/**
 * The chapters that wait in the twin, and that its site does not list yet either, with a key nobody else has here. One that is
 * a chapter of ours as well gets its key and waits there. Notes all keys in `twinKeys`.
 */
function stillWaiting(away: readonly Chapter[], ours: Ours, twinKeys: Map<string, string>, taken: Set<string>): Chapter[] {
  return away.filter(({ key }) => !twinKeys.has(key)).flatMap((chapter) => {
    const own = sameWaiting(chapter, away, ours)
    let key = own?.key ?? chapter.key
    if (!own) for (let count = 2; taken.has(key); count++) key = `${chapter.key}~${count}`
    taken.add(key)
    twinKeys.set(chapter.key, key)
    return own ? [] : [{ ...chapter, key }]
  })
}

/** By its address, else by its number, where only one chapter has it on either side and nothing speaks against it. */
function sameWaiting(chapter: Chapter, away: readonly Chapter[], { all, stepped, left, match }: Ours): Chapter | undefined {
  const known = all.find(({ file }) => file === chapter.file)
  const numbered = Number.isFinite(chapter.number)
  const same = ({ number, label }: Chapter): boolean => (numbered ? number === chapter.number : !Number.isFinite(number) && wordsOf(label) === wordsOf(chapter.label))
  if (known || match.unsure || away.filter(same).length !== 1 || stepped.filter(same).length !== 1) return known
  return left.find((own) => same(own) && seasonOf(own.label) === seasonOf(chapter.label) && own.volume === chapter.volume && !match.before?.here.includes(own.key))
}

/** On the way back the chapter that somebody showed on the way here is the same one still. */
function shownBefore({ web }: Series, all: readonly Chapter[], to: SourceMangaDetails): MatchOptions['anchor'] {
  const { url, shown } = web!.before ?? {}
  return url === to.url && shown && all.some(({ key }) => key === shown.key) && to.chapters.some((chapter) => chapter.url === shown.url) ? shown : undefined
}

interface Moved {
  chapters: Chapter[]
  away: Chapter[]
  twinKeys: ReadonlyMap<string, string>
  volumeMap: number[] | null
  before: Pick<NonNullable<WebOrigin['before']>, 'at' | 'shown'>
}

function movedSeries(old: Series, twin: Series | undefined, to: SourceMangaDetails, { chapters, away, twinKeys, volumeMap, before }: Moved): Series {
  const { away: _away, newChapters: _new, aliases: _aliases, ...rest } = old
  const known = new Set([...chapters, ...away].map((chapter) => chapter.key))
  const news = [...new Set([...(old.newChapters ?? []), ...(twin?.newChapters ?? []).flatMap((key) => twinKeys.get(key) ?? [])])].filter((key) => known.has(key))
  const sameNews = !twin && news.length === old.newChapters?.length
  const names = new Set([nameKey(old.title)])
  const aliases = normalizeAliases([...(old.aliases ?? []), to.title, nameFromUrl(to.url), ...(twin ? [twin.title, ...(twin.aliases ?? [])] : [])]
    .filter((name) => { const key = nameKey(name ?? ''); return key && !names.has(key) && names.add(key) }))
  const kind = betterKind(betterKind(old.workKind, twin?.workKind), kindFromPage(to))
  const covers = twin?.customCovers || old.customCovers ? { ...twin?.customCovers, ...old.customCovers } : undefined
  const { offHomeAt: _off, completed: _completed, partial: _partial, before: _before, title: _title, ...web } = old.web!
  return {
    ...rest, volumeMap,
    // What the reader chose or looked up for one of the two is there for both.
    ...(!old.volumeMap?.length && twin?.volumeMap?.length ? { volumeMap: twin.volumeMap, volumeMapSource: twin.volumeMapSource } : {}),
    ...(!old.anilist && twin?.anilist ? { anilist: twin.anilist } : {}),
    ...(!old.view && twin?.view ? { view: twin.view } : {}),
    ...(twin?.askedEarlier ? { askedEarlier: true } : {}),
    ...(kind ? { workKind: kind } : {}),
    ...(covers ? { customCovers: twin?.customCovers ? covers : old.customCovers } : {}),
    ...(aliases.length ? { aliases: aliases.length === old.aliases?.length ? old.aliases : aliases } : {}),
    ...(news.length ? { newChapters: sameNews ? old.newChapters : news } : {}),
    addedAt: Math.min(old.addedAt, twin?.addedAt ?? Infinity),
    rootPath: to.url, chapters, ...(away.length ? { away } : {}),
    web: {
      ...web, sourceId: to.sourceId, url: to.url, ...(to.title !== old.title ? { title: to.title } : {}), thumbnail: to.thumbnail ?? web.thumbnail, shelved: web.shelved || twin?.web?.shelved === true, checkedAt: before.at,
      ...(to.status === 'completed' ? { completed: true } : {}), before: { sourceId: web.sourceId, url: web.url, ...before }
    }
  }
}

/** Nearly all of it was read: then the rest was only skipped. */
const NEARLY_ALL = 0.9

/** Keys that count as read after the move because of what was read here in other pieces, or before a chapter that was shown. */
function readAlong(plan: MovePlan, read: ReadonlySet<string>, place: Progress | undefined): string[] {
  const keys = new Map(plan.series.chapters.map((chapter) => [chapter.file, chapter.key]))
  const keysOf = (chapters: readonly SourceChapter[]): string[] => chapters.flatMap((chapter) => keys.get(chapter.url) ?? [])
  const { cut, before, same } = plan.match
  const pieces = cut.flatMap((part) => {
    if (part.copies ? part.here.some((key) => read.has(key)) : part.here.every((key) => read.has(key))) return keysOf(part.there)
    // The place lies inside: the pieces before it were read.
    const target = place && part.here.includes(place.chapterKey) ? targetOf(plan, place) : null
    return target ? keysOf(part.there.slice(0, part.there.indexOf(target.chapter))) : []
  })
  const done = before ? before.here.filter((key) => read.has(key)).length : 0
  // One that is surely a chapter of ours has the mark of that one, or none.
  const ours = new Set(same.values())
  return [...(before && done > 0 && done >= before.here.length * NEARLY_ALL ? keysOf(before.there.filter((chapter) => !ours.has(chapter))) : []), ...pieces]
}

/** The chapters somebody has a place in: where they are, and where the way back leads. */
export const placesIn = (place: Progress | undefined): string[] => (place ? [place, place.other].flatMap((spot) => spot?.chapterKey ?? []) : [])

/** How far along the story a place is, in chapters. */
function howFar({ series, match }: Pick<MovePlan, 'series' | 'match'>, place: Progress, read: ReadonlySet<string>): number {
  const { chapters, away = [] } = series
  const at = chapters.findIndex((chapter) => chapter.key === place.chapterKey)
  if (at >= 0) return at + partRead(place, chapters[at].pageCount)
  const waits = away.find((chapter) => chapter.key === place.chapterKey)
  // Behind everything the site has: somebody has come that far, whether or not the chapters before it were marked.
  if (waits && Number.isFinite(waits.number) && !match.unsure && !match.before?.here.includes(waits.key) && !chapters.some(({ number }) => number >= waits.number)) {
    return chapters.length + away.filter(({ number }) => number < waits.number).length + partRead(place, waits.pageCount)
  }
  const next = nextUp(series, place, read)
  return !next || next.step === 'start' ? 0 : chapters.indexOf(next.chapter) + (next.step === 'done' ? 1 : 0)
}

/**
 * The place in a work that two have become: the one that is further along, unless nobody has read there. What either of
 * them noted further on still is where somebody really is, so it stays beside it.
 */
function together(plan: MovePlan, one: Progress, two: Progress, read: ReadonlySet<string>): Progress {
  const far = (spot: Progress['other'] & object): number => howFar(plan, { ...spot, updatedAt: 0 }, read)
  const { other: own, ...place } = (!one.glance === !two.glance ? far(two) > far(one) : !!one.glance) ? two : one
  const [ahead] = [one.other, two.other].flatMap((spot) => (spot && far(spot) > far(place) ? [spot] : [])).sort((a, b) => far(b) - far(a))
  const other = ahead ?? own
  return { ...place, updatedAt: Math.max(one.updatedAt, two.updatedAt), ...(other ? { other } : {}) }
}

const isSameSpot = (one: SpotIn, other: SpotIn): boolean => one.chapterKey === other.chapterKey && one.page === other.page && one.share === other.share

export function movedLibrary(library: Library, move: WorkMove, now = Date.now()): Library {
  const plan = planMove(library, move, now)
  const { from, to } = move
  if (!plan && (from === to.url || library.series.some((series) => series.web?.url === from) || !library.followed.some((entry) => entry.url === from))) return library
  const next: Library = { ...library, followed: movedFollows(library.followed, move, now), news: movedNews(library.news, move, plan) }
  if (!plan) return next
  const { old, series, twin, twinKeys } = plan
  const pages = (target: Target): number | undefined => move.pages?.[target.chapter.url]
  const moved = <T extends Spot & { chapterKey: string }>(entry: T): T => {
    const target = targetOf(plan, entry)
    return target ? { ...entry, chapterKey: target.key, ...target.at(pages(target)) } : entry
  }
  const theirs = <T extends { chapterKey: string }>(entry: T): T | null => { const key = twinKeys.get(entry.chapterKey); return key === undefined ? null : key === entry.chapterKey ? entry : { ...entry, chapterKey: key } }
  /** A place with the other one beside it. */
  const both = (place: Progress, to: <T extends SpotIn>(spot: T) => T | null): Progress | undefined => {
    const { other, ...here } = place
    const [now, beside] = [to(here), other && to(other)]
    return now ? { ...now, ...(beside ? { other: beside } : {}) } : undefined
  }

  const before = library.read[old.id] ?? []
  const known = new Set(before)
  const read = [...new Set([...before, ...readAlong(plan, known, library.progress[old.id]), ...(twin ? library.read[twin.id] ?? [] : []).flatMap((key) => twinKeys.get(key) ?? [])])]
  const done = new Set(read)
  const own = library.progress[old.id] && both(library.progress[old.id], moved)
  const other = twin && library.progress[twin.id] && both(library.progress[twin.id], theirs)
  const place = own && other ? together(plan, own, other, done) : own ?? other
  const marks: Bookmark[] = []
  for (const entry of [...(library.bookmarks[old.id] ?? []).map(moved), ...(twin ? library.bookmarks[twin.id] ?? [] : []).flatMap((entry) => theirs(entry) ?? [])]) {
    if (!marks.some((one) => isSameSpot(one, entry))) marks.push(entry)
  }

  const without = <T>(record: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(record).filter(([id]) => id !== old.id && id !== twin?.id))
  return {
    ...next,
    series: library.series.flatMap((entry) => (entry === old ? withoutReadNews(series, read) : entry === twin ? [] : entry)),
    progress: place ? { ...without(library.progress), [old.id]: place } : without(library.progress),
    read: read.length ? { ...without(library.read), [old.id]: read.length === before.length ? before : read } : without(library.read),
    bookmarks: marks.length ? { ...without(library.bookmarks), [old.id]: marks } : without(library.bookmarks)
  }
}

/** It is followed there from now on. What that site has already is no news. */
function movedFollows(followed: readonly FollowedWork[], { from, to }: WorkMove, now: number): FollowedWork[] {
  const entry = followed.find((one) => one.url === from)
  if (!entry) return followed as FollowedWork[]
  const twin = followed.find((one) => one.url === to.url)
  const { completed: _completed, seen: _seen, ...rest } = entry
  const moved: FollowedWork = {
    ...rest, sourceId: to.sourceId, url: to.url, thumbnail: to.thumbnail ?? entry.thumbnail, followedAt: Math.min(entry.followedAt, twin?.followedAt ?? Infinity),
    ...(to.kind ? { kind: to.kind } : {}), seen: twin?.seen ?? seenMarks(to.chapters), checkedAt: now, ...(to.status === 'completed' ? { completed: true as const } : {})
  }
  return followed.flatMap((one) => (one === entry ? moved : one === twin ? [] : one))
}

/** New chapters that were told and not opened yet, at their new address. */
function movedNews(news: NewChapter[], { from, to }: WorkMove, plan: MovePlan | null): NewChapter[] {
  if (!news.some((entry) => entry.work === from)) return news
  const there = new Map((plan?.old.chapters ?? []).flatMap((chapter) => { const other = plan!.match.same.get(chapter.key); return other ? [[chapter.file, other.url]] : [] }))
  const known = new Set(news.map((entry) => entry.url))
  return news.flatMap((entry) => {
    if (entry.work !== from) return entry
    const url = there.get(entry.url)
    return url && !known.has(url) ? { ...entry, sourceId: to.sourceId, work: to.url, thumbnail: to.thumbnail ?? entry.thumbnail, url } : []
  })
}

/* ---------- what is told before anything changes ---------- */

export interface MoveFacts {
  /** What goes along: the place, chapters that were read, bookmarks, chapters saved on this computer. */
  begun: boolean
  read: number
  bookmarks: number
  saved: number
  /** What is not there and waits, and how much of it was read or has a bookmark. */
  gone: Chapter[]
  goneRead: number
  goneBookmarks: number
  /** There, but its site keeps it locked. */
  locked: Chapter[]
  /** There, and not known here. */
  more: SourceChapter[]
  /** Where reading goes on afterwards. */
  next: NextUp | null
  /** Numbers of the chapters that are missing there between the place and that chapter: a hole in the story. */
  hole: { from: number; to: number } | null
}

export function moveFacts(library: Library, plan: MovePlan): MoveFacts {
  const { old, series, match, move } = plan
  // One that is saved on this computer stays in the list.
  const listed = new Set(series.chapters.map((chapter) => chapter.key))
  const lost = new Set([...match.gone, ...match.locked].filter((key) => !listed.has(key)))
  const here = (keys: readonly string[]): Chapter[] => { const wanted = new Set(keys); return old.chapters.filter((chapter) => wanted.has(chapter.key) && lost.has(chapter.key)) }
  /** Chapters with no place there: those, and the ones before a chapter that was shown, where the lists count too differently. */
  const noPlace = new Set([...lost, ...(match.before?.here ?? []).filter((key) => !listed.has(key))])
  const known = new Set(old.chapters.map((chapter) => chapter.key))
  const read = (library.read[old.id] ?? []).filter((key) => known.has(key))
  const bookmarks = library.bookmarks[old.id] ?? []
  const after = movedLibrary(library, move)
  const saved = new Set(move.saved)
  const place = after.progress[old.id]
  const next = nextUp(series, place, new Set(after.read[old.id]))
  const last = place && [...series.chapters, ...(series.away ?? [])].find((chapter) => chapter.key === place.chapterKey)?.number
  const isThere = !!place && listed.has(place.chapterKey)
  const to = next?.step === 'next' ? Math.ceil(next.chapter.number) - 1 : Number.NaN
  // The chapter of the place belongs to it when it is missing as well.
  const hole = last !== undefined && to > Math.floor(last) ? { from: isThere ? Math.floor(last) + 1 : Math.ceil(last), to } : null
  return {
    begun: !!library.progress[old.id], read: read.filter((key) => !lost.has(key)).length, goneRead: read.filter((key) => lost.has(key)).length,
    bookmarks: bookmarks.filter((entry) => !noPlace.has(entry.chapterKey)).length, goneBookmarks: bookmarks.filter((entry) => noPlace.has(entry.chapterKey)).length,
    saved: old.chapters.filter((chapter) => chapter.absolutePath || saved.has(chapter.file)).length,
    gone: here(match.gone), locked: here(match.locked), more: match.more, next, hole
  }
}

/* ---------- taking it back ---------- */

/**
 * The library as it was before the move, with everything that was read, marked or changed since then. `before` and
 * `after` are the library on either side of the move. Where two works had become one, what happened in a chapter that only
 * the other one has belongs to that one.
 */
export function takeBackMove(library: Library, before: Library, after: Library, move: WorkMove): Library {
  const { from, to } = move
  const followed = library.followed === after.followed ? before.followed : takeBackFollows(library.followed, before.followed, from, to.url)
  const news = library.news === after.news ? before.news : [...library.news.filter((entry) => entry.work !== to.url), ...before.news.filter((entry) => entry.work === from || entry.work === to.url)].sort((a, b) => b.seenAt - a.seenAt)
  const old = before.series.find((series) => series.web?.url === from)
  const now = old && library.series.find((series) => series.id === old.id)
  if (!old || !now) return { ...library, followed, news }
  const { id } = old
  const moved = after.series.find((series) => series.id === id)!
  const twin = before.series.find((series) => series !== old && series.web?.url === to.url)
  const restored = library.series.map((series) => (series === now ? restore(now, moved, old) : series))
  if (twin) restored.splice(Math.min(before.series.indexOf(twin), restored.length), 0, twin)

  const place = library.progress[id]
  const keys = new Set([...old.chapters, ...(old.away ?? [])].map((chapter) => chapter.key))
  // Somebody read on, in a chapter that both sites have. The way back leads where it did, unless that is another one since.
  const readOn = ({ other, ...here }: Progress): Progress => {
    const beside = isSame(other, after.progress[id]?.other) ? before.progress[id]?.other : other && keys.has(other.chapterKey) ? other : undefined
    return { ...here, ...(beside ? { other: beside } : {}) }
  }
  const stands = place && !isSame(place, after.progress[id]) && keys.has(place.chapterKey) ? readOn(place) : before.progress[id]
  const toTwin = new Map(twin ? [...planMove(before, move)?.twinKeys ?? []].map(([key, here]) => [here, key]) : [])
  /** Its key in the other work, of a chapter that only that one has. */
  const onlyThere = (key: string): string | undefined => (keys.has(key) ? undefined : toTwin.get(key))
  const [read, theirRead] = takenApart(library.read[id], after.read[id], [before.read[id], twin && before.read[twin.id]], (key) => key, onlyThere)
  const [bookmarks, theirBookmarks] = takenApart(library.bookmarks[id], after.bookmarks[id], [before.bookmarks[id], twin && before.bookmarks[twin.id]], (entry) => entry.id, (entry) => {
    const chapterKey = onlyThere(entry.chapterKey)
    return chapterKey === undefined ? undefined : { ...entry, chapterKey }
  })
  const put = <T>(record: Record<string, T>, own: T | undefined, other: T | undefined): Record<string, T> => {
    const { [id]: _, ...rest } = record
    return { ...rest, ...(own === undefined ? {} : { [id]: own }), ...(twin && other !== undefined ? { [twin.id]: other } : {}) }
  }
  return {
    ...library, series: restored, followed, news,
    progress: put(library.progress, stands, twin && twinPlace(place, after.progress[id], before.progress[twin.id], { toTwin, onlyThere })),
    read: put(library.read, read, theirRead),
    bookmarks: put(library.bookmarks, bookmarks, theirBookmarks)
  }
}

/**
 * The marks of a work that goes back, and of the other one it was made of: as they were (`first`), with what was added and
 * taken away since. `there` gives an entry as it stands in the other work, when it belongs to that one alone.
 */
function takenApart<T>(list: readonly T[] = [], then: readonly T[] = [], first: [T[] | undefined, T[] | undefined], idOf: (entry: T) => string, there: (entry: T) => T | undefined): [T[] | undefined, T[] | undefined] {
  const [now, was] = [new Set(list.map(idOf)), new Set(then.map(idOf))]
  const [added, gone] = [list.filter((entry) => !was.has(idOf(entry))), then.filter((entry) => !now.has(idOf(entry)))]
  const goneHere = new Set(gone.map(idOf))
  const goneThere = new Set(gone.flatMap((entry) => there(entry) ?? []).map(idOf))
  const own = [...(first[0] ?? []).filter((entry) => !goneHere.has(idOf(entry))), ...added.filter((entry) => there(entry) === undefined)]
  const theirs = [...(first[1] ?? []).filter((entry) => !goneThere.has(idOf(entry))), ...added.flatMap((entry) => there(entry) ?? [])]
  return [own.length ? own : undefined, theirs.length ? theirs : first[1]?.length ? undefined : first[1]]
}

/**
 * The place in the other one of two works that were one. Where somebody has read since in a chapter that only it has, that is
 * its place now, also when reading then went on elsewhere and the place there was only kept beside it.
 */
function twinPlace(
  place: Progress | undefined, was: Progress | undefined, own: Progress | undefined,
  { toTwin, onlyThere }: { toTwin: ReadonlyMap<string, string>; onlyThere(key: string): string | undefined }
): Progress | undefined {
  if (!place || place.updatedAt < (own?.updatedAt ?? 0)) return own
  const isNew = (spot: SpotIn): boolean => onlyThere(spot.chapterKey) !== undefined && ![was, was?.other].some((then) => then && isSameSpot(then, spot))
  const { other, ...here } = place
  if (isNew(place)) {
    const key = other && toTwin.get(other.chapterKey)
    const beside = isSame(other, was?.other) ? own?.other : other && key !== undefined ? { ...other, chapterKey: key } : undefined
    return { ...here, chapterKey: onlyThere(place.chapterKey)!, ...(beside ? { other: beside } : {}) }
  }
  return other && isNew(other) ? { ...other, chapterKey: onlyThere(other.chapterKey)!, updatedAt: place.updatedAt } : own
}

/** By what they say: the library may have been written anew meanwhile. */
const isSame = (one: unknown, other: unknown): boolean => one === other || JSON.stringify(one) === JSON.stringify(other)

/** Every field as it was, but for what somebody changed since the move. The list and its site always go back. */
function restore(now: Series, moved: Series, old: Series): Series {
  const back: Record<string, unknown> = {}
  for (const name of new Set([...Object.keys(old), ...Object.keys(now)]) as Set<keyof Series>) {
    const always = name === 'chapters' || name === 'away' || name === 'web' || name === 'rootPath' || name === 'newChapters'
    const value = always || isSame(now[name], moved[name]) ? old[name] : now[name]
    if (value !== undefined) back[name] = value
  }
  return back as unknown as Series
}

function takeBackFollows(now: readonly FollowedWork[], first: readonly FollowedWork[], from: string, to: string): FollowedWork[] {
  const [entry, twin] = [first.find((one) => one.url === from), first.find((one) => one.url === to)]
  // Not followed before, or not any more: that was somebody's choice.
  if (!entry || !now.some((one) => one.url === to)) return now as FollowedWork[]
  return now.flatMap((one) => (one.url === to ? (twin ? [entry, twin] : entry) : one))
}
