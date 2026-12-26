/** The page of a work in the library: how its name is set, where its books stand, what its ruler and its plates say. */
import { describe, expect, it } from 'vitest'
import { widthOf } from '../src/renderer/src/home/day-page'
import { headOf } from '../src/renderer/src/site-work/name-lines'
import { plateOf, rowOf } from '../src/renderer/src/volumes/chapter-plate'
import { digitsAmong, printedOn } from '../src/renderer/src/volumes/printed-number'
import { rulerOf } from '../src/renderer/src/volumes/ruler-of'
import { BOOK, GAP, shapeOf, shelfHeight, shelfPage, shelfPlan, shelfStart, shelfWidth, usualShape } from '../src/renderer/src/volumes/shelf-plan'
import { byWhom, cameWords } from '../src/renderer/src/volumes/work-facts-line'
import { nextUp } from '../src/shared/next-up'
import type { Chapter, Progress, Series } from '../src/shared/types'
import { seriesVolumes } from '../src/shared/volumes'

const chapter = (number: number, more: Partial<Chapter> = {}): Chapter => ({ key: String(number), number, label: `Chapter ${number}`, file: `Chapter ${number}.cbz`, kind: 'zip', variants: [], ...more })
const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i)
const work = (chapters: Chapter[], more: Partial<Series> = {}): Series =>
  ({ id: 'w', title: 'Paper Moon', rootPath: 'D:/Manga/Paper Moon', volumeMap: null, spreadOffset: false, readingDirection: 'rtl', chapters, addedAt: 1, ...more })
const at = (chapterKey: string, page = 1): Progress => ({ chapterKey, page, variant: null, updatedAt: 1 })

describe('the name of a work', () => {
  const page = (window: number): number => window - 15 - (window <= 1000 ? 76 : 88) - 24 - Math.min(44, Math.max(20, window * 0.03))
  const set = (name: string, window: number, high: number, cover = false, more: { beside?: number; tall?: number } = {}) => headOf(name, { wide: page(window), window, high, ...more }, cover, widthOf)
  it('stands beside what belongs to it where it is short, and has the line to itself where it is long', () => {
    expect(set('Harbour', 1600, 1000).shape).toBe('beside')
    expect(set('The Lighthouse Keeper', 1600, 1000)).toMatchObject({ shape: 'wide', lines: ['The Lighthouse Keeper'] })
    expect(set('Harbour', 720, 560).shape).toBe('wide')
  })
  it('grows with the window and never leaves it', () => {
    expect(set('Harbour', 2560, 1400).size).toBeGreaterThan(set('Harbour', 1600, 1000).size * 1.3)
    for (const window of [720, 1100, 1600, 2560]) for (const name of ['Harbour', 'The Lighthouse Keeper Who Only Wanted to Go to Sleep', 'A', `${'Reincarnated '.repeat(30)}Again`]) for (const cover of [false, true]) {
      const { size, wide, lines } = set(name, window, 700, cover)
      expect(wide).toBeLessThanOrEqual(page(window) + 1)
      expect(size).toBeGreaterThanOrEqual(20)
      expect(lines.length).toBeLessThanOrEqual(window <= 940 ? 4 : 3)
    }
  })
  it('leaves so much beside it that everything there stands in one row', () => {
    for (const window of [1240, 1280, 1366, 1440, 1536, 1600, 1920]) {
      const { shape, wide } = set('Harbour', window, 768, false, { beside: 610 })
      if (shape === 'beside') expect(page(window) - wide, `${window}`).toBeGreaterThanOrEqual(610)
    }
    expect(set('Harbour', 1366, 768, false, { beside: 610 }).shape).toBe('beside')
  })
  it('of a light novel takes a line more in a narrow window, and stays large', () => {
    const long = 'The Lighthouse Keeper Who Was Asked to Look After Every Ship in the World and Only Wanted to Go to Sleep'
    expect(set(long, 720, 560)).toMatchObject({ lines: { length: 4 } })
    expect(set(long, 720, 560).size).toBeGreaterThan(28)
  })
  it('has the one cover of a work beside it, as high as its window allows', () => {
    expect(set('Harbour', 1600, 1000, true).cover).toBeLessThan(400)
    expect(set('Harbour', 1600, 1000, true, { tall: 560 }).cover).toBe(560)
    expect(set('Harbour', 1600, 1000, true, { tall: 560 }).wide).toBeLessThan(page(1600) - 560 * 0.69)
  })
  it('leaves no part of a name alone between two dashes, and begins no line with one', () =>
    expect(set('The Quiet Harbour Stories - Part 8 - Lanterns', 1600, 1000).lines).toEqual(['The Quiet Harbour Stories', 'Part 8 - Lanterns']))
})

describe('the shelf', () => {
  const shapes = Array.from({ length: 40 }, () => 0.7)
  it('is as high as the window allows', () => expect([shelfHeight({ wide: 720, high: 560 }), shelfHeight({ wide: 1600, high: 1000 }), shelfHeight({ wide: 2560, high: 1400 })]).toEqual([220, 350, 486]))
  it('has the chosen book large, and the red line before the one its reader is in', () => {
    const { books, line } = shelfPlan(shapes, 5, 5, 350)
    expect([books[4].high, books[5].high]).toEqual([273, 350])
    expect(line).toBe(books[4].left + books[4].wide + 2 * GAP)
    // Its head leans over to the right by 59 px, and does not touch the book there.
    expect(books[5].left).toBeGreaterThan(line! + 12 + 59)
    expect(books[6].left).toBe(books[5].left + books[5].wide + GAP)
  })
  it('has no line before the first page, one at the very front, and one behind all once they are read', () => {
    const { line, books } = shelfPlan(shapes, 0, null, 350)
    expect([line, books[0].left]).toEqual([null, 0])
    expect(shelfPlan(shapes, 0, 0, 350).line).toBe(0)
    const all = shelfPlan(shapes, 39, 40, 350), last = all.books[39]
    expect(all.line).toBeGreaterThan(last.left + last.wide)
    expect(all.wide).toBeGreaterThan(all.line! + 12)
  })
  it('begins with a whole book, and has the chosen one in sight', () => {
    for (const view of [560, 900, 1400, 2300]) for (const chosen of [0, 1, 7, 20, 38, 39]) for (const here of [null, 0, 7, 21, 40]) {
      const plan = shelfPlan(shapes, chosen, here, 300), from = shelfStart(plan, chosen, view), book = plan.books[chosen]
      expect([...plan.books.map(({ left }) => left), plan.line, 0]).toContain(from)
      expect(book.left).toBeGreaterThanOrEqual(from)
      expect(book.left + book.wide).toBeLessThanOrEqual(from + view)
      expect(from + view).toBeLessThanOrEqual(shelfWidth(plan, view))
    }
  })
  it('stays where it is when all of it can be seen', () => { const plan = shelfPlan([0.7, 0.7], 1, 1, 300); expect([shelfStart(plan, 1, 1400), shelfWidth(plan, 1400)]).toEqual([0, 1400]) })
  it('turns by pages, on and back, to its ends', () => {
    const plan = shelfPlan(shapes, 0, null, 300)
    let from = 0
    for (let turn = 0; turn < 30; turn++) from = shelfPage(plan, from, 1000, 1)
    expect(from + 1000).toBe(shelfWidth(plan, 1000))
    for (let turn = 0; turn < 30; turn++) from = shelfPage(plan, from, 1000, -1)
    expect(from).toBe(0)
  })
  it('gives a cover that was never seen the place its neighbours have', () => {
    expect([usualShape([null, 0.65, 0.66, null, 0.65]), usualShape([null])]).toEqual([0.65, BOOK])
    expect([shapeOf(700, 1000), shapeOf(800, 9000), shapeOf(1600, 1100)]).toEqual([0.7, BOOK, 0.86])
  })
})

describe('what is printed large on a part without a cover', () => {
  const parts = (more: Partial<Series>) => { const series = work(range(5, 23).map((n) => chapter(n)), more); return seriesVolumes(series).map((volume) => printedOn(series, volume)) }
  it('is the number of a volume, with its chapters under it', () =>
    expect(parts({ workKind: { kind: 'manga', from: 'you' }, web: { sourceId: 'hazelwood', url: 'https://hazelwood.example/manga/a', thumbnail: null, shelved: true, checkedAt: 1 } })).toEqual([{ large: '1', small: '5 to 10' }, { large: '2', small: '11 to 20' }, { large: '3', small: '21 to 23' }]))
  it('is the first chapter where no book holds them: which is the last one stands over it', () =>
    expect(parts({ workKind: { kind: 'manhwa', from: 'you' }, web: { sourceId: 'hazelwood', url: 'https://hazelwood.example/manga/a', thumbnail: null, shelved: true, checkedAt: 1 } })).toEqual([{ large: '5', small: null }, { large: '11', small: null }, { large: '21', small: null }]))
  it('says the one chapter of a volume, and nothing under a volume that is one file', () => {
    const last = work([...range(1, 10), 11].map((n) => chapter(n)), { workKind: { kind: 'manga', from: 'you' } }), files = work([1, 2].map((n) => chapter(n, { label: `Volume ${n}` })))
    expect([printedOn(last, seriesVolumes(last)[1]), printedOn(files, seriesVolumes(files)[1])]).toEqual([{ large: '2', small: '11' }, { large: '2', small: null }])
  })
  it('stands in the same size where it has as many digits', () => {
    const size = digitsAmong(['1', '11', '31', '88', '101', '444'])
    expect(new Set(['1', '11', '31', '88'].map(size)).size).toBe(1)
    expect(size('444')).toBe(size('101'))
    for (const number of ['1', '88', '444']) expect(size(number) * widthOf(number)).toBeLessThanOrEqual(0.841)
    expect(size('444')).toBeLessThan(size('88'))
  })
  it('is nothing where no chapter has a number', () => {
    const series = work([chapter(Number.NaN, { label: 'Rain', key: 'a' }), chapter(Number.NaN, { label: 'Snow', key: 'b' })], { workKind: { kind: 'manhwa', from: 'you' } })
    expect(printedOn(series, seriesVolumes(series)[0])).toBeNull()
  })
})

describe('the ruler of a work', () => {
  const ruler = (series: Series, place?: Progress, read: string[] = []) => { const set = new Set(read); return rulerOf(series, seriesVolumes(series), nextUp(series, place, set), set) }
  it('shows what is missing in between, and before the first chapter', () => {
    const { chapters, keys } = ruler(work([...range(4, 15), ...range(17, 20)].map((n) => chapter(n))))
    expect(chapters.filter(({ here }) => !here).map(({ name }) => name)).toEqual(['1', '2', '3', '16'])
    expect([keys[0], keys[3], keys[15]]).toEqual([null, '4', null])
  })
  it('sees a chapter that is there in pieces, and misses one that only has a half after it', () =>
    expect(ruler(work([1, 2.1, 2.2, 3, 5.5, 6].map((n) => chapter(n)))).chapters.filter(({ here }) => !here).map(({ name }) => name)).toEqual(['4', '5']))
  it('sees no gap where a webtoon begins again, where a site counts by dates, and between volumes', () => {
    const missing = (chapters: Chapter[]) => ruler(work(chapters)).chapters.filter(({ here }) => !here).length
    expect(missing([...range(1, 5), ...range(1, 5)].map((n, i) => chapter(n, { key: `c${i}` })))).toBe(0)
    expect(missing([1, 2, 20240105, 20240112].map((n) => chapter(n)))).toBe(0)
    expect(missing([1, 4].map((n) => chapter(n, { label: `Volume ${n}` })))).toBe(0)
  })
  it('has the red line where reading stopped', () => {
    const series = work(range(1, 20).map((n) => chapter(n, { pageCount: 10 })))
    expect(ruler(series).place).toBeNull()
    expect(ruler(series, at('5', 5), ['1', '2', '3', '4']).place).toEqual({ index: 4, inside: 0.5 })
    expect(ruler(series, at('5', 10), ['5']).place).toEqual({ index: 4, inside: 1 })
    expect(ruler(series, at('20', 10), range(1, 20).map(String)).place).toEqual({ index: 19, inside: 1 })
  })
  it('counts what lies behind the reader as read, marked or not', () => {
    const { chapters } = ruler(work([...range(1, 5), ...range(7, 12)].map((n) => chapter(n))), at('9'), ['9', '12'])
    expect(chapters.map(({ name, here, read }) => (here ? (read ? name : '-') : '?')).join(' ')).toBe('1 2 3 4 5 ? 7 8 9 - - 12')
  })
  it('knows its volumes, and parts that are none', () => {
    const manga = ruler(work(range(1, 20).map((n) => chapter(n)), { volumeMap: [9, 11], volumeMapSource: 'manual' }))
    expect(manga.volumes).toEqual([{ name: '1', from: 0, to: 8 }, { name: '2', from: 9, to: 19 }])
    expect([manga.volumeAt(8), manga.volumeAt(9)]).toEqual([0, 1])
    const strip = ruler(work(range(1, 25).map((n) => chapter(n)), { workKind: { kind: 'manhwa', from: 'you' } }))
    expect(strip.volumes.map(({ name, isPart }) => [name, isPart])).toEqual([['1', true], ['11', true], ['21', true]])
  })
})

describe('the plate of a chapter', () => {
  it.each([
    ['Chapter 307', { before: 'Chapter', number: '307', name: '' }],
    ['Chapter 10.5: Rain', { before: 'Chapter', number: '10.5', name: 'Rain' }],
    ['Chapter 0A', { before: 'Chapter', number: '0A', name: '' }],
    ['Volume 3', { before: 'Volume', number: '3', name: '' }],
    ['Extra: The Harbour', { before: '', number: null, name: 'Extra: The Harbour' }]
  ])('%s', (label, plate) => expect(plateOf({ label })).toEqual(plate))
  it.each([
    ['الفصل 86: الحقول', 86, 'الحقول'], ['86 - الحقول', 86, 'الحقول'], ['الفصل ٨٦', 86, ''], ['Chapter 12', 12, ''], ['100 Years Later', 5, '100 Years Later'], ['Prologue', Number.NaN, 'Prologue']
  ])('in a list: %s', (label, number, name) => expect(rowOf({ label, number, kind: 'text', file: 'https://larkspur.example/a/1' })).toMatchObject({ number: Number.isNaN(number) ? null : String(number), name }))
  it.each([
    ['Chapter 1: Rain', 15, '1', 'Rain'], ['Prologue', 0.01, null, 'Prologue'], ['The Letter', 3, null, 'The Letter'], ['Chapter 7', 7, '7', '']
  ])('in a book, where its place in the row is no number: %s', (label, number, large, name) => expect(rowOf({ label, number, kind: 'text', file: 'Winter.epub#1' })).toMatchObject({ number: large, name }))
})

describe('when the last chapter came', () => {
  const now = new Date(2026, 6, 15, 12).getTime(), day = 86_400_000
  it.each([[0, 'today'], [1, 'yesterday'], [3, 'on Sunday'], [20, 'in June'], [300, 'in September 2025']] as const)('%i days ago', (days, words) => expect(cameWords(now - days * day, now)).toBe(words))
})

describe('by whom a work is', () => {
  const by = (roles: [string, string][], startYear: number | null, status: string | null): string => byWhom({ staff: roles.map(([name, role]) => ({ name, role })), startYear, status })
  it.each([
    [[['Aoi Mori', 'Story & Art']], 1989, 'RELEASING', 'Aoi Mori, since 1989'],
    [[['Aoi Mori', 'Story'], ['Ren Kato', 'Art'], ['Yu Abe', 'Lettering']], 2016, 'FINISHED', 'Aoi Mori and Ren Kato, 2016'],
    [[['Yu Abe', 'Translator']], null, null, 'Yu Abe'], [[], 2016, 'FINISHED', '2016'], [[], null, null, '']
  ] as [[string, string][], number | null, string | null, string][])('%#', (roles, year, status, words) => expect(by(roles, year, status)).toBe(words))
})
