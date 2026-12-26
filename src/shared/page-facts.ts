import { isWide } from './spreads'
import { readTurned } from './turned-pages'

/** What was counted in the file of a chapter, or of one of its editions, and what was seen or chosen for just these pages. */
export interface PageFacts {
  pageCount?: number
  /** 1-based numbers of the pages that are wider than tall. */
  widePages?: number[]
  /** On which side of the open book each page lay, one letter for each of them (page-sides.ts). */
  sides?: string
  /** Where somebody shifted the pairs by one: pages that come first in their pair (spreads.ts). */
  pairedFrom?: number[]
  /** How somebody turned its pages, one digit for each of them (turned-pages.ts). `widePages` and `sides` stay as the file has them. */
  turned?: string
}

/**
 * Pages are counted once and kept with the library, so that a chapter opens at once. Its file can hold others by now: a
 * folder that was still being filled then, or a better copy of the same name. So whoever opens the file asks here, and
 * the file has the last word. `sizes` are those of its pages, as far as they are known already.
 */
export function stillHolds({ pageCount, widePages }: PageFacts, count: number, sizes: readonly { width?: number; height?: number }[] = []): boolean {
  if (pageCount !== count || !widePages) return false
  const wide = new Set(widePages)
  return sizes.every(({ width, height }, index) => !width || !height || isWide(width, height) === wide.has(index + 1))
}

/** How the pages lie, as far as anybody saw or chose it: only what there is, to go along with their number. */
export const pairFacts = ({ sides, pairedFrom, turned }: PageFacts): PageFacts =>
  ({ ...(sides ? { sides } : {}), ...(pairedFrom?.length ? { pairedFrom } : {}), ...(turned ? { turned } : {}) })

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

/**
 * A chapter or an edition with what was counted in its file now; the same object when all of it was known. When the
 * number of pages is another one, it is not known any more which of them are wide, nor how they lie. An empty
 * `pairedFrom` takes back what was shifted, and an empty `turned` what was turned.
 */
export function withFacts<T extends PageFacts>(file: T, { pageCount = file.pageCount, widePages, sides, pairedFrom, turned }: PageFacts): T {
  const others = file.pageCount !== undefined && pageCount !== file.pageCount
  const { widePages: oldWide, sides: oldSides, pairedFrom: oldPairs, turned: oldTurned, ...rest } = file
  const old: PageFacts = others ? {} : { ...(oldWide ? { widePages: oldWide } : {}), ...pairFacts({ sides: oldSides, pairedFrom: oldPairs, turned: oldTurned }) }
  const wide = widePages ?? old.widePages
  const now: PageFacts = {
    ...(pageCount === undefined ? {} : { pageCount }), ...(wide ? { widePages: wide } : {}),
    // Letters for another number of pages are about another file.
    ...pairFacts({ sides: sides?.length === pageCount ? sides : old.sides, pairedFrom: pairedFrom ?? old.pairedFrom, turned: readTurned(turned ?? old.turned, pageCount) })
  }
  if (!others && same(now, { ...(file.pageCount === undefined ? {} : { pageCount: file.pageCount }), ...old })) return file
  return { ...rest, ...now } as T
}
