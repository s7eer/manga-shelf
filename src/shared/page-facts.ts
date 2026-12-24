import { isWide } from './spreads'

/** What was counted in the file of a chapter, or of one of its editions. */
export interface PageFacts {
  pageCount?: number
  /** 1-based numbers of the pages that are wider than tall. */
  widePages?: number[]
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

const sameList = (a: readonly number[] | undefined, b: readonly number[]): boolean => !!a && a.length === b.length && a.every((value, index) => value === b[index])

/**
 * A chapter or an edition with what was counted in its file now; the same object when all of it was known. When the
 * number of pages is another one, it is not known any more which of them are wide.
 */
export function withFacts<T extends PageFacts>(file: T, { pageCount = file.pageCount, widePages }: PageFacts): T {
  const others = file.pageCount !== undefined && pageCount !== file.pageCount
  if (!others && pageCount === file.pageCount && (!widePages || sameList(file.widePages, widePages))) return file
  const { widePages: known, ...rest } = file
  const wide = widePages ?? (others ? undefined : known)
  return { ...rest, ...(pageCount === undefined ? {} : { pageCount }), ...(wide ? { widePages: wide } : {}) } as T
}
