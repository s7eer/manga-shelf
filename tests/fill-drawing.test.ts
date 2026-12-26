import { describe, expect, it } from 'vitest'
import type { Rect } from '../src/renderer/src/translate/cutout'
import { fillLike } from '../src/renderer/src/translate/fill'
import { BLACK, DrawnPage, WHITE } from './drawn-page'

const marked = (page: DrawnPage, ...places: Rect[]): Uint8Array => {
  const mask = new Uint8Array(page.width * page.height)
  for (const [l, t, r, b] of places) for (let y = t; y < b; y++) mask.fill(1, y * page.width + l, y * page.width + r)
  return mask
}
const NONE = (page: DrawnPage): Uint8Array => marked(page)

describe('filling a hole in a drawing', () => {
  it('goes on with what is around it', () => {
    // Dark ground below, light hatching above: the edge between them runs through the hole.
    const page = new DrawnPage(200, 200).hatching([0, 0, 200, 100]).paint([0, 100, 200, 200], () => [30, 30, 30]), whole = page.copy(), place: Rect = [80, 80, 120, 120]
    page.paint(place, () => [255, 0, 255])
    expect(fillLike(page, marked(page, place), NONE(page))).toBe(true)
    expect(page.unlike(whole, [80, 104, 120, 120])).toBe(0)
    expect(page.unlike(whole, [80, 80, 120, 96])).toBeLessThan(40 * 16 * 0.2)
    // And nothing else has changed.
    page.paint(place, whole.at)
    expect(page.unlike(whole)).toBe(0)
  })
  it('takes nothing from what is no part of the drawing', () => {
    const page = new DrawnPage(160, 160, [200, 200, 200]).paint([0, 0, 60, 160], () => [255, 0, 0]), place: Rect = [70, 60, 100, 100]
    expect(fillLike(page, marked(page, place), marked(page, [0, 0, 64, 160]))).toBe(true)
    expect(page.at(75, 80)).toEqual([200, 200, 200])
  })
  it('looks the same every time', () => {
    const once = (): DrawnPage => { const page = new DrawnPage(160, 160).hatching([0, 0, 160, 160], 4); fillLike(page, marked(page, [40, 40, 120, 90]), NONE(page)); return page }
    expect(once().unlike(once())).toBe(0)
  })
  it('leaves the picture alone when there is nothing to take from', () => {
    const page = new DrawnPage(40, 40, WHITE).paint([5, 5, 35, 35], () => BLACK), before = page.copy()
    expect(fillLike(page, marked(page, [2, 2, 38, 38]), NONE(page))).toBe(false)
    expect(page.unlike(before)).toBe(0)
  })
})
