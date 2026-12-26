/** The first row of the page: what is new for the reader, the red line, and what they are in the middle of. Pure. */
import { inFirstRow, type Room } from '../strips/strip-rows'

/** Strips in the row, the red line counted as one. */
const STRIPS = 8
/** Of the works that are being read so many keep their place beside many new ones. */
const GOING = 3
/** So many others stand before the red line where nothing of the reader's own does. */
const BEFORE = 3
/** With so many works of their own nobody needs others beside them. */
const ENOUGH = 5

export interface FirstRow {
  /** Pages of the works with new chapters, and of those that wait behind a plate. */
  fresh: string[]
  more: string[]
  /** So many of the best known works of the last days fill the row. */
  best: number
  going: string[]
}

/** `quiet`: nothing stands before the red line. Then there is none in the row, and what is being read leads it. `best`: others may stand beside them. */
export function firstRow(fresh: readonly string[], going: readonly string[], room: Room, { quiet = false, best = true } = {}): FirstRow {
  const places = STRIPS - (going.length ? 1 : 0), read = Math.min(GOING, going.length)
  const shown = fresh.length > places - read ? places - read - 1 : fresh.length
  const own = shown + (fresh.length > shown ? 1 : 0), onlyOthers = !fresh.length && !quiet
  const goes = going.slice(0, onlyOthers ? Math.max(1, inFirstRow(room) - 1 - BEFORE) : places - own), have = own + goes.length
  const enough = quiet ? ENOUGH - 1 : onlyOthers ? Infinity : ENOUGH, line = goes.length && !quiet ? 1 : 0
  return { fresh: fresh.slice(0, shown), more: fresh.slice(shown), best: have >= enough || !best ? 0 : Math.max(0, inFirstRow(room) - line - have), going: goes }
}

const LEAD = [2.1, 1.5, 1.15], FEW = [2, 1.7, 1.25, 1.5], OTHERS = 1.08, BESIDE = 1.05
/** How wide each of them stands: the first is the news of the day. */
export function weightsOf({ fresh, best, going }: { fresh: number; best: number; going: number }, quiet: boolean): { fresh: number[]; best: number[]; going: number[] } {
  const of = (count: number, first: readonly number[], other: number): number[] => Array.from({ length: count }, (_, i) => first[i] ?? other)
  const leads = quiet && going > 0
  return { fresh: of(fresh, LEAD, OTHERS), best: of(best, leads ? [] : fresh ? [1.35, 1.2] : [1.9, 1.5], BESIDE), going: of(going, !leads ? [] : going + best <= FEW.length ? FEW : LEAD, OTHERS) }
}
