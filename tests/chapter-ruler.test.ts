/** The striped bar of a work's chapters: out of numbers, in as many strokes as fit, from five chapters to five thousand. */
import { describe, expect, it } from 'vitest'
import { chapterAt, chaptersOf, hereWords, marksOf, missingWords, placeAt, strokesIn, strokesOf, type Piece, type RulerChapter, type RulerPlace } from '../src/renderer/src/strips/chapter-ruler'

const long = (pieces: readonly Piece[]): number => pieces.reduce((all, { from, to }) => all + to - from, 0)
const names = (chapters: readonly RulerChapter[]): string[] => chapters.map(({ name }) => name)
/** Strokes of a small line, a narrow window, a usual one and a large one. */
const COUNTS = [40, 66, 159, 268]

describe('chapters out of the numbers a site has', () => {
  it('are there with what is missing before, between and after them', () => {
    const chapters = chaptersOf([[3, 5], 8], { last: 10 })
    expect(names(chapters)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'])
    expect(chapters.filter(({ here }) => here).map(({ number }) => number)).toEqual([3, 4, 5, 8])
  })
  it('know half chapters where the site has them, and the prologue', () => {
    expect(names(chaptersOf([10.5, 9, 11, 0, 10, 9]))).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '10.5', '11'])
    expect(chaptersOf([[1, 3.5]]).map(({ number }) => number)).toEqual([1, 2, 3, 3.5])
  })
  it('do not take dates for chapters that are missing', () => {
    expect(chaptersOf([20240101, 20240108, 20240115])).toHaveLength(3)
    expect(chaptersOf([1, 2, 3, 20240115]).length).toBeLessThan(10)
    expect(chaptersOf([242], { last: 5000 })).toHaveLength(5000)
    expect(chaptersOf([])).toEqual([])
    expect(chaptersOf([NaN, 2]).map(({ number }) => number)).toEqual([1, 2])
  })
  it('say in words what is here', () => {
    expect([chaptersOf([[1, 327]]), chaptersOf([[127, 291]]), chaptersOf([242], { last: 291 }), chaptersOf([[1, 15], [17, 26]], { last: 327 }), chaptersOf([], { last: 3 })].map(hereWords))
      .toEqual(['All 327', '127 to 291', 'Only 242', '1 to 26', 'None'])
    expect(missingWords(chaptersOf([[1, 15], [17, 26]], { last: 327 }))).toBe('16 is missing')
    expect(missingWords(chaptersOf([1, 5]))).toBe('3 are missing')
    expect(missingWords(chaptersOf([[127, 291]]))).toBeNull()
  })
  it('find a place by its number, also between two of them', () => {
    const chapters = chaptersOf([[1, 9], 10.5, 12])
    expect(chapters[placeAt(chapters, 10.7)!.index].number).toBe(10.5)
    expect(placeAt(chapters, 9, 0.4)).toEqual({ index: 8, inside: 0.4 })
    expect(placeAt(chapters, 0)).toBeNull()
  })
})

describe('strokes', () => {
  it.each([5, 23, 60, 159, 291, 1343, 5000])('of %i chapters: each one belongs to a stroke, and a place gives the chapter it is drawn for', (total) => {
    const chapters = chaptersOf([[1, total]])
    for (const count of COUNTS) {
      for (let index = 0; index < total; index += Math.max(1, Math.floor(total / 90))) {
        const { from, to } = strokesIn(index, count, total)
        expect(from).toBeGreaterThanOrEqual(0)
        expect(to).toBeLessThanOrEqual(count)
        if (to > from) expect(Math.abs(chapterAt(chapters, count, (from + 0.5) / count) - index)).toBeLessThanOrEqual(total > count ? Math.ceil(total / count) : 0)
      }
      expect([chapterAt(chapters, count, 0), chapterAt(chapters, count, 0.999999)]).toEqual([0, total - 1])
      const all = strokesOf(chapters, count, null)
      expect([long(all.here), long(all.gone), all.holes.length, all.ahead.length]).toEqual([count, 0, 0, 0])
    }
  })
  it.each([23, 291, 5000])('of %i chapters: a single one that is missing, or here, can be seen', (total) => {
    for (const count of COUNTS) for (const lone of [2, Math.ceil(total / 2), total - 1]) {
      const without = strokesOf(chaptersOf([[1, lone - 1], [lone + 1, total]]), count, null), only = strokesOf(chaptersOf([lone], { last: total }), count, null)
      expect(long(without.gone) + long(without.holes)).toBeGreaterThan(0)
      expect(long(only.here) + long(only.holes)).toBeGreaterThan(0)
      expect(long(only.here) + long(only.holes)).toBeLessThanOrEqual(Math.max(1, Math.ceil(count / total)))
    }
  })
  it('of a long stretch end cleanly, without a half one at the edge', () => {
    for (const count of COUNTS) {
      const { holes, gone, here } = strokesOf(chaptersOf([[127, 291]]), count, null)
      expect(holes).toEqual([])
      expect([gone.length, here.length]).toEqual([1, 1])
      expect(gone[0].to / count).toBeCloseTo(126 / 291, 1)
    }
  })
  it('are bright up to the place and dim behind it, with the red line between them', () => {
    const chapters = chaptersOf([[1, 291]])
    for (const count of COUNTS) for (const read of [1, 100, 240, 291]) {
      const { ahead, place } = strokesOf(chapters, count, placeAt(chapters, read))
      expect(place).toBe(Math.round(read / 291 * count))
      expect(ahead).toEqual(place! < count ? [{ from: place, to: count }] : [])
    }
  })
  it('of a chapter somebody is in are bright up to the page', () => {
    const chapters = chaptersOf([[1, 5]]), { place, ahead } = strokesOf(chapters, 150, { index: 1, inside: 0.5 })
    expect(place).toBe(45)
    expect(ahead).toEqual([{ from: 45, to: 150 }])
    const marked = chapters.map((chapter, i) => ({ ...chapter, read: i === 0 || i === 3 }))
    expect(strokesOf(marked, 150, { index: 1, inside: 0.5 }).ahead).toEqual([{ from: 45, to: 90 }, { from: 120, to: 150 }])
  })
  it('of a chapter that was only begun are not bright yet: a stroke that is half read would show beside the red line', () => {
    const chapters = chaptersOf([[1, 23]])
    for (const count of [66, 104, 159]) {
      const own = strokesIn(4, count, 23), begun = strokesOf(chapters, count, { index: 4, inside: 0.1 }), nearly = strokesOf(chapters, count, { index: 4, inside: 0.95 })
      expect([begun.place, begun.ahead]).toEqual([own.from, [{ from: own.from, to: count }]])
      expect(nearly.place).toBeLessThan(own.to)
      expect(strokesOf(chapters, count, { index: 4, inside: 1 }).place).toBe(own.to)
    }
  })
  it('know what was read by itself, and what cannot be opened now', () => {
    const chapters = chaptersOf([[1, 100]]).map((chapter) => ({ ...chapter, read: chapter.number <= 40 || chapter.number > 90, waits: chapter.number > 60 }))
    const { ahead, waits, place } = strokesOf(chapters, 100, null)
    expect([ahead, waits, place]).toEqual([[{ from: 40, to: 90 }], [{ from: 60, to: 100 }], null])
  })
  it('of which only a part is here say how much of it, so that one that is missing makes no hole', () => {
    const { holes } = strokesOf(chaptersOf([[1, 83], [85, 291]]), 40, null), alone = strokesOf(chaptersOf([242], { last: 291 }), 40, null).holes
    expect(holes).toEqual([{ from: 11, to: 12, share: 0.75 }])
    expect(alone.map(({ share }) => share)).toEqual([0.25])
  })
  it('of nothing are nothing', () => {
    expect(strokesOf([], 100, null).gone).toEqual([])
    expect(strokesOf(chaptersOf([1]), 0, null).count).toBe(0)
  })
  it('give the one chapter that is here where a stroke stands for many', () => {
    const chapters = chaptersOf([242], { last: 5000 }), { from } = strokesIn(241, 159, 5000)
    expect(chapters[chapterAt(chapters, 159, (from + 0.1) / 159)].number).toBe(242)
  })
})

describe('the numbers under it', () => {
  const texts = (...given: Parameters<typeof marksOf>): string[] => marksOf(...given).map(({ text }) => text)
  it('are the first, where a stretch begins, the place and the last', () => {
    const chapters = chaptersOf([[127, 291]])
    expect(texts(chapters, 1430, placeAt(chapters, 240))).toEqual(['1', '127', 'You are at 240', '291'])
    expect(texts(chapters, 1430, placeAt(chapters, 289))).toEqual(['1', '127', 'You are at 289 of 291'])
    expect(texts(chapters, 1430, placeAt(chapters, 291))).toEqual(['1', '127', 'You are at 291'])
    expect(texts(chaptersOf([[1, 78]], { last: 327 }), 1430, null)).toEqual(['1', '78', '327'])
  })
  it('say what can be opened while a site is silent, in any window', () => {
    const chapters = chaptersOf([[127, 291]]).map((chapter) => ({ ...chapter, waits: chapter.number < 281 || chapter.number > 286 }))
    for (const wide of [1430, 1195, 935]) expect(texts(chapters, wide, null)).toEqual(['1', '127', '281', '291'])
    // No room for it: then nothing, and not the last one that has to wait.
    expect(texts(chapters, 583, null)).toEqual(['1', '127', '291'])
  })
  it('say the last chapter once', () => {
    for (const wide of [583, 935, 1430, 2389]) for (const at of [86, 88, 89]) expect(texts(chaptersOf([[1, 89]]), wide, { index: at - 1 }).filter((text) => text.endsWith('89'))).toHaveLength(1)
  })
  it('do not say the number of the place beside it once more', () => {
    for (const wide of [583, 935, 1430]) expect(texts(chaptersOf([[5, 23]]), wide, { index: 4, inside: 0.1 })).toEqual(['1', 'You are at 5', '23'])
  })
  it('are numbers: a notice at the end is no last chapter', () => {
    const chapters: RulerChapter[] = [...chaptersOf([[1, 60]]), { name: 'Extra', here: true }]
    expect(texts(chapters, 1430, null)).toEqual(['1', '60'])
    expect(texts(chapters, 1430, { index: 58 })).toEqual(['1', 'You are at 59 of 60'])
    expect(texts(chapters, 1430, { index: 60 })).toEqual(['1', 'You are here'])
    expect(texts([{ name: 'Extra', here: true }, { name: 'Extra', here: true }], 1430, null)).toEqual([])
  })
  it('never stand on each other, in any window', () => {
    for (const wide of [150, 280, 560, 960, 1430, 2400]) for (const total of [1, 5, 23, 291, 5000]) for (const at of [null, 0, 0.1, 0.5, 0.97, 1]) {
      const chapters = chaptersOf([[Math.ceil(total / 3), total], 1]), place: RulerPlace | null = at === null ? null : { index: Math.min(total - 1, Math.floor(at * total)), inside: 0.3 }
      const boxes = marksOf(chapters, wide, place).map(({ at: x, text, side }) => (side === 'from' ? [x, x + text.length * 6.6] : [x - text.length * 6.6, x])).sort((a, b) => a[0] - b[0])
      boxes.forEach(([from, to], i) => { expect(to).toBeLessThanOrEqual(wide + 1); if (i) expect(from).toBeGreaterThan(boxes[i - 1][1]) })
      expect(boxes.length).toBeGreaterThan(0)
    }
  })
  it('are the volumes where there are some, as many as have room', () => {
    const chapters = chaptersOf([[1, 402]]), volumes = Array.from({ length: 43 }, (_, i) => ({ name: String(i + 1), from: Math.floor(i * 402 / 43), to: Math.floor((i + 1) * 402 / 43) - 1 }))
    expect(texts(chapters, 1430, { index: 306 }, { volumes, end: '386, in July' })).toEqual(['Volume 1', '5', '10', '15', '20', '25', '30', '35', '40', '386, in July'])
    expect(texts(chapters, 560, null, { volumes })).toEqual(['Volume 1', '10', '20', '30', '40', '402'])
    // A file for each volume: the last one is not said twice.
    const books = Array.from({ length: 12 }, (_, i) => ({ name: String(i + 1), from: i, to: i }))
    expect(texts(chaptersOf([[1, 12]]), 1430, null, { volumes: books })).toEqual(['Volume 1', ...Array.from({ length: 11 }, (_, i) => String(i + 2))])
    expect(texts(chaptersOf([[1, 12]]), 430, null, { volumes: books })).toEqual(['Volume 1', '5', '10', '12'])
    expect(texts(chaptersOf([[1, 12]]), 1430, null, { volumes: books, end: '12, today' }).at(-1)).toBe('12, today')
    expect(texts(chaptersOf([[1, 20]]), 900, null, { volumes: [{ name: 'Part One', from: 0, to: 9 }, { name: 'Part Two', from: 10, to: 19 }] })).toEqual(['Part One', 'Part Two', '20'])
  })
})
