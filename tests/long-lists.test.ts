import { describe, expect, it } from 'vitest'
import type { KeptList, KeptLists } from '../src/main/sources/base'
import { LongLists, type ListPage } from '../src/main/sources/long-lists'
import type { SourceChapter } from '../src/shared/sources'

/* Every site and every name in here is made up. */

const WORK = 'https://paper-moon.example/works/road/'
const NOW = Date.parse('2026-12-25T20:00:00Z')
const DAY = 24 * 60 * 60_000
const chapter = (number: number, dateText: string | null = null): SourceChapter => ({ url: `${WORK}chapter-${number}/`, title: `Chapter ${number}`, number, dateText })
const down = (from: number, to = 1): SourceChapter[] => Array.from({ length: from - to + 1 }, (_, index) => chapter(from - index))
const memory = (): KeptLists & { saved: Map<string, KeptList> } => {
  const saved = new Map<string, KeptList>()
  return { saved, list: async (url) => saved.get(url) ?? null, keepList: async (url, list) => { saved.set(url, list) } }
}
/** A list of so many on a page. `pager`: which page it links to last. */
const site = (all: () => SourceChapter[], size: number, pager?: (page: number, last: number) => number | undefined) => {
  const asked: number[][] = []
  const ask = async (pages: number[]): Promise<ListPage[]> => {
    asked.push(pages)
    const last = Math.ceil(all().length / size)
    return pages.map((page) => ({ rows: all().slice((page - 1) * size, page * size), ...(pager?.(page, last) ? { last: pager(page, last) } : {}) }))
  }
  return { ask, asked }
}
const numbers = (list: SourceChapter[]) => list.map(({ number }) => number)

describe('a list with many pages', () => {
  it('is read to its end: the second page alone, then a few at a time', async () => {
    const { ask, asked } = site(() => down(230), 50)
    const list = await new LongLists(undefined, () => NOW).whole(WORK, [], ask)
    expect(numbers(list)).toEqual(numbers(down(230)))
    expect(asked).toEqual([[1], [2], [3, 4, 5], [6, 7, 8]])
  })
  it('ends where a page has nothing new, also when the site answers with the last one again', async () => {
    const asked: number[][] = []
    const ask = async (pages: number[]): Promise<ListPage[]> => { asked.push(pages); return pages.map((page) => ({ rows: page < 3 ? down(40 - (page - 1) * 20, 21 - (page - 1) * 20) : down(20, 1) })) }
    expect(await new LongLists(undefined, () => NOW).whole(WORK, [], ask)).toHaveLength(40)
    expect(asked).toEqual([[1], [2], [3, 4, 5]])
  })
  it('is asked for as many pages as the site says there are', async () => {
    const { ask, asked } = site(() => down(170), 24)
    const counted = async (pages: number[]): Promise<ListPage[]> => (await ask(pages)).map((page, index) => (pages[index] === 1 ? { ...page, pages: 8 } : page))
    expect(await new LongLists(undefined, () => NOW).whole(WORK, [], counted)).toHaveLength(170)
    expect(asked).toEqual([[1], [2, 3, 4], [5, 6, 7], [8]])
  })
  it('is not asked for more than its pager shows', async () => {
    const { ask, asked } = site(() => down(90), 30, (_page, last) => last)
    expect(await new LongLists(undefined, () => NOW).whole(WORK, [], ask)).toHaveLength(90)
    expect(asked).toEqual([[1], [2, 3]])
  })
  it('is not given out with a hole where the site has lost one of its pages', async () => {
    const { ask } = site(() => down(90), 30, (_page, last) => last)
    const broken = async (pages: number[]): Promise<ListPage[]> => (await ask(pages)).map((page, index) => (pages[index] === 3 ? { rows: [], isGone: true } : page))
    await expect(new LongLists(undefined, () => NOW).whole(WORK, [], broken)).rejects.toMatchObject({ code: 'server' })
    // One that nobody named is the end.
    const plain = site(() => down(90), 30)
    const ends = async (pages: number[]): Promise<ListPage[]> => (await plain.ask(pages)).map((page, index) => (pages[index] > 3 ? { rows: [], isGone: true } : page))
    expect(await new LongLists(undefined, () => NOW).whole(WORK, [], ends)).toHaveLength(90)
  })
  it('goes on behind a pager that only knows the next page', async () => {
    const { ask, asked } = site(() => down(170), 24, (page, last) => Math.min(page + 1, last))
    expect(await new LongLists(undefined, () => NOW).whole(WORK, [], ask)).toHaveLength(170)
    expect(asked).toEqual([[1], [2], [3, 4, 5], [6, 7, 8]])
  })
  it('has the chapter of a "Start reading" button in its own place', async () => {
    const lettered = ['c', 'b', 'a'].map((letter) => ({ url: `${WORK}0${letter}/`, title: `Chapter 0 - ${letter}`, number: 0, dateText: '2021-07-31' }))
    const all = [...down(40).map((chapter) => ({ ...chapter, dateText: '2022-07-31' })), ...lettered]
    const { ask } = site(() => all, 20)
    expect(await new LongLists(undefined, () => NOW).whole(WORK, [{ ...lettered[2], title: 'Start reading', dateText: null }], ask)).toEqual(all)
  })
  it('begins with the rows on the page of the work, where that has some', async () => {
    const { ask, asked } = site(() => down(60), 24)
    expect(await new LongLists(undefined, () => NOW).whole(WORK, down(60, 37), ask)).toHaveLength(60)
    expect(asked).toEqual([[1], [2], [3, 4, 5]])
  })
})

describe('a list that was read before', () => {
  const read = async (pages = 230) => {
    const lists = memory()
    let all = down(pages)
    let now = NOW
    const source = site(() => all, 50)
    const reader = new LongLists(lists, () => now)
    await reader.whole(WORK, [], source.ask)
    source.asked.length = 0
    return { lists, source, reader, set: (next: SourceChapter[]) => { all = next }, later: (ms: number) => { now += ms }, whole: (own: SourceChapter[] = []) => reader.whole(WORK, own, source.ask) }
  }
  it('only needs its first page again, and says what came', async () => {
    const { source, set, whole } = await read()
    set(down(232))
    expect(numbers(await whole())).toEqual(numbers(down(232)))
    expect(source.asked).toEqual([[1]])
    // What came is kept as well.
    expect(numbers(await whole())).toEqual(numbers(down(232)))
  })
  it('needs nothing more than the page of the work, where its newest rows stand', async () => {
    const { source, set, whole } = await read()
    set(down(231))
    expect(numbers(await whole(down(231, 222)))).toEqual(numbers(down(231)))
    expect(source.asked).toEqual([])
    // The newest and the oldest ones, and nothing in between: that says nothing of the rest.
    expect(await whole([...down(231, 229), ...down(2)])).toHaveLength(231)
    expect(source.asked).toEqual([[1]])
  })
  it('is read anew when a chapter among the first was taken down or put up again', async () => {
    const { source, set, whole } = await read()
    set(down(230).filter(({ number }) => number !== 210))
    expect(await whole()).toHaveLength(229)
    expect(source.asked.flat().length).toBeGreaterThan(4)
  })
  it('is read whole once a day, behind the answer', async () => {
    const { lists, source, set, later, whole } = await read()
    // One of the old ones is gone: nobody sees it on the first page.
    set(down(230).filter(({ number }) => number !== 20))
    later(DAY + 1)
    expect(await whole()).toHaveLength(230)
    await new Promise((done) => setTimeout(done, 20))
    expect(source.asked.flat().sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect(lists.saved.get(WORK)!.chapters).toHaveLength(229)
    expect(await whole()).toHaveLength(229)
  })
  it('has the day itself, where the site only said how long ago', async () => {
    const lists = memory()
    const rows = [chapter(60, 'منذ يومين'), chapter(59, '3 days ago'), chapter(58, 'December 1, 2026'), ...down(57)]
    await new LongLists(lists, () => NOW).whole(WORK, [], site(() => rows, 50).ask)
    expect(lists.saved.get(WORK)!.chapters.slice(0, 3).map(({ dateText }) => dateText)).toEqual([new Date(NOW - 2 * DAY).toISOString(), new Date(NOW - 3 * DAY).toISOString(), 'December 1, 2026'])
  })
  it('is not kept where it begins with the oldest: what is new would stand on a page that nobody asks for', async () => {
    const lists = memory()
    const up = down(120).reverse()
    const { ask, asked } = site(() => up, 50)
    for (const times of [1, 2]) {
      expect(await new LongLists(lists, () => NOW).whole(WORK, [], ask)).toHaveLength(120)
      expect([lists.saved.size, asked.length]).toEqual([0, 3 * times])
    }
    // Numbers can begin anew in every volume: there the days say it.
    const day = (list: SourceChapter[], from: number) => list.map((chapter, index) => ({ ...chapter, dateText: new Date(NOW - (from + index) * 3 * DAY).toISOString() }))
    const volumes = [...day(down(2), 0), ...day(down(80, 5).map((chapter) => ({ ...chapter, url: `${chapter.url}v1/` })), 2)]
    expect(await new LongLists(lists, () => NOW).whole(WORK, [], site(() => volumes, 50).ask)).toHaveLength(78)
    expect(lists.saved.size).toBe(1)
  })
  it('is not kept when one page was all of it', async () => {
    const lists = memory()
    const { ask, asked } = site(() => down(30), 50)
    expect(await new LongLists(lists, () => NOW).whole(WORK, [], ask)).toHaveLength(30)
    expect([lists.saved.size, asked]).toEqual([0, [[1], [2]]])
  })
})
