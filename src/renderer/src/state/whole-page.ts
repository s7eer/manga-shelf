/**
 * Long pages leave out what is not on the screen (`content-visibility: auto`), and until it was there once its height is
 * only guessed. A page that is drawn anew is then much too short to go back to its place on it: of sixty works, and more
 * so of five hundred, the last ones could not be reached. So all of it is laid out for the frame in which the place is
 * restored. The browser remembers the heights it saw there, and leaves out the rest again.
 */
let frame = 0
let settled = 0
/** So long pictures and names above the place may still find their size: the page ends as it was left. */
const SETTLES_MS = 900

function wholeForAMoment(): void {
  const root = document.documentElement
  root.dataset.whole = ''
  cancelAnimationFrame(frame)
  // The first frame is drawn between the two: that is when the heights are remembered.
  frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => { delete root.dataset.whole }) })
}

/** Scrolls a page that was drawn a moment ago to where it was left. */
export function goBackTo(y: number): void {
  const root = document.documentElement
  // The browser moves along with what grows or shrinks above the place. Here all of it only becomes what it was.
  root.dataset.returning = ''
  window.clearTimeout(settled)
  settled = window.setTimeout(() => { delete root.dataset.returning }, SETTLES_MS)
  window.scrollTo(0, y)
  // Five hundred works take a tenth of a second, so not for a place that was reached. (Above a day of the calendar others are guessed at.)
  if (Math.abs(window.scrollY - y) < 2 && !document.querySelector('.cal-day')) return
  wholeForAMoment()
  window.scrollTo(0, y)
}

/** Is any of it on the screen? */
export function isInView(element: Element): boolean {
  const { top, bottom } = element.getBoundingClientRect()
  return bottom > 0 && top < window.innerHeight
}
