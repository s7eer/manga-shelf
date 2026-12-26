/**
 * When something was read, as far as the clock of the PC can be believed. It can have stood wrong: set ahead for a game, or
 * set back because the battery on the board is empty.
 */

/** No clock goes further ahead than this by itself. */
const AHEAD_MS = 24 * 60 * 60_000
const isAhead = (time: number, now: number): boolean => time > now + AHEAD_MS

/** This time, or 0 when it lies ahead and so says nothing. */
export const believable = (time: number, now = Date.now()): number => (isAhead(time, now) ? 0 : time)

/** Was it less than `ms` ago? A time that lies ahead is not, or what was noted then would count as fresh until that day comes. */
export const isWithin = (time: number, ms: number, now = Date.now()): boolean => believable(time, now) === time && now - time < ms

/**
 * Orders by the time something was read, the last first. A time that lies ahead comes behind the others until the work is
 * read again, or it would stay in front for years. When all of them lie ahead it is the clock that is wrong now, and they
 * keep their order. What was never read (0) comes last.
 */
export function lastReadFirst(a: number, b: number, now = Date.now()): number {
  const rank = (time: number): number => (!time ? 2 : isAhead(time, now) ? 1 : 0)
  return rank(a) - rank(b) || b - a
}
