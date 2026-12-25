/**
 * Numbers that are no place in the story. Translators of novels put a notice into
 * their list as chapter 3000 or 99999, and now and then a digit is mistyped (617
 * between 516 and 518). Such a chapter stands above all others for good, and all
 * that comes out later stands below it: whoever takes it for the end of the list
 * never hears of a new chapter again.
 */
import { releaseTime } from './release-time'

interface Counted {
  number: number | null
  dateText?: string | null
}

/** So far above the next one no story goes on. */
const FAR = 20
/** More of them than this are no slip: the site lacks the middle of the story. */
const MOST = 5
/** So many chapters that came out later and stand below it prove the same of a number that is only a little too high. */
const LATER = 3

/** The chapters whose number is far above all others, or that the story went on below. */
export function strayNumbers<T extends Counted>(chapters: readonly T[], now = Date.now()): ReadonlySet<T> {
  const counted = chapters.filter(({ number }) => Number.isFinite(number)).sort((a, b) => b.number! - a.number!)
  const time = (chapter: T): number => releaseTime(chapter.dateText, now) ?? Number.NaN
  const wentOnBelow = (at: number): boolean => {
    const below = counted.slice(at, at + LATER)
    const last = Math.max(...counted.slice(0, at).map(time))
    return below.length === LATER && below.every((chapter) => time(chapter) > last)
  }
  let strays = 0
  // Two chapters say nothing of each other: there have to be others that count on.
  for (let at = 1; at <= MOST && at + 2 <= counted.length; at++) {
    const gap = counted[at - 1].number! - counted[at].number!
    if (gap > FAR || (gap > 1 && wentOnBelow(at))) strays = at
  }
  return new Set(counted.slice(0, strays))
}
