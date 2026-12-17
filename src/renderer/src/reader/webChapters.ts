import type { SourceChapter } from '../../../shared/sources'

/**
 * Chapter order for the web reader. Sites list chapters newest-first and
 * sometimes out of order, so "next" prefers the chapter numbers (skipping
 * duplicate numbers from other translation groups) and falls back to the
 * site's list order for special chapters without a number.
 */

/** The next chapter after this one, preferring numeric order over list order. */
export function nextChapter(chapters: SourceChapter[], currentUrl: string): SourceChapter | null {
  const index = chapters.findIndex((chapter) => chapter.url === currentUrl)
  if (index < 0) return null
  const current = chapters[index]
  if (current.number != null) {
    const candidates = chapters
      .filter((chapter) => chapter.number != null && chapter.number > current.number!)
      .sort((a, b) => a.number! - b.number!)
    if (candidates.length > 0) return candidates[0]
  }
  // Fall back to the site's order: the list is newest-first, so "next" is one earlier in the list.
  return chapters[index - 1] ?? null
}

/** The chapter before this one, same ordering rules as nextChapter. */
export function previousChapter(chapters: SourceChapter[], currentUrl: string): SourceChapter | null {
  const index = chapters.findIndex((chapter) => chapter.url === currentUrl)
  if (index < 0) return null
  const current = chapters[index]
  if (current.number != null) {
    const candidates = chapters
      .filter((chapter) => chapter.number != null && chapter.number < current.number!)
      .sort((a, b) => b.number! - a.number!)
    if (candidates.length > 0) return candidates[0]
  }
  return chapters[index + 1] ?? null
}

/** A short label for a chapter ("Chapter 354"), falling back to its title for specials. */
export function chapterLabel(chapter: SourceChapter): string {
  if (chapter.number == null) return chapter.title.trim() || 'Special chapter'
  return `Chapter ${chapter.number}`
}
