import { neighbour } from '../../../shared/chapter-order'
export { endsLocked } from '../../../shared/chapter-order'
import type { SourceChapter } from '../../../shared/sources'

/** The chapter after this one, in the order the work page and the library show (shared/chapter-order.ts). */
export const nextChapter = (chapters: SourceChapter[], currentUrl: string): SourceChapter | null => neighbour(chapters, currentUrl, 1)

/** The chapter before this one. */
export const previousChapter = (chapters: SourceChapter[], currentUrl: string): SourceChapter | null => neighbour(chapters, currentUrl, -1)

/** A title that begins with a season or a lettered number: the number alone would name several chapters. */
const MORE_THAN_A_NUMBER = /^[\s\-–[(]*(?:s(?:eason)?\s*\d{1,2}(?!\d)|الموسم\s|\d+[a-z](?![\p{L}\p{N}]))/iu

/** A short label for a chapter ("Chapter 354"); its title when that says more ("S2 - Chapter 5", "0B - …") or it has no number. */
export function chapterLabel(chapter: SourceChapter): string {
  const title = chapter.title.trim()
  if (chapter.number == null) return title || 'Special chapter'
  return MORE_THAN_A_NUMBER.test(title) ? title : `Chapter ${chapter.number}`
}
