import { describe, expect, it } from 'vitest'
import { planGrid } from '../src/renderer/src/sites/grid-plan'
import { joinPages } from '../src/renderer/src/sites/join-pages'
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
