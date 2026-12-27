import { novelRefKey, novelRefOf } from './novel'
import type { Chapter, Series } from './types'

/**
 * The translation of a novel goes where its chapters go. It is kept under the place of the book, and a book can be moved, get
 * another name or give way to a longer edition: then the library knows the same chapter in another file. Without this
 * the translation would have to be made, and paid for, once more.
 */

/** Undefined for a chapter that is not text in a file. */
const placeOf = (series: Series, chapter: Chapter): string | undefined => (chapter.kind === 'text' && !series.web ? novelRefKey(novelRefOf(series, chapter)) : undefined)

/** Chapters that lie in another file than before. `copy`: another work still reads the one they lay in. */
export function movedTexts(before: readonly Series[], after: readonly Series[]): [from: string, to: string, copy: boolean][] {
  if (before === after) return []
  const known = new Map(before.map((series) => [series.id, series]))
  const moved = after.flatMap((series) => {
    const old = known.get(series.id)
    if (!old || old === series || (old.chapters === series.chapters && old.rootPath === series.rootPath)) return []
    // One that was away can come back under another name.
    const places = new Map([...(old.away ?? []), ...old.chapters].map((chapter) => [chapter.key, placeOf(old, chapter)]))
    return series.chapters.flatMap((chapter): [string, string][] => {
      const [from, to] = [places.get(chapter.key), placeOf(series, chapter)]
      return from && to && from !== to ? [[from, to]] : []
    })
  })
  if (!moved.length) return []
  const read = new Set(after.flatMap((series) => series.chapters.map((chapter) => placeOf(series, chapter))))
  return moved.map(([from, to]) => [from, to, read.has(from)])
}
