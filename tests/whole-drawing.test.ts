import { describe, expect, it } from 'vitest'
import { preparePage, type Placement } from '../src/renderer/src/translate/bubbles'
import type { Colour, Rect } from '../src/renderer/src/translate/cutout'
import { fillLike } from '../src/renderer/src/translate/fill'
import { pageUnit } from '../src/renderer/src/translate/fit'
import { BLACK, DrawnPage, WHITE, type Lettered } from './drawn-page'

/** Where letters stood on a drawing, the drawing looks whole: one test for each kind of place. */

const UNIT = pageUnit(600, 800)
const RIM: Lettered = { dot: 3, rim: WHITE }

/** Writes on a page and takes the words off again. `empty` is the page as it was before. */
function takenOff(page: DrawnPage, rows: string[], x: number, y: number, style: Lettered = RIM, text = 'مرحبا'): { page: DrawnPage; empty: DrawnPage; box: Rect; place: Placement } {
  const empty = page.copy(), box = page.words(rows, x, y, style), [place] = preparePage(page, [page.line(text, box)], UNIT)
  return { page, empty, box, place }
}
/** The share of a part of the page that is not as it was. */
const wrong = (page: DrawnPage, empty: DrawnPage, place: Rect): number => page.unlike(empty, place) / ((place[2] - place[0]) * (place[3] - place[1]))
const round = ([l, t, r, b]: Rect, by: number): Rect => [l - by, t - by, r + by, b + by]

describe('where letters stood on a drawing', () => {
  it('speed lines run on from end to end', () => {
    // Lines at uneven distances, each of its own thickness.
    const isLine = (y: number): boolean => (y * 7) % 23 < 6
    const { page, empty, box } = takenOff(new DrawnPage().paint([0, 0, 600, 800], (_x, y) => (isLine(y) ? BLACK : WHITE)), ['HELLO', 'THE FOOL'], 300, 400)
    expect(wrong(page, empty, round(box, 6))).toBeLessThan(0.03)
  })
  it('black meets white in an edge, and there is no grey between them', () => {
    const page = new DrawnPage(300, 300).paint([0, 0, 300, 300], (x, y) => (x > 150 + Math.sin(y / 20) * 12 ? BLACK : WHITE)), hole = new Uint8Array(300 * 300)
    for (let y = 100; y < 200; y++) hole.fill(1, y * 300 + 80, y * 300 + 220)
    page.paint([80, 100, 220, 200], () => [128, 128, 128])
    fillLike(page, hole, new Uint8Array(hole.length))
    let grey = 0
    for (let y = 100; y < 200; y++) for (let x = 80; x < 220; x++) { const [light] = page.at(x, y); if (light > 40 && light < 215) grey++ }
    expect(grey).toBe(0)
    expect([page.at(90, 150), page.at(210, 150)]).toEqual([WHITE, BLACK])
  })
  it('nothing comes from beyond the frame of the panel', () => {
    // Beside the panel, behind a white gap, lies one with red in it.
    const page = new DrawnPage().paint([0, 0, 600, 800], () => WHITE).hatching([60, 200, 420, 600], 4).paint([430, 200, 600, 600], (x, y) => ((x + (y >> 2)) % 6 < 2 ? BLACK : [255, 215, 215]))
    const { box } = takenOff(page, ['HELLO', 'THE FOOL', 'HELD IT'], 330, 400)
    let red = 0
    for (let y = box[1] - 6; y < box[3] + 6; y++) for (let x = box[0] - 6; x < Math.min(418, box[2] + 6); x++) { const [r, g] = page.at(x, y); if (r > g + 20) red++ }
    expect(red).toBe(0)
  })
  it('a stroke of the drawing beside the letters stays', () => {
    // Short strokes, as tall as a letter, on white between dark tone.
    const page = new DrawnPage().hatching([0, 0, 600, 800], 3), strokes: Rect[] = [[226, 372, 231, 394], [370, 372, 375, 394]]
    for (const [l, t, r, b] of strokes) page.paint([l - 3, t - 1, r + 3, b + 1], (x, y) => ((x + y) % 4 ? WHITE : BLACK)).paint([l, t, r, b], () => BLACK)
    const { page: cleaned, empty } = takenOff(page, ['HELLO', 'THE FOOL'], 300, 400)
    for (const stroke of strokes) expect(cleaned.unlike(empty, stroke)).toBe(0)
  })
  it('a rim on a light tone goes with its letters', () => {
    const tone: Colour = [205, 205, 205], { page, empty, box, place } = takenOff(new DrawnPage(600, 800, tone).hatching([0, 700, 600, 800]), ['HELLO', 'THE FOOL'], 300, 400)
    expect(place.rim).toBe(true)
    expect(wrong(page, empty, round(box, 8))).toBe(0)
  })
  it('a rim hardly lighter than the tone goes as well, and the tone comes back', () => {
    const { page, empty, box, place } = takenOff(new DrawnPage(600, 800, [238, 238, 238]).hatching([0, 700, 600, 800]), ['HELLO', 'THE FOOL'], 300, 400)
    expect(place.rim).toBe(true)
    expect(wrong(page, empty, round(box, 8))).toBe(0)
  })
  it('the dots of a tone go on where they stood, in the same raster', () => {
    const isDot = (x: number, y: number): boolean => { const row = Math.floor(y / 5); return (x + (row % 2) * 3) % 6 < 3 && y % 5 < 3 }
    const { page, empty, box, place } = takenOff(new DrawnPage().paint([0, 0, 600, 800], (x, y) => (isDot(x, y) ? BLACK : WHITE)), ['HELLO', 'THE FOOL'], 300, 400)
    expect(place.rim).toBe(true)
    expect(wrong(page, empty, round(box, 8))).toBe(0)
  })
  it('dots one below the other go with their mark, also where the drawing reaches into their rims', () => {
    const isDot = (x: number, y: number): boolean => { const row = Math.floor(y / 5); return (x + (row % 2) * 3) % 6 < 3 && y % 5 < 3 }
    const page = new DrawnPage().paint([0, 0, 600, 800], (x, y) => (isDot(x, y) ? BLACK : WHITE)), empty = page.copy(), box = page.words(['H'], 300, 446, { dot: 7, rim: WHITE }), column: Rect = [280, 330, 320, box[3]]
    const disc = (cy: number, radius: number, colour: Colour): DrawnPage => page.paint([280, cy - 12, 320, cy + 12], (x, y) => (Math.hypot(x - 300, y - cy) < radius ? colour : null))
    for (const cy of [342, 368, 394]) { disc(cy, 11, WHITE); disc(cy, 6, BLACK); page.paint([308, cy - 3, 311, cy + 3], () => BLACK) }
    preparePage(page, [page.line('…؟', column)], UNIT)
    expect(wrong(page, empty, round(column, 6))).toBeLessThan(0.02)
  })
  it('a title that fades into black goes to its last trace', () => {
    const page = new DrawnPage(600, 800, BLACK), empty = page.copy(), box = page.words(['HOOD'], 300, 400, { dot: 10, ink: WHITE }), [, t, , b] = box
    page.paint(box, (x, y) => { const light = Math.round(page.at(x, y)[0] * Math.max(0, Math.min(1, (b - y) / (b - t) * 1.6))); return [light, light, light] })
    preparePage(page, [page.line('الغطاء', box)], UNIT)
    expect(page.unlike(empty, round(box, 6))).toBe(0)
  })
  it('the frame that cuts letters off goes on under them', () => {
    const page = new DrawnPage().paint([0, 420, 600, 422], () => BLACK), empty = page.copy(), written = page.copy(), box = written.words(['HOLD THE DOOL'], 300, 416, { dot: 6 })
    // Only what lies above the frame is drawn.
    page.paint([0, 0, 600, 420], written.at)
    preparePage(page, [page.line('مرحبا', [box[0], box[1], box[2], 422])], UNIT)
    expect(page.unlike(empty)).toBeLessThan(30)
  })
  it('what is laid over the page has a rim of the page itself, so that nothing shines through at its edge', () => {
    const { page, box, place } = takenOff(new DrawnPage(600, 800, [205, 205, 205]).hatching([0, 700, 600, 800]), ['HELLO'], 300, 400), { x, y, width, height, data } = place.patch!
    // The outermost pixels are as they were: they lie beyond the rim of the letters.
    expect(x).toBeLessThan(box[0] - 4)
    let edge = 0
    for (let column = 0; column < width; column++) for (const row of [0, height - 1]) { const at = (row * width + column) * 4; if (data[at + 3]) { edge++; expect([...data.slice(at, at + 3)]).toEqual(page.at(x + column, y + row)) } }
    expect(edge).toBeGreaterThan(10)
  })
})

describe('letters in a bubble', () => {
  /** Letters of which only the outline is drawn, two pixels thick. */
  const hollow = (page: DrawnPage, rows: string[], x: number, y: number): Rect => {
    const mask = new DrawnPage(page.width, page.height), box = mask.words(rows, x, y, { dot: 6 }), isIn = (px: number, py: number): boolean => mask.at(px, py)[0] === 0
    const place = round(box, 2)
    page.paint(place, (px, py) => {
      if (isIn(px, py)) return WHITE
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (isIn(px + dx, py + dy)) return BLACK
      return null
    })
    return place
  }
  it('of which only the outline is ink go as a whole', () => {
    const page = new DrawnPage(600, 800, [120, 120, 120]).bubble([217, 289, 383, 511]), empty = page.copy(), box = hollow(page, ['THE', 'HOOD'], 300, 400)
    preparePage(page, [page.line('طاخ', box)], UNIT)
    expect(page.unlike(empty)).toBe(0)
  })
  it('go with the dash that parts a word', () => {
    const page = new DrawnPage(600, 800, [120, 120, 120]).bubble([150, 250, 450, 550]), empty = page.copy(), box = page.words(['HELL', 'TO'], 300, 400, { dot: 3 }), top = page.words(['HELL'], 300, 385, { dot: 3 })
    page.paint([top[2] + 4, 383, top[2] + 16, 386], () => BLACK)
    preparePage(page, [page.line('تبًا', box)], UNIT)
    expect(page.unlike(empty)).toBe(0)
  })
})

describe('the small bubble of a sound', () => {
  /** An outline with corners, near the letters here and far from them there, on a dark tone. */
  const spiky = (page: DrawnPage, [cx, cy]: [number, number], size: number, line = 2): DrawnPage => {
    const reach = (x: number, y: number): number => { const angle = Math.atan2(y - cy, x - cx); return size * (1 + 0.28 * Math.cos(angle * 3)) - Math.hypot(x - cx, y - cy) }
    return page.paint([0, 0, page.width, page.height], (x, y) => (reach(x, y) > line ? WHITE : reach(x, y) > 0 ? BLACK : null))
  }
  it('keeps its outline when large letters fill it', () => {
    const { page, empty, place } = takenOff(spiky(new DrawnPage().hatching([0, 0, 600, 800], 2), [300, 400], 88, 3), ['HO', 'DO'], 310, 400, { dot: 6 }, 'طق')
    expect(place.rim).toBe(false)
    expect(page.unlike(empty)).toBeLessThan(15)
  })
  it('is no letter when its word hangs on it', () => {
    const { page, empty } = takenOff(new DrawnPage(600, 800, [150, 150, 150]).bubble([289, 390, 314, 414], WHITE, BLACK, 1), ['HI'], 301, 401, { dot: 2 }, 'أوه')
    expect(page.unlike(empty)).toBeLessThan(30)
  })
})
