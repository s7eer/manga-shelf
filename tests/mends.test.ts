import { describe, expect, it } from 'vitest'
import { linesForBubble, mendAt, mendLine, pageWith, readMends, takeBack, triedFor, withMends, type Mend } from '../src/shared/mends'
import type { Box, TranslatedLine } from '../src/shared/translate'

const line = (text: string, box: Box): TranslatedLine => ({ text, box })
const words = (lines: readonly TranslatedLine[]): string[] => lines.map(({ text }) => text)
/** Three bubbles under each other, and one beside the second. */
const TOP = line('أعلى', [0.1, 0.1, 0.4, 0.2]), BAD = line('سيئ', [0.1, 0.4, 0.4, 0.5]), BESIDE = line('بجانبه', [0.6, 0.4, 0.9, 0.5]), LOW = line('أسفل', [0.1, 0.8, 0.4, 0.9])
const PAGE = [TOP, BAD, BESIDE, LOW]
const WHOLE: Box = [0, 0, 1, 1]

describe('a mended line', () => {
  it('stands in the place of the old one, and no other line is touched', () => {
    const { mends } = mendLine([], PAGE, 2, BAD, [line('  جيد\n ', [0.11, 0.41, 0.41, 0.51])], 'ai')
    expect(words(pageWith(PAGE, mends))).toEqual(['أعلى', 'بجانبه', 'جيد', 'أسفل'])
    const chapter = { version: 1 as const, pageCount: 3, pages: { 1: PAGE, 2: PAGE } }, shown = withMends(chapter, mends)
    expect(shown.pages[1]).toBe(PAGE)
    expect(shown.pages[2][2]).toEqual({ text: 'جيد', box: [0.11, 0.41, 0.41, 0.51], mended: true })
    expect(words(chapter.pages[2])).toEqual(words(PAGE))
  })
  it('does not make a page translated that is not', () => {
    const { mends } = mendLine([], PAGE, 2, BAD, [line('جيد', BAD.box)], 'hand')
    expect(withMends({ version: 1, pageCount: 3, pages: { 1: PAGE } }, mends).pages).toEqual({ 1: PAGE })
  })
  it('that was two bubbles becomes two, and one more try with one of them leaves the other', () => {
    const joined = line('الأول والثاني', [0.1, 0.3, 0.8, 0.5]), page = [TOP, joined, LOW]
    const first = mendLine([], page, 1, joined, [line('الأول', [0.1, 0.3, 0.4, 0.4]), line('الثاني', [0.5, 0.4, 0.8, 0.5])], 'ai')
    expect(words(pageWith(page, first.mends))).toEqual(['أعلى', 'الأول', 'الثاني', 'أسفل'])
    const again = mendLine(first.mends, page, 1, line('الثاني', [0.5, 0.4, 0.8, 0.5]), [line('ثانٍ', [0.5, 0.4, 0.8, 0.5])], 'ai')
    expect(again.mends).toHaveLength(1)
    expect(words(pageWith(page, again.mends))).toEqual(['أعلى', 'الأول', 'ثانٍ', 'أسفل'])
    expect(triedFor(again.mends, 1, line('ثانٍ', [0.5, 0.4, 0.8, 0.5]))).toEqual(['الأول والثاني', 'الثاني', 'ثانٍ'])
    expect(triedFor(again.mends, 1, line('الأول', [0.1, 0.3, 0.4, 0.4]))).toEqual(['الأول والثاني', 'الأول'])
  })
  it('that is the whole bubble takes the place of both of its halves', () => {
    const half = line('نصف', [0.1, 0.4, 0.4, 0.45]), rest = line('ونصف', [0.1, 0.46, 0.4, 0.5]), page = [TOP, half, rest]
    const { mends } = mendLine([], page, 1, half, [line('كاملة', [0.1, 0.4, 0.4, 0.5])], 'ai')
    expect(words(pageWith(page, mends))).toEqual(['أعلى', 'كاملة'])
    expect(mends[0].over).toEqual([half.box, rest.box])
  })
  it('leaves a line alone that only lies in the large box of the bad one', () => {
    const large = line('كبير', [0.05, 0.05, 0.95, 0.95]), { mends } = mendLine([], [large, TOP, LOW], 1, large, [line('في مكانه', [0.5, 0.5, 0.8, 0.6])], 'ai')
    expect(words(pageWith([large, TOP, LOW], mends))).toEqual(['أعلى', 'في مكانه', 'أسفل'])
  })
  it('stays when the page is translated again with other boxes', () => {
    const { mends } = mendLine([], PAGE, 1, BAD, [line('جيد', [0.12, 0.41, 0.38, 0.49])], 'ai')
    const shifted = PAGE.map(({ text, box: [l, t, r, b] }) => line(`${text} من جديد`, [l + 0.015, t - 0.01, r + 0.02, b + 0.005]))
    expect(words(pageWith(shifted, mends)).filter((text) => !/من جديد/.test(text))).toEqual(['جيد'])
    expect(pageWith(shifted, mends)).toHaveLength(4)
    // Its two bubbles read as one again, and one bubble read as two halves.
    const two = mendLine([], [line('معا', [0.1, 0.3, 0.8, 0.5])], 1, line('معا', [0.1, 0.3, 0.8, 0.5]), [line('أ', [0.1, 0.3, 0.42, 0.4]), line('ب', [0.45, 0.38, 0.8, 0.5])], 'ai')
    expect(words(pageWith([line('معا من جديد', [0.12, 0.31, 0.81, 0.5])], two.mends))).toEqual(['أ', 'ب'])
    expect(words(pageWith([line('نصف', [0.12, 0.41, 0.38, 0.45]), line('ونصف', [0.12, 0.45, 0.38, 0.49])], mends))).toEqual(['جيد'])
  })
  it('written by hand leaves a bubble alone that lies on it, also when the page is translated again', () => {
    const large = line('كبير', [0.1, 0.1, 0.8, 0.6]), small = line('صغير', [0.5, 0.4, 0.7, 0.5]), page = [large, small]
    const one = mendLine([], page, 1, large, [line('جيد', large.box)], 'hand')
    expect(words(pageWith(page, one.mends))).toEqual(['جيد', 'صغير'])
    expect(words(pageWith([line('كبير من جديد', [0.11, 0.1, 0.79, 0.6]), line('صغير من جديد', [0.51, 0.4, 0.7, 0.51])], readMends(one.mends, 1)))).toEqual(['جيد', 'صغير من جديد'])
    const two = mendLine(one.mends, page, 1, small, [line('أصغر', small.box)], 'hand')
    expect(words(pageWith(page, two.mends))).toEqual(['جيد', 'أصغر'])
    const three = mendLine(two.mends, page, 1, line('جيد', large.box), [line('أجود', large.box)], 'hand')
    expect(words(pageWith(page, three.mends))).toEqual(['أجود', 'أصغر'])
  })
  it('with nothing in it is none', () => {
    expect(() => mendLine([], PAGE, 1, BAD, [line(' \n', BAD.box)], 'hand')).toThrow()
  })
})

describe('the way back', () => {
  const one = mendLine([], PAGE, 1, BAD, [line('مرة', BAD.box)], 'ai')
  const two = mendLine(one.mends, PAGE, 1, line('مرة', BAD.box), [line('مرتين', BAD.box)], 'hand')
  it('is the line from before, step by step', () => {
    expect(takeBack(two.mends, two.made, two.before)).toEqual(one.mends)
    expect(takeBack(one.mends, one.made, one.before)).toEqual([])
  })
  it('is gone once the bubble was changed again, and other bubbles do not matter', () => {
    expect(takeBack(two.mends, one.made, one.before)).toBeNull()
    const other = mendLine(one.mends, PAGE, 1, LOW, [line('غيره', LOW.box)], 'ai')
    expect(takeBack(other.mends, one.made, one.before)).toEqual([other.made])
  })
  it('leads back to a mend that was taken off, unless there is a new one', () => {
    const mend = mendAt(one.mends, 1, BAD.box)!
    expect(takeBack([], null, [mend])).toEqual([mend])
    expect(takeBack(two.mends, null, [mend])).toBeNull()
  })
})

describe('what counts of an answer', () => {
  const others = [TOP, BESIDE, LOW]
  it('is the bubble, and not the ones that have their line', () => {
    const answer = [line('الأعلى مرة أخرى', TOP.box), line('جيد', [0.12, 0.4, 0.42, 0.51]), line('بجانبه مرة أخرى', [0.61, 0.41, 0.9, 0.5])]
    expect(words(linesForBubble(answer, BAD, others, WHOLE))).toEqual(['جيد'])
  })
  it('is also a second bubble that had no line, but none that the piece cuts through', () => {
    const second = line('الثاني', [0.2, 0.6, 0.4, 0.65]), cut = line('مقطوع', [0.05, 0.6, 0.15, 0.65])
    expect(words(linesForBubble([line('جيد', BAD.box), second, cut], BAD, others, [0.05, 0.3, 0.55, 0.7]))).toEqual(['جيد', 'الثاني'])
    // At the edge of the page nothing is cut.
    expect(words(linesForBubble([line('جيد', BAD.box), line('عند الحافة', [0, 0.6, 0.1, 0.65])], BAD, others, [0, 0.3, 0.55, 0.7]))).toEqual(['جيد', 'عند الحافة'])
  })
  it('is the whole bubble where only a half of it was read', () => {
    const half = line('نصف', [0.1, 0.4, 0.4, 0.45]), rest = line('ونصف', [0.1, 0.455, 0.4, 0.51])
    expect(words(linesForBubble([line('كاملة', [0.1, 0.4, 0.4, 0.51])], half, [rest], WHOLE))).toEqual(['كاملة'])
  })
  it('leaves out a neighbour that stood in the large box of the bad line', () => {
    const large = line('كبير', [0.05, 0.35, 0.95, 0.6])
    expect(words(linesForBubble([line('جيد', [0.1, 0.4, 0.4, 0.5]), line('بجانبه مرة أخرى', BESIDE.box)], large, [BESIDE], WHOLE))).toEqual(['جيد'])
  })
  it('stays where the old line was when the box is the whole piece', () => {
    expect(linesForBubble([line('جيد', [0.05, 0.3, 0.95, 0.7])], BAD, others, [0.05, 0.3, 0.95, 0.7])).toEqual([line('جيد', BAD.box)])
  })
  it('is nothing when it speaks of another place, but the words may stand right beside a box that was wrong', () => {
    expect(linesForBubble([line('بعيد', [0.6, 0.8, 0.8, 0.85])], BAD, [TOP], WHOLE)).toEqual([])
    expect(words(linesForBubble([line('جيد', [0.42, 0.42, 0.6, 0.52])], BAD, [TOP], WHOLE))).toEqual(['جيد'])
  })
  it('is nothing when only other bubbles came', () => {
    expect(linesForBubble([line('الأعلى مرة أخرى', TOP.box)], BAD, others, WHOLE)).toEqual([])
  })
})

describe('the list out of a file', () => {
  it('keeps what is a mend and drops the rest', () => {
    const good: Mend = { page: 2, over: [BAD.box], lines: [{ ...BAD, by: 'hand', tried: ['قديم'] }] }
    expect(readMends(JSON.parse(JSON.stringify([good, null, 5, { page: 9, over: [], lines: [BAD] }, { page: 1, over: [], lines: [] }, { page: 1, over: ['x'], lines: [{ box: [0.5, 0, 0.1, 1], text: 'أ' }, { ...TOP, by: 'x', tried: 'y' }] }])), 3))
      .toEqual([good, { page: 1, over: [], lines: [{ ...TOP, by: 'ai' }] }])
    expect(readMends({ mends: [] }, 3)).toEqual([])
  })
})
