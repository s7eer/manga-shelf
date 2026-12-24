import { describe, expect, it } from 'vitest'
import {
  READING_LINE, anchorAt, anchorOf, keepSeen, layoutStrip, placeAt, roundShare, shareLeft, stepFrom, throughChapter, topOf, topThrough, windowTop,
  type StripMeasures
} from '../src/renderer/src/reader/strip-math'
import { nextStop, spreadStops } from '../src/renderer/src/reader/spread-stops'
import { chapterName } from '../src/renderer/src/reader/chapter-name'
import { keyName } from '../src/renderer/src/reader/key-name'

const STRIP: StripMeasures = { gap: 0, above: 0, head: 100, waiting: 400 }
const PAGES: StripMeasures = { gap: 12, above: 8, head: 100, waiting: 400 }
const sizes = (...heights: number[]) => heights.map((height) => ({ width: 800, height }))
const all = () => true

describe('laying out a strip', () => {
  it('puts the pieces of a strip against each other and pages a little apart', () => {
    const strip = layoutStrip([{ id: 'a', sizes: sizes(1280, 1280, 700) }], STRIP)
    expect(strip.chapters[0].pages.map((page) => page.top)).toEqual([0, 1280, 2560])
    expect(strip.height).toBe(3260)
    const pages = layoutStrip([{ id: 'a', sizes: sizes(900, 900) }], PAGES)
    expect(pages.chapters[0].pages.map((page) => page.top)).toEqual([8, 920])
  })
  it('writes the next chapter under the one before, and keeps room for one that is still being opened', () => {
    const { chapters, height } = layoutStrip([{ id: 'a', sizes: sizes(1000) }, { id: 'b', sizes: null }], STRIP)
    expect(chapters[1]).toMatchObject({ id: 'b', top: 1000, bottom: 1500, pages: [] })
    expect(height).toBe(1500)
  })
})

describe('places in a strip', () => {
  const layout = layoutStrip([{ id: 'a', sizes: sizes(1000, 38_519) }, { id: 'b', sizes: sizes(500, 500) }], STRIP)
  it('finds the page and the share, and the way back', () => {
    expect(placeAt(layout, 0)).toEqual({ chapter: 'a', page: 1, share: 0 })
    expect(placeAt(layout, 1000 + 38_519 / 2)).toEqual({ chapter: 'a', page: 2, share: 0.5 })
    for (const y of [3, 999, 1000, 20_123, 39_700, 40_000]) expect(topOf(layout, placeAt(layout, y)!)).toBeCloseTo(y, 6)
  })
  it('counts the line with a name to the chapter below it, and a chapter that has not opened to the one above', () => {
    expect(placeAt(layout, 39_519 + 40)).toEqual({ chapter: 'b', page: 1, share: 0 })
    const waiting = layoutStrip([{ id: 'a', sizes: sizes(1000) }, { id: 'b', sizes: null }], STRIP)
    expect(placeAt(waiting, 1300)).toEqual({ chapter: 'a', page: 1, share: 1 })
    expect(placeAt(layoutStrip([{ id: 'b', sizes: null }], STRIP), 10)).toBeNull()
  })
  it('is saved finely enough for the longest picture', () => {
    const y = 23_456
    const { share } = placeAt(layout, y)!
    expect(Math.abs(topOf(layout, { chapter: 'a', page: 2, share: roundShare(share) })! - y)).toBeLessThan(0.5)
  })
})

describe('what stays put', () => {
  const height = 961
  const at = (top: number, furthest = 60_000) => ({ top, height, furthest })
  const layout = layoutStrip([{ id: 'a', sizes: sizes(3000, 5000, 900) }, { id: 'b', sizes: sizes(4000, 700) }], STRIP)
  it('brings the window back to the pixel, wherever it was', () => {
    for (const top of [0, 1, 2, 777, 2999, 7000, 8650, 8700, 8800, 9100, 11_111]) {
      expect(Math.abs(windowTop(layout, anchorAt(layout, at(top), all)!, height, 0)! - top)).toBeLessThanOrEqual(1)
    }
  })
  it('keeps the same picture on the reading line when a chapter above is let go of', () => {
    const anchor = anchorAt(layout, at(9800), all)!
    const alone = layoutStrip([{ id: 'b', sizes: sizes(4000, 700) }], STRIP)
    expect(windowTop(layout, anchor, height, 0)! - windowTop(alone, anchor, height, 0)!).toBeCloseTo(8900 + 100, 6)
  })
  it('keeps it when the strip becomes wider and the window lower', () => {
    const anchor = anchorAt(layout, at(5000), all)!
    const wider = layoutStrip([{ id: 'a', sizes: sizes(4500, 7500, 1350) }, { id: 'b', sizes: sizes(6000, 1050) }], STRIP)
    const top = windowTop(wider, anchor, 700, 0)!
    expect(placeAt(wider, top + 700 * READING_LINE)).toEqual(placeAt(layout, 5000 + height * READING_LINE))
  })
  it('lets a page grow downwards when its picture comes, or be shorter than it was thought', () => {
    const guessed = layoutStrip([{ id: 'a', sizes: sizes(3000, 1000, 1000) }], STRIP)
    const seen = anchorAt(guessed, at(3100), all)!
    for (const real of [20_000, 1200, 200]) {
      const come = layoutStrip([{ id: 'a', sizes: sizes(3000, real, 5000) }], STRIP)
      expect(windowTop(come, keepSeen(seen, guessed, come), height, 0)).toBeCloseTo(3100, 6)
    }
    // A place that was asked for means the real page: it moves with it.
    const come = layoutStrip([{ id: 'a', sizes: sizes(3000, 20_000, 1000) }], STRIP)
    expect(windowTop(come, keepSeen(anchorOf('a', 2, 0.5), guessed, come), height, 0)).toBeCloseTo(13_000 - height * READING_LINE, 6)
  })
  it('a page that hung on its foot grows upwards: going up, what was seen of it stays', () => {
    const guessed = layoutStrip([{ id: 'a', sizes: [{ width: 800, height: 1000, hangs: 'foot', own: 2600 }, { width: 800, height: 900 }] }], STRIP)
    const come = layoutStrip([{ id: 'a', sizes: sizes(2600, 900) }], STRIP)
    // The reading line is 300 px above the foot of the first picture, before and after.
    const seen = anchorAt(guessed, at(700 - height * READING_LINE), all)!
    expect(windowTop(come, keepSeen(seen, guessed, come), height, 0)).toBeCloseTo(2300 - height * READING_LINE, 6)
    // Shorter than it was guessed, with the line above the picture: its foot stays all the same.
    const short = layoutStrip([{ id: 'a', sizes: sizes(200, 900) }, { id: 'b', sizes: sizes(900) }], STRIP)
    const line = keepSeen(seen, guessed, short)
    expect(line.place.share).toBe(0)
    expect(topOf(short, line.place)! + line.past).toBeCloseTo(-100, 6)
  })
  it('knows the very start and the very end', () => {
    expect(anchorAt(layout, at(0), all)).toEqual(anchorOf('a', 1))
    const end = anchorAt(layout, at(layout.height - height, layout.height - height), all)!
    expect(end).toEqual(anchorOf('b', 2, 1))
    // Under it stands that this was the last chapter: that stays in the window too.
    const under = at(layout.height - height + 150, layout.height - height + 150)
    expect(windowTop(layout, anchorAt(layout, under, all)!, height, 0)).toBe(layout.height - height + 150)
    // A last page that has not come yet has no end: its top half may be all there is to see.
    expect(anchorAt(layout, at(layout.height - height, layout.height - height), () => false)!.line).toBe(READING_LINE)
    // More follows below: the end stays at the bottom of the window.
    const more = layoutStrip([{ id: 'a', sizes: sizes(3000, 5000, 900) }, { id: 'b', sizes: sizes(4000, 700) }, { id: 'c', sizes: sizes(900) }], STRIP)
    expect(windowTop(more, end, height, 0)).toBe(layout.height - height)
  })
  it('opens on a page, on a share of it, or at the end of a chapter', () => {
    expect(windowTop(layout, anchorOf('a', 2), height, 0)).toBe(3000)
    expect(windowTop(layout, anchorOf('a', 2, 0.5), height, 0)).toBeCloseTo(5500 - height * READING_LINE, 6)
    expect(windowTop(layout, anchorOf('a', -1), height, 0)).toBe(8900 - height)
    expect(windowTop(layout, anchorOf('c', 1), height, 0)).toBeNull()
  })
})

describe('moving in a strip', () => {
  const layout = layoutStrip([{ id: 'a', sizes: sizes(9012, 9012, 4000) }], STRIP)
  it('steps 85 percent of the window, however long the picture is', () => {
    expect(stepFrom(layout, 1000, 1000, 1, true, 0)).toBe(1850)
    expect(stepFrom(layout, 1000, 1000, -1, true, 0)).toBe(150)
  })
  it('brings the next page of a book to the top instead of halving it', () => {
    const book = layoutStrip([{ id: 'a', sizes: sizes(961, 961, 961) }], PAGES)
    expect(stepFrom(book, 0, 961, 1, false, 8)).toBe(973)
    expect(stepFrom(book, 973, 961, 1, false, 8)).toBe(1946)
    expect(stepFrom(book, 1946, 961, -1, false, 8)).toBe(973)
    const wide = layoutStrip([{ id: 'a', sizes: sizes(2000, 2000) }], PAGES)
    expect(stepFrom(wide, 0, 1000, 1, false, 8)).toBe(850)
    expect(stepFrom(wide, 1700, 1000, 1, false, 8)).toBe(2012)
  })
  it('turns the slider into a place and back', () => {
    const [chapter] = layout.chapters
    expect(throughChapter(chapter, 0, 1000)).toBe(0)
    expect(throughChapter(chapter, 22_024 - 1000, 1000)).toBe(1)
    expect(throughChapter(chapter, topThrough(chapter, 0.4, 1000), 1000)).toBeCloseTo(0.4, 9)
    expect(throughChapter({ id: 'x', top: 0, bottom: 500, pages: [{ top: 0, width: 800, height: 500 }] }, 0, 1000)).toBe(1)
  })
})

describe('a spread larger than the window', () => {
  const window = { width: 1600, height: 1000 }
  it('opens on the page that is read first', () => {
    expect(spreadStops({ widths: [1300, 1300], height: 1000, window, rtl: true })).toEqual([{ left: 1000, top: 0 }, { left: 0, top: 0 }])
    expect(spreadStops({ widths: [1300, 1300], height: 1000, window, rtl: false })).toEqual([{ left: 0, top: 0 }, { left: 1000, top: 0 }])
  })
  it('reads one page down before it goes to the other', () => {
    expect(spreadStops({ widths: [1300, 1300], height: 1900, window, rtl: true }).map(({ left, top }) => `${left},${top}`))
      .toEqual(['1000,0', '1000,450', '1000,900', '0,0', '0,450', '0,900'])
  })
  it('goes straight down when only the height is too much', () => {
    expect(spreadStops({ widths: [700, 700], height: 1500, window, rtl: true })).toEqual([{ left: 0, top: 0 }, { left: 0, top: 500 }])
  })
  it('has one stop when the spread fits, or almost fits', () => {
    expect(spreadStops({ widths: [600, 600], height: 900, window, rtl: true })).toHaveLength(1)
    expect(spreadStops({ widths: [850, 850], height: 1000, window, rtl: true })).toEqual([{ left: 100, top: 0 }])
  })
  it('crosses a page that is wider than the window from the side it is read from', () => {
    expect(spreadStops({ widths: [3000], height: 1000, window, rtl: true }).map((stop) => stop.left)).toEqual([1400, 700, 0])
  })
  it('goes on from the nearest stop, and says when the spread is done', () => {
    const stops = spreadStops({ widths: [1300, 1300], height: 1000, window, rtl: true })
    expect(nextStop(stops, { left: 940, top: 0 }, 1)).toEqual({ left: 0, top: 0 })
    expect(nextStop(stops, { left: 0, top: 0 }, 1)).toBeNull()
    expect(nextStop(stops, { left: 1000, top: 0 }, -1)).toBeNull()
  })
})

describe('opening a chapter that was left', () => {
  it('goes on down the page where reading stopped, and only there', () => {
    expect(shareLeft({ page: 3, share: 0.4 }, 3)).toBe(0.4)
    expect(shareLeft({ page: 3, share: 0.4 }, 1)).toBeUndefined()
    expect(shareLeft({ page: 3 }, 3)).toBeUndefined()
    expect(shareLeft(undefined, 3)).toBeUndefined()
  })
  it('begins a chapter of one single picture again once it was read to its end', () => {
    expect(shareLeft({ page: 1, share: 0.9 }, 1)).toBe(0.9)
    expect(shareLeft({ page: 1, share: 1 }, 1)).toBeUndefined()
    expect(shareLeft({ page: 7, share: 1 }, 7)).toBe(1)
  })
})

describe('what a site calls a chapter besides its number', () => {
  const name = (title: string, number: number | null = 12, label = `Chapter ${number}`) => chapterName({ number, title }, label)
  it('is what follows the number', () => {
    expect(name('354 - مشروع الطريق', 354)).toBe('مشروع الطريق')
    expect(name('Chapter 12: The Brand')).toBe('The Brand')
    expect(name('الفصل 12 - البداية')).toBe('البداية')
    expect(name('Volume 1 - Chapter 12 - The Brand')).toBe('Volume 1 - Chapter 12 - The Brand')
  })
  it('is nothing when the number says it all', () => {
    for (const title of ['Chapter 12', '12', 'Ch. 12', '#12', '12.5', 'الفصل ١٢']) expect(name(title)).toBeNull()
    expect(name('Extra', null, 'Extra')).toBeNull()
    expect(name('S2 - Chapter 5', 5, 'S2 - Chapter 5')).toBeNull()
  })
})

describe('keys', () => {
  it('are the same ones with the Arabic layout on', () => {
    expect(keyName({ key: 'n', code: 'KeyN' })).toBe('n')
    expect(keyName({ key: 'ى', code: 'KeyN' })).toBe('n')
    expect(keyName({ key: 'لا', code: 'KeyB' })).toBe('b')
    expect(keyName({ key: '؟', code: 'Slash' })).toBe('?')
  })
  it('go by their letter where the layout has Latin letters in other places', () => {
    expect(keyName({ key: 'a', code: 'KeyQ' })).toBe('a')
    expect(keyName({ key: 'ArrowLeft', code: 'ArrowLeft' })).toBe('ArrowLeft')
    expect(keyName({ key: ' ', code: 'Space' })).toBe(' ')
  })
})
