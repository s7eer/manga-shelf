import { describe, expect, it } from 'vitest'
import { preparePage, type Placement } from '../src/renderer/src/translate/bubbles'
import type { Colour, Rect } from '../src/renderer/src/translate/cutout'
import { canHaveTitle } from '../src/renderer/src/translate/titles'
import { DrawnPage, WHITE } from './drawn-page'

/** A page 1600 pixels tall with a drawing all over it. */
const drawing = (): DrawnPage => new DrawnPage(1100, 1600).hatching([0, 0, 1100, 1600], 9)
interface Said { rows: string[]; x: number; y: number; dot: number; text: string; mended?: true }
const TITLE: Said = { rows: ['THE HOLE'], x: 550, y: 400, dot: 12, text: 'الحفرة' }
const AUTHOR: Said = { rows: ['FILO DELTA'], x: 550, y: 1300, dot: 4, text: 'فيلو دلتا' }
const SPEECH: Said = { rows: ['I HOLD', 'THE DOOL'], x: 300, y: 900, dot: 3, text: 'أنا أمسك بالباب هنا.' }

/** Writes these on a page and has it prepared. What comes back are the places, and whether each of them is as it was. */
function prepared(page: DrawnPage, said: Said[], hasTitles = true, rim: Colour | undefined = WHITE): { places: Placement[]; isAsItWas: boolean[] } {
  const boxes = said.map(({ rows, x, y, dot }) => page.words(rows, x, y, { dot, rim })), before = page.copy()
  const places = preparePage(page, said.map(({ text, mended }, at) => ({ ...page.line(text, boxes[at]), ...(mended ? { mended } : {}) })), 1, hasTitles)
  return { places, isAsItWas: boxes.map((box) => page.unlike(before, box as Rect) === 0) }
}

describe('a cover', () => {
  it('keeps its title and its author as they were drawn', () => {
    const { places, isAsItWas } = prepared(drawing(), [TITLE, AUTHOR])
    expect(places.map(({ stays }) => stays)).toEqual([true, true])
    expect(isAsItWas).toEqual([true, true])
    expect(places[0].patch).toBeNull()
  })
  it('gives up no word of the story: where somebody speaks only the title stays', () => {
    const { places, isAsItWas } = prepared(drawing(), [TITLE, { ...AUTHOR, text: 'هاه' }, SPEECH])
    expect(places.map(({ stays }) => stays)).toEqual([true, false, false])
    expect(isAsItWas).toEqual([true, false, false])
  })
  it.each(['قبل عشر سنوات', 'في صباح اليوم التالي', 'هو لا يعرف', 'أنا هنا', 'بعد يومين'])('is no reason to leave out "%s": no name has such words', (text) => {
    expect(prepared(drawing(), [TITLE, { ...AUTHOR, text }]).places.map(({ stays }) => stays)).toEqual([true, false])
  })
  it('keeps the author when somebody had the title mended', () => {
    expect(prepared(drawing(), [{ ...TITLE, mended: true }, AUTHOR]).places.map(({ stays }) => stays)).toEqual([false, true])
  })
  it('is no reason to leave out a loud line that goes on, or has its mark in the middle', () => {
    for (const text of ['انتظر -', 'الحفرة—', 'لا… الحفرة', 'أين؟ الحفرة']) expect(prepared(drawing(), [{ ...TITLE, text }]).places[0].stays).toBe(false)
  })
  it('is only one of the first pages', () => {
    expect(prepared(drawing(), [TITLE, AUTHOR], false).places.map(({ stays }) => stays)).toEqual([false, false])
  })
  it('is no reason to leave out a cry: it ends with a mark', () => {
    for (const mark of ['!', '…', '؟']) expect(prepared(drawing(), [{ ...TITLE, text: `الحفرة${mark}` }]).places[0].stays).toBe(false)
  })
  it('is no reason to leave out small words where there is no title', () => {
    expect(prepared(drawing(), [AUTHOR, SPEECH]).places.map(({ stays }) => stays)).toEqual([false, false])
  })
  it('is on one of three pages, but only at the beginning of a strip', () => {
    const page = { width: 1100, height: 1600 }, wide = { width: 1600, height: 1100 }, strip = { width: 760, height: 24_000 }
    expect([1, 2, 3, 4].map((number) => canHaveTitle(number, page))).toEqual([true, true, true, false])
    expect(canHaveTitle(2, wide)).toBe(true)
    expect([0, 1500, 2000, 20_000].map((top) => canHaveTitle(1, strip, top))).toEqual([true, true, false, false])
    expect([2, 3].map((number) => canHaveTitle(number, strip))).toEqual([false, false])
  })
  it('shows a title somebody wrote or had mended', () => {
    expect(prepared(drawing(), [{ ...TITLE, mended: true }]).places[0].stays).toBe(false)
  })
  it('shows dots and marks somebody wrote or had mended', () => {
    const { places, isAsItWas } = prepared(drawing(), [{ ...SPEECH, rows: ['!'], text: '!', mended: true }])
    expect(places[0].stays).toBe(false)
    expect(isAsItWas).toEqual([false])
  })
})

describe('the title of a chapter on plain paper', () => {
  const plain = (): DrawnPage => drawing().paint([100, 200, 1000, 620], () => WHITE)

  it('is translated, and its place is clean', () => {
    const { places } = prepared(plain(), [TITLE], true, undefined)
    expect(places[0].stays).toBe(false)
  })
  it('is translated with a rim, too, and the paper is one colour where it stood', () => {
    const page = plain(), empty = page.copy(), { places } = prepared(page, [TITLE], true, [120, 120, 120])
    expect(places[0]).toMatchObject({ stays: false })
    expect(page.unlike(empty, [100, 200, 1000, 620])).toBe(0)
  })
  it('takes along an ornament that hangs on it', () => {
    const page = plain(), empty = page.copy()
    page.paint([500, 430, 560, 470], () => [150, 150, 150])
    prepared(page, [TITLE], true, [120, 120, 120])
    expect(page.unlike(empty, [100, 200, 1000, 620])).toBe(0)
  })
})
