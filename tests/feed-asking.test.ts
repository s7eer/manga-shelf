import { mkdirSync, mkdtempSync, promises as fsp, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { askAniList } from '../src/main/feed/ask-anilist'
import { readFound } from '../src/main/feed/ask-updates'
import { FeedStore, readFeed } from '../src/main/feed/store'
import type { SourceId } from '../src/shared/sources'
import { emptyLibrary, type Library, type Series } from '../src/shared/types'
import { DAY, disk, HOUR, NEW, NOW, play, PlayedSites, POPULAR, site, titles, work } from './feed-play'
import { TABLE } from './known-table'

const A: SourceId = 'custom:first-site.com'
const B: SourceId = 'custom:second-site.com'
const pass = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms)

/** AniList, which knows these works as special and all others as ordinary. */
function aniList(special: Record<number, object> = {}) {
  const asked: number[][] = []
  return { asked, query: async (_document: string, variables: Record<string, unknown> = {}): Promise<never> => {
    const ids = variables.ids as number[]
    asked.push(ids)
    return { Page: { media: ids.map((id) => ({ id, isAdult: false, genres: ['Action'], popularity: 100_000, countryOfOrigin: 'JP', format: 'MANGA', ...special[id] })) } } as never
  } }
}
/** MangaUpdates: what it finds for a title. */
function updates(found: Record<string, object[]> = {}) {
  const asked: { title: string; at: number }[] = []
  return { asked, ask: async (_url: string, body?: unknown) => {
    const { search } = body as { search: string }
    asked.push({ title: search, at: Date.now() })
    return { status: 200, text: JSON.stringify({ results: (found[search] ?? []).map((record) => ({ record: { title: search, type: 'Manga', genres: [], ...record }, hit_title: search })) }) }
  } }
}
const genres = (...names: string[]) => names.map((genre) => ({ genre }))
/** Works of the table, the most followed first. */
const FAMOUS = ['Solo Leveling', 'Berserk', 'One Piece', 'Chainsaw Man', 'Kingdom', 'Vagabond', 'Tokyo Ghoul', 'Vinland Saga', 'Hunter x Hunter', 'Monster']

describe('questions about works', () => {
  beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ['Date', 'setTimeout', 'clearTimeout'] }) })
  afterEach(() => { vi.useRealTimers() })

  it('gets the wide pictures of works with that question, and still has them after a new start', async () => {
    const sites = new PlayedSites({ info: site(A, 'en'), pages: [FAMOUS.slice(0, 3).map((title, at) => work(A, { title, hours: at }))] })
    const kept = disk(), numbers = FAMOUS.slice(0, 3).map((title) => TABLE.find(title)!.work.aniList!)
    const client = aniList({ [numbers[0]]: { bannerImage: 'https://s4.anilist.co/wide.jpg' }, [numbers[1]]: { bannerImage: 'http://elsewhere/wide.jpg' }, [numbers[2]]: { bannerImage: null } })
    const { service } = play(sites, kept, { aniList: client })
    for (let call = 0; call < 2; call++) { await service.feed(NEW, 30); await pass(1000) }
    const arts = [['Solo Leveling', 'https://s4.anilist.co/wide.jpg'], ['Berserk', undefined], ['One Piece', undefined]]
    const said = async (from: typeof service) => (await from.feed(NEW, 30)).works.map(({ title, art }) => [title, art])
    expect(await said(service)).toEqual(arts)
    kept.state = readFeed(JSON.parse(JSON.stringify(kept.state)))
    expect(await said(play(sites, kept, { aniList: client }).service)).toEqual(arts)
    expect(client.asked).toHaveLength(1)
  })

  it('asks AniList about the first works by number, each once a week, also after a new start', async () => {
    const sites = new PlayedSites({ info: site(A, 'en'), pages: [FAMOUS.map((title, at) => work(A, { title, hours: at }))] })
    const kept = disk()
    const client = aniList()
    const { service } = play(sites, kept, { aniList: client })
    await service.feed(POPULAR, 30)
    await pass(1000)
    await service.feed(POPULAR, 30)
    await pass(1000)
    expect(client.asked).toHaveLength(1)
    expect(client.asked[0]).toHaveLength(FAMOUS.length)
    vi.setSystemTime(NOW + 6 * DAY)
    const next = play(sites, kept, { aniList: client })
    for (let call = 0; call < 3; call++) { await next.service.feed(POPULAR, 30); await pass(1000) }
    expect(client.asked).toHaveLength(1)
    vi.setSystemTime(NOW + 8 * DAY)
    for (let call = 0; call < 3; call++) { await next.service.feed(POPULAR, 30); await pass(1000) }
    expect(client.asked).toHaveLength(2)
  })
  it('asks anew about what was answered while the clock ran ahead', async () => {
    const sites = new PlayedSites({ info: site(A, 'en'), pages: [[work(A, { title: 'Kingdom', hours: 1 }), work(A, { title: 'Nobody Knows This Tale', hours: 1 })]] })
    const kept = disk()
    const [client, asker] = [aniList(), updates()]
    const look = async () => { const { service } = play(sites, kept, { aniList: client, asker }); for (let call = 0; call < 3; call++) { await service.feed(NEW, 30); await pass(1000) } service.quit() }
    vi.setSystemTime(NOW + 400 * DAY)
    await look()
    vi.setSystemTime(NOW)
    await look()
    expect([client.asked.length, asker.asked.length]).toEqual([2, 2])
    // Set right while the app runs.
    const other = [aniList(), updates()] as const
    const { service } = play(sites, disk(), { aniList: other[0], asker: other[1] })
    vi.setSystemTime(NOW + 400 * DAY)
    for (let call = 0; call < 3; call++) { await service.feed(NEW, 30); await pass(1000) }
    vi.setSystemTime(NOW)
    for (let call = 0; call < 3; call++) { await service.feed(NEW, 30); await pass(2000) }
    expect([other[0].asked.length, other[1].asked.length]).toEqual([2, 2])
  })
  it('asks about a hundred and fifty works in one go', async () => {
    // Two hundred names the table knows, each a different work.
    const names = new Map(['Solo Leveling', 'Kingdom', 'Monster', 'Bleach', 'Naruto', 'Nana', 'Akira', 'Gantz', 'Pluto', 'Blame!'].map((name) => [TABLE.find(name)!.work.number, name]))
    const known = [...names].map(([number, title]) => ({ number, title }))
    const all = Array.from({ length: 200 }, (_, at) => work(A, { title: `Work ${at}`, hours: at / 10 }))
    const played = { version: 0, findByKeys: ([key]: string[]) => { const at = Number(key.slice(4)); const { number } = known[at % known.length]; const found = { ...TABLE.find(names.get(number)!)!.work, number: 1000 + at, aniList: 1000 + at }; return { work: found, all: [found] } } } as unknown as typeof TABLE
    const client = aniList()
    const { service } = play(new PlayedSites({ info: site(A, 'en'), pages: [all] }), disk(), { aniList: client, table: async () => played })
    for (let call = 0; call < 10; call++) { await service.feed(POPULAR, 200); await pass(1000) }
    expect(client.asked.map((ids) => ids.length)).toEqual([50, 50, 50])
    await pass(60_000)
    for (let call = 0; call < 10; call++) { await service.feed(POPULAR, 200); await pass(1000) }
    expect(client.asked.map((ids) => ids.length)).toEqual([50, 50, 50, 50])
    expect(new Set(client.asked.flat()).size).toBe(200)
  })
  it('takes a work off the page that AniList calls adult', async () => {
    const sites = new PlayedSites({ info: site(A, 'en'), pages: [FAMOUS.map((title, at) => work(A, { title, hours: at }))] })
    const { service, told } = play(sites, disk(), { aniList: aniList({ 105398: { isAdult: true } }) })
    await service.feed(POPULAR, 30)
    await pass(1000)
    expect(titles(await service.feed(POPULAR, 30))).toContain('Solo Leveling')
    const before = told()
    await pass(1000)
    expect(told()).toBeGreaterThan(before)
    const now = titles(await service.feed(POPULAR, 30))
    expect(now).not.toContain('Solo Leveling')
    expect(now).toHaveLength(FAMOUS.length - 1)
  })
  it('asks AniList about what one site calls ecchi, and shows it when very many read it for something else', async () => {
    const [dandadan, holes] = ['Dandadan', 'Seitokai ni mo Ana wa Aru!'].map((title) => work(A, { title, hours: 1, genres: ['Action', 'Ecchi'] }))
    const sites = new PlayedSites({ info: site(A, 'en'), pages: [[dandadan, holes, ...FAMOUS.map((title, at) => work(A, { title, hours: at }))]] })
    const client = aniList({ [TABLE.find(holes.title)!.work.aniList!]: { genres: ['Comedy', 'Ecchi'], popularity: 90_000 } })
    const { service } = play(sites, disk(), { aniList: client })
    await service.feed(POPULAR, 30)
    await pass(1000)
    expect(titles(await service.feed(POPULAR, 30))).not.toContain('Dandadan')
    await pass(1000)
    const now = titles(await service.feed(POPULAR, 30))
    expect([now.includes('Dandadan'), now.includes(holes.title)]).toEqual([true, false])
  })
  it('shows a work that is only suggestive, and not praised, when AniList has answered about it', async () => {
    const [lewd, fine] = ['Hochiya-san is a Handful', 'A Skeleton Who Was The Brave']
    const sites = () => new PlayedSites({ info: site(A, 'en'), pages: [[lewd, fine, 'Kingdom'].map((title, at) => work(A, { title, hours: at }))] })
    const answer = aniList({ [TABLE.find(lewd)!.work.aniList!]: { genres: ['Comedy', 'Ecchi'], popularity: 3340 } })
    const kept = disk()
    const { service } = play(sites(), kept, { aniList: answer })
    await service.feed(NEW, 30)
    await pass(1000)
    expect(titles(await service.feed(NEW, 30))).toEqual(['Kingdom'])
    await pass(1000)
    expect(titles(await service.feed(NEW, 30))).toEqual(expect.arrayContaining([fine, 'Kingdom']))
    expect(titles(await service.feed(NEW, 30))).toHaveLength(2)
    // At the next start it is known.
    expect(titles(await play(sites(), kept, { aniList: answer }).service.feed(NEW, 30))).toEqual([fine, 'Kingdom'])
    // Where nobody can be asked, or no answer comes, it is not held back.
    const shown = async (more: Parameters<typeof play>[2]) => { const { service: other } = play(sites(), disk(), more); for (let call = 0; call < 3; call++) { await other.feed(NEW, 30); await pass(1000) } return titles(await other.feed(NEW, 30)) }
    for (const more of [{}, { aniList: answer, allowed: () => false }, { aniList: { query: async () => { throw new Error('no') } } }]) expect((await shown(more)).sort()).toEqual([fine, lewd, 'Kingdom'].sort())
  })
  it('asks AniList again at once when the connection is back', async () => {
    const lewd = 'Hochiya-san is a Handful'
    const client = aniList({ [TABLE.find(lewd)!.work.aniList!]: { genres: ['Ecchi'], popularity: 3340 } })
    let isOffline = true
    const sites = new PlayedSites({ info: site(A, 'en'), pages: [[lewd, 'Kingdom'].map((title, at) => work(A, { title, hours: at }))], fails: 'offline' })
    const { service } = play(sites, disk(), { aniList: { query: async (document: string, variables?: Record<string, unknown>) => { if (isOffline) throw new Error('offline'); return client.query(document, variables) } } })
    sites.of(A).fails = undefined
    for (let call = 0; call < 3; call++) { await service.feed(NEW, 30); await pass(1000) }
    expect(titles(await service.feed(NEW, 30))).toContain(lewd)
    isOffline = false
    await service.refresh()
    await pass(1000)
    await service.feed(NEW, 30)
    await pass(1000)
    expect(titles(await service.feed(NEW, 30))).toEqual(['Kingdom'])
  })
  it('asks fifty in one question, and rests after a failure', async () => {
    const client = aniList()
    const facts = await askAniList({ query: async <T,>() => ({ Page: { media: [{ id: 1, isAdult: true, genres: ['Ecchi'], popularity: 7, countryOfOrigin: 'KR' }] } }) as T }, [1, 2])
    expect(facts.get(1)).toEqual({ adult: true, ecchi: true, readers: 7, kind: 'manhwa' })
    expect(facts.get(2)).toEqual({ adult: false, ecchi: false, readers: 0, kind: null })
    await expect(askAniList({ query: async <T,>() => null as T }, [1])).rejects.toThrow()
    let asked = 0
    const sites = new PlayedSites({ info: site(A, 'en'), pages: [FAMOUS.map((title) => work(A, { title, hours: 1 }))] })
    const { service } = play(sites, disk(), { aniList: { query: async () => { asked++; throw new Error('no') } } })
    for (let call = 0; call < 5; call++) { await service.feed(POPULAR, 30); await pass(1000) }
    expect(asked).toBe(1)
    expect(client.asked).toEqual([])
  })

  it('asks MangaUpdates only about works on screen that nobody knows, one every two seconds', async () => {
    const unknown = Array.from({ length: 8 }, (_, at) => work(A, { title: `Nobody Knows Tale ${at + 1}`, hours: at }))
    const sites = new PlayedSites({ info: site(A, 'en'), pages: [[...unknown, work(A, { title: 'Told by its Site', genres: ['Drama'], hours: 1 }), work(A, { title: 'Kingdom', hours: 1 })]] }, { info: site(B, 'ar', { novels: true }), pages: [[work(B, { title: 'A Novel of Rain', kind: 'novel', hours: 1 })]] })
    const asker = updates({ 'Nobody Knows Tale 1': [{ type: 'Manhwa', genres: genres('Drama') }], 'Nobody Knows Tale 2': [{ genres: genres('Smut') }] })
    const kept = disk()
    const { service } = play(sites, kept, { asker })
    await service.feed(NEW, 7)
    await pass(1000)
    const first = await service.feed(NEW, 7)
    expect(first.works.filter((one) => !one.known).map((one) => one.title)).toEqual([1, 2, 3, 4].map((at) => `Nobody Knows Tale ${at}`))
    for (let second = 0; second < 20; second++) { await pass(1000); await service.feed(NEW, 7) }
    const now = await service.feed(NEW, 7)
    // The second one is out, and another took its place at the end: that one is asked about, too.
    expect(asker.asked.map(({ title }) => title)).toEqual([1, 2, 3, 4, 5].map((at) => `Nobody Knows Tale ${at}`))
    const gaps = asker.asked.slice(1).map(({ at }, index) => at - asker.asked[index].at)
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(2000)
    // What is known now stays where it stood, with its kind.
    const rest = titles(first).filter((title) => title !== 'Nobody Knows Tale 2')
    expect(titles(now).slice(0, 6)).toEqual(rest)
    expect(now.works.find((one) => one.title === 'Nobody Knows Tale 1')).toMatchObject({ kind: 'manhwa', known: true })
    expect(now.works.find((one) => one.title === 'Nobody Knows Tale 3')?.known).toBe(false)
  })
  it('asks sixty questions a day at most, also after a new start, and each once a month', async () => {
    const sites = new PlayedSites({ info: site(A, 'en'), pages: [Array.from({ length: 80 }, (_, at) => work(A, { title: `Nobody Knows Tale ${at + 1}`, hours: at / 10 }))] })
    const found = Object.fromEntries(Array.from({ length: 40 }, (_, at) => [`Nobody Knows Tale ${at + 1}`, [{}]]))
    const asker = updates(found)
    const kept = disk()
    const look = async (minutes: number) => { const { service } = play(sites, kept, { asker }); for (let at = 0; at < minutes * 6; at++) { await service.feed(NEW, 80); await pass(10_000) } service.quit() }
    vi.setSystemTime(Date.UTC(2026, 11, 20, 1))
    await look(1)
    const early = asker.asked.length
    expect(early).toBeGreaterThan(15)
    await look(3)
    expect(asker.asked).toHaveLength(60)
    vi.setSystemTime(Date.UTC(2026, 11, 21, 1))
    await look(2)
    expect(asker.asked).toHaveLength(80)
    expect(new Set(asker.asked.map(({ title }) => title)).size).toBe(80)
    // A week later only the ones it did not have are asked about again.
    vi.setSystemTime(Date.UTC(2026, 11, 30, 1))
    await look(3)
    expect(asker.asked.slice(80).map(({ title }) => title)).toEqual(Array.from({ length: 40 }, (_, at) => `Nobody Knows Tale ${at + 41}`))
  })
  it('stops asking when nobody looks any more, and asks nobody when that is switched off', async () => {
    const sites = () => new PlayedSites({ info: site(A, 'en'), pages: [[...Array.from({ length: 50 }, (_, at) => work(A, { title: `Nobody Knows Tale ${at + 1}`, hours: at / 10 })), work(A, { title: 'Kingdom', hours: 1 })]] })
    const asker = updates()
    const { service } = play(sites(), disk(), { asker })
    await service.feed(NEW, 60)
    await pass(1000)
    await service.feed(NEW, 60)
    await pass(10 * 60_000)
    expect(asker.asked.length).toBeLessThanOrEqual(32)
    const [silentAsker, client] = [updates(), aniList()]
    const off = play(sites(), disk(), { asker: silentAsker, aniList: client, allowed: () => false })
    for (let call = 0; call < 5; call++) { await off.service.feed(NEW, 60); await pass(3000) }
    expect([silentAsker.asked, client.asked]).toEqual([[], []])
  })
})

/** AniList, asked for a work by its name: these are all it has. */
function byName(works: Record<string, unknown>[]) {
  const asked: { name: string; at: number }[] = []
  return { asked, query: async (_document: string, variables: Record<string, unknown> = {}): Promise<never> => {
    // By number it is asked for many at once, after a week.
    if (variables.ids) return { Page: { media: works.filter(({ id }) => (variables.ids as number[]).includes(id as number)) } } as never
    const words = String(variables.search).toLowerCase(), named = (one: Record<string, unknown>): string[] => [...Object.values(one.title as object), ...(one.synonyms as string[] ?? [])]
    asked.push({ name: String(variables.search), at: Date.now() })
    return { Page: { media: works.filter((one) => named(one).some((name) => String(name).toLowerCase().includes(words))) } } as never
  } }
}
const entry = (id: number, english: string, popularity: number, more: Record<string, unknown> = {}) => ({ id, title: { english, romaji: null, native: null }, synonyms: [], isAdult: false, genres: ['Action'], tags: [], averageScore: 80, popularity, countryOfOrigin: 'JP', format: 'MANGA', ...more })

describe('without a table of works', () => {
  beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ['Date', 'setTimeout', 'clearTimeout'] }) })
  afterEach(() => { vi.useRealTimers() })
  const none = { table: async () => null }

  it('goes by what the sites have among their most read, and keeps nothing behind the others', async () => {
    const tale = (at: number) => work(A, { title: `Tale ${at}`, hours: at })
    const { service } = play(new PlayedSites({ info: site(A, 'en'), pages: [Array.from({ length: 9 }, (_, at) => tale(at + 1))], mostRead: [tale(7), tale(4), work(A, { title: 'Told long ago' })] }), disk(), none)
    await service.feed(POPULAR, 30)
    await pass(1000)
    const page = await service.feed(POPULAR, 30)
    expect(titles(page).slice(0, 4)).toEqual(['Tale 7', 'Tale 4', 'Told long ago', 'Tale 1'])
    expect(page.works.map((one) => one.known).slice(0, 4)).toEqual([true, true, true, false])
    expect(page.unsorted).toBe(true)
    // With a table the page says nothing of that.
    const { service: other } = play(new PlayedSites({ info: site(A, 'en'), pages: [[tale(1)]] }))
    await other.feed(POPULAR, 30)
    await pass(1000)
    expect(await other.feed(POPULAR, 30)).not.toHaveProperty('unsorted')
  })
  it('asks AniList for the works by name, the best placed first and one every four seconds, and keeps what it said', async () => {
    const sites = () => new PlayedSites(
      { info: site(A, 'en'), pages: [[work(A, { title: 'Lamp of the North', hours: 1 }), work(A, { title: 'Nobody Knows This Tale', hours: 2 }), work(A, { title: 'Told by the Sea', hours: 3 })]], mostRead: [work(A, { title: 'Told by the Sea' })] },
      { info: site(B, 'ar'), pages: [[work(B, { title: 'مصباح الشمال', names: ['Kita no Tomoshibi'], hours: 4 }), work(B, { title: 'حكاية بلا اسم', url: 'https://second-site.com/manga/12', hours: 5 }), work(B, { title: 'رواية المطر', kind: 'novel', hours: 1 })]] }
    )
    const client = byName([entry(1, 'Lamp of the North', 300_000, { title: { english: 'Lamp of the North', romaji: 'Kita no Tomoshibi', native: '北の灯' }, countryOfOrigin: 'KR', bannerImage: 'https://s4.anilist.co/lamp.jpg' }), entry(2, 'Told by the Sea', 900), entry(3, 'Told by the Sea: Side Story', 9_000_000)])
    const kept = disk(), { service } = play(sites(), kept, { ...none, aniList: client })
    for (let second = 0; second < 30; second++) { await service.feed(POPULAR, 30); await pass(1000) }
    // The one with nothing but an Arabic name is not asked for, and neither is a novel. The third name was learned with the second answer.
    expect(client.asked.map(({ name }) => name)).toEqual(['Told by the Sea', 'Lamp of the North', 'Nobody Knows This Tale'])
    expect(client.asked.slice(1).every(({ at }, index) => at - client.asked[index].at >= 4000)).toBe(true)
    const page = await service.feed(POPULAR, 30), lamp = page.works.find(({ places }) => places.length > 1)!
    // Two sites have it under two names: AniList knows that it is one work.
    expect(lamp).toMatchObject({ kind: 'manhwa', known: true, art: 'https://s4.anilist.co/lamp.jpg' })
    expect(lamp.places.map(({ sourceId }) => sourceId).sort()).toEqual([A, B])
    expect(lamp.fame).toBeGreaterThan(4)
    kept.state = readFeed(JSON.parse(JSON.stringify(kept.state)))
    vi.setSystemTime(NOW + 6 * DAY)
    const again = async () => { const { service: next } = play(sites(), kept, { ...none, aniList: client }); client.asked.length = 0; for (let second = 0; second < 30; second++) { await next.feed(POPULAR, 30); await pass(1000) } next.quit(); return client.asked.flatMap(({ name }) => name ?? []) }
    expect(await again()).toEqual([])
    // After a week only the one it did not have, and after a month all of them.
    vi.setSystemTime(NOW + 8 * DAY)
    expect(await again()).toEqual(['Nobody Knows This Tale'])
  })
  it('asks MangaUpdates only for what AniList does not have', async () => {
    const client = byName([entry(1, 'Lamp of the North', 5000)]), asker = updates({ 'Nobody Knows This Tale': [{ type: 'Manhua' }] })
    const { service } = play(new PlayedSites({ info: site(A, 'en'), pages: [[work(A, { title: 'Lamp of the North', hours: 1 }), work(A, { title: 'Nobody Knows This Tale', hours: 2 })]] }), disk(), { ...none, aniList: client, asker })
    for (let second = 0; second < 20; second++) { await service.feed(NEW, 30); await pass(1000) }
    expect(asker.asked.map(({ title }) => title)).toEqual(['Nobody Knows This Tale'])
    const page = await service.feed(NEW, 30)
    expect(page.works.map(({ kind, known }) => [kind, known])).toEqual([['manga', true], ['manhua', true]])
    expect(page).not.toHaveProperty('unsorted')
  })
  it('leaves out what AniList calls adult, but no harmless work of the same name', async () => {
    const lewd = entry(1, 'The Quiet Lamp', 90_000, { isAdult: true, genres: ['Hentai'] })
    const shown = async (works: Record<string, unknown>[]) => {
      const { service } = play(new PlayedSites({ info: site(A, 'en'), pages: [[work(A, { title: 'The Quiet Lamp', hours: 1 })]] }), disk(), { ...none, aniList: byName(works) })
      for (let second = 0; second < 8; second++) { await service.feed(NEW, 30); await pass(1000) }
      return titles(await service.feed(NEW, 30))
    }
    expect([await shown([lewd]), await shown([lewd, entry(2, 'The Quiet Lamp', 500)])]).toEqual([[], ['The Quiet Lamp']])
  })
  it('asks nobody when that is switched off, or when nobody looks, and rests after a failure', async () => {
    const sites = () => new PlayedSites({ info: site(A, 'en'), pages: [Array.from({ length: 40 }, (_, at) => work(A, { title: `Tale ${at}`, hours: at }))] })
    const client = byName([]), off = play(sites(), disk(), { ...none, aniList: client, allowed: () => false })
    for (let call = 0; call < 5; call++) { await off.service.feed(NEW, 60); await pass(3000) }
    expect(client.asked).toEqual([])
    const { service } = play(sites(), disk(), { ...none, aniList: client })
    await service.feed(NEW, 60); await pass(1000); await service.feed(NEW, 60); await pass(10 * 60_000)
    expect(client.asked.length).toBeLessThanOrEqual(17)
    let asked = 0
    const broken = play(sites(), disk(), { ...none, aniList: { query: async () => { asked++; throw new Error('no') } } })
    for (let call = 0; call < 20; call++) { await broken.service.feed(NEW, 60); await pass(2000) }
    expect(asked).toBe(1)
  })
})

describe('what MangaUpdates answers', () => {
  const answer = (...records: object[]) => ({ results: records.map((record) => ({ record: { type: 'Manga', genres: [], ...record }, hit_title: (record as { title: string }).title })) })
  it('counts only the very name', () => {
    expect(readFound(answer({ title: 'The Quiet Lamp', type: 'Manhua' }), 'The quiet lamp!', null)).toEqual({ kind: 'manhua', adult: false })
    expect(readFound(answer({ title: 'The Quiet Lamps', genres: genres('Hentai') }), 'The Quiet Lamp', null)).toBeNull()
    expect(readFound(answer({ title: 'The Quiet Lamp', type: 'Novel' }), 'The Quiet Lamp', null)).toBeNull()
    expect(readFound('nonsense', 'The Quiet Lamp', null)).toBeNull()
  })
  it('never condemns a work for a name that a harmless one has too', () => {
    const both = answer({ title: 'The Quiet Lamp', genres: genres('Smut') }, { title: 'The Quiet Lamp', type: 'Manhwa' })
    expect(readFound(both, 'The Quiet Lamp', null)?.adult).toBe(false)
    expect(readFound(both, 'The Quiet Lamp', 'manga')?.adult).toBe(true)
    expect(readFound(answer({ title: 'The Quiet Lamp', genres: genres('Drama', 'Ecchi', 'Mature') }), 'The Quiet Lamp', null)?.adult).toBe(false)
  })
})

describe('works the person follows or reads', () => {
  beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ['Date', 'setTimeout', 'clearTimeout'] }) })
  afterEach(() => { vi.useRealTimers() })
  const series = (more: Partial<Series>): Series => ({ id: 's1', title: 'A', rootPath: 'https://x.com', spreadOffset: false, readingDirection: 'rtl', volumeMap: null, chapters: [], addedAt: 1, ...more } as Series)
  const library = (more: Partial<Library>): Library => ({ ...emptyLibrary(), ...more })
  const lists = () => new PlayedSites(
    { info: site(A, 'ar'), pages: [[work(A, { title: 'Redo of Healer', hours: 9 }), work(A, { title: 'Kingdom', hours: 9, latestChapter: 'Chapter 3' })]] },
    { info: site(B, 'en'), pages: [[work(B, { title: 'Kingdom', hours: 1, latestChapter: 'Chapter 9' }), work(B, { title: 'Freezing', hours: 1 })]] }
  )
  const page = async (own: Library | null, ask = NEW) => {
    const { service } = play(lists())
    if (own) service.setLibrary(own)
    await service.feed(ask, 30)
    await pass(1000)
    return (await service.feed(ask, 30)).works
  }
  it('never leaves them out', async () => {
    expect((await page(null)).map((one) => one.title)).toEqual(['Kingdom'])
    const followed = [{ sourceId: B, url: work(B, { title: 'Freezing' }).url, title: 'Another name', thumbnail: null, followedAt: 1 }]
    expect((await page(library({ followed, series: [series({ title: 'Redo of Healer' })] }))).map((one) => one.title).sort()).toEqual(['Freezing', 'Kingdom', 'Redo of Healer'])
  })
  it('opens them where they are read', async () => {
    expect((await page(null))[0].places.map((place) => place.sourceId)).toEqual([B, A])
    const web = (id: SourceId, url = work(id, { title: 'Kingdom' }).url) => series({ title: 'Kingdom', web: { sourceId: id, url, thumbnail: null, shelved: true, checkedAt: 1 } })
    const mine = (await page(library({ series: [web(A)] })))[0]
    expect(mine).toMatchObject({ seriesId: 's1', latestChapter: 'Chapter 3', places: [{ sourceId: A }, { sourceId: B }] })
    // The library wrote the address a little otherwise.
    const slash = (await page(library({ series: [web(A, `${work(A, { title: 'Kingdom' }).url}/`)] })))[0]
    expect(slash).toMatchObject({ latestChapter: 'Chapter 3', places: [{ sourceId: A, url: 'https://first-site.com/manga/kingdom/' }, { sourceId: B }] })
    // The site has it, and does not list it now.
    const elsewhere = (await page(library({ series: [web(A, 'https://first-site.com/manga/kingdom-by-hara')] })))[0]
    expect(elsewhere.places.map((place) => place.url)).toEqual(['https://first-site.com/manga/kingdom-by-hara', work(B, { title: 'Kingdom' }).url])
  })
})

describe('what is kept on the disk', () => {
  const folder = mkdtempSync(join(tmpdir(), 'feed-'))
  afterEach(() => { vi.useRealTimers(); rmSync(folder, { recursive: true, force: true }) })
  it('comes back as it was', async () => {
    const sites = new PlayedSites({ info: site(A, 'en'), pages: [[work(A, { title: 'Kingdom', hours: 1, genres: ['Drama'], names: ['キングダム'] })]], mostRead: [work(A, { title: 'Kingdom' })] })
    const store = new FeedStore(folder)
    const { service } = play(sites, disk(), { store, aniList: aniList(), now: () => NOW })
    await service.feed(NEW, 30)
    await new Promise((done) => setTimeout(done, 50))
    await service.feed(NEW, 30)
    await new Promise((done) => setTimeout(done, 50))
    // The app closes before the next writing.
    service.quit()
    const text = readFileSync(store.file, 'utf8')
    expect(readFeed(JSON.parse(text))).toEqual(JSON.parse(text))
    const again = await new FeedStore(folder).load()
    expect(again.lists[A]).toMatchObject({ base: 'https://first-site.com', at: NOW, pages: 1, whole: 1, items: [{ title: 'Kingdom', time: NOW - HOUR, genres: ['Drama'], names: ['キングダム'] }], mostRead: [{ title: 'Kingdom' }] })
    expect(Object.values(again.aniList)).toEqual([{ at: NOW, adult: false, ecchi: false, readers: 100_000, kind: 'manga' }])
  })
  it('goes on when the disk is full, leaves the old file as it was, and writes again when there is room', async () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mkdirSync(folder, { recursive: true })
    const old = JSON.stringify({ version: 1, lists: {}, aniList: {}, updates: {}, asked: { day: '2026-12-19', count: 3 } })
    writeFileSync(join(folder, 'feed.json'), old)
    const full = vi.spyOn(fsp, 'writeFile').mockRejectedValue(Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' }))
    const sites = new PlayedSites({ info: site(A, 'en'), pages: [[work(A, { title: 'Kingdom', hours: 1 })]] })
    const { service } = play(sites, disk(), { store: new FeedStore(folder) })
    // The clock is played, the disk is real: until this is so, both go on.
    const until = async (isSo: () => boolean) => {
      for (let turn = 0; turn < 400 && !isSo(); turn++) { await pass(500); await new Promise<void>((done) => { const timer = setInterval(() => { clearInterval(timer); done() }, 10) }) }
    }
    let shown: string[] = []
    void service.feed(NEW, 30)
    await until(() => sites.asked.length > 0)
    await service.feed(NEW, 30).then((page) => { shown = titles(page) })
    await until(() => full.mock.calls.length > 0)
    expect([shown, full.mock.calls.length > 0]).toEqual([['Kingdom'], true])
    expect([readdirSync(folder), readFileSync(join(folder, 'feed.json'), 'utf8') === old]).toEqual([['feed.json'], true])
    full.mockRestore()
    await pass(HOUR)
    await service.feed(NEW, 30)
    await until(() => readFileSync(join(folder, 'feed.json'), 'utf8') !== old)
    expect(JSON.parse(readFileSync(join(folder, 'feed.json'), 'utf8')).lists[A].items).toHaveLength(1)
    service.quit()
    quiet.mockRestore()
  })
  it('never stops the page when the file is damaged', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'feed.json'), '{"version":1,"lists":{"3a')
    expect(await new FeedStore(folder).load()).toMatchObject({ lists: {} })
    for (const raw of [null, 7, [], { version: 2 }, { version: 1, lists: 7, aniList: [], updates: { a: 1 }, asked: null }, { version: 1, lists: { nonsense: {}, 'hazelwood': { base: 'https://hazelwood.example', items: [1, { url: 'x' }, { url: 'https://hazelwood.example/a', title: 'A' }], whole: 50 } } }]) expect(readFeed(raw)).toMatchObject({ version: 1, asked: { count: 0 } })
    expect(readFeed({ version: 1, lists: { 'hazelwood': { base: 'x', items: [{ url: 'https://hazelwood.example/a', title: 'A' }], whole: 50 } } }).lists['hazelwood']).toMatchObject({ whole: 1, items: [{ title: 'A' }], mostRead: [] })
    quiet.mockRestore()
  })
})
