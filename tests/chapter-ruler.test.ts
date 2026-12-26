/** The striped bar of a work's chapters: out of numbers, a stroke for each chapter or for a few of them, from five chapters to five thousand. */
import { describe, expect, it } from 'vitest'
import { BROAD, chapterOf, chaptersIn, chaptersOf, edgeOf, hereWords, inGap, marksOf, missingWords, placeAt, rulingOf, strokeAt, strokeOf, strokesOf, type Piece, type RulerChapter, type RulerPlace, type Ruling } from '../src/renderer/src/strips/chapter-ruler'
import { chapterWords, strokeWords } from '../src/renderer/src/strips/stroke-words'

const long = (pieces: readonly Piece[]): number => pieces.reduce((all, { from, to }) => all + to - from, 0)
const plain = (pieces: readonly Piece[]): Piece[] => pieces.map(({ from, to }) => ({ from, to }))
const names = (chapters: readonly RulerChapter[]): string[] => chapters.map(({ name }) => name)
/** The gaps of a wide ruler and of a line, px. */
const GAPS = [2, 6] as const, LINE = [3, 4] as const
/** A line of a site, a narrow window, a usual one and a large one, px. */
const WIDTHS = [280, 583, 1430, 1855]
const ruled = (total: number, wide: number): Ruling => rulingOf(total, wide, GAPS)
/** So many strokes, each of one chapter and thin. */
const thin = (total: number): Ruling => ruled(total, total * 9)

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

describe('a stroke', () => {
  it.each([
    [1855, { 1: 1, 2: 1, 5: 1, 60: 1, 264: 1, 265: 1, 266: 2, 530: 2, 531: 5, 1150: 5, 1325: 5, 1326: 10, 5000: 20 }],
    [935, { 1: 1, 2: 1, 5: 1, 60: 1, 133: 1, 134: 2, 264: 2, 265: 2, 266: 2, 267: 5, 531: 5, 1150: 10, 5000: 50 }],
    [280, { 1: 1, 2: 1, 5: 1, 40: 1, 41: 2, 60: 2, 264: 10, 265: 10, 266: 10, 531: 20, 1150: 50, 5000: 200 }]
  ])('in %i px stands for as few chapters as have room', (wide, wanted) => {
    expect(Object.fromEntries(Object.keys(wanted).map((total) => [total, ruled(Number(total), wide).per]))).toEqual(wanted)
  })
  it('is as wide as every other one, at least 7 px with its gap, and all of them fill the whole width', () => {
    for (const gaps of [GAPS, LINE]) for (const wide of [150, ...WIDTHS]) for (const total of [1, 2, 5, 60, 264, 265, 266, 531, 1150, 5000]) {
      const { per, count, step, gap } = rulingOf(total, wide, gaps)
      expect(count).toBe(Math.ceil(total / per))
      expect(step).toBeGreaterThanOrEqual(7)
      expect(count * step - gap).toBeCloseTo(wide, 6)
      expect(gap).toBeGreaterThanOrEqual(gaps[0])
      expect(gap).toBeLessThanOrEqual(gaps[1])
    }
  })
  it('changes its number only at a limit while the window is resized, and grows evenly between them', () => {
    let before = ruled(400, 300), changes = 0
    for (let wide = 301; wide <= 3000; wide++) {
      const now = ruled(400, wide)
      if (now.per !== before.per) changes++
      else { expect(now.step).toBeGreaterThan(before.step); expect(now.step - before.step).toBeLessThan(0.2) }
      expect(now.per).toBeLessThanOrEqual(before.per)
      before = now
    }
    expect([changes, before.per]).toEqual([3, 1])
  })
  it('holds whole chapters, and only the last one fewer', () => {
    const ruling = ruled(1151, 1855)
    expect([chaptersIn(0, ruling), chaptersIn(108, ruling), chaptersIn(ruling.count - 1, ruling)]).toEqual([[0, 5], [540, 545], [1150, 1151]])
    expect([0, 4, 5, 1150].map((index) => strokeOf(index, ruling))).toEqual([0, 0, 1, 230])
    expect([edgeOf(5, ruling), edgeOf(7, ruling), edgeOf(1150, ruling), edgeOf(1151, ruling)]).toEqual([1, 1.4, 230, 231])
  })
  it('of nothing is nothing', () => {
    expect([ruled(0, 1430).count, ruled(9, 0).count]).toEqual([0, 0])
    expect(strokesOf([], ruled(0, 1430), null)).toEqual({ gone: [], holes: [], here: [], ahead: [], waits: [], place: null })
  })
})

describe('strokes', () => {
  it.each([1, 2, 5, 60, 264, 265, 266, 531, 1150, 5000])('of %i chapters: every chapter belongs to one, and each place gives the first chapter of its own', (total) => {
    const chapters = chaptersOf([[1, total]])
    for (const wide of WIDTHS) {
      const ruling = ruled(total, wide), { per, count } = ruling
      for (let stroke = 0; stroke < count; stroke += Math.max(1, Math.floor(count / 90))) {
        expect([0.001, 0.5, 0.999].map((part) => strokeAt((stroke + part) / count, ruling))).toEqual([stroke, stroke, stroke])
        expect(chapterOf(chapters, stroke, ruling, null)).toBe(stroke * per)
      }
      expect([-1, 0, 1, 2].map((at) => strokeAt(at, ruling))).toEqual([0, 0, count - 1, count - 1])
      const all = strokesOf(chapters, ruling, null)
      expect([long(all.here), long(all.gone), all.holes.length, all.ahead.length]).toEqual([count, 0, 0, 0])
    }
  })
  it.each([5, 60, 264, 266, 1150, 5000])('of %i chapters: a single one that is missing, or here, can be seen', (total) => {
    for (const wide of WIDTHS) for (const lone of [2, Math.ceil(total / 2), total - 1]) {
      const ruling = ruled(total, wide), own = strokeOf(lone - 1, ruling), isAlone = chaptersIn(own, ruling)[1] - chaptersIn(own, ruling)[0] === 1
      const missing = strokesOf(chaptersOf([[1, lone - 1], [lone + 1, total]]), ruling, null), only = strokesOf(chaptersOf([lone], { last: total }), ruling, null)
      const at = [{ from: own, to: own + 1 }]
      expect(isAlone ? missing.gone : plain(missing.holes)).toEqual(at)
      expect(isAlone ? only.here : plain(only.holes)).toEqual(at)
    }
  })
  it('of a long stretch end cleanly, without a half one at the edge', () => {
    for (const wide of WIDTHS) {
      const ruling = ruled(291, wide), { holes, gone, here } = strokesOf(chaptersOf([[127, 291]]), ruling, null)
      expect(holes).toEqual([])
      expect([gone.length, here.length]).toEqual([1, 1])
      expect(Math.abs(gone[0].to - 126 / ruling.per)).toBeLessThanOrEqual(0.5)
    }
  })
  it('of a stretch that lacks one just before its end end cleanly as well, and what is missing across two strokes stays', () => {
    const ruling = ruled(327, 280), holes = (...has: Parameters<typeof chaptersOf>[0]) => plain(strokesOf(chaptersOf(has, { last: 327 }), ruling, null).holes)
    expect(ruling.per).toBe(10)
    expect(holes([1, 15], [17, 26])).toEqual([{ from: 1, to: 2 }])
    expect(holes([1, 39], [42, 327])).toEqual([{ from: 3, to: 5 }])
    expect(holes([40, 41])).toEqual([{ from: 3, to: 5 }])
  })
  it('are bright up to the place and dim behind it, with the red line between them', () => {
    const chapters = chaptersOf([[1, 291]])
    for (const wide of WIDTHS) for (const read of [1, 100, 240, 291]) {
      const ruling = ruled(291, wide), { ahead, place } = strokesOf(chapters, ruling, placeAt(chapters, read))
      expect(place).toBe(Math.round(edgeOf(read, ruling)))
      expect(ahead).toEqual(place! < ruling.count ? [{ from: place, to: ruling.count }] : [])
    }
  })
  it('of which one is broad are cut where the reader is in the chapter', () => {
    const chapters = chaptersOf([[1, 5]]), ruling = ruled(5, 1430), stands = (inside?: number) => strokesOf(chapters, ruling, { index: 1, inside })
    expect(ruling.step).toBeGreaterThan(BROAD)
    expect([stands(0), stands(0.5), stands(1), stands()].map(({ place, ahead }) => [place, ahead])).toEqual([[1, [{ from: 1, to: 5 }]], [1.5, [{ from: 1.5, to: 5 }]], [2, [{ from: 2, to: 5 }]], [2, [{ from: 2, to: 5 }]]])
    const marked = (...read: number[]) => chapters.map((chapter) => ({ ...chapter, read: read.includes(chapter.number) }))
    expect(strokesOf(marked(1, 4), ruling, { index: 1, inside: 0.5 }).ahead).toEqual([{ from: 1.5, to: 3 }, { from: 4, to: 5 }])
    // A chapter before it was left out, and one is read again.
    expect(strokesOf(marked(), ruling, { index: 1, inside: 0.5 }).ahead).toEqual([{ from: 0, to: 1 }, { from: 1.5, to: 5 }])
    expect(strokesOf(marked(1, 2), ruling, { index: 1, inside: 0.5 }).ahead).toEqual([{ from: 2, to: 5 }])
  })
  it('of a chapter that was only begun are not bright yet where they are thin: the red line would cover half of one', () => {
    const chapters = chaptersOf([[1, 60]]), ruling = ruled(60, 1430)
    expect(ruling.step).toBeLessThan(BROAD)
    for (const inside of [0, 0.1, 0.95]) expect(strokesOf(chapters, ruling, { index: 4, inside })).toMatchObject({ place: 4, ahead: [{ from: 4, to: 60 }] })
    expect(strokesOf(chapters, ruling, { index: 4, inside: 1 }).place).toBe(5)
  })
  it('of several chapters are bright once more than half of them is read, and never dim before the red line', () => {
    const ruling = ruled(1150, 1855), chapters = (read: number) => chaptersOf([[1, 1150]]).map((chapter) => ({ ...chapter, read: chapter.number <= read }))
    for (const [read, inside, place] of [[540, 0.2, 108], [542, 0.2, 108], [542, 0.9, 109], [543, 0, 109], [545, 0, 109]] as const) {
      expect([read, strokesOf(chapters(read), ruling, { index: read, inside })]).toMatchObject([read, { place, ahead: [{ from: place, to: 230 }] }])
    }
    // One of two chapters read is not more than half.
    const two = ruled(291, 1430), half = chaptersOf([[1, 291]]).map((chapter) => ({ ...chapter, read: chapter.number === 1 }))
    expect([two.per, strokesOf(half, two, null).ahead]).toEqual([2, [{ from: 0, to: two.count }]])
  })
  it('know what was read by itself, and what cannot be opened now', () => {
    const chapters = chaptersOf([[1, 100]]).map((chapter) => ({ ...chapter, read: chapter.number <= 40 || chapter.number > 90, waits: chapter.number > 60 }))
    const { ahead, waits, place } = strokesOf(chapters, thin(100), null)
    expect([ahead, waits, place]).toEqual([[{ from: 40, to: 90 }], [{ from: 60, to: 100 }], null])
  })
  it('of which only a part is here say how much of it, so that one that is missing makes no hole', () => {
    const ruling = ruled(291, 583), { holes } = strokesOf(chaptersOf([[1, 83], [85, 291]]), ruling, null), alone = strokesOf(chaptersOf([242], { last: 291 }), ruling, null).holes
    expect([ruling.per, holes]).toEqual([5, [{ from: 16, to: 17, share: 0.75 }]])
    expect(alone.map(({ share }) => share)).toEqual([0.25])
  })
})

describe('a press on a stroke of several chapters', () => {
  const ruling = ruled(1150, 1855), all = chaptersOf([[1, 1150]]), stroke = strokeOf(540, ruling)
  const pressed = (chapters: readonly RulerChapter[], place: RulerPlace | null = null): string => chapters[chapterOf(chapters, stroke, ruling, place)].name
  it('leads to the first one, or to the first that was not read where others were', () => {
    const read = (from: number, to: number) => all.map((chapter) => ({ ...chapter, read: chapter.number >= from && chapter.number <= to }))
    expect([pressed(all), pressed(read(1, 543)), pressed(read(1, 700)), pressed(read(1, 100)), pressed(read(542, 542))]).toEqual(['541', '544', '541', '541', '541'])
    // Where no chapter says so, those before the place are read.
    expect([pressed(all, { index: 541 }), pressed(all, { index: 541, inside: 0.4 }), pressed(all, { index: 900 })]).toEqual(['543', '542', '541'])
  })
  it('leads to one that is here', () => {
    expect([pressed(chaptersOf([[1, 540], [544, 1150]])), pressed(chaptersOf([543], { last: 1150 })), pressed(chaptersOf([[1, 540], [546, 1150]]))]).toEqual(['544', '543', '541'])
  })
})

describe('what a ruler says of a place', () => {
  const chapters = chaptersOf([[1, 9], 10.5, [11, 20]]), books = [{ name: '1', from: 0, to: 6 }, { name: '2', from: 7, to: 13 }, { name: '3', from: 14, to: 20 }]
  it('is its chapter', () => {
    expect([chapterWords(chapters, 0), chapterWords(chapters, 9), chapterWords(chapters, 10, books)]).toEqual(['Chapter 1', 'Chapter 10 is not here', 'Volume 2, chapter 10.5'])
    expect([chapterWords([{ name: 'Extra', here: true }], 0), chapterWords([{ name: '3', label: 'Volume 3', here: true }], 0, [{ name: '3', from: 0, to: 0 }])]).toEqual(['Extra', 'Volume 3'])
  })
  it('is every chapter of its stroke', () => {
    const said = (from: number, to: number, volumes?: typeof books) => strokeWords(chapters, from, to, volumes)
    expect([said(0, 5), said(0, 2), said(20, 21), said(5, 10), said(9, 14)]).toEqual(['Chapters 1 to 5', 'Chapters 1 and 2', 'Chapter 20', 'Chapters 6 to 10, 10 is not here', 'Chapters 10 to 13, 10 is not here'])
    expect([said(0, 5, books), said(5, 9, books), said(5, 20, books)]).toEqual(['Volume 1, chapters 1 to 5', 'Volumes 1 and 2, chapters 6 to 9', 'Volumes 1 to 3, chapters 6 to 19, 10 is not here'])
    const late = chaptersOf([[8, 20]])
    expect([strokeWords(late, 0, 5), strokeWords(late, 5, 10)]).toEqual(['Chapters 1 to 5 are not here', 'Chapters 6 to 10, 2 of them are not here'])
  })
  it('is right where some have no number, or are whole volumes', () => {
    const extra: RulerChapter = { name: 'Extra', label: 'Extra: Rain', here: true }, book = (n: number): RulerChapter => ({ name: String(n), label: `Volume ${n}`, here: true })
    expect([strokeWords([extra, ...chapters], 0, 3), strokeWords([...chapters, extra], 20, 22), strokeWords([1, 2, 3].map(book), 0, 3, books)]).toEqual(['Chapters 1 and 2', 'Chapter 20 and Extra: Rain', 'Volumes 1 to 3'])
  })
})

describe('the numbers under it', () => {
  type More = Parameters<typeof marksOf>[3]
  const texts = (chapters: readonly RulerChapter[], wide: number, place: RulerPlace | null, more?: More): string[] => marksOf(chapters, ruled(chapters.length, wide), place, more).map(({ text }) => text)
  it('stand where their chapters begin, and the words at the place beside the red line', () => {
    const chapters = chaptersOf([[127, 1150]]), ruling = ruled(1150, 1430), marks = marksOf(chapters, ruling, { index: 700, inside: 0.5 }), { place } = strokesOf(chapters, ruling, { index: 700, inside: 0.5 })
    expect(marks.find(({ text }) => text === '127')!.at).toBeCloseTo(edgeOf(126, ruling) * ruling.step, 6)
    expect(Math.abs(marks.find(({ isPlace }) => isPlace)!.at - inGap(place!, ruling, 9))).toBeLessThan(16)
  })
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
      const boxes = marksOf(chapters, ruled(total, wide), place).map(({ at: x, text, side }) => (side === 'from' ? [x, x + text.length * 6.6] : [x - text.length * 6.6, x])).sort((a, b) => a[0] - b[0])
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
