import { describe, expect, it } from 'vitest'
import { planGrid } from '../src/renderer/src/sites/grid-plan'
import { joinPages } from '../src/renderer/src/sites/join-pages'
import { chaptersHere, downloadChoices } from '../src/renderer/src/sites/download-choices'
import { watchedWorks } from '../src/shared/new-chapters'
import { emptyLibrary } from '../src/shared/types'
import type { SourceMangaSummary } from '../src/shared/sources'

const works = (...names: string[]): SourceMangaSummary[] => names.map((name) => ({ sourceId: 'hazelwood', title: name, url: `https://site/${name}`, thumbnail: null, latestChapter: null }))

describe('the grid of works', () => {
  it('fills every row while there is more to show, at any width', () => {
    for (let width = 360; width <= 3400; width += 37) for (const first of [8, 12, 20, 24, 28, 60]) {
      const plan = planGrid(first, first, width, true)
      if (plan.shown < plan.columns) continue // less than one row: nothing to fill
      expect((plan.shown + (plan.large ? 3 : 0)) % plan.columns, `${width} wide, ${first} works`).toBe(0)
      if (plan.large) expect(plan.shown + 3).toBeGreaterThanOrEqual(plan.columns * 2)
    }
  })
  it('keeps its columns while more is loaded, and holds nothing back at the end', () => {
    const before = planGrid(20, 20, 1340, true)
    const after = planGrid(20, 41, 1340, false)
    expect(after.columns).toBe(before.columns)
    expect(after.shown).toBe(41)
  })
  it('makes no work large when there are only a few', () => expect(planGrid(4, 4, 1340, false)).toMatchObject({ large: false, shown: 4 }))
})

describe('what Download offers', () => {
  const chapters = Array.from({ length: 40 }, (_, index) => ({ url: `https://a/${index + 1}`, title: `Chapter ${index + 1}`, number: index + 1, dateText: null }))
  const labels = (start: string | null, saved: number[] = []) => downloadChoices(chapters, start, (url) => saved.includes(Number(url.split('/').pop()))).map((choice) => `${choice.label} [${choice.chapters.length}]`)
  it('before anything was read: the first ten, or all', () => expect(labels(null)).toEqual(['First 10 chapters [10]', 'All 40 chapters [40]']))
  it('in the middle: the next ten, from there on, or all', () => {
    expect(labels('https://a/21')).toEqual(['Next 10 chapters [10]', 'From chapter 21 on (20) [20]', 'All 40 chapters [40]'])
    expect(downloadChoices(chapters, 'https://a/21', () => false)[0].chapters.map((chapter) => chapter.number)).toEqual([21, 22, 23, 24, 25, 26, 27, 28, 29, 30])
  })
  it('leaves out what is saved, and says so', () => {
    expect(labels('https://a/21', [21, 22])).toEqual(['Next 10 chapters [10]', 'From chapter 23 on (18) [18]', 'All that are missing (38) [38]'])
    expect(labels('https://a/40')).toEqual(['Only the last chapter [1]', 'All 40 chapters [40]'])
    expect(labels(null, chapters.map((chapter) => chapter.number))).toEqual([])
  })
  it('leaves out what the library has from elsewhere, but can bring it from here too', () => {
    const here = new Set(chapters.slice(0, 39).map((chapter) => chapter.url))
    const offer = (saved: string[]) => downloadChoices(chapters, null, (url) => saved.includes(url), here).map((choice) => `${choice.id}: ${choice.label} [${choice.chapters.length}]`)
    expect(offer([])).toEqual(['all: All that are missing (1) [1]', 'again: All 40, also those you have [40]'])
    // The missing one was downloaded from here: what is left is a second copy of the others.
    expect(offer(['https://a/40'])).toEqual(['again: All 40, also those you have [39]'])
    // Everything came from here: nothing to offer.
    expect(offer(chapters.map((chapter) => chapter.url))).toEqual([])
  })
})

describe('chapters of a site that the library has in a folder', () => {
  const row = (title: string, number: number | null) => ({ url: `https://a/${title}`, title, number, dateText: null })
  const folder = (...numbers: number[]) => ({ chapters: numbers.map((number, index) => ({ key: `${index}`, number, label: '', file: `${index}`, variants: [] })) })
  it('are known by their numbers', () => {
    const list = [row('Chapter 3', 3), row('Extra', null), row('Chapter 2', 2), row('Chapter 1', 1)]
    expect([...chaptersHere(list, folder(1, 2, Number.NaN))]).toEqual(['https://a/Chapter 1', 'https://a/Chapter 2'])
  })
  it('only where a number names one chapter, on the site and in the folder', () => {
    // 0A and 0B are both "0"; two seasons count anew.
    expect([...chaptersHere([row('1', 1), row('0B', 0), row('0A', 0)], folder(0, 1))]).toEqual(['https://a/1'])
    expect(chaptersHere([row('S2 - Chapter 1', 1), row('S1 - Chapter 2', 2), row('S1 - Chapter 1', 1)], folder(1, 2)).size).toBe(0)
    expect([...chaptersHere([row('2', 2), row('1', 1)], folder(1, 1, 2))]).toEqual(['https://a/2'])
  })
})

describe('works that are looked at for new chapters', () => {
  it('are the followed ones and those on the shelf, each once', () => {
    const web = (url: string, shelved: boolean) => ({ sourceId: 'hazelwood', url, thumbnail: null, shelved, checkedAt: 500 })
    const series = (id: string, url: string, shelved: boolean) => ({ id, title: id, rootPath: url, chapters: [], addedAt: 100, web: web(url, shelved) }) as never
    const works = watchedWorks({
      ...emptyLibrary(), progress: { a: { chapterKey: '1', page: 1, variant: null, updatedAt: 900 } },
      followed: [{ sourceId: 'hazelwood', url: 'https://s/followed', title: 'F', thumbnail: null, followedAt: 50, checkedAt: 400 }, { sourceId: 'hazelwood', url: 'https://s/both', title: 'B', thumbnail: null, followedAt: 60 }],
      series: [series('a', 'https://s/both', true), series('b', 'https://s/shelf', true), series('c', 'https://s/only-read', false)]
    })
    expect(works.map((work) => [work.url, work.checkedAt, work.touchedAt])).toEqual([['https://s/followed', 400, 50], ['https://s/both', 0, 900], ['https://s/shelf', 500, 100]])
  })
})

describe('more pages of a site', () => {
  it('does not list a work again that moved down a page', () => {
    const one = joinPages(null, works('a', 'b', 'c'), 1, true, 1)
    const two = joinPages(one, works('c', 'd'), 2, true, 2)
    expect(two.items.map((work) => work.title)).toEqual(['a', 'b', 'c', 'd'])
    expect([two.first, two.page, two.more]).toEqual([3, 2, true])
  })
  it('ends when a page brings nothing new, whatever the site says', () =>
    expect(joinPages(joinPages(null, works('a'), 1, true, 1), works('a'), 2, true, 2).more).toBe(false))
})
