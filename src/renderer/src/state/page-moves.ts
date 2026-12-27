/** Does the page scroll right now? While it does, nothing begins that would have the window drawn anew in every frame, or that a passing look does not need. */

/** The page stands still when nothing has scrolled for this long. */
const STILL_MS = 120

let until: number | null = null

/** So long the page still counts as moving, ms; 0 = it stands. Scrolls count from the first time somebody asks. */
export function movesFor(): number {
  if (until === null) {
    until = 0
    window.addEventListener('scroll', () => { until = performance.now() + STILL_MS }, { capture: true, passive: true })
  }
  return Math.max(0, until - performance.now())
}

const waiting = new Set<() => void>()
let timer = 0
function look(): void {
  const wait = movesFor()
  timer = wait ? window.setTimeout(look, wait) : 0
  if (wait) return
  const all = [...waiting]
  waiting.clear()
  for (const tell of all) tell()
}
/** Calls once the page stands still, at once when it does now. Gives back how to take that back. */
export function whenStill(tell: () => void): () => void {
  if (!movesFor()) { tell(); return () => {} }
  waiting.add(tell)
  timer ||= window.setTimeout(look, movesFor())
  return () => { waiting.delete(tell) }
}
