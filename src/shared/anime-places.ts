/**
 * In which chapter of a list each end of an anime stands (see anime-stop.ts). A wrong place is worse than none: an end whose
 * chapter the list does not have stands nowhere, and so does every one of them where the list counts in another way. Pure.
 */
import type { AnimeEnd, AnimeStop, ListedChapter } from './anime-stop'
import { seasonOf, seasonsOf } from './chapter-order'
import { isVolumeFile } from './volumes'

/** `words`: what it is called there. They can name its season. */
export interface NamedChapter extends ListedChapter { words: string }
type Numbered = NamedChapter & { number: number }

/** A chapter that is there in pieces, 21.1 and 21.2. What is called 21.5 is an extra. */
const PIECE = 0.45
/** So many numbers that are there twice under other names are no second translation: the list counts anew, and does not say where. */
const MOST_TWICE = 0.1, FEW = 3

/** The season of every chapter, null where the list counts through, and undefined where it counts anew and nobody can say which is which. */
function seasonsIn(chapters: readonly Numbered[]): number[] | null | undefined {
  const seasons = seasonsOf(chapters.map(({ number, words }) => ({ number, title: words })))
  if (seasons) return seasons
  const twice = chapters.filter(({ number }, index) => Number.isInteger(number) && number === chapters[index - 1]?.number).length
  const isAnew = chapters.some(({ number }, index) => index > 0 && number < chapters[index - 1].number) || twice > Math.max(FEW, chapters.length * MOST_TWICE)
  return isAnew ? undefined : null
}

/**
 * The same ends, each with the chapter it stands at. `chapters`: in the order they are read. `title`: what the work is called
 * there. "Tower of God S2" has the chapters of one season alone, as they are counted in it.
 */
export function standIn(stop: AnimeStop, chapters: readonly NamedChapter[], title = ''): AnimeStop {
  // A file that is a whole volume has the number of the volume.
  const numbered = chapters.filter((chapter): chapter is Numbered => chapter.number !== null && Number.isFinite(chapter.number) && !isVolumeFile({ label: chapter.words, number: chapter.number }))
  const seasons = seasonsIn(numbered), alone = seasonOf(title)
  if (seasons === undefined) return stop

  const listFor = ({ season }: AnimeEnd): Numbered[] => {
    if (seasons) return season === undefined ? [] : numbered.filter((_, index) => seasons[index] === season)
    // The first season is counted alike in a list that goes on from there and in one that is alone.
    return (season ?? null) === alone || (season === 1 && alone === null) ? numbered : []
  }
  const place = (end: AnimeEnd): AnimeEnd => {
    const list = listFor(end), whole = list.findLast(({ number }) => number === end.chapter)
    if (whole) return { ...end, at: whole.id }
    const piece = Number.isInteger(end.chapter) ? list.findLast(({ number }) => number > end.chapter && number < end.chapter + PIECE) : undefined
    // Nobody knows in which piece that page is.
    const { page: _page, ...rest } = end
    return piece ? { ...rest, at: piece.id } : end
  }
  return { ends: stop.ends.map(place) }
}
