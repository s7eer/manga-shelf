import type { PageFacts } from './page-facts'
import type { PageSays } from './page-sides'
import { isWide } from './spreads'
import type { Box } from './translate'

/**
 * Pages that somebody turned, because they were scanned upside down or lying on their side. It is kept with the chapter as one digit for each of its
 * pages: how many quarters to the right. As long as nothing is turned nothing is kept.
 *
 * What else is known of a chapter (`widePages`, `sides`) and its translation stay as the file has them, whatever is turned. They are turned here,
 * at the moment they are looked at.
 */

/** Quarters to the right. */
export type Turn = 0 | 1 | 2 | 3

interface Size { width: number; height: number }

export const asTurn = (quarters: number): Turn => (((quarters % 4) + 4) % 4) as Turn
/** Turned by one quarter to either side, so that a tall page lies wide. */
export const isAcross = (turn: Turn): boolean => turn % 2 === 1

/** Read from a saved library, for a chapter of so many pages when that is known: anything else is "not turned". */
export const readTurned = (raw: unknown, pageCount?: number): string | undefined =>
  (typeof raw === 'string' && raw.length <= 20_000 && /^[0-3]*[1-3][0-3]*$/.test(raw) && (pageCount === undefined || raw.length === pageCount) ? raw : undefined)

export const turnAt = (turned: string | undefined, page: number): Turn => (turned ? asTurn(Number(turned[page - 1]) || 0) : 0)

/** The same with one page turned otherwise; an empty text when nothing is turned any more. */
export function withTurn(turned: string | undefined, pageCount: number, page: number, turn: Turn): string {
  const now = readTurned(turned, pageCount) ?? '0'.repeat(pageCount)
  return readTurned(now.slice(0, page - 1) + turn + now.slice(page), pageCount) ?? ''
}
/** Every page of a chapter turned the same way. */
export const allTurned = (pageCount: number, turn: Turn): string => (turn ? String(turn).repeat(pageCount) : '')

/* ---------- sizes and places ---------- */

export const turnSize = <T extends Size>(size: T, turn: Turn): Size => (isAcross(turn) ? { width: size.height, height: size.width } : size)

/** A place on the page as the file has it, given as shares of it, on the turned page. */
export function turnBox([l, t, r, b]: Box, turn: Turn): Box {
  if (turn === 1) return [1 - b, l, 1 - t, r]
  if (turn === 2) return [1 - r, 1 - b, 1 - l, 1 - t]
  if (turn === 3) return [t, 1 - r, b, 1 - l]
  return [l, t, r, b]
}
/** And back. */
export const turnBoxBack = (box: Box, turn: Turn): Box => turnBox(box, asTurn(-turn))

/* ---------- what is known of a chapter, as it is seen ---------- */

/** The pages that are wider than tall once they are turned. `sizeOf`: as the file has them; without a size a page that was not wide is taken to be tall. */
export function seenWide(wide: ReadonlySet<number>, turned: string | undefined, sizeOf: (page: number) => Size | undefined = () => undefined): ReadonlySet<number> {
  if (!turned) return wide
  const seen = new Set(wide)
  for (let page = 1; page <= turned.length; page++) {
    if (!isAcross(turnAt(turned, page))) continue
    const size = sizeOf(page)
    if (size ? isWide(size.height, size.width) : !wide.has(page)) seen.add(page)
    else seen.delete(page)
  }
  return seen
}

/** Upside down, left and right change places. */
export const otherSide = (says: PageSays): PageSays => (says === 'L' ? 'R' : says === 'R' ? 'L' : says)

/** What the margins say (page-sides.ts). Of a page on its side they say nothing. */
export function seenSides(sides: string | undefined, turned: string | undefined): string | undefined {
  if (!sides || !turned) return sides
  return [...sides].map((says, index) => {
    const turn = turnAt(turned, index + 1)
    return !turn ? says : isAcross(turn) ? '-' : otherSide(says as PageSays)
  }).join('')
}

/** What was counted in the file of a chapter, as its pages are seen. */
export function seenFacts<T extends PageFacts>(facts: T): T {
  const turned = readTurned(facts.turned, facts.pageCount)
  if (!turned) return facts
  const { widePages, sides } = facts
  return { ...facts, ...(widePages ? { widePages: [...seenWide(new Set(widePages), turned)].sort((a, b) => a - b) } : {}), ...(sides ? { sides: seenSides(sides, turned) } : {}) }
}
