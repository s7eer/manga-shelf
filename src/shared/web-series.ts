import { orderChapters, orderOf, unlocked, type OrderedChapter, type OrderOptions } from './chapter-order'
import { isEditionName } from './editions'
import { believable } from './last-read'
import type { SourceChapter, SourceId, SourceMangaDetails } from './sources'
import { strayNumbers } from './stray-numbers'
import type { Chapter, Progress, Series } from './types'

/**
 * A work read straight from a site, kept in the library like any other series.
 * Its chapters are pages on the web: `chapter.file` is the chapter's URL and
 * `rootPath` is the work's URL. Nothing is stored on disk.
 */
export interface WebOrigin {
  sourceId: SourceId
  /** The work's page on its site. */
  url: string
  /** The site's cover image, used where a volume has no cover of its own. */
  thumbnail: string | null
  /** On the shelf. False = only read so far: it shows under "Recently read". */
  shelved: boolean
  /** When the chapter list was last fetched (ms). */
  checkedAt: number
  /** The site says it is finished: looked at rarely. */
  completed?: boolean
  /** When it was taken off Home (ms). Its place, marks and bookmarks stay, and it is there again once it is read on. */
  offHomeAt?: number
  /** The library learned of it by the notes in its folders (SavedWork): it has the chapters on disk, and never saw the site's list. */
  partial?: true
}

/** Series the reader put (or left) on the shelf: everything but works that were only opened. */
export const isShelved = (series: Pick<Series, 'web'>): boolean => !series.web || series.web.shelved

/** Taken off Home, and not read since. Only for works that are not on the shelf: those are removed in their settings. */
export const isOffHome = (series: Pick<Series, 'web'>, place: Pick<Progress, 'updatedAt'> | undefined): boolean =>
  !isShelved(series) && believable(series.web?.offHomeAt ?? 0) > believable(place?.updatedAt ?? 0)

/** The site's list as oldest-first (see chapter-order.ts). */
export const oldestFirst = (chapters: SourceChapter[]): SourceChapter[] => orderOf(chapters).map((entry) => entry.chapter)

/** How the library calls a site's chapter: by its number, or by the site's words where the number is not enough. */
const labelOf = ({ chapter, shared }: OrderedChapter, novel: boolean): string => {
  const title = chapter.title.trim()
  if (chapter.number === null) return title || 'Special chapter'
  return (shared || novel) && title ? title : `Chapter ${chapter.number}`
}

/** A site's chapters as library chapters, oldest first. A chapter listed twice (two uploads) counts once. */
export function webChapters(chapters: readonly SourceChapter[], options: OrderOptions = {}): Chapter[] {
  const { novel = false } = options
  return orderChapters(chapters, options).map((entry) => ({
    key: entry.key,
    number: entry.chapter.number ?? Number.NaN,
    label: labelOf(entry, novel),
    file: entry.chapter.url,
    ...(novel ? { kind: 'text' as const, ...(entry.chapter.volume ? { volume: entry.chapter.volume.slice(0, 80) } : {}) } : {}),
    variants: []
  }))
}

/** What the library learned about a chapter and the site does not know: it outlives a fresh list. */
const keepKnown = (chapter: Chapter, known: Chapter | undefined): Chapter => (!known ? chapter : {
  ...chapter,
  variants: known.variants,
  ...(known.pageCount ? { pageCount: known.pageCount } : {}),
  ...(known.widePages ? { widePages: known.widePages } : {}),
  // Saved on disk: the same address, so the same pages.
  ...(known.absolutePath && known.file === chapter.file ? { absolutePath: known.absolutePath, kind: known.kind } : {})
})

/** A site that suddenly has more new chapters than old ones had shown only a part of its list. */
const TOO_MANY = 10

export interface MergeOptions {
  novel?: boolean
  /** The old list only had the chapters on disk (WebOrigin.partial): what the site has beside them is no news. */
  partial?: boolean
  /** Keys of the chapters that hold the reader's place or a bookmark. */
  held?: ReadonlySet<string>
  /** Keys of the chapters that were read. */
  read?: ReadonlySet<string>
}

/** Chapters of the library that the site's list lacks and that stay all the same. */
function chaptersThatStay(old: Chapter[], listed: ReadonlySet<string>, oneLanguage: boolean, { held, read }: MergeOptions): Chapter[] {
  let goesOn = false
  return old.filter((chapter) => {
    if (listed.has(chapter.key)) return (goesOn = false)
    // The list is in one language and lacks it: the site still has it in another one. What was read
    // there stays, and the way on from it, until the chosen language takes over.
    if (oneLanguage && (held?.has(chapter.key) || read?.has(chapter.key))) goesOn = true
    // Taken down by the site: on disk it can still be read, and nobody loses their place.
    return goesOn || !!chapter.absolutePath || held?.has(chapter.key) === true
  })
}

/** Puts chapters back where they stood: after the chapter they followed, but behind lower numbers that came since. */
function putBack(chapters: Chapter[], old: Chapter[], staying: Chapter[]): Chapter[] {
  if (!staying.length) return chapters
  const stays = new Set(staying)
  const listed = new Set(chapters.map((chapter) => chapter.key))
  const known = new Set(old.map((chapter) => chapter.key))
  const behind = new Map<string | null, Chapter[]>()
  let anchor: string | null = null
  for (const chapter of old) {
    if (listed.has(chapter.key)) anchor = chapter.key
    else if (stays.has(chapter)) behind.set(anchor, [...(behind.get(anchor) ?? []), chapter])
  }
  const all: Chapter[] = []
  const waiting = [...(behind.get(null) ?? [])]
  let last = Number.NEGATIVE_INFINITY
  for (const chapter of chapters) {
    // A chapter that was there before, or the first one of a new season, comes after everything that waits.
    const after = known.has(chapter.key) || chapter.number < last
    while (waiting.length && (after || Number.isNaN(waiting[0].number) || chapter.number > waiting[0].number)) all.push(waiting.shift()!)
    all.push(chapter)
    waiting.push(...(behind.get(chapter.key) ?? []))
    if (Number.isFinite(chapter.number)) last = chapter.number
  }
  return [...all, ...waiting]
}

/**
 * The chapter list after a fresh look at the site: page counts, saved files and
 * keys are kept, and so is the reader's place. `added` names what is new: what came
 * after the last chapter known before. Older ones that were missing are filled in
 * without calling them new. A list that lost most of its chapters is a site in
 * trouble, not news: the old one stays. A locked chapter comes on the day it opens.
 */
export function mergeWebChapters(old: Chapter[], fresh: SourceChapter[], options: MergeOptions = {}): { chapters: Chapter[]; added: string[] } {
  // Up to 1.9.5 a chapter with two translations stood there twice under one address: the key that holds the place, or was read, is the one that stays.
  const worth = ({ key }: Chapter): number => (options.held?.has(key) ? 2 : options.read?.has(key) ? 1 : 0)
  const known = new Map([...old].sort((a, b) => worth(a) - worth(b)).map((chapter) => [chapter.file, chapter.key]))
  const next = webChapters(unlocked(fresh), { novel: options.novel, known })
  // A site with many languages is read in one of them now: its list is shorter for a good reason.
  const oneLanguage = fresh.some((chapter) => chapter.language)
  const listed = next.length + fresh.filter((chapter) => chapter.locked).length
  if (!next.length || (listed < old.length / 2 && !oneLanguage)) return { chapters: old, added: [] }
  const before = new Map(old.map((chapter) => [chapter.key, chapter]))
  const found = next.map((chapter) => keepKnown(chapter, before.get(chapter.key)))
  const chapters = putBack(found, old, chaptersThatStay(old, new Set(found.map((chapter) => chapter.key)), oneLanguage, options))
  // An extra can stand behind the newest chapter for good, and so can a notice called chapter 3000: the last known chapter with a number of its own counts, if there is one.
  const strays = new Set([...[...strayNumbers(fresh)].map((chapter) => chapter.url), ...[...strayNumbers(chapters)].map((chapter) => chapter.file)])
  const lastKnown = (test: (chapter: Chapter) => boolean): number => chapters.reduce((top, chapter, index) => (before.has(chapter.key) && test(chapter) ? index : top), -1)
  const counted = lastKnown((chapter) => Number.isFinite(chapter.number) && !strays.has(chapter.file))
  const last = counted < 0 ? lastKnown(() => true) : counted
  const added = old.length && !options.partial ? chapters.slice(last + 1).flatMap((chapter) => (before.has(chapter.key) ? [] : [chapter.key])) : []
  return { chapters, added: added.length > TOO_MANY && added.length > old.length ? [] : added }
}

/** The library's chapters the way the site lists them (the newest first), for when it cannot be asked. */
export const siteChapters = (series: Pick<Series, 'chapters'>): SourceChapter[] =>
  series.chapters.map((chapter): SourceChapter => ({
    url: chapter.file, title: chapter.label, number: Number.isFinite(chapter.number) ? chapter.number : null, dateText: null
  })).reverse()

/**
 * What the reader goes through: the site's list, and the library's chapters where
 * those are more (saved before the site took them down, or read in another language
 * than its list). Without this such a chapter would have no next one and no place.
 */
export function readingList(listed: SourceChapter[], series: Pick<Series, 'chapters'>): SourceChapter[] {
  const known = new Map(listed.map((chapter) => [chapter.url, chapter]))
  return series.chapters.every((chapter) => known.has(chapter.file)) ? listed : siteChapters(series).map((chapter) => known.get(chapter.url) ?? chapter)
}

/** Is there anything new to save about this work? (Chapter lists are compared by address.) */
export const sameChapters = (a: Chapter[], b: Chapter[]): boolean =>
  a.length === b.length && a.every((chapter, index) => chapter.key === b[index].key && chapter.file === b[index].file && chapter.label === b[index].label && chapter.volume === b[index].volume
    && (chapter.kind === 'text') === (b[index].kind === 'text'))

/**
 * A work that was kept as a comic, and that its site now calls a novel: what was looked up online for it belongs to the
 * comic of that name. A split made by hand stays, and so do its covers: nobody can tell any more who chose them.
 */
export function withoutComicFindings(series: Series): Series {
  const { anilist: _anilist, ...rest } = series
  if (!series.volumeMapSource || series.volumeMapSource === 'manual') return rest
  const { volumeMapSource: _source, volumesByNumber: _byNumber, ...plain } = rest
  return { ...plain, volumeMap: null }
}

/** The name in a work's address ("…/manga/one-piece/" → "one piece"): often Latin when the title is not. */
export function nameFromUrl(url: string): string | null {
  try {
    const last = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() ?? '')
    const words = last.replace(/\.\w+$/, '').replace(/[-_]+/g, ' ').trim()
    return /[a-z]{2}/i.test(words) && !/^[0-9a-f ]{24,}$/i.test(words) ? words : null
  } catch {
    return null
  }
}

/**
 * The title to look a series up by: a web work titled in Arabic is looked up by the name in its address,
 * and "Berserk (Arabic)" as Berserk.
 */
export function lookupTitle(series: Pick<Series, 'title' | 'web'>): string {
  if (!series.web) return series.title.replace(/\s+\(([^()]+)\)$/, (whole, name: string) => (isEditionName(name) ? '' : whole))
  if (/[a-z]{2}/i.test(series.title)) return series.title
  return nameFromUrl(series.web.url) ?? series.title
}

/**
 * Chapter numbers to judge a volume split by. Sites often miss chapters, so a
 * web work counts as complete up to its last one, and so does every work whose
 * volumes go by number.
 */
export function lookupNumbers(series: Pick<Series, 'chapters' | 'web'>, byNumber = !!series.web): number[] {
  const numbers = series.chapters.map((chapter) => chapter.number)
  if (!byNumber) return numbers
  const whole = numbers.filter((number) => Number.isInteger(number) && number >= 0)
  const last = whole.reduce((top, number) => Math.max(top, number), 0)
  return last >= 1 ? Array.from({ length: Math.min(last, 5000) }, (_, index) => index + 1) : numbers
}

/** What the library keeps of a work's page; `partial`: only its folders spoke of it, not its site. */
export type WebWorkInfo = Pick<SourceMangaDetails, 'sourceId' | 'url' | 'title' | 'thumbnail' | 'chapters' | 'kind' | 'status'> & Pick<WebOrigin, 'partial'>
