/** The small numbers behind the slider and the view of all pages: what lies under the mouse, how a strip is cut, where an arrow leads. */
import { describe, expect, it } from 'vitest'
import { nextCell, partAt, partsOf, piecesIn, placeOnTrack, throughOf, valueOnTrack } from '../src/renderer/src/reader/page-grid'
import { layoutStrip, type StripMeasures } from '../src/renderer/src/reader/strip-math'

const STRIP: StripMeasures = { gap: 0, above: 0, head: 100, waiting: 400 }
const stripOf = (heights: number[], width = 800) => layoutStrip([{ id: 'before', sizes: [{ width, height: 700 }] }, { id: 'a', sizes: heights.map((height) => ({ width, height })) }], STRIP).chapters[1]

describe('the slider under the mouse', () => {
  const pages = { min: 1, max: 29, width: 340, rtl: false }
  it('says the page a press would go to', () => {
    expect(valueOnTrack(6, pages)).toBe(1)
    expect(valueOnTrack(334, pages)).toBe(29)
    expect(valueOnTrack(170, pages)).toBe(15)
    // Read from the right, the first page is at the right.
    expect(valueOnTrack(6, { ...pages, rtl: true })).toBe(29)
    expect(valueOnTrack(334, { ...pages, rtl: true })).toBe(1)
  })
  it('knows no page beyond its ends', () => {
    for (const x of [-50, 0, 5]) expect(valueOnTrack(x, pages)).toBe(1)
    for (const x of [335, 340, 900]) expect(valueOnTrack(x, pages)).toBe(29)
    expect(valueOnTrack(100, { ...pages, max: 1 })).toBe(1)
    expect(valueOnTrack(4, { ...pages, width: 0 })).toBe(1)
  })
  it('and where a page is on it', () => {
    for (const rtl of [false, true]) for (let page = 1; page <= 29; page++) expect(valueOnTrack(placeOnTrack(page, { ...pages, rtl }), { ...pages, rtl })).toBe(page)
    expect(placeOnTrack(1, { ...pages, max: 1 })).toBe(6)
  })
  it('counts in steps where the slider does', () => {
    const thousandths = { min: 0, max: 1000, step: 5, width: 340, rtl: false }
    expect(valueOnTrack(170, thousandths)).toBe(500)
    expect(valueOnTrack(171, thousandths) % 5).toBe(0)
  })
})

describe('a strip cut into parts', () => {
  it('has parts of one size, in about the shape of a page, that cover it to its end', () => {
    const chapter = stripOf([3000, 5000, 900, 4200])
    const parts = partsOf(chapter)
    expect(parts).toHaveLength(11)
    expect(parts[0].top).toBe(chapter.pages[0].top)
    expect(parts.at(-1)!.bottom).toBe(chapter.bottom)
    expect(parts.map(({ top, bottom }) => bottom - top)).toEqual([...Array.from({ length: 10 }, () => 1200), 1100])
    for (const [index, { top }] of parts.entries()) if (index) expect(top).toBe(parts[index - 1].bottom)
  })
  it('a small rest goes with the last part, and what comes later moves nothing before it', () => {
    expect(partsOf(stripOf([2700])).map(({ top, bottom }) => bottom - top)).toEqual([1200, 1500])
    expect(partsOf(stripOf([2800])).map(({ top, bottom }) => bottom - top)).toEqual([1200, 1200, 400])
    const [before, after] = [[3000, 1000], [3000, 9000]].map((heights) => partsOf(stripOf(heights)))
    expect(after.slice(0, 3)).toEqual(before.slice(0, 3))
  })
  it('a short one is one part, and one that has not opened has none', () => {
    expect(partsOf(stripOf([500]))).toHaveLength(1)
    expect(partsOf({ id: 'a', top: 0, bottom: 400, pages: [] })).toEqual([])
  })
  it('an endless one is not cut into more than can be looked at', () => {
    expect(partsOf(stripOf(Array.from({ length: 40 }, () => 20_000))).length).toBeLessThanOrEqual(240)
  })
  it('goes by its widest picture, and by the height each one really has', () => {
    const { chapters: [chapter] } = layoutStrip([{ id: 'a', sizes: [{ width: 400, height: 600 }, { width: 800, height: 1200, hangs: 'foot', own: 1800 }] }], STRIP)
    expect(partsOf(chapter)).toHaveLength(2)
  })
  it('shows of each picture what lies in a part', () => {
    const chapter = stripOf([1000, 1000, 1000])
    const from = chapter.pages[0].top
    expect(piecesIn(chapter.pages, from + 900, from + 2100)).toEqual([
      { page: 1, top: -900 / 1200, height: 1000 / 1200, width: 1 },
      { page: 2, top: 100 / 1200, height: 1000 / 1200, width: 1 },
      { page: 3, top: 1100 / 1200, height: 1000 / 1200, width: 1 }
    ])
    expect(piecesIn(chapter.pages, from + 1000, from + 2000).map(({ page }) => page)).toEqual([2])
    expect(piecesIn([], 0, 100)).toEqual([])
  })
  it('a narrower picture stays narrower', () => {
    const { chapters: [chapter] } = layoutStrip([{ id: 'a', sizes: [{ width: 800, height: 500 }, { width: 400, height: 500 }] }], STRIP)
    expect(piecesIn(chapter.pages, 0, 1000).map(({ width }) => width)).toEqual([1, 0.5])
  })
  it('a press brings the top of the part to the top of the window, as far as the strip goes', () => {
    const chapter = stripOf([3000, 5000, 900, 4200])
    const parts = partsOf(chapter)
    expect(throughOf(chapter, parts[0].top, 1000)).toBe(0)
    expect(throughOf(chapter, parts[5].top, 1000)).toBeCloseTo((parts[5].top - chapter.pages[0].top) / 12_100, 9)
    expect(throughOf(chapter, parts[10].top, 2000)).toBe(1)
    // All of it is in the window already.
    expect(throughOf(stripOf([500]), 800, 1000)).toBe(0)
  })
  it('knows which part is being read', () => {
    const chapter = stripOf([3000, 5000, 900, 4200])
    const parts = partsOf(chapter)
    expect(partAt(chapter, parts, 0, 1000)).toBe(0)
    expect(partAt(chapter, parts, 1, 1000)).toBe(10)
    for (const index of [2, 5, 8]) expect(partAt(chapter, parts, throughOf(chapter, parts[index].top, 1000), 1000)).toBe(index)
  })
})

describe('arrows in the view of all pages', () => {
  /** Rows of spreads; a page alone is half as wide. */
  const cell = (left: number, top: number, width = 200) => ({ left, top, width, height: 150 })
  const ltr = [cell(0, 0), cell(220, 0), cell(440, 0), cell(0, 180, 100), cell(120, 180), cell(340, 180)]
  const rtl = ltr.map(({ left, width, ...rest }) => ({ ...rest, width, left: 640 - left - width }))
  it('lead along the row, and on into the next one', () => {
    expect(nextCell(ltr, 0, 'ArrowRight', false)).toBe(1)
    expect(nextCell(ltr, 2, 'ArrowRight', false)).toBe(3)
    expect(nextCell(ltr, 3, 'ArrowLeft', false)).toBe(2)
    expect(nextCell(rtl, 0, 'ArrowLeft', true)).toBe(1)
    expect(nextCell(rtl, 1, 'ArrowRight', true)).toBe(0)
  })
  it('lead up and down to what lies nearest there', () => {
    expect(nextCell(ltr, 1, 'ArrowDown', false)).toBe(4)
    expect(nextCell(ltr, 2, 'ArrowDown', false)).toBe(5)
    expect(nextCell(ltr, 3, 'ArrowUp', false)).toBe(0)
    expect(nextCell(rtl, 0, 'ArrowDown', true)).toBe(3)
  })
  it('stop at the ends', () => {
    expect(nextCell(ltr, 0, 'ArrowLeft', false)).toBe(0)
    expect(nextCell(ltr, 5, 'ArrowRight', false)).toBe(5)
    expect(nextCell(ltr, 1, 'ArrowUp', false)).toBe(1)
    expect(nextCell(ltr, 4, 'ArrowDown', false)).toBe(4)
    expect(nextCell(ltr, 4, 'Home', false)).toBe(0)
    expect(nextCell(ltr, 0, 'End', false)).toBe(5)
    expect(nextCell(ltr, 0, 'x', false)).toBeNull()
  })
})
