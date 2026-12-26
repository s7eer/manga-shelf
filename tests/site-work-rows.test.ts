/** What the list of chapters on the page of a work shows, and the words over it. */
import { describe, expect, it } from 'vitest'
import { lineOf, readUpTo, standingOf, type LineChapter, type Standing } from '../src/renderer/src/site-work/chapter-line'
import { allRows, dayOfChapter, headingOf, rowsAround, rowsFound, type ListRow, type ListView } from '../src/renderer/src/site-work/chapter-rows'
import type { SourceChapter } from '../src/shared/sources'
import type { Chapter } from '../src/shared/types'

const NOW = new Date(2026, 11, 20, 20, 0).getTime()
const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i)
const chapters = (numbers: number[], more: (number: number) => Partial<SourceChapter> = () => ({})): SourceChapter[] => numbers.map((number) => ({ url: `https://a.test/${number}`, title: `${number} - The name of ${number}`, number, dateText: null, ...more(number) }))
/** A work whose reader stands at a chapter: at its end, or inside it. */
function facts(own: SourceChapter[], at: { read?: number; page?: number } = {}, last = 0): { line: readonly LineChapter[]; standing: Standing | null } {
  const line = lineOf(own, { last })
  const series = { title: 'x', chapters: own.map(({ number, url }): Chapter => ({ key: String(number), number: number!, label: `Chapter ${number}`, file: url, variants: [], pageCount: 20 })) }
  if (at.read === undefined) return { line, standing: standingOf({ series, progress: undefined, read: new Set() }, line) }
  const read = new Set(own.flatMap(({ number }) => (number! < at.read! || (number === at.read && !at.page) ? [String(number)] : [])))
  const standing = standingOf({ series, progress: { chapterKey: String(at.read), page: at.page ?? 20, variant: null, updatedAt: 1 }, read }, line)
  return { line: readUpTo(line, standing?.place ?? null), standing }
}
/** "287r 288r 289r | 290> 291?": r = read, > = next, ? = covered, (1-126) = not here. */
const said = (rows: ListRow[]): string => rows.map((row) => (row.kind === 'place' ? '|' : row.kind === 'anime' ? '!' : row.kind === 'volume' ? `[${row.name}]` : row.kind === 'gap' ? `(${row.first === row.last ? row.first : `${row.first}-${row.last}`})` : `${row.number ?? row.name}${row.isRead ? 'r' : ''}${row.isNext ? '>' : ''}${row.isCovered ? '?' : ''}`)).join(' ')
const shown = ({ rows, hidden }: ListView): string => `${hidden.before} ... ${said(rows)} ... ${hidden.after}`

describe('the chapters around the place', () => {
  it('are a few that were read, the red line, the next one, and all that came', () =>
    expect(shown(rowsAround(facts(chapters(range(127, 291)), { read: 289 }), null))).toBe('160 ... 287r 288r 289r | 290> 291? ... 0'))
  it('are not all of them for somebody far behind', () =>
    expect(shown(rowsAround(facts(chapters(range(127, 291)), { read: 240 }), null))).toBe('111 ... 238r 239r 240r | 241> 242? 243? 244? 245? 246? 247? ... 44'))
  it('stand under the line when one of them was begun', () =>
    expect(shown(rowsAround(facts(chapters(range(1, 6)), { read: 5, page: 2 }), null))).toBe('0 ... 1r 2r 3r 4r | 5> 6? ... 0'))
  it('at the beginning need no line: the words over them say it, unless it is read on another site', () => {
    const begun = facts(chapters(range(5, 23)), { read: 5, page: 2 })
    expect(shown(rowsAround(begun, null))).toBe('0 ... (1-4) 5> 6? 7? 8? 9? 10? 11? ... 12')
    expect(shown(rowsAround({ ...begun, isElsewhere: true }, null))).toMatch(/^0 \.\.\. \(1-4\) \| 5>/)
  })
  it('are the first ones of a work nobody opened, with their names', () => {
    expect(shown(rowsAround(facts(chapters(range(1, 78)), {}, 327), null))).toBe('0 ... 1 2 3 4 5 6 7 8 ... 70')
    expect(shown(rowsAround(facts(chapters(range(127, 291))), null))).toBe('0 ... (1-126) 127 128 129 130 131 132 133 134 ... 157')
  })
  it('end with what other sites have more', () =>
    expect(shown(rowsAround(facts(chapters(range(1, 78)), { read: 78 }, 327), null))).toBe('75 ... 76r 77r 78r | (79-327) ... 0'))
  it('a short list is shown whole, and one that would be left alone as well', () => {
    expect(shown(rowsAround(facts(chapters(range(1, 9))), null))).toBe('0 ... 1 2 3 4 5 6 7 8 9? ... 0')
    expect(shown(rowsAround(facts(chapters(range(1, 20)), { read: 7 }), null))).toBe('4 ... 5r 6r 7r | 8> 9? 10? 11? 12? 13? 14? ... 6')
    expect(shown(rowsAround(facts(chapters(range(1, 15)), { read: 7 }), null))).toBe('4 ... 5r 6r 7r | 8> 9? 10? 11? 12? 13? 14? 15? ... 0')
  })
})

describe('the chapters around one that was asked for', () => {
  const at = facts(chapters([...range(1, 15), ...range(17, 60)]), { read: 20 })
  const around = (name: string): string => shown(rowsAround(at, at.line.findIndex((entry) => entry.name === name)))
  it('stand on both sides of it', () => expect(around('40')).toBe('35 ... 37? 38? 39? 40? 41? 42? 43? 44? 45? 46? ... 14'))
  it('or of the gap it lies in', () => expect(around('16')).toBe('12 ... 13r 14r 15r (16) 17r 18r 19r 20r | 21> 22? ... 38'))
  it('at the edges there are fewer', () => { expect(around('1')).toMatch(/^0 \.\.\. 1r 2r/); expect(around('60')).toBe('55 ... 57? 58? 59? 60? ... 0') })
})

describe('all chapters', () => {
  const own = chapters(range(1, 6), (number) => ({ volume: number < 4 ? 'Volume 1' : 'Volume 2' }))
  it('stand under their volumes, also the newest first', () => {
    expect(said(allRows(facts(own, { read: 2 })))).toBe('[Volume 1] 1r 2r | 3> [Volume 2] 4? 5? 6?')
    expect(said(allRows(facts(own, { read: 2 }), true))).toBe('[Volume 2] 6? 5? 4? [Volume 1] 3> | 2r 1r')
  })
  it('thousands of them take no time', () => {
    const many = facts(chapters(range(1, 5000)), { read: 2500 }), start = performance.now()
    expect(allRows(many)).toHaveLength(5001)
    expect(performance.now() - start).toBeLessThan(250)
  })
})

describe('looking for a chapter', () => {
  const at = facts(chapters([...range(1, 15), ...range(17, 130)], (number) => (number === 12 ? { title: '12 - الصف الأول' } : { volume: number > 100 ? 'Volume 9' : undefined })), { read: 20 })
  const found = (typed: string) => said(rowsFound(at, typed))
  it('goes by its number, the very one first', () => expect(found('12')).toBe('12r 120? 121? 122? 123? 124? 125? 126? 127? 128? 129?'))
  it('by its name, however it is written', () => { expect(found('الصف الاول')).toBe('12r'); expect(found('name of 30')).toBe('30?') })
  it('by its volume', () => expect(found('vol 9')).toBe('[Volume 9]'))
  it('and says where one is missing', () => expect(found('16')).toBe('(16)'))
  it('finds nothing for nothing', () => expect([found(' '), found('zzz')]).toEqual(['', '']))
})

describe('the words over the list', () => {
  const heading = (own: SourceChapter[], at: { read?: number; page?: number } = {}, readAt = NOW - 5 * 86_400_000, news: string[] = []) => {
    const { title, small } = headingOf({ ...facts(own, at), readAt, now: NOW, news: new Set(news.map((n) => `https://a.test/${n}`)) })
    return `${title} | ${small}`
  }
  const dated = (days: Record<number, string>) => chapters(range(1, 20), (number) => ({ dateText: days[number] ?? '2026-01-05' }))
  it('say what came since the reader was there', () => expect(heading(dated({ 19: '2026-12-17', 20: '2026-12-18T09:00:00Z' }), { read: 18 })).toBe('2 new for you | 20 came 2 days ago'))
  it('or how far there is to go', () => expect(heading(dated({ 20: '2026-12-20' }), { read: 8 })).toBe('12 ahead of you | 20 came today'))
  it('go by what the app saw where a site prints no dates', () => {
    expect(heading(chapters(range(1, 20)), { read: 18 }, NOW, ['19', '20'])).toBe('2 new for you | null')
    expect(heading(chapters(range(1, 20)), { read: 18 })).toBe('2 ahead of you | null')
  })
  it('a chapter that is locked is no news', () => expect(heading(chapters(range(1, 20), (number) => ({ dateText: number === 20 ? '2026-12-20' : '2026-12-01', ...(number === 20 ? { locked: true as const } : {}) })), { read: 19 })).toBe('All read | 19 came on 1 Dec'))
  it('count the chapters of a work nobody opened', () => { expect(heading(dated({ 20: '2024-11-21' }))).toBe('20 chapters | 20 came in Nov 2024'); expect(heading(chapters([1]))).toBe('1 chapter | null') })
  it('say that one is at the beginning, or in the newest', () => {
    expect(heading(chapters(range(5, 23)), { read: 5, page: 2 })).toBe('You are at the beginning | Chapter 5, page 2 of 20')
    expect(heading(chapters(range(5, 23)), { read: 23, page: 2 })).toBe('You are at the newest | null')
    // A prologue has no number.
    const own = chapters(range(0, 9), (number) => (number === 0 ? { title: 'Prologue: the lamp', number: null } : {}))
    const line = lineOf(own), series = { title: 'x', chapters: own.map(({ url }, i): Chapter => ({ key: String(i), number: i, label: `Chapter ${i}`, file: url, variants: [], pageCount: 20 })) }
    const standing = standingOf({ series, progress: { chapterKey: '0', page: 2, variant: null, updatedAt: 1 }, read: new Set() }, line)
    expect(headingOf({ line, standing, readAt: 0, now: NOW, news: new Set() })).toEqual({ title: 'You are at the beginning', small: 'Prologue, page 2 of 20' })
  })
  it('a site without a chapter says so', () => expect(heading([])).toBe('No chapters yet | null'))
})

it('days are said as people say them', () =>
  expect(['2026-12-20', '2026-12-19', '2026-12-17', '2026-12-09', '2024-11-21', 'منذ ساعتين', 'soon', null].map((dateText) => dayOfChapter({ dateText }, NOW))).toEqual(['Today', 'Yesterday', '3 days ago', '9 Dec', '21 Nov 2024', 'Today', 'soon', '']))
