import { describe, expect, it } from 'vitest'
import { isPlain, readSides, rowsOfEdge, sideAt, sideOf, wasSeen, withSides } from '../src/shared/page-sides'
import { buildSteps, hasCutScans, hasDoublePage, isTogether, keepTogether, shiftPairs, stepIndexForPage, type Step, type StepOptions } from '../src/shared/spreads'

/** "1 | 2-3 | 4w": what lies together. */
const told = (steps: readonly Step[]): string => steps.flatMap(({ pages }) => (pages.length ? [pages.join('-')] : [])).join(' | ')
const lay = (count: number, wide: number[] = [], more: Partial<StepOptions> = {}): string => told(buildSteps(count, wide, { mode: 'spread', offset: false, ...more }))

describe('a double page tells which pages lay side by side', () => {
  it('counts back from it: what is left over is the first page', () => {
    expect(lay(9, [6])).toBe('1 | 2-3 | 4-5 | 6 | 7-8 | 9')
    expect(lay(9, [5])).toBe('1-2 | 3-4 | 5 | 6-7 | 8-9')
  })

  it('does so from one double page to the next, so that a page that was put in only disturbs its own row', () => {
    expect(lay(14, [4, 8, 11])).toBe('1 | 2-3 | 4 | 5 | 6-7 | 8 | 9-10 | 11 | 12-13 | 14')
    expect(lay(8, [3, 4, 6])).toBe('1-2 | 3 | 4 | 5 | 6 | 7-8')
  })

  it('leaves the pages after the last one, and a chapter that has none, as they come', () => {
    expect(lay(8, [1])).toBe('1 | 2-3 | 4-5 | 6-7 | 8')
    expect(lay(5)).toBe('1-2 | 3-4 | 5')
    expect(lay(1)).toBe('1')
  })

  it('but not when it is the first or the last picture: a group can have put it in', () => {
    expect([hasDoublePage(9, []), hasDoublePage(9, [1, 9]), hasDoublePage(9, [1, 5]), hasDoublePage(9, new Set([8]))]).toEqual([false, false, true, true])
  })

  it('has the card of the end beside a last page that stands alone', () => {
    const end = (steps: Step[]): Step => steps[steps.length - 1]
    expect(end(buildSteps(6, [4], { mode: 'spread', offset: false }))).toEqual({ pages: [], end: true })
    expect(end(buildSteps(7, [4], { mode: 'spread', offset: false }))).toEqual({ pages: [7], end: true })
    expect(end(buildSteps(4, [4], { mode: 'spread', offset: false }))).toEqual({ pages: [], end: true })
    expect(end(buildSteps(0, [], { mode: 'spread', offset: false }))).toEqual({ pages: [], end: true })
  })
})

describe('without a double page the margins tell', () => {
  it('shifts the pairs when two pages say so and none speaks against it', () => {
    expect(lay(8, [], { sides: 'LRLRLRL-' })).toBe('1 | 2-3 | 4-5 | 6-7 | 8')
    expect(lay(8, [], { sides: '-R?R????' })).toBe('1 | 2-3 | 4-5 | 6-7 | 8')
    expect(lay(7, [], { sides: 'RLRLRL-' })).toBe('1-2 | 3-4 | 5-6 | 7')
  })

  it('leaves them as they come when one page alone says so, or as many speak for it as against it', () => {
    expect(lay(6, [], { sides: '-R----' })).toBe('1-2 | 3-4 | 5-6')
    expect(lay(6, [], { sides: '------' })).toBe('1-2 | 3-4 | 5-6')
    expect(lay(6, [], { sides: 'LRRL--' })).toBe('1-2 | 3-4 | 5-6')
    expect(lay(6)).toBe('1-2 | 3-4 | 5-6')
  })

  it('goes the other way for a book that is read from the left', () => {
    expect(lay(8, [], { sides: 'LRLRLRL-', rtl: false })).toBe('1-2 | 3-4 | 5-6 | 7-8')
    expect(lay(8, [], { sides: 'RLRLRLR-', rtl: false })).toBe('1 | 2-3 | 4-5 | 6-7 | 8')
  })

  it('finds the place in the middle where a page was put in', () => {
    // Up to page 8 the pairs begin with an even page, from 10 on too, and 10 has no partner.
    expect(lay(17, [], { sides: 'LRLRLRLRLRRLRLRL-' })).toBe('1 | 2-3 | 4-5 | 6-7 | 8-9 | 10 | 11-12 | 13-14 | 15-16 | 17')
    // One page that says otherwise is only one that was cut in another way.
    expect(lay(10, [], { sides: 'RLRLRRRLRL' })).toBe('1-2 | 3-4 | 5-6 | 7-8 | 9-10')
  })

  it('goes before a double page only when many of them speak against it', () => {
    expect(lay(12, [12], { sides: '-L-LRLRLRL-?' })).toBe('1-2 | 3-4 | 5-6 | 7-8 | 9-10 | 11 | 12')
    expect(lay(6, [6], { sides: 'RL---?' })).toBe('1 | 2-3 | 4-5 | 6')
    // The first page is a double one that did not belong to the chapter: what comes after it goes by its margins.
    expect(lay(8, [1], { sides: '?-LRLRL-' })).toBe('1 | 2-3 | 4-5 | 6-7 | 8')
    expect(lay(8, [1], { sides: '?LRLRLR-' })).toBe('1 | 2 | 3-4 | 5-6 | 7-8')
  })
})

describe('margins that would lead astray', () => {
  it('count for nothing where the double pages say the opposite: the fold of such a scan was cut off', () => {
    expect(lay(17, [9], { sides: 'LRLRLRLR?LRLRLRLR' })).toBe('1-2 | 3-4 | 5-6 | 7-8 | 9 | 10-11 | 12-13 | 14-15 | 16-17')
    expect(lay(20, [9, 16], { sides: 'LRLR--LR?LRLRLR?LRLR' })).toBe('1-2 | 3-4 | 5-6 | 7-8 | 9 | 10-11 | 12-13 | 14-15 | 16 | 17-18 | 19-20')
    expect(lay(14, [8], { sides: 'RLRLRLR?LRLRLR' })).toBe('1 | 2-3 | 4-5 | 6-7 | 8 | 9-10 | 11-12 | 13-14')
    expect(lay(17, [9], { sides: 'RLRLRLRL?RLRLRLRL', rtl: false })).toBe('1-2 | 3-4 | 5-6 | 7-8 | 9 | 10-11 | 12-13 | 14-15 | 16-17')
  })

  it('nor while nobody has seen the pages behind the double page', () => {
    expect(lay(17, [9], { sides: 'LRLRLRLR?????????' })).toBe('1-2 | 3-4 | 5-6 | 7-8 | 9 | 10-11 | 12-13 | 14-15 | 16-17')
    // One page of them is not enough, two that are silent are.
    expect(lay(17, [9], { sides: 'LRLRLRLR?L???????' })).toBe('1-2 | 3-4 | 5-6 | 7-8 | 9 | 10-11 | 12-13 | 14-15 | 16-17')
    expect(lay(17, [9], { sides: 'LRLRLRLR?-???????' })).toBe('1-2 | 3-4 | 5-6 | 7-8 | 9 | 10-11 | 12-13 | 14-15 | 16-17')
    expect(lay(17, [9], { sides: 'LRLRLRLR?--??????' })).toBe('1 | 2-3 | 4-5 | 6-7 | 8 | 9 | 10-11 | 12-13 | 14-15 | 16-17')
    // Among pages that nobody has seen another double page can hide, so those behind them say nothing yet.
    expect(lay(18, [7], { sides: 'LRLRLR??????????LR' })).toBe('1-2 | 3-4 | 5-6 | 7 | 8-9 | 10-11 | 12-13 | 14-15 | 16-17 | 18')
    // Where the pages behind it fit, only the row before it has a page too many.
    expect(lay(17, [9], { sides: 'LRLRLRLR?R???????' })).toBe('1 | 2-3 | 4-5 | 6-7 | 8 | 9 | 10-11 | 12-13 | 14-15 | 16-17')
  })

  it('but not where only the pages before one of them say so: that is a picture of a group near the end', () => {
    expect(lay(12, [11], { sides: 'LRLRLRLRL-?-' })).toBe('1 | 2-3 | 4-5 | 6-7 | 8-9 | 10 | 11 | 12')
    // One row has a page too many, the others fit.
    expect(lay(22, [8, 18], { sides: '-RL-RL-?RLRLRRLRL?RL-L' })).toBe('1 | 2-3 | 4-5 | 6-7 | 8 | 9-10 | 11-12 | 13 | 14-15 | 16-17 | 18 | 19-20 | 21-22')
  })

  it('and in a chapter without a double page as well, when the others of the work show it', () => {
    const cut = { pageCount: 9, widePages: [5], sides: 'LRLR?LRLR' }, whole = { pageCount: 9, widePages: [5], sides: 'RLRL?RLRL' }
    expect([hasCutScans([cut], true), hasCutScans([cut, whole, whole], true), hasCutScans([whole], false), hasCutScans([cut], false)]).toEqual([true, false, true, false])
    // They say nothing without margins, without a double page, or when a picture was put in at the end.
    expect(hasCutScans([{}, { pageCount: 9, widePages: [5] }, { pageCount: 8, widePages: [], sides: 'LRLRLRLR' }, { pageCount: 9, widePages: [9], sides: 'LRLRLRLR?' }], true)).toBe(false)
    // Not all of its pages were seen yet.
    expect(hasCutScans([{ pageCount: 9, widePages: [5], sides: 'LRLR?????' }], true)).toBe(false)
    expect(lay(6, [], { sides: 'LRLRLR', foldCut: true })).toBe('1-2 | 3-4 | 5-6')
    // What its own double pages say goes first.
    expect(lay(17, [8], { sides: 'LRLRLRL?RLRRLRLRL', foldCut: true })).toBe('1 | 2-3 | 4-5 | 6-7 | 8 | 9-10 | 11 | 12-13 | 14-15 | 16-17')
  })

  it('do not tear a double page apart that lies in two files, with white around it, where no other page speaks', () => {
    expect(lay(19, [], { sides: '--LR---------------' })).toBe('1-2 | 3-4 | 5-6 | 7-8 | 9-10 | 11-12 | 13-14 | 15-16 | 17-18 | 19')
    expect(lay(13, [], { sides: '--LR----LR---' })).toBe('1-2 | 3-4 | 5-6 | 7-8 | 9-10 | 11-12 | 13')
    expect(lay(7, [], { sides: 'RL-----', rtl: false })).toBe('1-2 | 3-4 | 5-6 | 7')
    // Nobody has looked at the next page yet: only the first two pages are believed at once.
    expect(lay(9, [], { sides: '--LR?????' })).toBe('1-2 | 3-4 | 5-6 | 7-8 | 9')
    expect(lay(9, [1], { sides: '?LR??????' })).toBe('1 | 2-3 | 4-5 | 6-7 | 8-9')
    expect(lay(8, [], { sides: 'LR??????' })).toBe('1 | 2-3 | 4-5 | 6-7 | 8')
    // Its neighbours speak as well.
    expect(lay(8, [], { sides: '-RLR----' })).toBe('1 | 2-3 | 4-5 | 6-7 | 8')
    expect(lay(8, [], { sides: '--LRL???' })).toBe('1 | 2-3 | 4-5 | 6-7 | 8')
    expect(lay(9, [], { sides: '--LR--L--' })).toBe('1 | 2-3 | 4-5 | 6-7 | 8-9')
  })

  it('leave no page alone in the middle for two that speak against it', () => {
    expect(lay(24, [24], { sides: '--R--L-RLRLRL--RLRLRLRL?' })).toBe('1 | 2-3 | 4-5 | 6-7 | 8-9 | 10-11 | 12-13 | 14-15 | 16-17 | 18-19 | 20-21 | 22-23 | 24')
  })
})

describe('what somebody chose goes before all of it', () => {
  it('page 1 alone in the whole work, until the first double page', () => {
    expect(lay(6, [], { offset: true })).toBe('1 | 2-3 | 4-5 | 6')
    expect(lay(8, [5], { offset: true, sides: 'RLRL????' })).toBe('1 | 2-3 | 4 | 5 | 6-7 | 8')
  })

  it('pairs that were shifted in a chapter, between the double pages around them', () => {
    expect(lay(8, [], { sides: 'LRLRLRL-', pairedFrom: [1] })).toBe('1-2 | 3-4 | 5-6 | 7-8')
    expect(lay(8, [], { offset: true, pairedFrom: [3] })).toBe('1-2 | 3-4 | 5-6 | 7-8')
    expect(lay(12, [5], { pairedFrom: [7] })).toBe('1-2 | 3-4 | 5 | 6 | 7-8 | 9-10 | 11-12')
  })

  it('shifts the pairs on the screen, and back', () => {
    const options: StepOptions = { mode: 'spread', offset: false }
    const shift = (count: number, wide: number[], page: number, more: Partial<StepOptions> = {}) => {
      const all = { ...options, ...more }
      return shiftPairs(buildSteps(count, wide, all), page, count, wide, all)
    }
    for (const [count, wide, page] of [[7, [], 1], [7, [], 5], [8, [], 7], [2, [], 1], [12, [5], 2], [12, [5], 9], [12, [4, 9], 6], [12, [4, 9], 12]] as [number, number[], number][]) {
      const before = lay(count, wide)
      const once = shift(count, wide, page)!
      const after = lay(count, wide, { pairedFrom: once })
      expect(after, `${before} at ${page}`).not.toBe(before)
      const twice = shift(count, wide, page, { pairedFrom: once })!
      expect(lay(count, wide, { pairedFrom: twice }), `${before} at ${page}, twice`).toBe(before)
    }
    expect(lay(12, [5], { pairedFrom: shift(12, [5], 9)! })).toBe('1-2 | 3-4 | 5 | 6 | 7-8 | 9-10 | 11-12')
    // On a double page those behind it are meant, on the last one those before it.
    expect(lay(12, [5], { pairedFrom: shift(12, [5], 5)! })).toBe('1-2 | 3-4 | 5 | 6 | 7-8 | 9-10 | 11-12')
    expect(lay(5, [5], { pairedFrom: shift(5, [5], 5)! })).toBe('1 | 2-3 | 4 | 5')
    expect(shift(3, [2], 1)).toBeNull()
    expect(shift(1, [1], 1)).toBeNull()
  })

  it('and shifts them also when the margins have come to say the same since', () => {
    const options: StepOptions = { mode: 'spread', offset: false, sides: 'LRLRLR', pairedFrom: [2] }
    const next = shiftPairs(buildSteps(6, [], options), 2, 6, [], options)!
    expect(lay(6, [], { ...options, pairedFrom: next })).toBe('1-2 | 3-4 | 5-6')
  })
})

describe('what lies on the screen stays', () => {
  it('and the pages around it go on as they lay in the book', () => {
    const steps = buildSteps(9, [], { mode: 'spread', offset: false, sides: 'LRLRLRL--' })
    expect(told(steps)).toBe('1 | 2-3 | 4-5 | 6-7 | 8-9')
    expect(told(keepTogether(steps, [1, 2], []))).toBe('1-2 | 3 | 4-5 | 6-7 | 8-9')
    expect(told(keepTogether(steps, [5, 6], []))).toBe('1 | 2-3 | 4 | 5-6 | 7 | 8-9')
    expect(told(keepTogether(steps, [9], []))).toBe('1 | 2-3 | 4-5 | 6-7 | 8 | 9')
    expect(keepTogether(steps, [9], []).at(-1)).toEqual({ pages: [9], end: true })
    expect(keepTogether(steps, [8, 9], []).at(-1)).toEqual({ pages: [], end: true })
    expect(isTogether(steps, [2, 3])).toBe(true)
    expect(isTogether(steps, [1, 2])).toBe(false)
    expect(isTogether(steps, [2])).toBe(false)
  })
})

describe('single pages are not touched', () => {
  it('each of them is a step', () => {
    expect(lay(4, [2], { mode: 'single', offset: true, sides: 'LRLR', pairedFrom: [1] })).toBe('1 | 2 | 3 | 4')
  })
})

describe('the margins of a page', () => {
  /** An edge 4 dots wide: `ink` are the rows that are printed. */
  const edge = (height: number, light: number, ink: (y: number) => boolean = () => false): number[] =>
    rowsOfEdge(Uint8ClampedArray.from({ length: 4 * height * 4 }, (_, at) => (at % 4 === 3 ? 255 : ink(Math.floor(at / 16)) ? 20 : light)), 4, height)

  it('are plain when nothing is printed along them', () => {
    expect(isPlain(edge(900, 250))).toBe(true)
    // Yellowed, and the grey or black paper of a look back.
    expect([isPlain(edge(900, 215)), isPlain(edge(900, 150)), isPlain(edge(900, 0))]).toEqual([true, true, true])
    expect(isPlain(edge(900, 250, (y) => y > 300 && y < 420))).toBe(false)
    // A speck of dirt.
    expect(isPlain(edge(900, 250, (y) => y === 500))).toBe(true)
    expect(isPlain([])).toBe(false)
  })

  it('are plain also in the shadow of the fold, which has no hard step', () => {
    const shadow = Array.from({ length: 414 }, (_, row) => 90 + 80 * Math.sin(row / 130))
    expect(isPlain(shadow)).toBe(true)
    expect(isPlain(shadow.map((light, row) => (row > 200 && row < 260 ? 30 : light)))).toBe(false)
  })

  it('say something when one of them is plain and the other is not', () => {
    expect([sideOf(true, false), sideOf(false, true), sideOf(true, true), sideOf(false, false)]).toEqual(['R', 'L', '-', '-'])
  })

  it('are kept with one letter for each page', () => {
    const first = withSides(undefined, 5, new Map([[2, 'R'], [3, 'L']]))
    expect(first).toBe('?RL??')
    expect(withSides(first, 5, new Map([[1, '-']]))).toBe('-RL??')
    // Another number of pages, and a letter that nobody wrote.
    expect(withSides('xR-', 3, new Map())).toBe('?R-')
    expect(withSides('LR', 3, new Map([[3, 'L']]))).toBe('??L')
    expect([1, 2, 3, 4].map((page) => sideAt('-RL?', page))).toEqual([null, 'R', 'L', null])
    expect([1, 2, 3, 4, 5].map((page) => wasSeen('-RL?', page))).toEqual([true, true, true, false, false])
    expect([readSides('LR-?'), readSides('LRx'), readSides(''), readSides(7), readSides(undefined)]).toEqual(['LR-?', undefined, undefined, undefined, undefined])
  })
})

describe('steps', () => {
  it('hold every page once and in order, whatever is known', () => {
    let seed = 7
    const next = (below: number): number => (seed = (seed * 1103515245 + 12345) % 2147483648) % below
    for (let round = 0; round < 400; round++) {
      const count = 1 + next(40)
      const wide = Array.from({ length: next(4) }, () => 1 + next(count))
      const sides = Array.from({ length: count }, () => 'LR-?'[next(4)]).join('')
      const options: StepOptions = { mode: 'spread', offset: next(3) === 0, rtl: next(2) === 0, sides, pairedFrom: next(3) ? undefined : [1 + next(count)] }
      const steps = buildSteps(count, wide, options)
      const all = Array.from({ length: count }, (_, index) => index + 1)
      expect(steps.flatMap(({ pages }) => pages)).toEqual(all)
      expect(steps.filter(({ end }) => end)).toHaveLength(1)
      expect(steps.at(-1)!.end).toBe(true)
      for (const page of wide) expect(steps[stepIndexForPage(steps, page)].pages).toEqual([page])
      const at = 1 + next(count)
      const shown = wide.includes(at) || wide.includes(at + 1) || at === count ? [at] : [at, at + 1]
      const kept = keepTogether(steps, shown, wide)
      expect(kept.flatMap(({ pages }) => pages)).toEqual(all)
      expect(isTogether(kept, shown)).toBe(true)
      const shifted = shiftPairs(steps, at, count, wide, options)
      if (shifted) {
        const after = buildSteps(count, wide, { ...options, pairedFrom: shifted })
        const near = wide.includes(at) ? steps.findIndex(({ pages }) => pages[0] > at && !wide.includes(pages[0])) : stepIndexForPage(steps, at)
        if (near >= 0) expect(isTogether(after, steps[near].pages), `${told(steps)} at ${at}`).toBe(false)
      }
    }
  })
})
