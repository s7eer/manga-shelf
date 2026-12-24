import { orderChapters, orderOf, type OrderedChapter, type OrderOptions } from './chapter-order'
import type { SourceChapter, SourceId, SourceMangaDetails } from './sources'
import type { Chapter, Series } from './types'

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
}

/** Series the reader put (or left) on the shelf: everything but works that were only opened. */
export const isShelved = (series: Pick<Series, 'web'>): boolean => !series.web || series.web.shelved

/** The site's list as oldest-first (see chapter-order.ts). */
export const oldestFirst = (chapters: SourceChapter[]): SourceChapter[] => orderOf(chapters).map((entry) => entry.chapter)

/** How the library calls a site's chapter: by its number, or by the site's words where the number is not enough. */
const labelOf = ({ chapter, shared }: OrderedChapter, novel: boolean): string => {
  const title = chapter.title.trim()
  if (chapter.number === null) return title || 'Special chapter'
  return (shared || novel) && title ? title : `Chapter ${chapter.number}`
}

/** A site's chapters as library chapters, oldest first. A chapter listed twice (two uploads) counts once. */
export function webChapters(chapters: SourceChapter[], options: OrderOptions = {}): Chapter[] {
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

/**
 * The chapter list after a fresh look at the site: page counts, saved files and
 * keys are kept. `added` names what is new: what came after the last chapter known
 * before. Older ones that were missing are filled in without calling them new. A list
 * that lost most of its chapters is a site in trouble, not news: the old one stays.
 */
export function mergeWebChapters(old: Chapter[], fresh: SourceChapter[], options: { novel?: boolean } = {}): { chapters: Chapter[]; added: string[] } {
  const next = webChapters(fresh, { ...options, known: new Map(old.map((chapter) => [chapter.file, chapter.key])) })
  // A site with many languages is read in one of them now: its list is shorter for a good reason.
  const shrunk = next.length < old.length / 2 && !fresh.some((chapter) => chapter.language)
  if (!next.length || shrunk) return { chapters: old, added: [] }
  const before = new Map(old.map((chapter) => [chapter.key, chapter]))
  let chapters = next.map((chapter) => keepKnown(chapter, before.get(chapter.key)))
  // A chapter on disk stays, also when the site has taken it down.
  const listed = new Set(chapters.map((chapter) => chapter.key))
  const kept = old.filter((chapter) => chapter.absolutePath && !listed.has(chapter.key))
  for (const chapter of kept) {
    const at = chapters.findIndex((other) => other.number > chapter.number)
    chapters = at < 0 ? [...chapters, chapter] : [...chapters.slice(0, at), chapter, ...chapters.slice(at)]
  }
  // An extra can stand behind the newest chapter for good: the last known chapter with a number counts, if there is one.
  const lastKnown = (test: (chapter: Chapter) => boolean): number => chapters.reduce((top, chapter, index) => (before.has(chapter.key) && test(chapter) ? index : top), -1)
  const last = Math.max(lastKnown((chapter) => Number.isFinite(chapter.number)), 0) || lastKnown(() => true)
  const added = old.length ? chapters.slice(last + 1).flatMap((chapter) => (before.has(chapter.key) ? [] : [chapter.key])) : []
  return { chapters, added: added.length > TOO_MANY && added.length > old.length ? [] : added }
}

/** The library's chapters the way the site lists them (the newest first), for when it cannot be asked. */
export const siteChapters = (series: Pick<Series, 'chapters'>): SourceChapter[] =>
  series.chapters.map((chapter): SourceChapter => ({
    url: chapter.file, title: chapter.label, number: Number.isFinite(chapter.number) ? chapter.number : null, dateText: null
  })).reverse()

/** Is there anything new to save about this work? (Chapter lists are compared by address.) */
export const sameChapters = (a: Chapter[], b: Chapter[]): boolean =>
  a.length === b.length && a.every((chapter, index) => chapter.key === b[index].key && chapter.file === b[index].file && chapter.label === b[index].label && chapter.volume === b[index].volume)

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

/** The title to look a series up by: a web work titled in Arabic is looked up by the name in its address. */
export function lookupTitle(series: Pick<Series, 'title' | 'web'>): string {
  if (!series.web || /[a-z]{2}/i.test(series.title)) return series.title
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

/** What the library keeps of a work's page. */
export type WebWorkInfo = Pick<SourceMangaDetails, 'sourceId' | 'url' | 'title' | 'thumbnail' | 'chapters' | 'kind' | 'status'>
