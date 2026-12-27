import { describe, expect, it } from 'vitest'
import { preparePage, type Placement } from '../src/renderer/src/translate/bubbles'
import { background, type Colour, type Rect } from '../src/renderer/src/translate/cutout'
import { pageUnit } from '../src/renderer/src/translate/fit'
import { BLACK, DrawnPage, WHITE, type Lettered } from './drawn-page'
import { SLOW, took } from './slow'

const GREY: Colour = [120, 120, 120]
/** Whether a pixel of the page is free for the new lettering of a line. */
const isFree = ({ room }: Placement, x: number, y: number): boolean => x >= room.x && y >= room.y && x < room.x + room.width && y < room.y + room.height && room.free[(y - room.y) * room.width + x - room.x] === 1
const UNIT = pageUnit(600, 800)

/** Writes on a page, takes the words off again, and gives both pages with what was found. */
function takenOff(page: DrawnPage, rows: string[], x: number, y: number, style: Lettered = {}, off: Rect = [0, 0, 0, 0], text = 'مرحبا') {
  const empty = page.copy(), box = page.words(rows, x, y, style)
  const written = page.copy(), [place] = preparePage(page, [page.line(text, box.map((part, side) => part + off[side]) as Rect)], UNIT)
  return { page, empty, written, box, place }
}

describe('the old lettering of a bubble', () => {
  const page = (paper: Colour, ink: Colour): DrawnPage => new DrawnPage(600, 800, GREY).bubble([150, 200, 450, 380], paper, ink)

  it.each([['white', WHITE, BLACK, false], ['black', [10, 10, 10], [250, 250, 250], true], ['coloured', [250, 220, 120], [30, 20, 60], false]] as [string, Colour, Colour, boolean][])('goes from a %s one as if it had never been there', (_name, paper, ink, light) => {
    const { page: cleaned, empty, place } = takenOff(page(paper, ink), ['HELLO', 'THE FOOL'], 300, 290, { ink })
    expect(cleaned.unlike(empty)).toBe(0)
    expect(place).toMatchObject({ light, rim: false, stays: false, tall: 14 })
  })
  it('goes as a whole when the box of the translator is too narrow', () => {
    const { page: cleaned, empty } = takenOff(page(WHITE, BLACK), ['HELLO THE', 'FOOL IT ID'], 300, 290, {}, [34, 0, -20, 0])
    expect(cleaned.unlike(empty)).toBe(0)
  })
  it('is not what stands beside it between two rows: a mark of the artist, a pupil', () => {
    const marked = page(WHITE, BLACK).paint([246, 283, 251, 295], () => BLACK).paint([349, 285, 361, 298], () => BLACK)
    const { page: cleaned, empty } = takenOff(marked, ['HELLO', 'THE FOOL'], 300, 290)
    expect(cleaned.unlike(empty)).toBe(0)
  })
  it('is found in a frame that is open on one side and has the same middle', () => {
    const drawn = page(WHITE, BLACK), box = drawn.words(['I'], 300, 290), x = (box[0] + box[2]) / 2, y = (box[1] + box[3]) / 2
    drawn.paint([x - 10, y - 10, x + 10, y + 10], (px, py) => (Math.max(Math.abs(px + 0.5 - x), Math.abs(py + 0.5 - y)) > 8 && !(py > y && Math.abs(px + 0.5 - x) < 4) ? BLACK : null))
    preparePage(drawn, [drawn.line('أنا', box)], UNIT)
    expect(drawn.at(x | 0, y | 0)).toEqual(WHITE)
  })
  it('is not the thin line of a drawing that a corner of the box reaches over', () => {
    // As tall as a letter, below the first word of the second row and left of the third.
    const drawn = page(WHITE, BLACK), box = drawn.copy().words(['HELLO', 'THE FOOL', 'ID'], 300, 290, { dot: 3 }), [l, , , b] = box
    drawn.paint([l, b - 6, l + 20, b + 10], (x, y) => (Math.abs(y - b - 8 + (x - l) * 0.45) < 1 ? BLACK : null))
    const empty = drawn.copy(), [place] = (drawn.words(['HELLO', 'THE FOOL', 'ID'], 300, 290, { dot: 3 }), preparePage(drawn, [drawn.line('مرحبا بكم هنا', [box[0], box[1], box[2], b + 11])], UNIT))
    expect(drawn.unlike(empty)).toBe(0)
    expect(place.rim).toBe(false)
  })
  it('leaves the outline alone when the box reaches over it', () => {
    const { page: cleaned, empty } = takenOff(page(WHITE, BLACK), ['HELLO', 'IT DID'], 300, 290, {}, [-120, -70, 110, 60])
    expect(cleaned.unlike(empty)).toBe(0)
  })
  it('goes where it touches the outline, and the outline stays beside it', () => {
    // The first letter stands on the outline and the last one hangs on it by a grey pixel.
    const narrow = new DrawnPage(600, 800, GREY).bubble([255, 200, 345, 380])
    const { page: cleaned, empty, box } = takenOff(narrow, ['HUFF'], 299, 290, { dot: 4 })
    const [l, t, r, b] = box
    expect(l).toBeLessThan(257)
    expect(cleaned.unlike(empty, [l + 6, t, r - 6, b])).toBe(0)
    expect(cleaned.unlike(empty, [0, 0, 600, t - 6])).toBe(0)
    expect(cleaned.unlike(empty, [0, b + 6, 600, 800])).toBe(0)
  })
  it('leaves all of the paper where it reached into a thick grey frame', () => {
    const drawn = new DrawnPage(600, 800).paint([150, 200, 450, 380], () => GREY).paint([159, 209, 441, 371], () => WHITE), box = drawn.words(['HELLO', 'THE FOOL'], 300, 224)
    const [found] = preparePage(drawn, [drawn.line('مرحبا', box)], UNIT)
    expect(found.rim).toBe(false)
    expect(isFree(found, 210, 290)).toBe(true)
  })
  it('goes where a stroke of it cuts off a corner of the bubble', () => {
    const square = new DrawnPage(600, 800, GREY).paint([250, 240, 350, 340], () => WHITE), empty = square.copy(), [, , r, b] = square.words(['HE'], 304, 290, { dot: 5 })
    // A long leg of the first letter, from the left edge up to the upper one.
    square.paint([250, 240, 302, 320], (x, y) => (Math.abs((x - 250) * 78 + (y - 318) * 50) < 230 ? BLACK : null))
    preparePage(square, [square.line('هه', [252, 242, r, b])], UNIT)
    expect(square.unlike(empty)).toBeLessThan(8)
  })
  it('goes from a small light bubble on a dark drawing', () => {
    const { page: cleaned, empty, place } = takenOff(new DrawnPage(600, 800, [20, 20, 20]).bubble([270, 270, 330, 310], WHITE, WHITE), ['HO'], 300, 290)
    expect(cleaned.unlike(empty)).toBe(0)
    expect(place.light).toBe(false)
  })
  it('goes from paper that runs from one colour into another', () => {
    const run = (_x: number, y: number): Colour => [30 + (y - 200) * 0.7, 40 + (y - 200) * 0.2, 90 + (y - 200) * 0.4]
    const bubble = page(WHITE, BLACK), paper = bubble.copy()
    bubble.paint([150, 200, 450, 380], (x, y) => (paper.at(x, y)[0] === 255 ? run(x, y) : null))
    const { page: cleaned, empty, place } = takenOff(bubble, ['HELLO', 'THE OLD', 'FOOL'], 300, 290, { ink: WHITE })
    expect(cleaned.unlike(empty)).toBe(0)
    expect(place).toMatchObject({ light: true, rim: false })
  })
  it('is found in the common colour of its box, although a dark drawing reaches into it', () => {
    const small = new DrawnPage(600, 800).bubble([270, 240, 330, 320]).paint([200, 322, 400, 420], (x, y) => ((x + y) % 7 < 5 ? BLACK : WHITE))
    const { page: cleaned, written, place } = takenOff(small, ['.', '.', '.', '.'], 300, 290, {}, [-14, -10, 14, 24], '……')
    expect(place).toMatchObject({ stays: true, light: false })
    expect(cleaned.unlike(written)).toBe(0)
  })
  it('goes whole when a sign beside it is far taller', () => {
    const { page: signed, empty } = ((): { page: DrawnPage; empty: DrawnPage } => {
      const drawn = page(WHITE, BLACK), bare = drawn.copy(), box = drawn.words(['HOLD'], 290, 290)
      const sign = drawn.words(['!'], box[2] + 14, 290, { dot: 9 })
      preparePage(drawn, [drawn.line('كلا', [box[0], sign[1], sign[2], sign[3]])], UNIT)
      return { page: drawn, empty: bare }
    })()
    expect(signed.unlike(empty)).toBe(0)
  })
  it('of a word that goes down the page has nothing to do with a number above it', () => {
    const drawn = new DrawnPage(600, 800), number = drawn.words(['O'], 300, 200), before = drawn.copy()
    const word = drawn.words(['H', 'O', 'L', 'D', 'I', 'T'], 300, 272)
    expect(word[1] - number[3]).toBeLessThan(13)
    preparePage(drawn, [drawn.line('تمسك', word)], UNIT)
    expect(drawn.unlike(before)).toBe(0)
  })
  it('goes with the box of its own line only', () => {
    const both = page(WHITE, BLACK), empty = both.copy(), first = both.words(['HELLO'], 240, 290), second = both.words(['FOOD'], 370, 290)
    const only = both.copy(), places = preparePage(both, [both.line('أ', first), both.line('ب', second)], UNIT)
    expect(both.unlike(empty)).toBe(0)
    preparePage(only, [only.line('أ', first)], UNIT)
    expect(only.unlike(empty, first)).toBe(0)
    // Neither of the two may be written where the other one stands.
    const free = (place: Placement, [l, t, r, b]: Rect): boolean => isFree(place, (l + r) >> 1, (t + b) >> 1)
    expect([free(places[0], first), free(places[0], second), free(places[1], first), free(places[1], second)]).toEqual([true, false, false, true])
  })
  it('leaves some paper between two lines that stand beside each other', () => {
    const both = new DrawnPage(600, 800), boxes = [both.words(['HELLO', 'THE FOOL'], 200, 290), both.words(['FOOD', 'IT DID'], 340, 290)]
    const [first, second] = preparePage(both, boxes.map((box) => both.line('مرحبا', box)), UNIT)
    // The last place of the first one in the row of the letters, and the first one of the second.
    let last = 0, next = 600
    for (let x = 0; x < 600; x++) { if (isFree(first, x, 290)) last = x; if (isFree(second, 599 - x, 290)) next = 599 - x }
    expect(next - last).toBeGreaterThan(5)
    expect(next - last).toBeLessThan(boxes[1][0] - boxes[0][2])
  })
  it('stays when it is only dots or an exclamation mark, and so is the translation', () => {
    const { page: cleaned, written, place } = takenOff(page(WHITE, BLACK), ['...'], 300, 290, { dot: 3 }, [0, 0, 0, 0], '…')
    expect(place).toMatchObject({ stays: true, patch: null })
    expect(cleaned.unlike(written)).toBe(0)
    expect(takenOff(page(WHITE, BLACK), ['HUH'], 300, 290, {}, [0, 0, 0, 0], '!').place.stays).toBe(false)
  })
  it('is kept as a patch of the pixels that changed', () => {
    const { written, empty, place } = takenOff(page(WHITE, BLACK), ['HELLO'], 300, 290)
    const { x, y, width, height, data } = place.patch!
    for (let row = 0; row < height; row++) for (let column = 0; column < width; column++) {
      const from = (row * width + column) * 4
      if (data[from + 3]) written.data.set(data.subarray(from, from + 3), ((row + y) * written.width + column + x) * 4)
    }
    expect(written.unlike(empty)).toBe(0)
  })
  it('leaves the paper of its bubble as room for the new one, and nothing else', () => {
    const { place } = takenOff(new DrawnPage(600, 800, GREY).bubble([240, 250, 360, 330]), ['HELLO', 'THE FOOL'], 300, 290)
    expect([[300, 290], [300, 256], [250, 290], [300, 324]].map(([x, y]) => isFree(place, x, y))).toEqual([true, true, true, true])
    expect([[300, 248], [300, 332], [246, 262]].map(([x, y]) => isFree(place, x, y))).toEqual([false, false, false])
  })
})

describe('the old lettering over a drawing', () => {
  const hatched = (): DrawnPage => new DrawnPage().hatching([0, 0, 600, 800])
  const dark = (page: DrawnPage, [l, t, r, b]: Rect): number => {
    let count = 0
    for (let y = t; y < b; y++) for (let x = l; x < r; x++) if (page.at(x, y)[0] < 128) count++
    return count / ((r - l) * (b - t))
  }

  it('goes with its rim, and the drawing goes on where it stood', () => {
    const { page, written, empty, box, place } = takenOff(hatched(), ['I DID', 'THE OLD', 'FOOL'], 300, 290, { rim: WHITE })
    const [l, t, r, b] = box
    expect(place).toMatchObject({ rim: true, light: false })
    // Nothing changes away from the letters: there is no box.
    for (const beside of [[0, 0, 600, t - 8], [0, b + 8, 600, 800], [0, 0, l - 8, 800], [r + 8, 0, 600, 800]] as Rect[]) expect(page.unlike(written, beside)).toBe(0)
    expect(dark(empty, box)).toBeCloseTo(0.4, 1)
    expect(Math.abs(dark(page, box) - dark(empty, box))).toBeLessThan(0.06)
    // Most of it is even the very same: hatching goes on as hatching.
    expect(page.unlike(empty, box) / ((r - l) * (b - t))).toBeLessThan(0.25)
  })
  it('leaves the pupil of an eye beside it, although the drawing shows between the rows', () => {
    // The eye is white like the rims of the words, and its pupil is as large as a letter.
    const page = hatched().paint([205, 255, 258, 312], () => WHITE).paint([228, 274, 242, 290], () => BLACK), before = page.copy()
    const [l, t, r] = page.words(['THE OLD'], 286, 270, { rim: WHITE }), [, , , b] = page.words(['HALL IT'], 286, 298, { rim: WHITE })
    page.paint([l, 281, r, 287], () => BLACK)
    expect(preparePage(page, [page.line('مرحبا', [l, t, r, b])], UNIT)[0].rim).toBe(true)
    expect(page.unlike(before, [228, 274, 242, 290])).toBe(0)
  })
  it('leaves what looks through between two rims', () => {
    // A black bar between two words, as near to both as their rims are thick.
    const page = hatched(), left = page.words(['THE'], 250, 290, { rim: WHITE }), right = page.words(['HALL'], 322, 290, { rim: WHITE })
    page.paint([left[2] + 5, left[1], right[0] - 5, left[3]], () => BLACK)
    const middle = (left[2] + right[0]) >> 1
    preparePage(page, [page.line('مرحبا', [left[0], left[1], right[2], right[3]])], UNIT)
    for (let y = left[1] + 1; y < left[3] - 1; y++) expect(page.at(middle, y)).toEqual(BLACK)
  })
  it('can be light with a dark rim', () => {
    const { page, box, place } = takenOff(new DrawnPage(600, 800).hatching([0, 0, 600, 800], 3, [70, 40, 120], [200, 160, 90]), ['I DID', 'THE OLD', 'FOOL'], 300, 290, { ink: WHITE, rim: BLACK })
    expect(place).toMatchObject({ rim: true, light: true })
    let left = 0
    for (let y = box[1]; y < box[3]; y++) for (let x = box[0]; x < box[2]; x++) if (page.at(x, y).every((part) => part > 230) || page.at(x, y).every((part) => part < 25)) left++
    expect(left).toBeLessThan(20)
  })
})

describe('old lettering straight on a drawing of many colours', () => {
  it('is found by its own colour, and goes', () => {
    const hills = new DrawnPage(600, 800).paint([0, 0, 600, 800], (x, y) => (y > 285 + 14 * Math.sin(x / 25) ? [70, 50, 110] : y > 255 ? [230, 150, 90] : [40, 90, 170]))
    const { page, empty, box, place } = takenOff(hills, ['THE OLD', 'HALL IT', 'HELD'], 300, 290, { ink: WHITE })
    expect(place).toMatchObject({ rim: true, light: true })
    let white = 0
    for (let y = box[1]; y < box[3]; y++) for (let x = box[0]; x < box[2]; x++) if (page.at(x, y).every((part) => part > 235)) white++
    expect(white).toBe(0)
    expect(page.unlike(empty, box) / ((box[2] - box[0]) * (box[3] - box[1]))).toBeLessThan(0.08)
  })
})

describe('a box full of screen tone', () => {
  it('is done soon, however many dots there are', async () => {
    const page = new DrawnPage(900, 900).paint([0, 0, 900, 900], (x, y) => (x % 4 < 2 && y % 4 < 2 ? BLACK : null))
    expect(await took(() => preparePage(page, [page.line('مرحبا', [50, 50, 850, 850])], 1))).toBeLessThan(1500 * SLOW)
  })
})

describe('a box about as large as the page', () => {
  it('is believed when the text can fill it', () => {
    const drawn = new DrawnPage(600, 800), empty = drawn.copy(), box = drawn.words(Array.from({ length: 22 }, () => 'HELLO THE OLD FOOL DID IT ALL'), 300, 400, { dot: 3 })
    preparePage(drawn, [drawn.line('مرحبا يا صديقي '.repeat(20), box)], UNIT)
    expect([box[2] - box[0] > 360, box[3] - box[1] > 360, drawn.unlike(empty)]).toEqual([true, true, 0])
  })
  it('says nothing when the text is far too short: the page stays, and the words are written over it', () => {
    const drawn = new DrawnPage(600, 800).bubble([150, 200, 450, 380]).paint([40, 520, 240, 700], () => BLACK)
    drawn.words(['HELLO', 'THE FOOL'], 300, 290)
    const before = drawn.copy(), [{ rim, patch, room }] = preparePage(drawn, [drawn.line('مرحبا', [0, 0.1 * 800, 600, 800])], UNIT)
    expect(drawn.unlike(before)).toBe(0)
    expect([rim, patch, room.free.includes(1)]).toEqual([true, null, true])
  })
})

describe('a box over a drawing of broad stripes', () => {
  it('is done soon, although no letter is found in it', async () => {
    const page = new DrawnPage(1200, 900).paint([0, 0, 1200, 900], (x) => (x % 60 < 30 ? [20, 20, 20] : [220, 220, 220]))
    expect(await took(() => preparePage(page, [page.line('مرحبا', [200, 200, 1000, 700])], pageUnit(1200, 900)))).toBeLessThan(1500 * SLOW)
  })
})

describe('the colour of the paper', () => {
  it('is the most common one, and says how common it is', () => {
    const page = new DrawnPage(100, 100, [250, 220, 120]).paint([0, 0, 100, 30], () => BLACK)
    expect(background(page, [0, 0, 100, 100])).toEqual({ colour: [250, 220, 120], share: 0.7 })
    expect(background(page, [0, 0, 100, 100], [[250, 220, 120]])).toEqual({ colour: BLACK, share: 0.3 })
  })
})
