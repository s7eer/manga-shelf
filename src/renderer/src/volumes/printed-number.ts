/** What stands large on a part of a work that has no cover of its own. Pure, no React. */
import type { Series } from '../../../shared/types'
import type { Volume } from '../../../shared/volumes'
import { shortNumber, widthOf } from '../home/day-page'
import { partName } from '../library/work-facts'

export interface PrintedNumber {
  large: string
  /** What is in it, where the label over it does not say so. */
  small: string | null
}

/** A volume has its number, as on a printed cover, and its chapters under it. A few chapters no book holds are called by the first of them. */
export function printedOn(series: Series, volume: Volume): PrintedNumber | null {
  const { chapters } = volume, { short, long } = partName(series, volume), first = shortNumber(chapters[0]), last = shortNumber(chapters[chapters.length - 1])
  if (long.startsWith('Volume')) return { large: short, small: first && last && first !== last ? `${first} to ${last}` : first === short ? null : first }
  return first ? { large: first, small: null } : null
}

/** A number fills so much of the width of its part, and one or two digits are never larger than this next to it. */
const FILLS = 0.84, LARGEST = 0.56
/** The size of a number next to the width of its part: the same for all with as many digits, so that they stand on one line. */
export function digitsAmong(numbers: readonly string[]): (number: string) => number {
  const places = (number: string): number => Math.max(2, number.length), widest = new Map<number, number>()
  for (const number of numbers) widest.set(places(number), Math.max(widest.get(places(number)) ?? 0, widthOf(number)))
  return (number) => Math.min(LARGEST, FILLS / (widest.get(places(number)) ?? widthOf(number)))
}
