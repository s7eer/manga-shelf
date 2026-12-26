import { describe, expect, it } from 'vitest'
import { withStraysInPlace } from '../src/main/sources/extras'
import { orderOf } from '../src/shared/chapter-order'
import { newSince, seenMarks } from '../src/shared/new-chapters'
import { nextUp, nextUpWords } from '../src/shared/next-up'
import type { SourceChapter } from '../src/shared/sources'
import { strayNumbers } from '../src/shared/stray-numbers'
import type { Chapter, Progress } from '../src/shared/types'
import { mergeWebChapters, webChapters } from '../src/shared/web-series'

/* Some novels carry a notice, which stands among their chapters with a number far above all others. */

const NOW = Date.parse('2026-12-24T20:00:00+02:00')
const chapter = (number: number, dateText: string | null = null, name = ''): SourceChapter =>
  ({ url: `https://maple-club.example/novel/w/${number}`, title: `الفصل ${number}${name && `: ${name}`}`, number, dateText })
const plain = (from: number, to: number): SourceChapter[] => Array.from({ length: from - to + 1 }, (_, index) => chapter(from - index))
const at = (day: number, time = '17:14'): string => `2026-12-${String(day).padStart(2, '0')}T${time}:00.588222+02:00`

/** A novel with a poll that was put into its list as chapter 99999 on the morning of the 23rd. */
const novel = (newest = 60): SourceChapter[] => [
  chapter(99999, at(23, '13:06'), 'إستطلاع رئي'),
  ...[63, 62, 61].filter((number) => number <= newest).map((number) => chapter(number, at(25))),
  ...[60, 59, 58, 57, 56].map((number) => chapter(number, at(24))),
  ...[55, 54, 53, 52, 51].map((number) => chapter(number, at(23, '17:07'))),
  ...[50, 49, 48, 47, 46].map((number) => chapter(number, at(22)))
]
const numbers = (chapters: readonly SourceChapter[]): (number | string)[] => chapters.map((entry) => entry.number ?? entry.title.replace(/^الفصل /, ''))
const strays = (chapters: readonly SourceChapter[]): (number | null)[] => [...strayNumbers(chapters)].map((entry) => entry.number)

describe('a number far above all others', () => {
  it('is no place in the story', () => {
    expect(strays(novel())).toEqual([99999])
    // Three of them in one novel: two notices and a slip.
    expect(strays([chapter(99999), chapter(3000), chapter(993), ...plain(116, 1)])).toEqual([99999, 3000, 993])
    // Larkspur: 517 was typed as 617.
    expect(strays([chapter(617), ...plain(553, 518), ...plain(516, 1)])).toEqual([617])
    // A novel that has just begun.
    expect(strays([chapter(3000), chapter(2), chapter(1)])).toEqual([3000])
  })
  it('is not the end of a list with holes, nor a story that went on elsewhere', () => {
    expect(strays(plain(60, 1))).toEqual([])
    expect(strays([...plain(60, 40), ...plain(20, 1)])).toEqual([])
    expect(strays([chapter(70), chapter(61), chapter(60), ...plain(58, 1)])).toEqual([])
    // Two chapters say nothing of each other, and neither do extras.
    expect(strays([chapter(100), chapter(1)])).toEqual([])
    expect(strays([{ ...chapter(1), number: null }, ...plain(3, 1)])).toEqual([])
    expect(strays([])).toEqual([])
  })
  it('need not be far above them when the story went on below it for days', () => {
    const slip = (days: number[]): SourceChapter[] => [chapter(71, at(1)), ...days.map((day, index) => chapter(60 + days.length - index, at(day))), ...[60, 59, 58].map((number) => chapter(number, at(1, '10:00')))]
    expect(strays(slip([4, 3, 2]))).toEqual([71])
    // One chapter that was put up again later is no proof.
    expect(strays(slip([4]))).toEqual([])
    expect(strays(slip([]))).toEqual([])
  })
})

describe('a notice in the list of a novel', () => {
  it('is put where it came out, and has no number any more', () => {
    const list = withStraysInPlace(novel())
    expect(numbers(orderOf(list).map((entry) => entry.chapter))).toEqual([46, 47, 48, 49, 50, '99999: إستطلاع رئي', 51, 52, 53, 54, 55, 56, 57, 58, 59, 60])
    // The newest first, as every connector gives its list.
    expect(numbers(list).slice(0, 2)).toEqual([60, 59])
  })
  it('stands above the others while nothing came after it', () => {
    const list = [chapter(3000, at(24, '19:00')), ...novel().slice(1)]
    expect(numbers(withStraysInPlace(list)).slice(0, 2)).toEqual(['3000', 60])
    // The same without any day.
    expect(numbers(withStraysInPlace([chapter(3000), ...plain(9, 1)])).slice(0, 2)).toEqual(['3000', 9])
    expect(numbers(withStraysInPlace([chapter(3000), ...novel().slice(1)])).slice(0, 2)).toEqual(['3000', 60])
  })
  it('that is older than the whole list is met at its start, and does not follow every new chapter', () => {
    const list = withStraysInPlace([chapter(3000, at(1)), ...novel().slice(1)])
    expect(numbers(orderOf(list).slice(0, 3).map((entry) => entry.chapter))).toEqual([46, '3000', 47])
    expect(list[0].number).toBe(60)
  })
  it('that is really a chapter with a wrong digit is read where it belongs', () => {
    const july = (number: number, second: number): SourceChapter => chapter(number, `2026-07-17T03:14:${second}+03:00`)
    const list = [july(617, 44), ...plain(553, 521).map((entry) => ({ ...entry, dateText: '2026-08-01' })), july(520, 48), july(519, 47), july(518, 45), july(516, 42), july(515, 40)]
    expect(numbers(orderOf(withStraysInPlace(list)).slice(0, 6).map((entry) => entry.chapter))).toEqual([515, 516, '617', 518, 519, 520])
  })
  it('leaves every other list as it is', () => {
    const list = plain(60, 1)
    expect(withStraysInPlace(list)).toBe(list)
  })
})

describe('new chapters below such a number', () => {
  it('are told on a followed work, with the list as the site gives it and with the notice in its place', () => {
    const seen = seenMarks(novel())
    expect(numbers(newSince(novel(63), seen, 0, NOW))).toEqual([61, 62, 63])
    expect(numbers(newSince(withStraysInPlace(novel(63)), seen, 0, NOW))).toEqual([61, 62, 63])
    expect(newSince(novel(), seen, 0, NOW)).toEqual([])
  })
  it('the notice itself is told once', () => {
    const before = novel().slice(1)
    expect(numbers(newSince(novel(), seenMarks(before), 0, NOW))).toEqual([99999])
  })
  it('a story that turned up from its beginning is still no news', () => {
    expect(newSince([chapter(300), ...plain(40, 1)], seenMarks([chapter(300)]), 0, NOW)).toEqual([])
  })
  it('are told on the shelf, also in a library of 1.9.5 that has the notice as its last chapter', () => {
    const old = webChapters(novel(), { novel: true })
    expect(old[old.length - 1]).toMatchObject({ key: '99999', number: 99999 })
    const { chapters, added } = mergeWebChapters(old, withStraysInPlace(novel(63)), { novel: true, held: new Set(['99999']) })
    expect(added).toEqual(['61', '62', '63'])
    // Same key, so the place and the mark in it stay; the site's own words.
    expect(chapters.find((entry) => entry.key === '99999')).toMatchObject({ label: 'الفصل 99999: إستطلاع رئي', number: Number.NaN })
    expect(chapters.map((entry) => entry.key).slice(4, 7)).toEqual(['50', '99999', '51'])
    // A comic keeps such a number where it is: it may be the end of the story, put up before the middle of it.
    expect(mergeWebChapters(webChapters(novel()), novel(63)).added).toEqual(['61', '62', '63'])
  })
  it('are told when the site has taken the notice down and somebody stopped in it', () => {
    const old = webChapters(novel(), { novel: true })
    const { added } = mergeWebChapters(old, novel(63).slice(1), { novel: true, held: new Set(['99999']) })
    expect(added).toEqual(['61', '62', '63'])
  })
  it('a list of one chapter goes on as before', () => {
    expect(mergeWebChapters(webChapters(plain(1, 1)), plain(3, 1)).added).toEqual(['2', '3'])
  })
})

describe('what comes next after a notice', () => {
  const library = (chapters: readonly SourceChapter[]): Chapter[] => webChapters(chapters, { novel: true }).map((entry) => ({ ...entry, pageCount: 40 }))
  const place = (chapterKey: string, page = 40): Progress => ({ chapterKey, page, variant: null, updatedAt: 1 })
  const readUpTo = (last: number): string[] => Array.from({ length: last - 45 }, (_, index) => String(46 + index))
  const next = (chapters: Chapter[], stopped: Progress, read: string[]) => {
    const up = nextUp({ chapters }, stopped, new Set(read))
    return up && [up.step, up.chapter.key, nextUpWords(up).replace(/[\u2066-\u2069]/g, '')]
  }
  /** The key a chapter without a number has when the library meets it for the first time. */
  const keyOf = (chapters: Chapter[]): string => chapters.find((entry) => Number.isNaN(entry.number))!.key

  it('is the first chapter that was not read, however late the notice was read', () => {
    const before = library(novel())
    const stuck = [...readUpTo(60), '99999']
    // Until the site was asked again the library is as 1.9.5 left it.
    expect(next(before, place('99999'), stuck)).toEqual(['done', '99999', 'Read الفصل 99999: إستطلاع رئي again'])
    const { chapters } = mergeWebChapters(before, withStraysInPlace(novel(63)), { novel: true, held: new Set(['99999']) })
    expect(next(chapters, place('99999'), stuck)).toEqual(['next', '61', 'Read الفصل 61'])
    // The same where the number stayed, as in a comic.
    expect(next(library(novel(63)), place('99999'), stuck)).toEqual(['next', '61', 'Read الفصل 61'])
  })
  it('nothing new: the end is the last chapter, and not the one after the notice, which was read long ago', () => {
    const { chapters } = mergeWebChapters(library(novel()), withStraysInPlace(novel()), { novel: true, held: new Set(['99999']) })
    expect(next(chapters, place('99999'), [...readUpTo(60), '99999'])).toEqual(['done', '60', 'Read الفصل 60 again'])
  })
  it('goes on in order for somebody who meets it on the way, the second time too', () => {
    const chapters = library(withStraysInPlace(novel()))
    const notice = keyOf(chapters)
    expect(next(chapters, place('50'), readUpTo(50))![1]).toBe(notice)
    expect(next(chapters, place(notice), [...readUpTo(50), notice])).toEqual(['next', '51', 'Read الفصل 51'])
    // Everything was read once, the notice after 50 and before 51: this is the second time.
    expect(next(chapters, place(notice), [...readUpTo(50), notice, ...readUpTo(60).slice(5)])).toEqual(['next', '51', 'Read الفصل 51'])
    // Read out of turn, it takes nobody along.
    expect(next(chapters, place(notice), [...readUpTo(47), notice])).toEqual(['next', '48', 'Read الفصل 48'])
    expect(next(chapters, place('50'), [notice, ...readUpTo(50)])).toEqual(['next', '51', 'Read الفصل 51'])
    // Nothing else was read here: what stands behind it is all that can be said.
    expect(next(chapters, place(notice), [notice])).toEqual(['next', '51', 'Read الفصل 51'])
  })
  it('an extra without a day stays behind all chapters and is come to again and again', () => {
    const extra = { ...chapter(0), url: 'https://site.test/extra', title: 'قصة جانبية', number: null }
    const chapters = library([extra, ...novel(62).slice(1)])
    const key = keyOf(chapters)
    expect(chapters[chapters.length - 1].key).toBe(key)
    // It was read after 60, then 61 came. Whoever scrolls on into it once more still gets 62.
    for (const stopped of [place('61'), place(key)]) expect(next(chapters, stopped, [...readUpTo(60), key, '61'])).toEqual(['next', '62', 'Read الفصل 62'])
    for (const stopped of [place('62'), place(key)]) expect(next(chapters, stopped, [...readUpTo(60), key, '61', '62'])).toEqual(['done', '62', 'Read الفصل 62 again'])
    expect(next(chapters, place(key), [key])).toEqual(['done', key, 'Read قصة جانبية again'])
  })
  it('goes on behind a hole, however few chapters stand there', () => {
    // Four chapters far above the others, as where a site has the beginning and the newest: somebody read three and went on there.
    const chapters = webChapters([...plain(253, 250), ...plain(30, 1)]).map((entry) => ({ ...entry, pageCount: 40 }))
    expect(next(chapters, place('250'), ['1', '2', '3', '250'])![1]).toBe('251')
    expect(next(chapters, place('252'), ['1', '2', '3', '250', '251', '252'])![1]).toBe('253')
    expect(next(chapters, place('253'), ['1', '2', '3', '250', '251', '252', '253'])!.slice(0, 2)).toEqual(['done', '253'])
    expect(next(chapters, place('30'), chapters.slice(0, 30).map((entry) => entry.key))![1]).toBe('250')
  })
  it('a number that stayed at the end is not offered again after every new chapter', () => {
    const chapters = library(novel(62))
    const read = [...readUpTo(60), '99999', '61']
    expect(next(chapters, place('61'), read)).toEqual(['next', '62', 'Read الفصل 62'])
    expect(next(chapters, place('62'), [...read, '62'])).toEqual(['done', '62', 'Read الفصل 62 again'])
    // Nobody has read it yet.
    expect(next(chapters, place('62'), readUpTo(62))![1]).toBe('99999')
    // Somebody who only looked at the end is not sent to the beginning.
    expect(next(chapters, place('99999'), ['99999'])![0]).toBe('done')
  })
})
