/** Boxes of pages are whole numbers of the screen's dots: a picture drawn for one is shown as it is, and not scaled once more. */
import { describe, expect, it, vi } from 'vitest'

interface Size { width: number; height: number }
interface Layout extends Size { boxes: (Size & { kind: string; page?: number })[] }
vi.stubGlobal('window', { devicePixelRatio: 1 })
// By names the type checker does not follow: the window's code is checked with the window's own settings.
const layout = '../src/renderer/src/reader/layout', dots = '../src/renderer/src/pdf/dots'
const { boxStyle, composeHalf, computeLayout, downwardBox, inDots, wholeDots } = await import(layout) as {
  composeHalf(layout: Layout, side: 'left' | 'right', size: Size, printed: { canvasFor(page: number): unknown }): unknown
  boxStyle(box: Size, dots?: number): Size
  computeLayout(input: { step: { pages: number[]; end: boolean }; sizeOf(page: number): Size | undefined; available: Size & { dots?: number }; fit: string; zoom: number; direction: string }): Layout
  downwardBox(size: Size, available: Size & { dots?: number }, view: { strip: boolean; stripWidth: number; fit: string; zoom: number }): Size
  inDots(box: Size, dots?: number): Size
  wholeDots(length: number, dots?: number): number
}
const { rowsOf } = await import(dots) as { rowsOf(height: number, piece: { index: number; of: number }): [number, number] }

const page = { width: 1115, height: 1600 }
/** How the browser keeps a length: as a 64th of a dot, rounded down, out of a number with seven digits. */
const kept = (length: number, dots: number): number => Math.floor(Math.fround(Math.fround(length) * dots) * 64) / 64

describe('boxes', () => {
  const SCALES = [1, 1.25, 1.5, 1.75, 2, 2.25]
  it.each(SCALES)('cover whole dots at a scale of %s, whatever the window and the zoom', (scale) => {
    for (let high = 600; high < 1500; high += 7) for (const zoom of [1, 0.83, 1.21]) {
      const { boxes, height } = computeLayout({ step: { pages: [1, 2], end: false }, sizeOf: (number) => (number === 1 ? page : { width: 1200, height: 1722 }), available: { width: 2400 / scale, height: high / scale, dots: scale }, fit: 'height', zoom, direction: 'rtl' })
      expect(boxes).toHaveLength(2)
      for (const box of boxes) {
        const drawn = inDots(box, scale), style = boxStyle(box, scale)
        expect(Math.abs(box.width * scale - drawn.width)).toBeLessThan(1e-6)
        // Neither the browser's rounding nor a place in the middle of a dot makes it one dot narrower.
        expect(kept(style.width, scale)).toBe(drawn.width)
        expect(kept(style.height, scale)).toBe(drawn.height)
      }
      if (zoom === 1) expect(Math.round(height * scale)).toBe(high)
    }
  })

  it('are what they were at a scale of 1', () => {
    const { boxes } = computeLayout({ step: { pages: [1], end: false }, sizeOf: () => page, available: { width: 1300, height: 901 }, fit: 'height', zoom: 1, direction: 'ltr' })
    expect(boxes[0]).toMatchObject({ width: 628, height: 901 })
    expect(boxStyle(boxes[0], 1)).toEqual({ width: 628, height: 901 })
    expect(wholeDots(0.2)).toBe(1)
  })

  it('of a strip add up without a gap: many of them stay whole dots', () => {
    const view = { strip: true, stripWidth: 800, fit: 'height', zoom: 1 }
    let top = 0
    for (let index = 0; index < 400; index++) top += downwardBox({ width: 800, height: 1280 + index }, { width: 1500, height: 900, dots: 1.75 }, view).height
    expect(Math.abs(top * 1.75 - Math.round(top * 1.75))).toBeLessThan(1e-6)
  })
})

it('a turning leaf leaves out a page whose picture did not come, and the turn goes on', () => {
  class HTMLImageElement { constructor(readonly naturalWidth: number, readonly complete = true, readonly width = 640) {} }
  const drawn: HTMLImageElement[] = []
  const paint = { scale() {}, fillRect() {}, drawImage(source: HTMLImageElement) { if (!source.naturalWidth) throw new Error('The HTMLImageElement provided is in the broken state.'); drawn.push(source) } }
  vi.stubGlobal('HTMLImageElement', HTMLImageElement)
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }))
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => paint }), querySelector: () => null })
  const [here, broken, coming] = [new HTMLImageElement(1115), new HTMLImageElement(0), new HTMLImageElement(0, false)]
  const spread = { boxes: [{ kind: 'page', page: 1, ...page }, { kind: 'page', page: 2, ...page }], width: 2 * page.width, height: page.height }
  for (const other of [broken, coming]) for (const side of ['left', 'right'] as const) composeHalf(spread, side, page, { canvasFor: (number) => (number === 1 ? here : other) })
  expect(drawn).toEqual([here, here])
})

it('the pieces of a long page follow each other row by row', () => {
  for (const height of [9000, 9001, 12_345]) for (const of of [1, 2, 3, 4]) {
    const rows = Array.from({ length: of }, (_, index) => rowsOf(height, { index, of }))
    expect(rows[0][0]).toBe(0)
    expect(rows.at(-1)![1]).toBe(height)
    rows.slice(1).forEach(([from], index) => expect(from).toBe(rows[index][1]))
  }
})
