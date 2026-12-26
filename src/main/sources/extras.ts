/**
 * What is no part of a novel's count, put where it came out: sites list a notice
 * numbered 3000, or an extra without a number, above every chapter there will be.
 * Only for novels, whose chapters come out in their order. A comic can have its last
 * chapter years before the ones in between, and that one stays at the end.
 */
import { countsAnew, orderChapters } from '../../shared/chapter-order'
import { releaseTime } from '../../shared/release-time'
import type { SourceChapter } from '../../shared/sources'
import { strayNumbers } from '../../shared/stray-numbers'

/** Where to put what is older than the whole work: behind all chapters, or after the first one. */
type Oldest = 'end' | 'start'

/**
 * Chapters with these among them, newest first: each right after the chapter that
 * was the newest one then. One without a day stays behind the others.
 */
export function inPlace(ordered: readonly SourceChapter[], extras: readonly SourceChapter[], oldest: Oldest): SourceChapter[] {
  const list = [...ordered]
  const time = (chapter: SourceChapter): number => releaseTime(chapter.dateText) ?? 0
  for (const extra of [...extras].sort((a, b) => time(a) - time(b))) {
    const at = list.findIndex((chapter) => time(chapter) <= time(extra))
    list.splice(at >= 0 ? at : oldest === 'end' || !time(extra) ? 0 : list.length - 1, 0, extra)
  }
  return list
}

/**
 * A novel's list, newest first, without numbers that are none (see stray-numbers.ts). A notice from before the first
 * chapter (its translator put everything up anew) is met after that one: at the end it would follow every new chapter.
 */
export function withStraysInPlace(chapters: SourceChapter[]): SourceChapter[] {
  const strays = strayNumbers(chapters)
  if (!strays.size) return chapters
  return inPlace(chapters.filter((chapter) => !strays.has(chapter)), [...strays].map((chapter) => ({ ...chapter, number: null })), 'start')
}

/**
 * A novel that counts anew in every volume, newest first: volume by volume, and each name says which one it is. Null for
 * every other list. `listed` stands as the site has it, whichever end it begins with.
 */
export function byVolumes(listed: readonly SourceChapter[]): SourceChapter[] | null {
  if (!listed.some(({ volume }) => volume) || !countsAnew(listed)) return null
  return orderChapters(listed, { novel: true }).map(({ chapter }) => (chapter.volume ? { ...chapter, title: `${chapter.volume} - ${chapter.title}` } : chapter)).reverse()
}
