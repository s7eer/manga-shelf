import { isEditionName } from './editions'
import type { SourceChapter, SourceId, SourceMangaDetails } from './sources'
import { textHash } from './text-hash'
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
}

/** Series the reader put (or left) on the shelf: everything but works that were only opened. */
export const isShelved = (series: Pick<Series, 'web'>): boolean => !series.web || series.web.shelved

/** The site's list as oldest-first, sorted by chapter number; specials follow the chapter before them. */
export function oldestFirst(chapters: SourceChapter[]): SourceChapter[] {
  const numbered = chapters.filter((chapter) => chapter.number !== null)
  const siteIsNewestFirst = numbered.length >= 2 && numbered[0].number! > numbered[numbered.length - 1].number!
  const chronological = siteIsNewestFirst ? [...chapters].reverse() : [...chapters]

  let anchor = Number.NEGATIVE_INFINITY
  const keyed = chronological.map((chapter, index) => {
    if (chapter.number !== null) anchor = chapter.number
    return { chapter, key: chapter.number ?? anchor, special: chapter.number === null ? 1 : 0, index }
  })
  keyed.sort((a, b) =>
    (a.key < b.key ? -1 : a.key > b.key ? 1 : 0) || a.special - b.special || a.index - b.index)
  return keyed.map((entry) => entry.chapter)
}

/** The stable key of a site's chapter: its number, or its address for a special. */
export const webChapterKey = (chapter: Pick<SourceChapter, 'number' | 'url'>): string =>
  chapter.number !== null ? String(chapter.number) : `special-${textHash(chapter.url)}`

/** A site's chapters as library chapters, oldest first. A number listed twice (two translations) counts once. */
export function webChapters(chapters: SourceChapter[]): Chapter[] {
  const seen = new Set<string>()
  return oldestFirst(chapters).flatMap((chapter) => {
    const key = webChapterKey(chapter)
    if (seen.has(key)) return []
    seen.add(key)
    return [{
      key,
      number: chapter.number ?? Number.NaN,
      label: chapter.number !== null ? `Chapter ${chapter.number}` : chapter.title.trim() || 'Special chapter',
      file: chapter.url,
      variants: []
    }]
  })
}

/**
 * The chapter list after a fresh look at the site: page counts are kept, and
 * chapters that were not there before are named. A list that lost most of its
 * chapters is a site in trouble, not news: the old one stays.
 */
export function mergeWebChapters(old: Chapter[], fresh: SourceChapter[]): { chapters: Chapter[]; added: string[] } {
  const next = webChapters(fresh)
  if (!next.length || next.length < old.length / 2) return { chapters: old, added: [] }
  const before = new Map(old.map((chapter) => [chapter.key, chapter]))
  return {
    chapters: next.map((chapter) => {
      const known = before.get(chapter.key)
      return known?.pageCount ? { ...chapter, pageCount: known.pageCount } : chapter
    }),
    added: old.length ? next.filter((chapter) => !before.has(chapter.key)).map((chapter) => chapter.key) : []
  }
}

/** Is there anything new to save about this work? (Chapter lists are compared by address.) */
export const sameChapters = (a: Chapter[], b: Chapter[]): boolean =>
  a.length === b.length && a.every((chapter, index) => chapter.key === b[index].key && chapter.file === b[index].file && chapter.label === b[index].label)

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
 * web work counts as complete up to its last one.
 */
export function lookupNumbers(series: Pick<Series, 'chapters' | 'web'>): number[] {
  const numbers = series.chapters.map((chapter) => chapter.number)
  if (!series.web) return numbers
  const whole = numbers.filter((number) => Number.isInteger(number) && number >= 0)
  const last = whole.reduce((top, number) => Math.max(top, number), 0)
  return last >= 1 ? Array.from({ length: Math.min(last, 5000) }, (_, index) => index + 1) : numbers
}

/** What the library keeps of a work's page. */
export type WebWorkInfo = Pick<SourceMangaDetails, 'sourceId' | 'url' | 'title' | 'thumbnail' | 'chapters'>
