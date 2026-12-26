/** The chapters of a work on a site in one line: what is missing in between, where the reader stands, and how a site is kept in a few numbers. */
import { describe, expect, it } from 'vitest'
import { chaptersThere, hasNumber, lastAnywhere, lineOf, readUpTo, siteWords, spansOf, standingOf, type LineChapter } from '../src/renderer/src/site-work/chapter-line'
import { hereWords } from '../src/renderer/src/strips/chapter-ruler'
import type { SourceChapter } from '../src/shared/sources'
import type { Chapter, Progress } from '../src/shared/types'

const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i)
const chapter = (number: number | null, title = number === null ? 'A walk by the sea' : `Chapter ${number}`): SourceChapter => ({ url: `https://a.test/${number ?? title}`, title, number, dateText: null })
const list = (...numbers: (number | null)[]): SourceChapter[] => numbers.map((number) => chapter(number))
/** "1-3 (4-5) 6": what is here, and in brackets what is not. */
const said = (line: readonly LineChapter[]): string => {
  const runs: { here: boolean; names: string[] }[] = []
  for (const { here, name } of line) { const last = runs.at(-1); if (last?.here === here) last.names.push(name); else runs.push({ here, names: [name] }) }
  return runs.map(({ here, names }) => { const text = names.length > 1 ? `${names[0]}-${names.at(-1)}` : names[0]; return here ? text : `(${text})` }).join(' ')
}

describe('the line of chapters', () => {
  it('has the ones its site lacks: before its first, in between, and up to the last one anywhere', () => {
    expect(said(lineOf(list(...range(127, 291))))).toBe('(1-126) 127-291')
    expect(said(lineOf(list(...range(1, 15), ...range(17, 20)), { last: 22 }))).toBe('1-15 (16) 17-20 (21-22)')
    expect(said(lineOf(list(...range(1, 9), 10.5, 11)))).toBe('1-9 (10) 10.5-11')
    expect(said(lineOf(list(0, 1, 2)))).toBe('0-2')
    expect(said(lineOf(list(1, 2.1, 2.2, 3, 5)))).toBe('1-3 (4) 5')
    // An extra is the newest anywhere: there is no chapter 11 for that.
    expect(said(lineOf(list(...range(1, 10), 10.5), { last: 10.5 }))).toBe('1-10.5')
    expect(said(lineOf(list(...range(1, 9)), { last: 10.5 }))).toBe('1-9 (10)')
  })
  it('keeps an extra where it stands and does not say what it is called', () => {
    const line = lineOf([chapter(1), chapter(2), chapter(null, 'He dies'), chapter(3)])
    expect(line.map(({ name, number }) => [name, number])).toEqual([['1', 1], ['2', 2], ['Extra', null], ['3', 3]])
    expect(lineOf([chapter(null, 'Prologue: the end'), chapter(1)])[0].name).toBe('Prologue')
    expect(lineOf([chapter(0, '0A - The Brand'), chapter(0, '0B - The Brand')]).map(({ name }) => name)).toEqual(['0A', '0B'])
  })
  it('knows of nothing missing where the numbers begin anew or are dates', () => {
    expect(lineOf(list(1, 2, 3, 1, 2), { last: 9 })).toHaveLength(5)
    expect(lineOf(list(20250101, 20250108))).toHaveLength(2)
  })
  it('a notice called chapter 3000 is no end of the story', () => expect(said(lineOf(list(...range(1, 40), 3000)))).toBe('1-3000'))
  it('says what cannot be opened now, and what was read', () => {
    const line = lineOf(list(1, 2, 3), { read: new Set(['https://a.test/1']), opens: ({ number }) => number !== 3 })
    expect(line.map(({ read, waits }) => [read, waits])).toEqual([[true, undefined], [undefined, undefined], [undefined, true]])
  })
})

describe('where the reader stands', () => {
  const series = (numbers: number[]) => ({ title: 'x', chapters: numbers.map((number): Chapter => ({ key: String(number), number, label: `Chapter ${number}`, file: `https://a.test/${number}`, variants: [], pageCount: 20 })) })
  const at = (chapterKey: string, page: number): Progress => ({ chapterKey, page, variant: null, updatedAt: 1 })
  const line = lineOf(list(...range(127, 291)))
  const stand = (progress: Progress | undefined, read: string[]) => standingOf({ series: series(range(127, 291)), progress, read: new Set(read) }, line)

  it('is behind the chapter that was read, or inside the one that was begun', () => {
    expect(stand(at('289', 20), ['289'])).toMatchObject({ place: { index: 288 }, inside: null, next: { step: 'next', chapter: { number: 290 } } })
    expect(stand(at('289', 5), [])).toMatchObject({ place: { index: 288, inside: 0.25 }, inside: 'Page 5 of 20', next: { step: 'resume' } })
    expect(stand(at('291', 20), ['291'])).toMatchObject({ place: { index: 290 }, next: { step: 'done' } })
  })
  it('is nowhere before anything was read', () => expect(stand(undefined, [])).toMatchObject({ place: null, next: { step: 'start' } }))
  it('all before it counts as read, and what was marked behind it stays so', () => {
    const drawn = readUpTo(lineOf(list(1, 2, 3, 4, 5), { read: new Set(['https://a.test/5']) }), { index: 2 })
    expect(drawn.map(({ read }) => read)).toEqual([true, true, true, false, true])
    expect(readUpTo(lineOf(list(1, 2)), null).map(({ read }) => read)).toEqual([undefined, undefined])
  })
})

describe('a site in a few numbers', () => {
  it('are its stretches, and the halves by themselves', () => {
    expect(spansOf(list(...range(1, 15), ...range(17, 291), 10.5))).toBeNull()
    expect(spansOf(list(...range(1, 10), 10.5, ...range(11, 15), ...range(17, 291)))).toEqual([[1, 15], [17, 291], 10.5])
    expect(spansOf(list(1, 2, 3, 1, 2))).toBeNull()
  })
  it('say in words what is there', () => {
    expect(hereWords(chaptersThere([[1, 291]], 291))).toBe('All 291')
    expect(hereWords(chaptersThere([[127, 291]], 291))).toBe('127 to 291')
    expect(hereWords(chaptersThere([242], 291))).toBe('Only 242')
    expect(chaptersThere([[1, 307]], 246)).toHaveLength(246)
    // A prologue takes no place of its own: the strokes of all sites stand below each other.
    expect([chaptersThere([0, [1, 5]], 5), chaptersThere([0], 0)].map((all) => all.map(({ number }) => number))).toEqual([[1, 2, 3, 4, 5], [0]])
    expect([hasNumber([[1, 15], 10.5], 10.5), hasNumber([[1, 15]], 10.5), hasNumber([[1, 15]], 16)]).toEqual([true, false, false])
  })
  it('and by whole numbers: how many extras a site has beside them says nothing about how far it goes', () => {
    const words = (last: number, ...has: Parameters<typeof chaptersThere>[0]) => siteWords(chaptersThere(has, last))
    expect(words(386, [1, 386], 0.5, 10.5, 386.5)).toBe('All 386')
    expect(words(386, [0, 386])).toBe('All 386')
    expect(words(386, 0.01, 0.02, [1, 83], [85, 386])).toBe('1 to 386')
    expect(words(291, [1, 272])).toBe('1 to 272')
    expect(words(291, [242, 242])).toBe('Only 242')
    expect(words(291, 10.5)).toBe('Only 10.5')
  })
  it('the last chapter is the one of the site that goes on, unless it only counts in another way', () => {
    const last = (...sites: [last: number, count: number][]) => lastAnywhere(sites.map(([to, count]) => ({ last: to, count })))
    // Two that stopped together do not hide the one that went on.
    expect(last([78, 78], [78, 78], [327, 327])).toBe(327)
    expect(last([30, 31], [30, 31], [45, 45])).toBe(45)
    expect(last([290, 290], [292, 292])).toBe(292)
    // 246 and its halves are 303 chapters, here and there.
    expect(last([246, 303], [246, 298], [307, 307])).toBe(246)
    expect(last([246, 246], [307, 180])).toBe(307)
    expect(last([12, 12])).toBe(12)
    expect(last()).toBe(0)
  })
})
