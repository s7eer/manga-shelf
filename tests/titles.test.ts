import { describe, expect, it } from 'vitest'
import { preparePage, type Placement } from '../src/renderer/src/translate/bubbles'
import type { Colour, Rect } from '../src/renderer/src/translate/cutout'
import type { LanguageId } from '../src/shared/languages/index'
import { canHaveTitle } from '../src/renderer/src/translate/titles'
import { DrawnPage, WHITE } from './drawn-page'

/** A page 1600 pixels tall with a drawing all over it. */
const drawing = (): DrawnPage => new DrawnPage(1100, 1600).hatching([0, 0, 1100, 1600], 9)
interface Said { rows: string[]; x: number; y: number; dot: number; text: string; mended?: true }
const TITLE: Said = { rows: ['THE HOLE'], x: 550, y: 400, dot: 12, text: 'الحفرة' }
const AUTHOR: Said = { rows: ['FILO DELTA'], x: 550, y: 1300, dot: 4, text: 'فيلو دلتا' }
const SPEECH: Said = { rows: ['I HOLD', 'THE DOOL'], x: 300, y: 900, dot: 3, text: 'أنا أمسك بالباب هنا.' }

/** Light concrete: no two pixels beside each other are the same grey. */
const rough = (): DrawnPage => new DrawnPage(1100, 1600).paint([0, 0, 1100, 1600], (x, y) => { const grey = 205 + (x * 7 + y * 13 + ((x * y) >> 5)) % 41; return [grey, grey, grey] })

/** Writes these on a page and has it prepared. What comes back are the places, and whether each of them is as it was. */
function prepared(page: DrawnPage, said: Said[], hasTitles = true, rim: Colour | undefined = WHITE, language: LanguageId = 'ar'): { places: Placement[]; isAsItWas: boolean[] } {
  const boxes = said.map(({ rows, x, y, dot }) => page.words(rows, x, y, { dot, rim })), before = page.copy()
  const places = preparePage(page, said.map(({ text, mended }, at) => ({ ...page.line(text, boxes[at]), ...(mended ? { mended } : {}) })), 1, hasTitles, language)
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
  it('keeps a number in a plain dark corner, too', () => {
    const page = drawing().paint([700, 1100, 1100, 1600], () => [29, 28, 26])
    const box = page.words(['I'], 950, 1350, { dot: 20, ink: WHITE }), title = page.words(TITLE.rows, 550, 400, { dot: 12, rim: WHITE }), before = page.copy()
    const places = preparePage(page, [page.line('الحفرة', title), page.line('١', box)], 1, true)
    expect(places.map(({ stays }) => stays)).toEqual([true, true])
    expect(page.unlike(before)).toBe(0)
  })
  it('keeps a logo on light rough ground, and the credits below it', () => {
    const credits = [{ ...AUTHOR, y: 700, text: 'المجلد الأول' }, { ...AUTHOR, y: 800, text: 'قصة ورسم: فيلو دلتا وديل هولد وإيلا' }, { ...AUTHOR, y: 900 }]
    const { places, isAsItWas } = prepared(rough(), [{ ...TITLE, dot: 20 }, ...credits], true, undefined)
    expect(places.map(({ stays }) => stays)).toEqual([true, true, true, true])
    expect(isAsItWas).toEqual([true, true, true, true])
  })
  it('keeps a logo on white paper, with its number', () => {
    expect(prepared(new DrawnPage(1100, 1600), [TITLE, { ...AUTHOR, rows: ['I'], text: '1' }], true, undefined).places.map(({ stays }) => stays)).toEqual([true, true])
  })
  it('keeps a logo of pale letters of which only one is found', () => {
    const page = new DrawnPage(1100, 1600), box = page.words(['HOLE'], 550, 400, { dot: 24, ink: [225, 215, 235] })
    page.words(['I'], 550, 400, { dot: 24 })
    expect(preparePage(page, [page.line('الحفرة', box)], 1, true)[0].stays).toBe(true)
  })
  it('keeps a chapter whose name has words of a sentence', () => {
    expect(prepared(drawing(), [TITLE, { ...AUTHOR, text: 'الفصل ٣: من أجل نفسي في هذه الليلة' }]).places.map(({ stays }) => stays)).toEqual([true, true])
  })
  it('shows what somebody wrote on it, and nothing else', () => {
    const { places, isAsItWas } = prepared(drawing(), [TITLE, { ...AUTHOR, text: 'كتبه لكم صديقي!', mended: true }, { ...AUTHOR, y: 1000 }])
    expect(places.map(({ stays }) => stays)).toEqual([true, false, true])
    expect(isAsItWas).toEqual([true, false, true])
  })
  it.each([['with a mark', 'من هناك؟', '1'], ['without one', 'ادخل', 'الفصل 143']])('is a page of the story when there is a bubble %s: only its title and its number stay', (_, text, digits) => {
    const page = drawing().bubble([150, 750, 450, 1050]), title = page.words(TITLE.rows, 550, 400, { dot: 12, rim: WHITE })
    const said = page.words(['HOLD'], 300, 900, { dot: 3 }), number = page.words(['I'], 900, 1400, { dot: 6, rim: WHITE }), name = page.words(AUTHOR.rows, 750, 1200, { dot: 4, rim: WHITE })
    const places = preparePage(page, [page.line('الحفرة', title), page.line(text, said), page.line(digits, number), page.line('فيلو دلتا', name)], 1, true)
    expect(places.map(({ stays }) => stays)).toEqual([true, false, true, false])
  })
  it.each(['هيروشي يامادا', 'لي جين وو', 'نانا ناكامورا'])('stays with "%s" on it: the letters of two names beside each other are no cry', (text) => {
    expect(prepared(drawing(), [TITLE, { ...AUTHOR, text }]).places.map(({ stays }) => stays)).toEqual([true, true])
  })
  it('is no reason to leave out what somebody counts, but it leaves the number of a volume', () => {
    expect(prepared(drawing(), [TITLE, { ...AUTHOR, text: '3...' }, { ...AUTHOR, y: 1000, text: '3' }]).places.map(({ stays }) => stays)).toEqual([true, false, true])
  })
  it.each([['beside a title', true], ['by itself', false]])('is no reason to leave out a bubble %s that the translator marked whole', (_, hasTitle) => {
    const page = drawing().bubble([150, 750, 550, 1050]), title = page.words(TITLE.rows, 550, 400, { dot: 12, rim: WHITE })
    page.words(['HOLD'], 350, 900, { dot: 3 })
    const places = preparePage(page, [page.line('ادخل', [230, 800, 470, 1000]), ...(hasTitle ? [page.line('الحفرة', title)] : [])], 1, true)
    expect(places.map(({ stays }) => stays)).toEqual(hasTitle ? [false, true] : [false])
  })
  it.each(['بعد 38 شهرًا', 'بوووم', 'هاهاها', 'ها ها ها', 'لا'])('is no reason to leave out "%s", however large it is', (text) => {
    expect(prepared(drawing(), [{ ...TITLE, text }]).places[0].stays).toBe(false)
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
  it('is on one of the first eight pages, but only at the beginning of a strip', () => {
    const page = { width: 1100, height: 1600 }, wide = { width: 1600, height: 1100 }, strip = { width: 760, height: 24_000 }
    expect([1, 4, 8, 9].map((number) => canHaveTitle(number, page))).toEqual([true, true, true, false])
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

describe('a cover of a chapter that is translated into English', () => {
  const HOLE: Said = { ...TITLE, text: 'The Hole' }, FILO: Said = { ...AUTHOR, text: 'Filo Delta' }
  const stay = (said: Said[]): boolean[] => prepared(drawing(), said, true, WHITE, 'en').places.map(({ stays }) => stays)

  it('keeps its title, its author and its credits as they were drawn', () => {
    expect(stay([HOLE, FILO])).toEqual([true, true])
    for (const text of ['Volume 1', 'Chapter 3: For the sake of my own this night', 'Story and art by Filo Delta', 'Volume III', 'Hiroshi Yamada', 'The Door of Kings', '143']) expect(stay([HOLE, { ...FILO, text }]), text).toEqual([true, true])
  })
  it('gives up no word of the story', () => {
    for (const text of ['Ten years ago', 'The next morning', "He doesn't know", 'I am here', 'Get in', 'The door is open', 'Haaah', '3...']) expect(stay([HOLE, { ...FILO, text }]), text).toEqual([true, false])
    expect(stay([HOLE, { ...FILO, text: 'Hah' }, { ...SPEECH, text: 'I am holding the door here.' }])).toEqual([true, false, false])
  })
  it('is no reason to leave out a loud line, a time or a cry, however large it is', () => {
    for (const text of ['Wait -', 'The Hole!', 'No… The Hole', '38 months later', 'Baaam', 'Hahaha', 'Ha ha ha', 'No', 'It’s that']) expect(stay([{ ...HOLE, text }]), text).toEqual([false])
  })
})

describe('the title of a chapter on plain paper', () => {
  /** Large print, but no logo. */
  const PRINT: Said = { ...TITLE, dot: 8 }
  const plain = (): DrawnPage => drawing().paint([100, 200, 1000, 620], () => WHITE)

  it('is translated, and its place is clean', () => {
    const { places } = prepared(plain(), [PRINT], true, undefined)
    expect(places[0].stays).toBe(false)
  })
  it('is translated on a page with nothing but white paper and the name of the author', () => {
    expect(prepared(new DrawnPage(1100, 1600), [{ ...PRINT, text: 'الفصل ١٨: القاع' }, AUTHOR], true, undefined).places.map(({ stays }) => stays)).toEqual([false, false])
  })
  it('is translated with a rim, too, and the paper is one colour where it stood', () => {
    const page = plain(), empty = page.copy(), { places } = prepared(page, [PRINT], true, [120, 120, 120])
    expect(places[0]).toMatchObject({ stays: false })
    expect(page.unlike(empty, [100, 200, 1000, 620])).toBe(0)
  })
  it('takes along an ornament that hangs on it', () => {
    const page = plain(), empty = page.copy()
    page.paint([500, 430, 560, 470], () => [150, 150, 150])
    prepared(page, [PRINT], true, [120, 120, 120])
    expect(page.unlike(empty, [100, 200, 1000, 620])).toBe(0)
  })
})
