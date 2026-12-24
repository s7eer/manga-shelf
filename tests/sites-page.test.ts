import { describe, expect, it } from 'vitest'
import { planGrid } from '../src/renderer/src/sites/grid-plan'
import { joinPages } from '../src/renderer/src/sites/join-pages'
import { downloadChoices } from '../src/renderer/src/sites/download-choices'
import { watchedWorks } from '../src/shared/new-chapters'
import { emptyLibrary } from '../src/shared/types'
import type { SourceMangaSummary } from '../src/shared/sources'

const works = (...names: string[]): SourceMangaSummary[] => names.map((name) => ({ sourceId: '3asq', title: name, url: `https://site/${name}`, thumbnail: null, latestChapter: null }))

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
})

describe('works that are looked at for new chapters', () => {
  it('are the followed ones and those on the shelf, each once', () => {
    const web = (url: string, shelved: boolean) => ({ sourceId: '3asq', url, thumbnail: null, shelved, checkedAt: 500 })
    const series = (id: string, url: string, shelved: boolean) => ({ id, title: id, rootPath: url, chapters: [], addedAt: 100, web: web(url, shelved) }) as never
    const works = watchedWorks({
      ...emptyLibrary(), progress: { a: { chapterKey: '1', page: 1, variant: null, updatedAt: 900 } },
      followed: [{ sourceId: '3asq', url: 'https://s/followed', title: 'F', thumbnail: null, followedAt: 50, checkedAt: 400 }, { sourceId: '3asq', url: 'https://s/both', title: 'B', thumbnail: null, followedAt: 60 }],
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
