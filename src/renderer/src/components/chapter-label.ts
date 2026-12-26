import type { SourceChapter } from '../../../shared/sources'

const BARE_NUMBER = /^\d+(?:\.\d+)?$/

/** "21" is called "Chapter 21"; any other title is shown as the site wrote it. */
export function chapterLabel(chapter: SourceChapter): string {
  const title = chapter.title.trim()
  return BARE_NUMBER.test(title) ? `Chapter ${title}` : title
}
