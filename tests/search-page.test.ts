import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { arrange, chooseWork, keepOrder, NO_ORDER } from '../src/renderer/src/sites/found-order'
import type { FoundWork, SiteAnswer } from '../src/renderer/src/state/all-sites-merge'
import { askEverywhere, type Asked } from '../src/renderer/src/state/ask-sites'
import { SearchPage } from '../src/renderer/src/state/search-page'
import type { SourceId, SourceInfo, SourceMangaSummary } from '../src/shared/sources'

const site = (id: SourceId, extra: Partial<SourceInfo> = {}): SourceInfo => ({ id, name: id, baseUrl: `https://${id}`, language: 'en', hasSearch: true, ...extra })
const item = (sourceId: SourceId, title: string, extra: Partial<SourceMangaSummary> = {}): SourceMangaSummary => ({ sourceId, title, thumbnail: null, url: `https://${sourceId}/${title}`, latestChapter: null, ...extra })
const work = (key: string, rank: number, places = 1): FoundWork => ({ key, title: key, thumbnail: null, novel: false, rank, places: Array.from({ length: places }, (_, at) => item(`custom:${at}.com`, key)) })

describe('the order of what was found', () => {
  it('keeps what is known where it is, and puts the rest behind it', () => expect(keepOrder(['b', 'gone', 'a'], ['a', 'new', 'b', 'c'])).toEqual(['b', 'a', 'new', 'c']))
  it('shows no work before it is clear which one is meant', () => {
    expect(arrange(NO_ORDER, [work('Vagabond', 2)], { clear: false, still: false })).toEqual({ best: null, chosen: false, others: ['Vagabond'], still: false })
    expect(arrange(NO_ORDER, [work('Vagabond', 2)], { clear: true, still: false }).best).toBe('Vagabond')
    // What a site offers to anything it does not know is not what was meant.
    expect(arrange(NO_ORDER, [work('Newest Work', 0)], { clear: true, still: true })).toMatchObject({ best: null, others: ['Newest Work'] })
  })
  it('moves nothing once it stands still, but for the very name that was typed', () => {
    const before = arrange(NO_ORDER, [work('Immortal Vagabond', 1, 3), work('B', 1), work('C', 1)], { clear: true, still: true })
    const later = arrange(before, [work('A', 1, 5), work('C', 1, 4), work('B', 1), work('Immortal Vagabond', 1)], { clear: true, still: true })
    expect(later).toMatchObject({ best: 'Immortal Vagabond', others: ['B', 'C', 'A'] })
    expect(arrange(later, [work('Vagabond', 3), work('Immortal Vagabond', 1), work('A', 1), work('B', 1), work('C', 1)], { clear: true, still: true })).toMatchObject({ best: 'Vagabond', others: ['B', 'C', 'A', 'Immortal Vagabond'] })
  })
  it('a work that was chosen changes places with the large one, and stays', () => {
    const before = arrange(NO_ORDER, [work('A', 3), work('B', 1), work('C', 1)], { clear: true, still: true }), chosen = chooseWork(before, 'C')
    expect(chosen).toEqual({ best: 'C', chosen: true, others: ['B', 'A'], still: true })
    expect(arrange(chosen, [work('A', 3, 4), work('B', 1), work('C', 1)], { clear: true, still: true })).toMatchObject({ best: 'C', chosen: true })
    // It is gone: its page is explicit.
    expect(arrange(chosen, [work('A', 3), work('B', 1)], { clear: true, still: true })).toMatchObject({ best: 'A', chosen: false, others: ['B'] })
  })
})

describe('the page of a search', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })
  type Answer = [after: number, answer: SiteAnswer | (() => SiteAnswer)]
  const play = (answers: Record<string, Answer>) => {
    const asked: string[] = []
    const page = new SearchPage(async (id, query) => {
      asked.push(`${id}: ${query}`)
      const [after, answer] = answers[id]
      await new Promise((done) => setTimeout(done, after))
      return typeof answer === 'function' ? answer() : answer
    })
    return { page, asked, sites: Object.keys(answers).map((id) => site(id as SourceId)), order: () => page.get()!.order }
  }
  const has = (id: SourceId, ...titles: string[]): SiteAnswer => ({ items: titles.map((title) => item(id, title)) })

  it('waits a moment for a better one, and not at all for the very name on two sites', async () => {
    const { page, sites, order } = play({ 'custom:a.com': [10, has('custom:a.com', 'Immortal Vagabond')], 'custom:b.com': [300, has('custom:b.com', 'Vagabond')], 'custom:c.com': [500, has('custom:c.com', 'Vagabond')], 'custom:d.com': [60_000, has('custom:d.com')] })
    page.search(sites, 'vagabond')
    expect(page.get()).toMatchObject({ query: 'vagabond', turn: 1, asked: { open: ['custom:a.com', 'custom:b.com', 'custom:c.com', 'custom:d.com'] } })
    await vi.advanceTimersByTimeAsync(400)
    expect(order().best).toBeNull()
    await vi.advanceTimersByTimeAsync(110)
    expect(order()).toMatchObject({ best: 'vagabond', others: ['immortalvagabond'], still: false })
    // Without news it stands still, though one site has not said a word.
    await vi.advanceTimersByTimeAsync(1600)
    expect(order().still).toBe(true)
  })
  it('does not keep anybody waiting for a site that hangs', async () => {
    const { page, sites, order } = play({ 'custom:a.com': [10, has('custom:a.com', 'Salt Garden')], 'custom:b.com': [60_000, has('custom:b.com')] })
    page.search(sites, 'garden')
    await vi.advanceTimersByTimeAsync(750)
    expect(order().best).toBe('saltgarden')
  })
  it('nothing found is said when most have answered', async () => {
    const { page, sites, order } = play({ 'custom:a.com': [10, has('custom:a.com')], 'custom:b.com': [10, has('custom:b.com')], 'custom:c.com': [60_000, has('custom:c.com')] })
    page.search(sites, 'nowhere')
    await vi.advanceTimersByTimeAsync(1000)
    expect(order().still).toBe(false)
    await vi.advanceTimersByTimeAsync(700)
    expect(order()).toMatchObject({ best: null, still: true })
  })
  it('asks only the silent sites again, and what is here stays where it is', async () => {
    let there = false
    const { page, asked, sites, order } = play({ 'custom:a.com': [10, has('custom:a.com', 'Vagabond', 'Vagabond Two')], 'custom:b.com': [20, () => (there ? has('custom:b.com', 'Vagabond', 'Vagabond One') : { failed: true })] })
    page.search(sites, 'vagabond')
    await vi.advanceTimersByTimeAsync(50)
    expect(page.get()!.results[0].places).toHaveLength(1)
    there = true
    page.again()
    expect(page.get()!.asked.open).toEqual(['custom:b.com'])
    expect(order()).toMatchObject({ best: 'vagabond', others: ['vagabondtwo'] })
    await vi.advanceTimersByTimeAsync(50)
    expect(asked).toEqual(['custom:a.com: vagabond', 'custom:b.com: vagabond', 'custom:b.com: vagabond'])
    expect(page.get()!.results[0].places).toHaveLength(2)
    expect(order()).toMatchObject({ best: 'vagabond', others: ['vagabondtwo', 'vagabondone'] })
  })
  it('begins anew when nobody had answered, and for the same words typed again', async () => {
    let there = false
    const { page, sites, order } = play({ 'custom:a.com': [10, () => (there ? has('custom:a.com', 'Vagabond Two') : { failed: true })], 'custom:b.com': [30, () => (there ? has('custom:b.com', 'Vagabond') : { failed: true })] })
    page.search(sites, 'vagabond')
    await vi.advanceTimersByTimeAsync(50)
    expect(order()).toMatchObject({ best: null, still: true })
    there = true
    page.again()
    await vi.advanceTimersByTimeAsync(15)
    expect(order().best).toBeNull()
    await vi.advanceTimersByTimeAsync(50)
    expect(order().best).toBe('vagabond')
    page.choose('vagabondtwo')
    page.search(sites, 'vagabond')
    expect(page.get()).toMatchObject({ turn: 2, order: { best: null, chosen: false, still: false } })
  })
  it('stays as it is from the moment somebody points at something', async () => {
    const { page, sites, order } = play({ 'custom:a.com': [10, has('custom:a.com', 'Vagabond One')], 'custom:b.com': [900, has('custom:b.com', 'Vagabond Two')], 'custom:c.com': [1000, has('custom:c.com', 'Vagabond Two')] })
    page.search(sites, 'vagabond')
    await vi.advanceTimersByTimeAsync(720)
    page.hold()
    await vi.advanceTimersByTimeAsync(500)
    expect(order()).toMatchObject({ best: 'vagabondone', others: ['vagabondtwo'] })
  })
  it('an explicit work is gone from it', async () => {
    const { page, sites, order } = play({ 'custom:a.com': [10, has('custom:a.com', 'Vagabond', 'Vagabond Two')] })
    page.search(sites, 'vagabond')
    await vi.advanceTimersByTimeAsync(20)
    page.refuse('https://custom:a.com/Vagabond')
    expect(order()).toMatchObject({ best: 'vagabondtwo', others: [] })
  })
  it('is closed without words', async () => {
    const { page, sites } = play({ 'custom:a.com': [10, has('custom:a.com', 'Vagabond')] })
    page.search(sites, 'vagabond')
    page.search(sites, '  ')
    await vi.advanceTimersByTimeAsync(50)
    expect(page.get()).toBeNull()
  })
})

describe('a silent site that is asked again', () => {
  it('is asked for the Latin name as well, and tells it to the others when it knows it', async () => {
    const AOT = item('inkwell', 'Shingeki no Kyojin', { names: ['Attack on Titan', 'هجوم العمالقة'] })
    const english = (query: string): SiteAnswer => ({ items: /attack/i.test(query) ? [item('northwind', 'Attack on Titan')] : [] })
    const asked: string[] = []
    let last!: Asked
    const answer = (sites: Record<string, (query: string) => SiteAnswer>, before?: Asked) => {
      askEverywhere(Object.keys(sites).map((id) => site(id, id === 'inkwell' ? { everyName: true } : {})), 'هجوم العمالقة', async (id, query) => { asked.push(`${id}: ${query}`); return sites[id](query) }, (now) => { last = now }, before)
      return new Promise((done) => setTimeout(done, 5))
    }
    // The one that knows the names was silent: the English site had nothing to go by.
    await answer({ inkwell: () => ({ failed: true }), 'northwind': english })
    expect(last).toMatchObject({ queries: ['هجوم العمالقة'], open: [] })
    asked.length = 0
    await answer({ inkwell: () => ({ items: [AOT] }), 'northwind': english }, last)
    expect(asked).toEqual(['inkwell: هجوم العمالقة', 'northwind: Attack on Titan'])
    // The English site was silent: the Latin name is known by now.
    await answer({ inkwell: () => ({ items: [AOT] }), 'northwind': () => ({ failed: true }) })
    asked.length = 0
    await answer({ inkwell: () => ({ items: [AOT] }), 'northwind': english }, last)
    expect(asked).toEqual(['northwind: هجوم العمالقة', 'northwind: Attack on Titan'])
    expect(last).toMatchObject({ queries: ['هجوم العمالقة', 'Attack on Titan'], open: [] })
  })
})
