import { turnBox, turnBoxBack, type Turn } from '../../../shared/turned-pages'
import type { Box, TranslatedLine } from '../../../shared/translate'

/**
 * Lines of a translation are kept with their places on the page as its file has it, so that they fit whoever has the same chapter, turned or not. Here
 * they become the lines of the page as it is seen, and go back.
 */

/** The kept line behind one that is seen, so that nothing is lost by calculating to and fro. */
const behind = new WeakMap<TranslatedLine, TranslatedLine>()
const known = new WeakMap<readonly TranslatedLine[], Map<Turn, TranslatedLine[]>>()

/** The same list as long as nothing changed: another one would be lettered again. From top to bottom, as a page is read. */
export function linesAsSeen(lines: TranslatedLine[], turn: Turn): TranslatedLine[] {
  if (!turn) return lines
  const before = known.get(lines) ?? new Map<Turn, TranslatedLine[]>()
  let seen = before.get(turn)
  if (!seen) {
    seen = lines.map((line) => { const now = { ...line, box: turnBox(line.box, turn) }; behind.set(now, line); return now }).sort((one, two) => one.box[1] - two.box[1])
    known.set(lines, before.set(turn, seen))
  }
  return seen
}

export const linesAsKept = (lines: TranslatedLine[], turn: Turn): TranslatedLine[] => (turn ? lines.map((line) => ({ ...line, box: turnBoxBack(line.box, turn) })) : lines)

/** The line as it is kept. One that was never turned is that itself. */
export const keptLine = (seen: TranslatedLine): TranslatedLine => behind.get(seen) ?? seen

/** Is this the seen line of one that is kept there? */
export const isLineAt = (seen: TranslatedLine, kept: Box): boolean => keptLine(seen).box.join() === kept.join()
