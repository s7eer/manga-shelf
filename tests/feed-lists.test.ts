import { describe, expect, it } from 'vitest'
import { emptyList, listed, reachOf, withFirstPage, withMostRead, withNextPage, worksOf, type SiteList } from '../src/main/feed/site-lists'
import type { SourceMangaSummary } from '../src/shared/sources'
import { DAY, HOUR, NOW, work } from './feed-play'

const page = (items: SourceMangaSummary[], hasMore = true) => ({ items, hasMore, page: 1 })
const names = (list: SiteList) => list.items.map((item) => item.title.slice(5)).join('')
const ago = (list: SiteList, title: string) => (NOW - list.items.find((item) => item.title === `Work ${title}`)!.time!) / HOUR

describe('the lists of one site', () => {
  it('puts a new first page before what was there, without a hole where they meet', () => {
    let list = first(emptyList('x'), 'ABCD')
    expect(list).toMatchObject({ pages: 2, whole: 8, hasMore: true })
    list = first(list, 'XCAB', NOW + HOUR)
    expect(names(list)).toBe('XCABDEFGH')
    expect(list).toMatchObject({ pages: 2, whole: 9, at: NOW + HOUR })
    // Days later nothing of the old list is on the first page: what lies between is not known.
    list = first(list, 'KLMN', NOW + 5 * DAY)
    expect(names(list)).toBe('KLMNXCABDEFGH')
    expect(list).toMatchObject({ pages: 1, whole: 4 })
    expect(names(list)).toBe('KLMNOPXCABDEFGH')
    expect(list).toMatchObject({ pages: 2, whole: 8 })
  })
  it('keeps its works when the site has a bad moment', () => {
    const list = first(first(emptyList('x'), 'ABCD'), '', NOW + HOUR)
    expect(names(list)).toBe('ABCD')
    expect(list.at).toBe(NOW + HOUR)
  })
  it('asks once more for a page that did not come: its works would be missing for good', () => {
    expect(list).toMatchObject({ pages: 1, whole: 4, hasMore: true })
    // Three times in a row are the end, until the site was looked at anew.
    expect(ended.hasMore).toBe(false)
    expect(first(ended, 'ABCD', NOW + HOUR).hasMore).toBe(true)
  })
  it('does not list a work twice that moved down a page', () => {
    expect(names(list)).toBe('ABCDEF')
  })
  it('takes the times a site prints', () => {
    expect(list.items.map((item) => item.time)).toEqual([NOW - 3 * HOUR, NOW])
  })
  it('keeps the time of the look that was nearer to a chapter: sites say "1 day ago" for nearly two', () => {
    const later = NOW + 40 * HOUR
    // Further apart than a day is rounded, one of the two was read with a wrong clock.
  })
  it('spreads the works of a site without times over two days', () => {
    const list = first(emptyList('x'), 'ABCD')
    expect(['A', 'B', 'C', 'D'].map((one) => ago(list, one))).toEqual([6, 18, 30, 42])
    expect(ago(next, 'E')).toBeGreaterThan(42)
    expect(ago(next, 'F')).toBeGreaterThan(ago(next, 'E'))
  })
  it('sees there which works have something new', () => {
    const old = first(emptyList('x'), 'ABCDE')
    const list = first(old, 'DXABC', NOW + 2 * HOUR)
    // D moved up, X was not there: both came in the two hours between.
    for (const one of ['D', 'X']) { expect(ago(list, one)).toBeLessThan(0); expect(ago(list, one)).toBeGreaterThan(-2) }
    for (const one of ['A', 'B', 'C']) expect(ago(list, one)).toBe(ago(old, one))
    // One that came up from the second page, because another was taken away, is not new.
    expect(ago(first(old, 'ABCDF', NOW + 2 * HOUR), 'F')).toBeGreaterThan(ago(old, 'D'))
  })
  it('goes by the name of the chapter where the site prints it', () => {
    expect(ago(list, 'A')).toBe(ago(old, 'A'))
    expect(ago(list, 'B')).toBeLessThan(0)
    expect(ago(list, 'C')).toBe(ago(old, 'C'))
    // That one was seen to come: it is no guess, and stays none as long as there is no other.
    const sure = (one: SiteList) => one.items.map((item) => item.sure === true)
  })
  it('takes a chapter the last look did not name for new, also when its site says that it is weeks old: it was sold until then', () => {
    const old = look(emptyList('x'), 17, 40, 0)
    expect(ago(old, 'A')).toBe(40 * 24)
    const opened = look(old, 18, 33, 3)
    expect(ago(opened, 'A')).toBeLessThan(0)
    expect(ago(opened, 'A')).toBeGreaterThan(-3)
    expect(ago(opened, 'B')).toBe(30)
    // It stays there, until the next one comes.
    expect(ago(look(opened, 18, 33, 5), 'A')).toBe(ago(opened, 'A'))
    expect(ago(look(opened, 19, 26, 5), 'A')).toBeLessThan(-3)
    // One that was taken away again is no news.
    expect(ago(look(opened, 17, 40, 5), 'A')).toBe(40 * 24)
  })
  it('a chapter that is sold brings its work to the front, and does not make the one before it new', () => {
    expect(old.items.map((item) => item.time !== undefined)).toEqual([false, false, true])
    // The next look: another one is sold of A, and chapter 87 of B is open now.
    expect([list.items[0].time, list.items[1].sure, ago(list, 'C') === ago(old, 'C')]).toEqual([undefined, true, true])
    expect(ago(list, 'B')).toBeLessThan(0)
    // Where all of them are sold, the time of a sold one says nothing about what can be read.
  })
  it('a work without a chapter is no news on a site that names them', () => {
    expect(list(['A', 'الفصل 3', 5], ['B', null], ['C', 'الفصل 9', 9]).items.map((item) => item.time !== undefined)).toEqual([true, false, true])
    // One of which only the time is missing stands where its place puts it, and so do all where the site names no chapters.
    expect(list(['A', 'الفصل 3', 5], ['B', 'الفصل 4'], ['C', 'الفصل 9', 9]).items.every((item) => item.time)).toBe(true)
    expect(list(['A', null], ['B', null], ['C', 'Chapter 1']).items.every((item) => item.time)).toBe(true)
  })
  it('gives no time to a list that goes by name, until another chapter is seen there', () => {
    expect(old.items.map((item) => item.time)).toEqual([undefined, undefined, undefined])
    // Further pages come last, after everything that has a time.
    expect(reachOf(old)).toBe(1)
    expect(list.items.map((item) => [item.time !== undefined, item.sure])).toEqual([[false, undefined], [true, true], [false, undefined]])
  })
  it('gives no time to the pages of a catalog in another order', () => {
    expect(list.items.map((item) => item.time !== undefined)).toEqual([true, true, false, false])
  })
  it('knows how far down nothing is missing', () => {
    expect((NOW - reachOf(list)) / HOUR).toBe(7)
    expect(reachOf({ ...list, hasMore: false })).toBe(0)
  })
  it('remembers what a site said of a work, when its list says less one day', () => {
    expect(list.items[0]).toMatchObject({ latestChapter: 'Chapter 9', latestAt: NOW, kind: 'manga', genres: ['Ecchi'], names: ['Work of A'], adult: true, rating: 'suggestive' })
    // What it says now counts first.
    expect(list.items[1].genres).toEqual(['Drama', 'Horror'])
    expect(further.items[1].genres).toEqual(['Drama'])
  })
  it('adds what only the most read ones say of a work', () => {
    expect(worksOf(list).map((item) => [item.title, item.genres, item.latestChapter])).toEqual([['Work A', undefined, null], ['Work B', ['Drama'], 'Chapter 3'], ['Work Z', undefined, null]])
  })
  it('keeps only what is an address and a name, and nothing of any length', () => {
    expect([long.title.length, long.names?.length, long.genres, long.thumbnail]).toEqual([300, 10, ['Drama'], null])
  })
})
