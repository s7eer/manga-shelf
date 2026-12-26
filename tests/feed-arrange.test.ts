import { describe, expect, it } from 'vitest'
import { arrange, judge, shownAs, type Asked } from '../src/main/feed/arrange'
import { nobody, ownOf } from '../src/main/feed/own'
import type { Listed } from '../src/main/feed/site-lists'
import { joinWorks, reader } from '../src/main/feed/works'
import { readFeedAsk, type FeedAsk } from '../src/shared/feed'
import type { SourceId, SourceMangaSummary } from '../src/shared/sources'
import { HOUR, NEW, NOW, POPULAR, site, work } from './feed-play'
import { TABLE } from './known-table'

const A: SourceId = 'custom:first-site.com'
const B: SourceId = 'custom:second-site.com'
const INFOS = new Map([site(A, 'ar'), site(B, 'en'), site('inkwell', 'multi')].map((one) => [one.id, one]))
const nothing: Asked = { aniList: () => null, updates: () => null }
/** What the window gets, made of these works. */
function page(ask: FeedAsk, works: Listed[], asked = nothing, own = nobody) {
  const lists = [...INFOS.keys()].map((id) => ({ works: works.filter((one) => one.sourceId === id).map((one) => ({ time: one.latestAt, ...one })), mostRead: [] }))
  const judged = joinWorks(lists, reader(TABLE)).map((one) => judge(one, asked, own))
  const sites = { info: (id: SourceId) => INFOS.get(id) }
  return arrange(judged, ask, sites, NOW, own).map((one) => shownAs(one, ask, sites, own))
}
const at = (id: SourceId, title: string, hours: number | undefined, chapter: string | null, more: Partial<SourceMangaSummary> = {}) => work(id, { title, hours, latestChapter: chapter, ...more })

describe('where a work opens', () => {
  const kingdom = [at(A, 'Kingdom', 1, 'الفصل 12'), at(B, 'Kingdom', 300, 'Chapter 899')]
  it('goes by the time among the newest, and by the number among the popular', () => {
    expect(page(NEW, kingdom)[0]).toMatchObject({ latestChapter: 'الفصل 12', time: NOW - HOUR, places: [{ sourceId: A }, { sourceId: B }] })
    expect(page(POPULAR, kingdom)[0]).toMatchObject({ latestChapter: 'Chapter 899', time: NOW - HOUR, places: [{ sourceId: B }, { sourceId: A }] })
    expect(page({ ...POPULAR, language: 'ar' }, kingdom)[0].places[0].sourceId).toBe(A)
  })
  it('takes the newer of two entries of one site, and an edition only where there is nothing else', () => {
    expect(page(POPULAR, [at(A, 'Tower Of God s3', 5, 'Chapter 245'), at(A, 'Tower Of God s2', 9000, 'Chapter 337')])[0]).toMatchObject({ latestChapter: 'Chapter 245', places: [{ sourceId: A }] })
    const piece = [at(A, 'One Piece', 90, 'Chapter 1202'), at(A, 'One Piece (English)', 2, 'Chapter 1203'), at(B, 'One Piece - Digital Colored', 1, 'Chapter 1100')]
    expect(page(NEW, piece)).toMatchObject([{ title: 'One Piece', latestChapter: 'Chapter 1202', places: [{ sourceId: A }, { sourceId: B }] }])
    expect(page({ ...NEW, language: 'en' }, piece)[0].places[0].sourceId).toBe(B)
  })
  it('opens where it is followed, but not at an address its site has left', () => {
    const followed = (url: string) => ownOf({ followed: [{ sourceId: B, url, title: 'Kingdom', thumbnail: null, followedAt: 1 }], series: [], progress: {} })
    const places = (url: string) => page(NEW, kingdom, nothing, followed(url))[0].places.map((place) => place.url)
    expect(places('https://second-site.com/manga/another-kingdom')).toEqual(['https://second-site.com/manga/another-kingdom', kingdom[0].url])
    expect(places('https://old-second-site.com/manga/kingdom')).toEqual([kingdom[1].url, kingdom[0].url])
  })
  it('has the wide picture AniList has of it', () => {
    const facts = { adult: false, ecchi: false, readers: 9, kind: null, art: 'https://s4.anilist.co/wide.jpg' }
    expect(page(NEW, kingdom, { ...nothing, aniList: () => facts })[0].art).toBe('https://s4.anilist.co/wide.jpg')
    expect(page(NEW, kingdom)[0]).not.toHaveProperty('art')
  })
  it('is called what most sites call it, without what one of them adds', () => {
    const title = (...works: SourceMangaSummary[]) => page(NEW, works)[0].title
    expect(title(at('inkwell', 'Na Honjaman Level-Up', 1, null), at(A, 'Solo Leveling', 2, null), at(B, 'SOLO LEVELING', 3, null))).toBe('Solo Leveling')
    expect(title(at(A, 'SOLO LEVELING', 1, null), at(B, 'Solo Leveling', 2, null))).toBe('Solo Leveling')
    expect(title(at(A, 'SOLO LEVELING', 1, null))).toBe('SOLO LEVELING')
    expect(title(at(A, '(WAN) Blue Lock', 1, null), at(B, 'Blue Lock', 2, null))).toBe('Blue Lock')
    expect(title(at(A, 'Gokushufudou', 1, null), at(B, 'The Way of the Househusband', 2, null))).toBe('Gokushufudou')
    // Nobody looks for the tones of Chinese.
    const ravages = at('inkwell', 'Huǒfèng Liáoyuán', 1, null, { kind: 'manhua', names: ['The Ravages of Time', '火鳳燎原'] })
    expect([title(ravages), title(ravages, at(A, 'The Ravages Of Time (ROT)', 2, null, { kind: 'manhua' }))]).toEqual(['The Ravages of Time', 'The Ravages of Time'])
    expect(title(at('inkwell', 'Qián Bèi Jiàng Shì', 1, null, { kind: 'manhua', names: ['前輩'] }))).toBe('Qián Bèi Jiàng Shì')
  })
})

describe('the popular works', () => {
  it('stand in the order of how well they are known: a chapter of today only lifts a work a little', () => {
    const titles = page(POPULAR, [
      at(A, 'Hochiya-san is a Handful', 1, 'Chapter 1'), at(A, 'Fool Night', 2, 'Chapter 127'), at(A, 'Chainsaw Man', 90 * 24, 'Chapter 210'), at(A, 'Vagabond', 900 * 24, 'Chapter 327'),
      at(A, 'Berserk', 160 * 24, 'Chapter 386'), at(A, 'One Piece', 8 * 24, 'Chapter 1202'), at(A, 'A Tale That Nobody Knows', 0, 'Chapter 3')
    ]).map((one) => one.title)
    expect(titles).toEqual(['One Piece', 'Berserk', 'Vagabond', 'Chainsaw Man', 'Fool Night', 'Hochiya-san is a Handful', 'A Tale That Nobody Knows'])
    // Of two that are read alike the one with the new chapter comes first.
    expect(page(POPULAR, [at(A, 'Chainsaw Man', 90 * 24, null), at(A, 'Kusuriya no Hitorigoto', 1, null)])[0].title).toBe('Kusuriya no Hitorigoto')
  })
})

describe('a time that no site names', () => {
  /** A site without times: its work came so many hours ago as its place in the list goes. */
  const guess = (id: SourceId, title: string, hours: number, chapter: string | null) => ({ ...at(id, title, undefined, chapter), time: NOW - hours * HOUR })
  const eight = at(B, 'One Piece', 8 * 24, 'Chapter 1202')
  it('does not make an old chapter new', () => {
    for (const chapter of [null, 'الفصل 1202', 'الفصل 1190']) {
      const [one] = page(NEW, [guess(A, 'One Piece', 1, chapter), eight])
      expect(one).toMatchObject({ time: NOW - 8 * 24 * HOUR, latestAt: NOW - 8 * 24 * HOUR, latestChapter: 'Chapter 1202', places: [{ sourceId: B }, { sourceId: A }] })
    }
  })
  it('counts for a later chapter than any that has one, and where there is no other', () => {
    expect(page(NEW, [guess(A, 'One Piece', 1, 'الفصل 1203'), eight])[0]).toMatchObject({ time: NOW - HOUR, latestChapter: 'الفصل 1203', places: [{ sourceId: A }, { sourceId: B }] })
    expect(page(NEW, [guess(A, 'One Piece', 1, 'الفصل 1203')])[0]).toMatchObject({ time: NOW - HOUR })
    // A chapter without a number can be any.
    expect(page(NEW, [guess(A, 'One Piece', 1, 'الفصل 1203'), at(B, 'One Piece', 8 * 24, 'Epilogue')])[0]).toMatchObject({ time: NOW - 8 * 24 * HOUR })
  })
  it('is only held against the sites in the language that is chosen', () => {
    expect(page({ ...NEW, language: 'ar' }, [guess(A, 'One Piece', 1, 'الفصل 1190'), eight])[0]).toMatchObject({ time: NOW - HOUR, places: [{ sourceId: A }, { sourceId: B }] })
  })
  it('counts where the chapter was seen to come', () => {
    expect(page(NEW, [{ ...guess(A, 'One Piece', 1, 'الفصل 1190'), sure: true }, eight])[0]).toMatchObject({ time: NOW - HOUR, latestChapter: 'الفصل 1190', places: [{ sourceId: A }, { sourceId: B }] })
  })
  it('is there where a chapter opened that was sold, and the day it was put there is not told', () => {
    const [one] = page(NEW, [{ ...at(A, 'Kingdom', 30 * 24, 'الفصل 18'), time: NOW - HOUR }])
    expect(one).toMatchObject({ time: NOW - HOUR, latestChapter: 'الفصل 18' })
    expect([one.latestAt, one.places[0].latestAt]).toEqual([undefined, undefined])
  })
})

describe('the languages of a site with many', () => {
  const inkwell = (title: string, languages?: string[]) => at('inkwell', title, 1, 'Chapter 5', { languages })
  const names = (ask: FeedAsk) => page(ask, [inkwell('Kingdom', ['ar']), inkwell('Vagabond', ['ar', 'en']), inkwell('Berserk', ['en']), inkwell('Monster')]).map((one) => `${one.title} ${one.places[0].language}`).sort()
  it('puts a work under the ones it is in', () => {
    expect(names({ ...POPULAR, language: 'ar' })).toEqual(['Kingdom ar', 'Vagabond multi'])
    expect(names({ ...POPULAR, language: 'en' })).toEqual(['Berserk en', 'Monster multi', 'Vagabond multi'])
    expect(names(POPULAR)).toHaveLength(4)
  })
  it('takes a new chapter of a work in both for an English one', () => {
    expect(names({ ...NEW, language: 'ar' })).toEqual(['Kingdom ar'])
    expect(names({ ...NEW, language: 'en' })).toEqual(['Berserk en', 'Monster multi', 'Vagabond multi'])
  })
})

describe('the kind of a work', () => {
  it('is told by who knows it best', () => {
    const kind = (item: Partial<SourceMangaSummary>, asked = nothing) => { const [one] = page(NEW, [work(B, { title: 'Nobody Knows This Tale', hours: 1, ...item })], asked); return [one.kind, one.known] }
    expect(kind({ title: 'Solo Leveling' })).toEqual(['manhwa', true])
    expect(kind({ kind: 'manhua' })).toEqual(['manhua', false])
    expect(kind({ genres: ['Drama'] })).toEqual([undefined, true])
    expect(kind({ kind: 'novel' })).toEqual(['novel', true])
    expect(kind({}, { ...nothing, updates: () => ({ adult: false, kind: 'manhwa' }) })).toEqual(['manhwa', true])
    // "Manga" is what many sites write on everything.
    expect(kind({ kind: 'manga' }, { ...nothing, updates: () => ({ adult: false, kind: 'manhwa' }) })).toEqual(['manhwa', true])
    expect(kind({ kind: 'manga' })).toEqual(['manga', false])
  })
  it('chooses what is shown', () => {
    const works = [at(A, 'Solo Leveling', 1, null), at(A, 'Kingdom', 2, null), at(A, 'A Novel of Rain', 3, null, { kind: 'novel' }), at(A, 'Nobody Knows This Tale', 4, null)]
    const shown = (kind: FeedAsk['kind']) => page({ ...NEW, kind }, works).map((one) => one.title)
    expect([shown('manga'), shown('manhwa'), shown('manhua'), shown('novel')]).toEqual([['Kingdom'], ['Solo Leveling'], [], ['A Novel of Rain']])
    expect(shown(null)).toHaveLength(4)
  })
})

describe('what the window asks for', () => {
  it('is checked: what makes no sense counts as all', () => {
    expect(readFeedAsk({ order: 'new', kind: 'manhua', language: 'ar', sites: ['hazelwood', 'hazelwood', 'no site', 7] })).toEqual({ order: 'new', kind: 'manhua', language: 'ar', sites: ['hazelwood'] })
    for (const raw of [null, 7, 'x', {}, { order: 'x', kind: 'comic', language: 'fr', sites: [] }, { sites: 'x' }]) expect(readFeedAsk(raw)).toEqual({ order: 'popular', kind: null, language: null, sites: null })
  })
})
