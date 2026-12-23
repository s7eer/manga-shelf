/**
 * Chapter ordering and display helpers for a web-source work page.
 *
 * Sites list chapters newest-first; the library lists them oldest-first, so the
 * work page sorts by chapter number. Specials (no number) stay right after the
 * numbered chapter they were released after.
 */
import type { SourceChapter } from '../../../shared/sources'

export type ChapterOrder = 'oldest' | 'newest'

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

/** The list in the asked order (oldest-first is computed once and reversed for newest-first). */
export function orderChapters(ascending: SourceChapter[], order: ChapterOrder): SourceChapter[] {
  return order === 'oldest' ? ascending : [...ascending].reverse()
}

const BARE_NUMBER = /^\d+(?:\.\d+)?$/
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(?:[T ]|$)/

/** "21" → "Chapter 21"; any other title is shown as the site wrote it. */
export function chapterLabel(chapter: SourceChapter): string {
  const title = chapter.title.trim()
  return BARE_NUMBER.test(title) ? `Chapter ${title}` : title
}

/** ISO timestamps ("2024-09-07T17:04:15Z") become "Sep 7, 2024"; site text ("منذ يوم") is kept. */
export function chapterDate(text: string | null): string | null {
  if (!text) return null
  const trimmed = text.trim()
  if (!ISO_DATE.test(trimmed)) return trimmed
  const date = new Date(trimmed)
  if (Number.isNaN(date.getTime())) return trimmed
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}
