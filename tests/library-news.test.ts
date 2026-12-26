import { describe, expect, it } from 'vitest'
import { rememberAway } from '../src/shared/away-chapters'
import { newCount, newsAmong, withChapters, withHonestNews, withNews, withoutNews, withoutReadNews } from '../src/shared/news'
import { markChapters, unmarkChapters } from '../src/shared/marks'
import type { NewChapter } from '../src/shared/new-chapters'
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

  it('does not take the year after a clock that stood ahead for its first day', () => {
    expect(newsAmong({ ...work, addedAt: 375 * DAY }, [inFolder(4)], 12 * DAY)).toEqual(['4'])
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
})

describe('chapters whose files were away for a while', () => {
  const all = numbers(1, 12).map((number) => chapter(number))
  const extra = chapter(Number.NaN, { key: 'Extra', label: 'Extra', file: 'Extra.cbz' })
  /** The folder is looked at when these files lie in it, long after the work was added. */
  const look = (work: Series, files: Chapter[]): Series => rememberAway(work, (known) => withChapters(known, files, 40 * DAY))

  it('are no news when they come back, one by one or all at once', () => {
    let now = series([...all, extra], { addedAt: 10 * DAY })
    for (let count = 1; count <= 12; count++) now = look(now, all.slice(0, count))
    now = look(now, [...all, extra])
    expect([now.chapters.length, newCount(now), 'newChapters' in now]).toEqual([13, 0, false])
    const moved = look(look(now, all.slice(8)), all)
    expect(newCount(moved)).toBe(0)
    // What comes after them is new, also while some are still away.
    expect(look(look(now, all.slice(0, 5)), [...all.slice(0, 5), chapter(13)]).newChapters).toEqual(['13'])
  })

  it('are none either when a downloader brings them back', () => {
    const half = look(series(all, { addedAt: 10 * DAY }), all.slice(0, 6))
    expect(newCount(withChapters(half, [...half.chapters, ...numbers(7, 12).map(inFolder), inFolder(13)], 40 * DAY))).toBe(1)
  })

  it('count as new again only when nobody had opened them', () => {
    const arrived = look(series(all, { addedAt: 10 * DAY }), [...all, chapter(13), chapter(14)])
    expect(newCount(arrived)).toBe(2)
    const gone = look(arrived, [...all, chapter(14)])
    expect(newCount(gone)).toBe(1)
    expect(newCount(look(gone, [...all, chapter(14), chapter(15)]))).toBe(2)
    expect(newCount(look(gone, [...all, chapter(13), chapter(14)]))).toBe(2)
    const opened = withoutNews(arrived, new Set(['13']))
    expect(newCount(look(look(opened, all), [...all, chapter(13), chapter(14)]))).toBe(1)
  })

  it('leave no mark behind when nothing waits for them', () => {
    const left = libraryOf(series(all, { newChapters: ['12', '30', '31'], chaptersAt: 9, away: [chapter(30)] }))
    expect(newCount(left.series[0])).toBe(1)
    expect(withHonestNews(left).series[0].newChapters).toEqual(['12', '30'])
  })

  it('are never new once they were read', () => {
    const back = withChapters(series(all.slice(0, 3), { addedAt: 0 }), all, 40 * DAY)
    expect(withoutReadNews(back, keys(1, 11)).newChapters).toEqual(['12'])
    expect(withoutReadNews(back, [])).toBe(back)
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

  it('takes a chapter of a site out of the new ones as well: the side and Home count those', () => {
    const news = (number: number, title = `Chapter ${number}`, more: Partial<NewChapter> = {}): NewChapter => ({ sourceId: 'hazelwood', work: 'https://site.test/w', workTitle: 'Work', thumbnail: null, url: `https://site.test/w/${number}`, title, seenAt: 5, ...more })
    const site = series(numbers(1, 10).map((number) => chapter(number, { file: `https://site.test/w/${number}` })), { web: { sourceId: 'hazelwood', url: 'https://site.test/w', thumbnail: null, shelved: true, checkedAt: 1 } })
    const before = libraryOf(site, { news: [news(10), news(9), news(8, 'Chapter 8', { opened: true })] })
    const open = (library: Library): string[] => library.news.filter((entry) => !entry.opened).map((entry) => entry.title)
    const marked = markChapters(before, 'work', keys(1, 9), true)
    expect(open(marked)).toEqual(['Chapter 10'])
    // Marked as not read it is not news again, and Undo puts back what was there.
    expect(open(markChapters(marked, 'work', keys(1, 9), false))).toEqual(['Chapter 10'])
    expect(unmarkChapters(marked, 'work', before, marked).news).toEqual(before.news)
    expect(markChapters(before, 'work', ['1'], true).news).toBe(before.news)
    // The same work as a folder knows its chapters by number. A season, a novel, or another work is not meant.
    const inFolder = libraryOf(series(numbers(1, 10).map((number) => chapter(number)), { title: 'WORK!' }), { news: [news(9), news(8, 'S2 - Chapter 8'), news(7, 'Chapter 7', { novel: true }), news(6, 'Chapter 6', { workTitle: 'Other' })] })
    expect(open(markChapters(inFolder, 'work', keys(1, 10), true))).toEqual(['S2 - Chapter 8', 'Chapter 7', 'Chapter 6'])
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

  it('leaves a chapter that was finished, and one that arrived, while the notice was there', () => {
    const marked = markChapters(library, 'work', keys(1, 5), true)
    const since = { ...marked, read: { work: [...marked.read.work, '6'] }, series: [withChapters(marked.series[0], [...work.chapters, chapter(11)], 40 * DAY)] }
    const back = unmarkChapters(since, 'work', library, marked)
    expect(back.read.work).toEqual(['2', '6'])
    expect(back.series[0].newChapters).toEqual(['3', '9', '11'])
    // The marked chapter was read to its end meanwhile, page by page: that is no mark of ours to take back twice.
    const cleared = markChapters(library, 'work', ['2'], false)
    expect(unmarkChapters(cleared, 'work', library, cleared).read).toEqual(library.read)
    // The work itself was removed meanwhile.
    const without = { ...cleared, series: [], read: {} }
    expect(unmarkChapters(without, 'work', library, cleared)).toBe(without)
  })

  it('takes the other place along like the place itself, while it leads somewhere else', () => {
    const again = { ...place, other: { chapterKey: '8', page: 4, variant: null } }
    const reading = { ...library, progress: { work: again } }
    const after = (some: string[], read: boolean) => markChapters(reading, 'work', some, read).progress.work
    // The chapters that are read again are marked up to here: the way back leads to the same page.
    expect(after(keys(1, 5), true)).toEqual({ chapterKey: '5', page: 20, variant: null, updatedAt: 50, other: again.other })
    // Its own chapter alone: it was finished, so the one after it comes next there.
    expect(after(['8'], true)).toEqual({ ...again, other: { chapterKey: '8', page: 20, variant: null } })
    // Everything up to it and beyond: nothing lies further on than the place.
    expect(after(keys(1, 9), true)).toEqual({ chapterKey: '9', page: 20, variant: null, updatedAt: 50 })
    expect(after(keys(3, 10), false)).toEqual({ chapterKey: '3', page: 1, variant: null, updatedAt: 50 })
    expect(after(['1'], true)).toBe(again)
    const marked = markChapters(reading, 'work', ['8'], true)
    expect(unmarkChapters(marked, 'work', reading, marked).progress.work).toEqual(again)
  })

  it('leaves another place behind it alone, until a mark is set on that one', () => {
    // Skipped from chapter 2 to 8, and that was read for more than a minute.
    const ahead = { chapterKey: '8', page: 4, variant: null, updatedAt: 50, other: { chapterKey: '2', page: 6, variant: null } }
    const after = (some: string[], read: boolean) => markChapters({ ...library, progress: { work: ahead } }, 'work', some, read).progress.work
    expect(after(['5'], true)).toBe(ahead)
    expect(after(['8'], true)).toEqual({ chapterKey: '8', page: 20, variant: null, updatedAt: 50, other: ahead.other })
    // What was skipped is read elsewhere: nothing is left to go back to.
    expect(after(keys(1, 7), true)).toEqual({ chapterKey: '8', page: 4, variant: null, updatedAt: 50 })
    expect(after(keys(1, 8), true)).toEqual({ chapterKey: '8', page: 20, variant: null, updatedAt: 50 })
  })

  it('can be taken back twice, whichever notice is pressed first', () => {
    const first = markChapters(library, 'work', keys(1, 5), true)
    const second = markChapters(first, 'work', keys(1, 8), true)
    expect(second.progress.work.chapterKey).toBe('8')
    for (const back of [
      unmarkChapters(unmarkChapters(second, 'work', library, first), 'work', first, second),
      unmarkChapters(unmarkChapters(second, 'work', first, second), 'work', library, first)
    ]) expect([back.read, back.progress, back.series[0].newChapters]).toEqual([library.read, library.progress, ['3', '9']])
  })
})
