import { describe, expect, it } from 'vitest'
import { newsAmong, newsAtTheEnd, withChapters, withHonestNews, withNews, withoutNews } from '../src/shared/news'
import { markChapters, unmarkChapters } from '../src/shared/marks'
import { emptyLibrary, type Chapter, type Library, type Series } from '../src/shared/types'

const DAY = 24 * 60 * 60_000
const chapter = (number: number, more: Partial<Chapter> = {}): Chapter => ({ key: String(number), number, label: `Chapter ${number}`, file: `Chapter ${number}.cbz`, kind: 'zip', variants: [], ...more })
const numbers = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, index) => from + index)
const keys = (from: number, to: number): string[] => numbers(from, to).map(String)
const series = (chapters: Chapter[], more: Partial<Series> = {}): Series => ({
  id: 'work', title: 'Work', rootPath: 'E:\\Downloads\\Work', volumeMap: null, spreadOffset: false, readingDirection: 'rtl', chapters, addedAt: 1000, ...more
})
const inFolder = (number: number): Chapter => chapter(number, { absolutePath: `E:\\Downloads\\Work\\Chapter ${number}.cbz` })
const libraryOf = (entry: Series, more: Partial<Library> = {}): Library => ({ ...emptyLibrary(), series: [entry], ...more })

describe('which chapters are new', () => {
  const work = series(numbers(1, 3).map((number) => chapter(number)), { addedAt: 10 * DAY })

  it('takes what arrives in the work’s own folder on its first day as the work itself', () => {
    expect(newsAmong(work, [inFolder(4), chapter(5)], 10 * DAY + 7 * 60_000)).toEqual([])
    expect(newsAmong(work, [inFolder(4), chapter(5)], 12 * DAY)).toEqual(['4', '5'])
  })

  it('calls a chapter from somewhere else new at once: the work was complete when it was added', () => {
    expect(newsAmong(work, [chapter(4, { absolutePath: 'F:/Other/Work/Ch. 4.cbz' })], 10 * DAY + 1000)).toEqual(['4'])
    // A folder that only begins like the work's own is another one.
    expect(newsAmong(work, [chapter(4, { absolutePath: 'E:\\Downloads\\Work v2\\Ch. 4.cbz' })], 10 * DAY + 1000)).toEqual(['4'])
  })

  it('marks them in reading order and remembers when', () => {
    const marked = withNews(series(numbers(1, 12).map((number) => chapter(number)), { newChapters: ['11'] }), ['12', '10'], 5 * DAY)
    expect(marked.newChapters).toEqual(['10', '11', '12'])
    expect(marked.chaptersAt).toBe(5 * DAY)
    expect(withoutNews(marked, new Set(['10', '11'])).newChapters).toEqual(['12'])
    const none = withoutNews(marked, new Set(['10', '11', '12']))
    expect('newChapters' in none).toBe(false)
    expect(withoutNews(none, new Set(['12']))).toBe(none)
    expect(withNews(marked, [], 6 * DAY)).toBe(marked)
  })

  it('knows a chapter again by its number or by its file', () => {
    const old = series([chapter(1), chapter(2, { file: 'old name.cbz' })], { addedAt: 0 })
    const renamed = [chapter(1, { key: '1~2' }), chapter(2, { file: 'new name.cbz' }), chapter(3)]
    expect(withChapters(old, renamed, 5 * DAY)).toMatchObject({ newChapters: ['3'], chaptersAt: 5 * DAY })
    expect(withChapters(old, renamed.slice(0, 2), 5 * DAY).newChapters).toBeUndefined()
  })

  it('counts on a site only what came after the last chapter that was known', () => {
    const list = ['0A', '0B', '1', '2', '3', '4'].map((key) => ({ key }))
    expect(newsAtTheEnd(list, ['4'])).toEqual(['4'])
    // The beginning of the story turned up later: missing before, not new.
    expect(newsAtTheEnd(list, ['0B'])).toEqual([])
    expect(newsAtTheEnd(list, ['0B', '3', '4'])).toEqual(['3', '4'])
    // 20 chapters were shown at first, and now all 220: the list was cut short.
    const long = numbers(1, 220).map((key) => ({ key: String(key) }))
    expect(newsAtTheEnd(long, keys(21, 220))).toEqual([])
    // A young work with one chapter does get two more.
    expect(newsAtTheEnd(long.slice(0, 3), ['2', '3'])).toEqual(['2', '3'])
  })
})

describe('a library from 1.9.3', () => {
  it('no longer calls the first import new: 90 of 93 written one by one', () => {
    const chapters = [chapter(1), chapter(2), ...numbers(3, 93).map(inFolder)]
    const old = libraryOf(series(chapters, { newChapters: keys(4, 93) }))
    const opened = withHonestNews(old)
    expect(opened.series[0].newChapters).toBeUndefined()
    expect(withHonestNews(opened)).toBe(opened)
  })

  it('also when most of them were opened since, and when a scan has rewritten their places', () => {
    const oneByOne = series([chapter(1), chapter(2), ...numbers(3, 93).map(inFolder)], { newChapters: keys(70, 93) })
    expect(withHonestNews(libraryOf(oneByOne)).series[0].newChapters).toBeUndefined()
    const rescanned = series(numbers(1, 93).map((number) => chapter(number)), { newChapters: keys(4, 93) })
    expect(withHonestNews(libraryOf(rescanned)).series[0].newChapters).toBeUndefined()
  })

  it('keeps what really came later, and every mark made since', () => {
    const later = libraryOf(series(numbers(1, 40).map((number) => chapter(number)), { newChapters: ['39', '40'] }))
    expect(withHonestNews(later)).toBe(later)
    const marked = libraryOf(series([chapter(1), inFolder(2), inFolder(3)], { newChapters: ['2', '3'], chaptersAt: 9 }))
    expect(withHonestNews(marked)).toBe(marked)
  })

  it('never calls a chapter new that was read', () => {
    const read = libraryOf(series(numbers(1, 40).map((number) => chapter(number)), { newChapters: ['39', '40'] }), { read: { work: ['39'] } })
    expect(withHonestNews(read).series[0].newChapters).toEqual(['40'])
  })
})

describe('marking chapters by hand', () => {
  const work = series(numbers(1, 10).map((number) => chapter(number, { pageCount: 20 })), { newChapters: ['3', '9'], chaptersAt: 5 })
  const place = { chapterKey: '3', page: 7, variant: 'color', updatedAt: 50 }
  const library = libraryOf(work, { progress: { work: place }, read: { work: ['2'] } })

  it('marks up to a chapter, moves the place to its end and takes the new marks away', () => {
    const marked = markChapters(library, 'work', keys(1, 5), true)
    expect(marked.read.work).toEqual(['2', '1', '3', '4', '5'])
    expect(marked.progress.work).toEqual({ chapterKey: '5', page: 20, variant: null, updatedAt: 50 })
    expect(marked.series[0].newChapters).toEqual(['9'])
    expect(library.read.work).toEqual(['2'])
  })

  it('leaves the place alone when it lies elsewhere, and makes none up', () => {
    expect(markChapters(library, 'work', ['8'], true).progress.work).toBe(place)
    expect(markChapters({ ...library, progress: {} }, 'work', ['8'], true).progress).toEqual({})
  })

  it('brings the place back to the first chapter that is not read any more', () => {
    const read = markChapters(library, 'work', keys(1, 10), true)
    const back = markChapters(read, 'work', keys(4, 10), false)
    expect(back.read.work).toEqual(['2', '1', '3'])
    expect(back.progress.work).toEqual({ chapterKey: '4', page: 1, variant: null, updatedAt: 50 })
    expect(markChapters(back, 'work', keys(1, 3), false).read).toEqual({})
  })

  it('does nothing for chapters or works that are not there', () => {
    expect(markChapters(library, 'work', ['99'], true)).toBe(library)
    expect(markChapters(library, 'other', ['1'], true)).toBe(library)
  })

  it('takes it all back, but not what was read since then', () => {
    const marked = markChapters(library, 'work', keys(1, 5), true)
    const back = unmarkChapters(marked, 'work', library, marked)
    expect(back.read).toEqual(library.read)
    expect(back.progress).toEqual(library.progress)
    expect(back.series[0].newChapters).toEqual(['3', '9'])
    const readOn = { ...marked, progress: { work: { chapterKey: '6', page: 4, variant: null, updatedAt: 99 } } }
    expect(unmarkChapters(readOn, 'work', library, marked).progress.work.chapterKey).toBe('6')
    const fresh = { ...library, read: {} }
    expect(unmarkChapters(markChapters(fresh, 'work', ['1'], true), 'work', fresh, markChapters(fresh, 'work', ['1'], true)).read).toEqual({})
  })
})
