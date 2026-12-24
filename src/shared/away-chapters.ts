import type { Chapter, Series } from './types'
import { mergeVariantLists } from './variants'

/**
 * Chapters whose files are gone, perhaps only for now.
 *
 * A folder that is copied back, moved to another drive or synced fills file by
 * file, and every look at it finds a part of the work. What hangs on a chapter
 * that is not there at that moment (its key, and with it the reading place and
 * the marks, its enlarged pages, its page count) waits in `series.away`. It goes
 * back to the chapter when its file returns, or another file with its number.
 */

/** Room for somebody who has deleted every chapter after reading it for years. */
export const MOST_AWAY = 3000

/** The chapters of a series, together with those that are away. One whose number came back another way has got what waited for it. */
function everyChapter({ chapters, away = [] }: Pick<Series, 'chapters' | 'away'>): Chapter[] {
  if (!away.length) return chapters
  const waiting = new Map(away.map((chapter) => [chapter.key, chapter]))
  const files = new Set(chapters.map(({ file }) => file))
  const there = chapters.map((chapter) => {
    const own = waiting.get(chapter.key)
    waiting.delete(chapter.key)
    return own ? { ...chapter, variants: mergeVariantLists(chapter.variants, own.variants) } : chapter
  })
  return [...there, ...[...waiting.values()].filter(({ file }) => !files.has(file))]
}

/**
 * Looks at a series again without forgetting anything: `look` gets the series with
 * every chapter ever seen in its folder, and returns it with the ones it found.
 */
export function rememberAway(series: Series, look: (known: Series) => Series): Series {
  const known = everyChapter(series)
  const { away: _before, ...found } = look({ ...series, chapters: known })
  const files = new Set(found.chapters.map(({ file }) => file))
  const keys = new Set(found.chapters.map(({ key }) => key))
  // Chapters that lie elsewhere are not lost with this folder, and those of a book are counted anew with the book.
  const away = known.filter((chapter) => !chapter.absolutePath && chapter.kind !== 'text' && !files.has(chapter.file) && !keys.has(chapter.key))
  return away.length ? { ...found, away: away.slice(0, MOST_AWAY) } : found
}
