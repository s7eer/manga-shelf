/** Writing into a bubble: where its two pieces stand in the window, and where the typed words break. No drawing here, so tests can use it. */

/** Letters smaller than this on the screen are shown larger while somebody writes. */
const READABLE = 17
/** What is larger by less than this stays as it is on the page. */
const WORTH_IT = 1.15
const EDGE = 16
const GAP = 6

export interface Place { left: number; top: number; width: number; height: number }

const clamp = (low: number, value: number, high: number): number => Math.min(Math.max(low, value), Math.max(low, high))

/**
 * The piece one writes into lies where it is on the page, and the one with the original words over it, or under it where there is no room. Small ones
 * grow until their letters can be read. `piece` is its place in the window, `letter` the size of its letters there.
 */
export function placesFor(piece: Place, letter: number, wide: number, tall: number): { times: number; own: Place; original: Place } {
  const larger = READABLE / letter, times = Math.min(larger > WORTH_IT ? larger : 1, (wide - 2 * EDGE) / piece.width, (tall - 2 * EDGE - GAP) / 2 / piece.height)
  const width = piece.width * times, height = piece.height * times, edge = times === 1 ? 0 : EDGE
  const left = clamp(edge, piece.left + (piece.width - width) / 2, wide - edge - width)
  let top = clamp(edge, piece.top + (piece.height - height) / 2, tall - edge - height)
  const isAbove = top - GAP - height >= edge
  // Neither over it nor under it: then it moves as far as it has to.
  if (!isAbove && top + 2 * height + GAP > tall - edge) top = tall - EDGE - height
  return { times, own: { left, top, width, height }, original: { left, top: isAbove || top - GAP - height >= 0 ? top - GAP - height : top + height + GAP, width, height } }
}

/** What was typed, with its spaces where the rows end turned into line breaks. It stays as long as it was, so the cursor stays where it is. */
export function brokenLike(typed: string, rows: readonly string[]): string {
  const out = typed.replace(/\s/g, ' ').split(''), counts = rows.map((row) => row.split(' ').length)
  let row = 0, left = counts[0] ?? 0, isIn = false
  for (const [at, letter] of out.entries()) {
    if (letter !== ' ') { isIn = true; continue }
    if (!isIn) continue
    isIn = false
    if (--left || row === counts.length - 1) continue
    out[at] = '\n'
    left = counts[++row]
  }
  return out.join('')
}
