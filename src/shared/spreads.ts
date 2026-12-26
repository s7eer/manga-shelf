import type { PageFacts } from './page-facts'
import { sideAt, wasSeen } from './page-sides'

/**
 * Reader steps. A step is what is on screen at once.
 * `pages` lists 1-based page numbers in reading order (first page read first).
 * `end` marks the "End of chapter" card; in spread mode it fills the empty
 * slot next to a lone final page, otherwise it is its own step.
 */
export interface Step {
  pages: number[]
  end: boolean
}

export interface StepOptions {
  mode: 'spread' | 'single'
  /** Page 1 is shown alone, as somebody chose for the whole work. */
  offset: boolean
  /** Read from the right, so the right one of two pages comes first. Absent = yes. */
  rtl?: boolean
  /** What the margins of the pages say (page-sides.ts). */
  sides?: string
  /** The other chapters of the work show that its scans have lost the paper towards the fold (hasCutScans). */
  foldCut?: boolean
  /** Pages that come first in their pair because somebody shifted the pairs there: at most one between two double pages. */
  pairedFrom?: readonly number[]
}

/** Single pages in a row, up to a double page or the end of the chapter. */
interface Run {
  from: number
  to: number
  beforeWide: boolean
}

function runsOf(pageCount: number, wide: ReadonlySet<number>): Run[] {
  const runs: Run[] = []
  for (let from = 1; from <= pageCount; from++) {
    if (wide.has(from)) continue
    let to = from
    while (to < pageCount && !wide.has(to + 1)) to++
    runs.push({ from, to, beforeWide: to < pageCount })
    from = to
  }
  return runs
}

/** What it takes to let a page stand alone, in pages whose margins would have to be wrong otherwise. */
const ALONE = {
  /** Before a double page the pairs count back from it, so what is left over is the first page. */
  firstBeforeWide: 0.5,
  /** Without one after it a row begins with a pair, unless the margins say otherwise clearly. */
  first: 1.5,
  /** In the middle a page was put in, or one is missing: more than the first page alone and two margins against it. */
  within: 2.6
}

const inPairs = (from: number, to: number): number[][] =>
  Array.from({ length: Math.ceil((to - from + 1) / 2) }, (_, index) => [from + index * 2, from + index * 2 + 1].filter((page) => page <= to))

/**
 * In some scans the paper towards the fold is cut off, and only the outer margin is left: all margins say the opposite then. The rows around the
 * double pages show it, for these count back from the double page behind them, or on from the last one. One row alone does not, when the
 * others fit or are silent: there a page is missing, or a group put a wide picture in. Below 0 the fold is cut off, above 0 the margins are right.
 */
function foldSays(runs: readonly Run[], { rtl = true, sides }: StepOptions): number {
  let fit = 0
  let against = 0
  let isRight = false
  let isUnseen = false
  for (const { from, to, beforeWide } of runs) {
    if (from === to || (!beforeWide && from === 1)) continue
    let fits = 0
    let seen = 0
    // Away from the double page, up to one that nobody has seen: another double page can hide there.
    for (; seen <= to - from && wasSeen(sides, beforeWide ? to - seen : from + seen); seen++) {
      const says = sideAt(sides, beforeWide ? to - seen : from + seen)
      const isFirst = seen % 2 === (beforeWide ? 1 : 0)
      if (says) fits += (says === 'R') === (isFirst === rtl) ? 1 : -1
    }
    fit += fits
    if (fits > 0) isRight = true
    else if (fits < 0) against++
    else if (seen < 2) isUnseen = true
  }
  return fit < 0 && (isRight || (against < 2 && !isUnseen)) ? 0 : fit
}

/** The chapters of a work mostly come from the same scans: when those with double pages show that the fold is cut off, it is so in the others, too. */
export function hasCutScans(chapters: readonly PageFacts[], rtl: boolean): boolean {
  let whole = 0
  for (const { pageCount, widePages, sides } of chapters) {
    const wide = new Set(widePages)
    if (!pageCount || !wide.size || !sides || [...sides].some((_, index) => !wide.has(index + 1) && !wasSeen(sides, index + 1))) continue
    whole += Math.sign(foldSays(runsOf(pageCount, wide), { mode: 'spread', offset: false, rtl, sides }))
  }
  return whole < 0
}

/**
 * A double page that lies in two files, with a margin around it, looks like two pages of different leaves: print where they meet, and none outside.
 * So when nothing speaks in a run but such couples among pages that are silent, they say nothing either. Those that nobody has looked at
 * yet are taken for silent; only the first two pages of a chapter are believed at once, for they lie on the screen first.
 */
const ONLY_COUPLES = { rtl: /^(?:LR(?=-|$))?(?:[-?]|(?<=[-?])LR(?=[-?]|$))*$/, ltr: /^(?:RL(?=-|$))?(?:[-?]|(?<=[-?])RL(?=[-?]|$))*$/ }

/** The pairs of a run as they lay in the book, as far as anything tells. */
function pairsIn({ from, to, beforeWide }: Run, { offset, rtl = true, sides, pairedFrom = [] }: StepOptions): number[][] {
  const chosen = pairedFrom.find((page) => page >= from && page <= to) ?? (offset && from === 1 ? 2 : undefined)
  if (chosen !== undefined) return (chosen - from) % 2 ? [[from], ...inPairs(from + 1, to)] : inPairs(from, to)
  const isSilent = ONLY_COUPLES[rtl ? 'rtl' : 'ltr'].test((from > 1 ? '-' : '') + (sides?.slice(from - 1, to) ?? ''))
  /** This page would lie on the side that its margins speak against. */
  const isWrong = (page: number, first: boolean): number => (!isSilent && sideAt(sides, page) === (first === rtl ? 'L' : 'R') ? 1 : 0)
  // From the end to the start: what the pages from here on cost at the least, and whether the first of them has a partner then.
  const cost = new Map([[to + 1, 0]])
  const hasPartner = new Set<number>()
  for (let page = to; page >= from; page--) {
    const alone = page === from ? (beforeWide ? ALONE.firstBeforeWide : ALONE.first) : page === to && !beforeWide ? 0 : ALONE.within
    const single = alone + cost.get(page + 1)!
    const pair = page < to ? isWrong(page, true) + isWrong(page + 1, false) + cost.get(page + 2)! : Infinity
    if (pair <= single) hasPartner.add(page)
    cost.set(page, Math.min(pair, single))
  }
  const pairs: number[][] = []
  for (let page = from; page <= to; page += pairs[pairs.length - 1].length) pairs.push(hasPartner.has(page) ? [page, page + 1] : [page])
  return pairs
}

/** The card behind the last page: beside it where it stands alone, else by itself. */
function withEnd(pages: readonly number[][], wide: ReadonlySet<number>): Step[] {
  const steps = pages.map((together): Step => ({ pages: [...together], end: false }))
  const last = steps[steps.length - 1]
  if (last?.pages.length === 1 && !wide.has(last.pages[0])) last.end = true
  else steps.push({ pages: [], end: true })
  return steps
}

export function buildSteps(pageCount: number, widePages: Iterable<number>, options: StepOptions): Step[] {
  if (pageCount <= 0) return [{ pages: [], end: true }]
  if (options.mode === 'single') {
    return [...Array.from({ length: pageCount }, (_, index): Step => ({ pages: [index + 1], end: false })), { pages: [], end: true }]
  }
  const wide = new Set([...widePages].filter((page) => page >= 1 && page <= pageCount))
  const alone = [...wide].map((page) => [page])
  const runs = runsOf(pageCount, wide)
  const fold = foldSays(runs, options)
  const told = fold < 0 || (options.foldCut && fold === 0) ? { ...options, sides: undefined } : options
  const pairs = runs.flatMap((run) => pairsIn(run, told))
  return withEnd([...alone, ...pairs].sort(([a], [b]) => a - b), wide)
}

export const isTogether = (steps: readonly Step[], pages: readonly number[]): boolean => steps.some((step) => step.pages.join() === pages.join())

/** The same steps, but with these pages together, as they lie on the screen. Whoever loses a partner to them stands alone. */
export function keepTogether(steps: readonly Step[], shown: readonly number[], widePages: Iterable<number>): Step[] {
  const part = (belongs: (page: number) => boolean): number[][] => steps.map(({ pages }) => pages.filter(belongs)).filter(({ length }) => length > 0)
  return withEnd([...part((page) => page < shown[0]), [...shown], ...part((page) => page > shown[shown.length - 1])], new Set(widePages))
}

/**
 * Somebody shifts the pairs at this page by one: the `pairedFrom` from then on, for `steps` as they are on the screen now.
 * A second time they lie as before. Null when there is nothing to shift.
 */
export function shiftPairs(steps: readonly Step[], page: number, pageCount: number, widePages: Iterable<number>, options: StepOptions): number[] | null {
  const wide = new Set(widePages)
  const runs = runsOf(pageCount, wide)
  // On a double page the pairs behind it are meant.
  const run = runs.find(({ to }) => to >= page) ?? runs[runs.length - 1]
  if (!run) return null
  const at = Math.min(run.to, Math.max(run.from, page))
  const pairs = steps.flatMap(({ pages }) => (pages.length === 2 && pages[0] >= run.from && pages[1] <= run.to ? [pages] : []))
  const first = (pairs.find(([, second]) => second >= at) ?? pairs[pairs.length - 1])?.[0]
  const { pairedFrom = [] } = options
  const elsewhere = pairedFrom.filter((chosen) => chosen < run.from || chosen > run.to)
  // Two pages that were shifted stand alone, and have a way back all the same.
  if (first === undefined) return run.to > run.from && elsewhere.length < pairedFrom.length ? elsewhere : null
  const now = steps[stepIndexForPage(steps, at)].pages
  const others = (chosen: readonly number[]): boolean => !isTogether(buildSteps(pageCount, wide, { ...options, pairedFrom: chosen }), now)
  return [[...pairedFrom], elsewhere].find(others) ?? [...elsewhere, first > run.from ? first - 1 : first + 1].sort((a, b) => a - b)
}

export function stepIndexForPage(steps: readonly Step[], page: number): number {
  const index = steps.findIndex((step) => step.pages.includes(page))
  if (index >= 0) return index
  return page > 1 ? Math.max(0, steps.length - 1) : 0
}

/** "Pages 5–6 of 19" / "Page 7 of 19" / "End of chapter" */
export function stepCounter(step: Step, pageCount: number): string {
  if (!step.pages.length) return 'End of chapter'
  const sorted = [...step.pages].sort((a, b) => a - b)
  if (sorted.length === 1) return `Page ${sorted[0]} of ${pageCount}`
  return `Pages ${sorted[0]}–${sorted[sorted.length - 1]} of ${pageCount}`
}

export const isWide = (width: number, height: number): boolean => width > height * 1.05

/** A double page of the book says how the others lie. A wide picture at the very beginning or end can be one that a group put in. */
export const hasDoublePage = (pageCount: number, widePages: Iterable<number>): boolean => [...widePages].some((page) => page > 1 && page < pageCount)
