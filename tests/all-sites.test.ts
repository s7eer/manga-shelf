import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isBeside, latinName, mergeResults, relevance, type SiteAnswer, type SiteAnswers } from '../src/renderer/src/state/all-sites-merge'
import { askEverywhere, findElsewhere, type Asked, type Elsewhere, type WantedWork } from '../src/renderer/src/state/ask-sites'
import type { SourceId, SourceInfo, SourceMangaDetails, SourceMangaSummary } from '../src/shared/sources'

const item = (sourceId: SourceId, title: string, extra: Partial<SourceMangaSummary> = {}): SourceMangaSummary => ({ sourceId, title, thumbnail: null, url: `https://${sourceId}/x/1`, latestChapter: null, ...extra })
const shown = (found: ReturnType<typeof mergeResults>) => found.map((work) => [work.title, work.places.map((place) => place.sourceId)])

describe('search over all sites', () => {
  it('ranks the very name over names that contain it', () =>
    expect(['Solo Leveling', 'solo-leveling!', 'Solo Leveling: Ragnarok', 'The Solo of Leveling', 'Lookism'].map((title) => relevance(title, 'Solo Leveling'))).toEqual([3, 3, 2, 1, 0]))
  it('shows a work once with every site that has it, and fills in a missing cover', () => {
    const found = mergeResults('one piece', order, {
      'custom:b.com': { items: [item('custom:b.com', 'One Piece Party'), item('custom:b.com', 'ONE-PIECE', { thumbnail: 'https://b.com/c.jpg' })] },
    })
    expect(found.map((work) => [work.title, work.places.length, work.thumbnail])).toEqual([['One Piece', 2, 'https://b.com/c.jpg'], ['One Piece Party', 1, null]])
  })
  it('a novel and the manga of the same name are two works', () => {
    expect(found.map((work) => [work.novel, work.places.length])).toEqual([[false, 1], [true, 1]])
  })
  it('drops what a site answers to everything, unless it is all there is', () => {
    expect(mergeResults('berserk', order, answers).map((work) => work.title)).toEqual(['Berserk'])
    const nothing = mergeResults('حدود شانغريلا', order, answers)
    expect(nothing.map((work) => work.rank)).toEqual([0, 0])
  })
  it('a fan comic whose name has little pictures in it is not the work itself', () => {
    // A star or a heart in a name is only its spelling.
    expect(relevance('Lucky☆Star', 'lucky star')).toBe(3)
  })
})

/* Titles and names as the sites sent them on 24 December 2026. */

describe('one work under many names', () => {
  it('is one work: the English name on some sites, the Japanese one on others', () => {
    const answers: SiteAnswers = {
    }
    const found = mergeResults('attack on titan', Object.keys(answers) as SourceId[], answers)
    // In the order they answered, under the name that was typed.
    expect(found.map((work) => work.title)).not.toContain('Fairy Tail')
    expect(shown(mergeResults('shingeki no kyojin', Object.keys(answers) as SourceId[], answers))[0][0]).toBe('Shingeki no Kyojin')
  })
    const answers: SiteAnswers = {
    }
  })
  it('a site with two works of these names keeps both, and lends the others', () => {
    const answers: SiteAnswers = {
    }
    const twice: SiteAnswers = {
    }
  })
  it('the coloured edition stays another work, though the plain name is among its own', () => {
    expect(['One Piece (Official Colored)', 'Naruto – Digital Colored', 'Levi x Petra (Doujinshi)', 'Chainsaw Man – Fan-made Chapter', 'ون بيس ملونة'].map(isBeside)).toEqual([true, true, true, true, true])
    expect(['One Piece', '(WAN) Blue Lock', 'Nanatsu no Daizai(The Seven Deadly Sins)', 'Colorful', 'Notebook of Death'].map(isBeside)).toEqual([false, false, false, false, false])
    expect(found).toHaveLength(3)
  })
})

describe('a name typed in Arabic', () => {
  const giants = novels(['هجوم العمالقة *السلام الذي ارغب به*', 'Attack on Titan: The Peace I Desire'], ['هجوم العمالقة (مانغا)', 'Attack on Titan (Manga)'])

  it('is answered with the work of that name before fan novels about it', () => {
    expect(found.map((work) => work.novel)).toEqual([false, true, true])
  })
  it('is heard in Latin letters', () => {
    expect(found.map((work) => [work.title, work.rank])).toEqual([['One Piece', 3], ['One Piece Colored', 1]])
  })
  it('has a Latin name as soon as somebody tells it', () => {
    const say = (query: string, answers: SiteAnswers) => latinName(query, Object.keys(answers) as SourceId[], answers)
    // Both names of it are Latin: the one that sounds like what was typed.
    // Only a fan's chapter or a coloured edition has the Arabic name: the work itself is called as they are, without the rest.
    expect(say('رجل المنشار', edition('Chainsaw Man – Fan-made Chapter', 'رجل المنشار'))).toBe('Chainsaw Man')
    expect(say('الحب حرب', edition('Kaguya-sama: Love is War - Digital Colored Comics', 'الحب حرب'))).toBe('Kaguya-sama: Love is War')
    expect(say('ون بيس', edition('One Piece Colored', 'ون بيس'))).toBe('One Piece')
    // Nobody has the comic, but novels about it say how it is written.
  })
})

const later = (ms: number): Promise<void> => new Promise((done) => { setTimeout(done, ms) })
type Site = Pick<SourceInfo, 'id' | 'novels'>
describe('asking every site', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })
  /** Sites that answer after so many milliseconds; what was asked is noted. */
  const world = (sites: Record<string, { after: number; novels?: true; find(query: string): SiteAnswer }>) => {
    const asked: string[] = []
    const told: Asked[] = []
    const stop = (typed: string) => askEverywhere(Object.entries(sites).map(([id, { novels }]) => ({ id, novels }) as Site), typed, async (id, query) => { asked.push(`${id}: ${query}`); await later(sites[id].after); return sites[id].find(query) }, (now) => told.push(now))
    return { asked, told, ask: stop, last: () => told[told.length - 1] }
  }
  const none: SiteAnswer = { items: [] }
  const only = (id: SourceId, title: string, names?: string[]) => (query: string): SiteAnswer => (relevance([title, ...(names ?? [])], query) === 3 && /[a-z]/i.test(query) ? { items: [item(id, title, names ? { names } : {})] } : none)

  it('asks once for a name in Latin letters', async () => {
    ask('attack on titan')
    await vi.advanceTimersByTimeAsync(25)
    expect(last()).toMatchObject({ queries: ['attack on titan'], settled: 2 })
    await vi.advanceTimersByTimeAsync(10_000)
    expect(asked).toHaveLength(3)
    expect(last().settled).toBe(3)
  })
  it('asks the sites that know no Arabic for the Latin name', async () => {
    const { asked, last, ask } = world({
    })
    ask('هجوم العمالقة')
    await vi.advanceTimersByTimeAsync(20)
    // Two sites found nothing: they are not through before the Latin name is known.
    expect(last().settled).toBe(2)
    await vi.advanceTimersByTimeAsync(5000)
    const { queries, answers, settled } = last()
    expect([queries, settled]).toEqual([['هجوم العمالقة', 'Attack on Titan'], 6])
    // Under the name it has on most sites, and nothing that was on screen has moved.
  })
    ask('ون بيس')
    await vi.advanceTimersByTimeAsync(3000)
    expect(asked).toHaveLength(3)
    await vi.advanceTimersByTimeAsync(4000)
    expect(last().settled).toBe(2)
  })
  it('settles when nobody knows the name', async () => {
    ask('قهوة الصباح')
    await vi.advanceTimersByTimeAsync(100)
    expect([asked.length, last().settled, last().queries]).toEqual([2, 2, ['قهوة الصباح']])
  })
  it('says nothing more once it was stopped', async () => {
    const stop = ask('هجوم العمالقة')
    await vi.advanceTimersByTimeAsync(20)
    const before = told.length
    stop()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(told).toHaveLength(before)
  })
})

describe('a work on the other sites', () => {
  const info = (id: SourceId): SourceInfo => ({ id, name: id, baseUrl: `https://${id}`, language: 'en', hasSearch: true })
  const wanted = (title: string, extra: Partial<WantedWork> = {}): WantedWork => ({ title, names: [], chapter: null, novel: false, ...extra })
  /** Works by site; a search finds what has the words in its title, as the sites themselves do. */
  const look = async (work: WantedWork, sites: Record<string, SourceMangaSummary[] | null>, chapters: Record<string, number> = {}): Promise<Elsewhere & { asked: string[] }> => {
    const asked: string[] = []
    let last: Elsewhere = { places: [], alike: [], silent: [] }
    await findElsewhere(Object.keys(sites).map((id) => info(id as SourceId)), work, async (id, query) => {
      asked.push(`${id}: ${query}`)
      const items = sites[id]
      return items ? { items: items.filter((entry) => entry.title.toLowerCase().includes(query.toLowerCase()) || entry.names?.some((name) => name.toLowerCase().includes(query.toLowerCase()))) } : { failed: true }
    }, async (id, url) => ({ ...item(id, 'x', { url }), description: null, author: null, artist: null, genres: [], status: 'unknown', chapters: Array.from({ length: chapters[id] ?? 5 }, (_, index) => ({ url: `${url}/${index + 1}`, title: `${index + 1}`, number: index + 1, dateText: null })) }) as SourceMangaDetails, (found) => { last = found })
    return { ...last, asked }
  }
  const at = ({ places }: Elsewhere) => places.map((place) => place.source.id)

  it('is found by its other names, also by those a site tells on the way', async () => {
    // The page of the work has told its names itself.
    expect(at(await look(wanted('Na Honjaman Level-Up', { names: ['Solo Leveling'] }), { 'custom:tik.com': [item('custom:tik.com', 'Solo Leveling')] }))).toEqual(['custom:tik.com'])
  })
  it('is not its coloured edition, not a novel, and not a stranger with a short name', async () => {
    expect(at(await look(wanted('One Piece', { names: ['OP'] }), sites))).toEqual([])
    expect(at(await look(wanted('One Piece', { novel: true }), sites))).toEqual(['b'])
  })
  it('is taken where it has chapters, on a site that has it twice', async () => {
    let last: Elsewhere = { places: [], alike: [], silent: [] }
    await findElsewhere([info('custom:a.com')], wanted('Omniscient Reader', { names: ["Omniscient Reader's Viewpoint"] }), async () => ({ items: twice }),
      async (_id, url) => ({ url, chapters: url.endsWith('full') ? [{ url: `${url}/1`, title: '1', number: 1, dateText: null }] : [] }) as unknown as SourceMangaDetails, (found) => { last = found })
    expect(last.places.map((place) => place.work.url)).toEqual(['https://a/full'])
  })
  it('a chapter that is there comes before a longer list without it, and silent sites are named', async () => {
    expect(found.places.map((place) => [place.source.id, place.same?.number])).toEqual([['b', 8], ['a', undefined]])
    expect(found.silent.map((site) => site.id)).toEqual(['c'])
  })
  it('in the language it is read in comes first among those that have the chapter', async () => {
    const sites = [['english', 'en', 40], ['arabic', 'ar', 20], ['short', 'ar', 5], ['many', 'multi', 9]] as const
    let last: Elsewhere = { places: [], alike: [], silent: [] }
    await findElsewhere(sites.map(([id, language]) => ({ ...info(`custom:${id}`), language })), wanted('Berserk', { chapter: 8, language: 'ar' }), async (id) => ({ items: [item(id, 'Berserk', { url: `https://${id}` })] }), async (id) => {
      const [, language, count] = sites.find(([name]) => id === `custom:${name}`)!
      return { chapters: Array.from({ length: count }, (_, index) => ({ url: `${id}/${index + 1}`, title: '', number: index + 1, dateText: null, ...(language === 'multi' ? { language: 'fr' } : {}) })) } as unknown as SourceMangaDetails
    }, (found) => { last = found })
    expect(last.places.map(({ source, language }) => [source.id.slice(7), language])).toEqual([['arabic', 'ar'], ['english', 'en'], ['many', 'fr'], ['short', 'ar']])
  })
  it('asks no site more than three times', async () => {
    const found = await look(wanted('Unknown Work', { names: ['First Name', 'Second Name', 'Third Name', '名前'] }), { a: [] })
    expect(found.asked).toEqual(['a: Unknown Work', 'a: First Name', 'a: Second Name'])
  })
})
