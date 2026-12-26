import { describe, expect, it } from 'vitest'
import { LearnedWorks } from '../src/main/feed/known-works'
import { joinWorks, reader, type Work } from '../src/main/feed/works'
import type { SourceId, SourceMangaSummary } from '../src/shared/sources'
import { work } from './feed-play'
import { TABLE } from './known-table'

const A: SourceId = 'custom:first-site.com'
const B: SourceId = 'custom:second-site.com'
const C: SourceId = 'custom:third-site.com'
/** One that means it when it says "manga". */
const SURE: SourceId = 'custom:sure-site.com'
const join = (...sites: SourceMangaSummary[][]): Work[] => joinWorks(sites.map((works) => ({ works, mostRead: [] })), reader(TABLE, (site) => site === SURE))
/** The titles of each work, by the sites that have it. */
const shown = (works: Work[]) => works.map((one) => one.entries.map(({ item }) => item.title).join(' = '))

describe('each work once', () => {
  it('knows a work under another name', () => {
    expect(shown(join([work(A, { title: 'Gokushufudou' })], [work(B, { title: 'The Way of the Househusband' })]))).toEqual(['Gokushufudou = The Way of the Househusband'])
    expect(join([work(A, { title: 'رفع المستوى منفرداً', url: 'https://first-site.com/series/solo-leveling/' })])[0].known?.aniList).toBe(105398)
    expect(shown(join([work(A, { title: 'رجل المنشار', names: ['Chainsaw Man'] })], [work(B, { title: 'Chainsaw Man' })]))).toHaveLength(1)
  })
  it('joins what nobody knows by its title or another name', () => {
    expect(shown(join([work(A, { title: 'The Quiet Lamp' })], [work(B, { title: 'THE QUIET LAMP!' }), work(B, { title: 'A Quiet Lamp' })]))).toEqual(['The Quiet Lamp = THE QUIET LAMP!', 'A Quiet Lamp'])
    // The third one is the bridge between the first two.
    const chain = [[work(A, { title: 'Lamp of the North' })], [work(B, { title: 'Nordlampe' })], [work(C, { title: 'Kita no Tomoshibi', names: ['Lamp of the North', 'Nordlampe'] })]]
    expect(shown(join(...chain))).toEqual(['Lamp of the North = Nordlampe = Kita no Tomoshibi'])
    expect(shown(join(chain[2], chain[1], chain[0]))).toHaveLength(1)
  })
  it('joins titles of the length of a sentence that only end otherwise', () => {
    const long = 'The Lamp Keeper of the Northern Harbour Was Told to Leave, so He Took the'
    expect(shown(join([work(A, { title: `${long} Lamp Along` })], [work(B, { title: `${long} Light With Him` })], [work(C, { title: `${long.slice(0, 50)}...` })]))).toHaveLength(1)
    expect(shown(join([work(A, { title: 'The Lamp Keeper of the North' })], [work(B, { title: 'The Lamp Keeper of the South' })]))).toHaveLength(2)
  })
  it('does not join by a short name that many works have', () => {
    expect(shown(join([work(A, { title: 'The Quiet Lamp', names: ['TQL'] })], [work(B, { title: 'Ten Quick Lions', names: ['TQL'] })]))).toHaveLength(2)
    expect(shown(join([work(A, { title: 'TQL' })], [work(B, { title: 'TQL' })]))).toHaveLength(1)
  })
  it('never makes one of a comic and its novel', () => {
    const works = join([work(A, { title: 'Omniscient Reader’s Viewpoint', kind: 'manhwa' })], [work(B, { title: "Omniscient Reader's Viewpoint", kind: 'novel' })], [work(C, { title: "Omniscient Reader's Viewpoint", kind: 'novel' })])
    expect(works.map((one) => [one.novel, one.entries.length])).toEqual([[false, 1], [true, 2]])
    expect(works[1].known).toBeNull()
  })
  it('takes another kind for another work, but not on the word "manga" alone', () => {
    const kinds = (a: SourceMangaSummary['kind'], b: SourceMangaSummary['kind'], site: SourceId = A) => join([work(site, { title: 'The Quiet Lamp', kind: a })], [work(B, { title: 'The Quiet Lamp', kind: b })]).length
    expect(kinds('manhwa', 'manhua')).toBe(2)
    expect(kinds('manhwa', undefined)).toBe(1)
    // Many sites call everything manga.
    expect(kinds('manga', 'manhwa')).toBe(1)
    expect(kinds('manga', 'manhwa', SURE)).toBe(2)
    // With so long a title one of the two is mistaken.
    expect(join([work(A, { title: 'Rebirth of the Urban Immortal Cultivator', kind: 'manhwa' })], [work(B, { title: 'Rebirth Of The Urban Immortal Cultivator', kind: 'manhua' })])).toHaveLength(1)
  })
  it('keeps two works of one site apart that only share another name', () => {
    expect(shown(join([work(A, { title: 'Lamp of the North', names: ['Nordlampe'] }), work(A, { title: 'Lamp of the North: Side Story', names: ['Nordlampe'] })]))).toHaveLength(2)
    expect(shown(join([work(A, { title: 'Black Haze' }), work(A, { title: 'Black haze [Remake]' })]))).toEqual(['Black Haze = Black haze [Remake]'])
  })
  it('leaves something by a fan beside the work it is about', () => {
    const works = join([work(A, { title: 'Chainsaw Man – Fan-made Chapter', names: ['Chainsaw Man', 'チェンソーマン'], url: 'https://first-site.com/manga/chainsaw-man/' })], [work(B, { title: 'Chainsaw Man' })])
    expect(shown(works)).toHaveLength(2)
  })
  it('takes an old chapter of a famous work that was put up anew for no news', () => {
    const now = Date.parse('2026-12-25T20:00:00Z')
    const newest = (title: string, latestChapter: string, atLeast?: number) => {
      const [{ entries: [{ item }] }] = joinWorks([{ works: [{ ...work('inkwell', { title, latestChapter, latestAt: now, ...(atLeast ? { atLeast } : {}) }), time: now }], mostRead: [] }], reader(TABLE))
      return [item.latestChapter, item.latestAt, item.time]
    }
    expect(newest('Yotsuba to!', 'Chapter 13', 46)).toEqual([null, undefined, undefined])
    expect(newest('Yotsuba to!', 'Chapter 115', 46)).toEqual(['Chapter 115', now, now])
    expect(newest('Yotsuba to!', 'Oneshot', 46)).toEqual(['Oneshot', now, now])
    // Few read these: somebody may be translating them just now.
    expect(newest('Pochamani', 'Chapter 13', 46)).toEqual(['Chapter 13', now, now])
    expect(newest('Nobody Knows This Tale', 'Chapter 13', 46)).toEqual(['Chapter 13', now, now])
  })
  it('has the same number tomorrow, and never one twice', () => {
    const id = (...sites: SourceMangaSummary[][]) => join(...sites).map((one) => one.id)
    expect(id([work(A, { title: 'Solo Leveling' })])).toEqual(id([work(B, { title: 'Na Honjaman Level-Up' })]))
    expect(id([work(A, { title: 'The Quiet Lamp' })])).toEqual(id([], [work(B, { title: 'The Quiet Lamp' })]))
    const same = id([work(A, { title: 'The Quiet Lamp', kind: 'manhwa' })], [work(B, { title: 'The Quiet Lamp', kind: 'manhua' })], [work(C, { title: 'The Quiet Lamp', kind: 'novel' })])
    expect(new Set(same).size).toBe(3)
  })
  it('reads each name once, also with fifty sites whose lists are full', () => {
    const read = reader(new LearnedWorks())
    const lists = Array.from({ length: 52 }, (_, site) => Array.from({ length: 440 }, (_one, at) => work(`custom:s${site}.com`, { title: `Lamp ${at}` })))
    const first = lists.flat().map(read)
    expect(lists.flat().every((item, at) => read(item).names === first[at].names)).toBe(true)
  })
  it('counts the sites that have it among their most read', () => {
    const [first, second] = [work(A, { title: 'Kingdom' }), work(B, { title: 'Kingdom' })]
    const [one] = joinWorks([{ works: [first], mostRead: ['https://x.com/other', first.url] }, { works: [second], mostRead: [second.url] }], reader(TABLE))
    expect([one.mostRead, one.bestPlace]).toEqual([2, 0])
  })
})
