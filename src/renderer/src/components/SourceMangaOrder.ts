/**
 * Chapter ordering and display helpers for a web-source work page.
 *
 * Sites list chapters newest-first; the library lists them oldest-first, so the
 * work page sorts by chapter number. Specials (no number) stay right after the
 * numbered chapter they were released after.
 */
import type { SourceChapter } from '../../../shared/sources'

export type ChapterOrder = 'oldest' | 'newest'

export { oldestFirst } from '../../../shared/web-series'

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
