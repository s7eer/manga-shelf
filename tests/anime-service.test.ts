/** Asking where an anime stopped: seldom, politely, and never for the wrong work. No network here. */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ANIME_QUERY, readAired } from '../src/main/anime/ask-anilist'
import { readAnimeWork } from '../src/main/anime/ipc'
import { AnimeStops, isMeant } from '../src/main/anime/service'
import { AnimeStore } from '../src/main/anime/store'
import { PoliteAsker } from '../src/main/calendar/asker'
import { CalendarStore, type StoredUpdates } from '../src/main/calendar/store'
import { LookupError } from '../src/main/lookup'
import type { AniListSearchResult } from '../src/shared/anilist'
import type { AnimeStop, AnimeWork } from '../src/shared/anime-stop'
import type { CalendarWork } from '../src/shared/calendar/work'
import type { LookupResult } from '../src/shared/online'
import { TABLE } from './known-table'

const DAY = 86_400_000
const START = Date.parse('2026-12-26T12:00:00Z')
const JJK = { start: 'Vol 1, Chap 1 (S1) / Vol 8, Chap 64 (S2) / Vol 16, Chap 138 (S3)', end: 'Vol 8, Chap 63 (S1) / Vol 16, Chap 137 (S2) / Vol 21, Chap 181 Page 14 (S3)' }
/** By AniList's number: what it is called, and the days its series began. */
const ANILIST: Record<number, { title: string; native: string; year: number; country?: string; status?: string; chapters?: number | null; series?: string[] }> = {
  101517: { title: 'Jujutsu Kaisen', native: '呪術廻戦', year: 2018, status: 'FINISHED', chapters: 272, series: ['2020-10-03', '2023-07-06', '2026-01-09'] },
  105398: { title: 'Solo Leveling', native: '나 혼자만 레벨업', year: 2018, country: 'KR', status: 'FINISHED', chapters: 201, series: ['2024-01-07', '2025-01-05'] },
  135083: { title: 'WIND BREAKER', native: 'WIND BREAKER', year: 2021, series: ['2024-04-05', '2025-04-04'] },
  74347: { title: 'One-Punch Man', native: 'ワンパンマン', year: 2012, series: ['2015-10-05'] }
}
/** By MangaUpdates' number. */
let entries: Record<number, { title: string; native: string; year: number; type?: string; anime?: object | null }>

let folder: string, now: number, on: boolean, allowed: boolean, table: typeof TABLE | null
/** Every question, in order: "find Jujutsu Kaisen", "entry 777", "about 101517", "name Wind Breaker". */
let asked: string[]
let silent: { updates?: LookupError; aniList?: boolean }
let named: (title: string) => LookupResult<AniListSearchResult>
let waitMs: number
const NOBODY: LookupResult<AniListSearchResult> = { ok: true, value: { match: null, candidates: [] } }

const media = (id: number) => {
  const { title, native, year, country = 'JP', status = 'RELEASING', chapters = null, series = [] } = ANILIST[id]
  const edges = series.map((day) => { const [y, m, d] = day.split('-').map(Number); return { relationType: 'ADAPTATION', node: { type: 'ANIME', format: 'TV', status: 'FINISHED', startDate: { year: y, month: m, day: d } } } })
  return { id, title: { romaji: title, english: title, native }, synonyms: [], countryOfOrigin: country, format: 'MANGA', status, chapters, popularity: 1000, startDate: { year }, coverImage: {}, relations: { edges } }
}
const answer = (url: string, body: { search?: string } | null): unknown => {
  if (url.endsWith('/series/search')) {
    asked.push(`find ${body!.search}`)
    return { results: Object.entries(entries).filter(([, { title }]) => title.toLowerCase().includes(body!.search!.toLowerCase().slice(0, 6))).map(([id, { title, year, type = 'Manga' }]) => ({ record: { series_id: Number(id), title, type, year: String(year) } })) }
  }
  const id = Number(url.split('/').pop()), entry = entries[id]
  asked.push(`entry ${id}`)
  return entry && { series_id: id, title: entry.title, type: entry.type ?? 'Manga', year: String(entry.year), status: '30 Volumes (Complete)', associated: [{ title: entry.native }], publications: [], anime: entry.anime ?? { start: null, end: null } }
}

const service = (): AnimeStops => new AnimeStops({
  store: new AnimeStore(folder, () => now), calendar: new CalendarStore(folder, () => now), table: async () => table, isOn: () => on, allowed: () => allowed, now: () => now, waitMs,
  asker: new PoliteAsker({ now: () => now, sleep: async (ms) => { now += ms }, fetch: async (url, init) => {
    if (silent.updates) { asked.push('silence'); throw silent.updates }
    const said = answer(url, init.body ? JSON.parse(init.body) as { search?: string } : null)
    return new Response(JSON.stringify(said ?? {}), { status: said ? 200 : 404 })
  } }),
  aniList: { query: async (query: string, { id }: Record<string, unknown> = {}) => {
    expect(query).toBe(ANIME_QUERY)
    asked.push(`about ${id}`)
    if (silent.aniList) throw new LookupError('timeout')
    return { Media: ANILIST[id as number] ? media(id as number) : null }
  } } as never,
  lookup: async ({ title, keep }) => { expect(keep).toBe(false); asked.push(`name ${title}`); return named(title) }
})

/** A work of the library, linked to AniList. */
const linked = (id: number, change: Partial<AnimeWork> = {}): AnimeWork => {
  const { title, native, year, country = 'JP' } = ANILIST[id]
  return { title, names: [], kind: null, last: 200, entry: { id, title, romaji: title, native, names: [], country, year }, ...change }
}
/** One on a site, linked to nothing. */
const there = (title: string, change: Partial<AnimeWork> = {}): AnimeWork => ({ title, names: [], kind: null, last: 200, entry: null, ...change })
const chapters = (stop: AnimeStop | null): number[] | null => stop && stop.ends.map(({ chapter }) => chapter)
const known = (change: Partial<StoredUpdates> = {}): StoredUpdates => ({ id: 777, magazines: [], resting: false, entryAt: now, days: [], daysAt: 0, triedAt: now, ...change })
const calendarHas = (id: number, updates: StoredUpdates): void => {
  const store = new CalendarStore(folder, () => now), work = { id, title: 'x', romaji: null, native: null, names: [], country: 'JP', status: 'RELEASING', chapters: null, begins: null, cover: null, popularity: 1, page: '' }
  Object.assign(store.get().works, { [id]: { work, at: now, usedAt: now } })
  Object.assign(store.get().updates, { [id]: updates })
  store.save()
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'anime-'))
  now = START; table = TABLE; on = true; allowed = true; asked = []; silent = {}; named = () => NOBODY; waitMs = 0
  entries = {
    777: { title: 'Jujutsu Kaisen', native: '呪術廻戦', year: 2018, anime: JJK }, 778: { title: 'Jujutsu Kaisen: Another Story', native: '呪術廻戦 別', year: 2019 },
    900: { title: 'Solo Leveling', native: '나 혼자만 레벨업', year: 2018, type: 'Manhwa', anime: { start: 'Chap 0 (S1)', end: 'Chap 45 (S1) / Chap 110 (S2)' } },
    901: { title: 'Solo Leveling', native: '나 혼자만 레벨업', year: 2016, type: 'Novel', anime: { start: '', end: 'Chap 5 (S1)' } }
  }
})
afterEach(() => rmSync(folder, { recursive: true, force: true }))

describe('a work of the library', () => {
  it('keeps an answer of no entry at AniList for two weeks', async () => {
    const work = linked(105398)
    work.entry!.id = 123
    const stops = service()
    for (let visit = 0; visit < 6; visit++) expect(chapters(await stops.of(work))).toEqual([45, 110])
    expect(asked).toEqual(['find Solo Leveling', 'entry 900', 'about 123'])
    asked = []; now += 13 * DAY
    expect(chapters(await service().of(work))).toEqual([45, 110])
    expect(asked).toEqual([])
    now += 2 * DAY
    await service().of(work)
    await expect.poll(() => asked).toEqual(['about 123'])
  })
  it('is found, read, and not asked about again', async () => {
    const first = await service().of(linked(101517))
    expect(first?.ends).toEqual([{ chapter: 63, name: 'Season 1' }, { chapter: 137, name: 'Season 2' }, { chapter: 181, page: 14, name: 'Season 3' }])
    expect(asked).toEqual(['find Jujutsu Kaisen', 'entry 777', 'about 101517'])
    // Not even after a new start.
    asked = []; now += 29 * DAY
    expect(await service().of(linked(101517))).toEqual(first)
    expect(asked).toEqual([])
  })
  it('is asked about once, also when its page and the reader want to know at the same time', async () => {
    const stops = service()
    const [a, b] = await Promise.all([stops.of(linked(101517)), stops.of(linked(101517))])
    expect([chapters(a), chapters(b), asked.length]).toEqual([[63, 137, 181], [63, 137, 181], 3])
  })
  it('lets the page that was just opened ask first', async () => {
    waitMs = 60
    const stop = service().of(linked(101517))
    await new Promise((done) => setTimeout(done, 20))
    expect(asked).toEqual([])
    expect(chapters(await stop)).toEqual([63, 137, 181])
  })
  it('gets its old answer at once after a month, and the new one at the next visit', async () => {
    await service().of(linked(101517))
    entries[777].anime = { ...JJK, end: JJK.end.replace('181 Page 14', '185') }
    asked = []; now += 31 * DAY
    const stops = service()
    expect(chapters(await stops.of(linked(101517)))).toEqual([63, 137, 181])
    // Its entry is known by now: nothing is looked for again.
    await expect.poll(() => asked).toEqual(['entry 777', 'about 101517'])
    await expect.poll(async () => chapters(await stops.of(linked(101517)))).toEqual([63, 137, 185])
    expect(asked).toHaveLength(2)
  })
  it('that has no anime is asked about again after two weeks, and one whose anime goes on after one', async () => {
    entries[777].anime = null
    expect(await service().of(linked(101517))).toBeNull()
    asked = []; now += 13 * DAY
    expect([await service().of(linked(101517)), asked]).toEqual([null, []])
    entries[777].anime = { start: JJK.start, end: 'Vol 21, Chap 190 (As of EP 50)' }; now += 2 * DAY
    expect((await service().of(linked(101517)))?.ends).toEqual([{ chapter: 190, until: 'episode 50' }])
    // Nothing AniList could add to that.
    expect(asked).toEqual(['entry 777'])
    asked = []; now += 6 * DAY
    await service().of(linked(101517))
    expect(asked).toEqual([])
    now += 2 * DAY
    await service().of(linked(101517))
    await expect.poll(() => asked).toEqual(['entry 777'])
  })
  it('goes on when AniList has had more series than the text speaks of', async () => {
    entries[777].anime = { start: 'Vol 1, Chap 1 (S1) / Vol 8, Chap 64 (S2)', end: 'Vol 8, Chap 63 (S1) / Vol 16, Chap 137 (S2)' }
    expect(chapters(await service().of(linked(101517)))).toEqual([63, 137, Infinity])
    // It is kept as it is.
    expect(chapters(await service().of(linked(101517)))).toEqual([63, 137, Infinity])
  })
  it('has its answer while AniList is silent, which is asked again at the next visit', async () => {
    silent.aniList = true
    ANILIST[101517].series!.push('2026-12-01')
    try {
      const stops = service()
      expect(chapters(await stops.of(linked(101517)))).toEqual([63, 137, 181])
      silent = {}; asked = []
      // Only for its own part, and its word is waited for: there is a season the text does not know.
      expect(chapters(await stops.of(linked(101517)))).toEqual([63, 137, 181, Infinity])
      expect(asked).toEqual(['about 101517'])
      // It is out of order for longer: after three times it is left alone, and the text has to do.
      silent.aniList = true; asked = []
      for (let turn = 0; turn < 6; turn++) expect(chapters(await stops.of(linked(105398)))).toEqual([45, 110])
      expect(asked).toEqual(['find Solo Leveling', 'entry 900', 'about 105398', 'about 105398', 'about 105398'])
    } finally { ANILIST[101517].series!.pop() }
  })
})

describe('what the calendar has read already', () => {
  it('is not asked for', async () => {
    calendarHas(101517, known({ anime: { start: '', end: 'Vol 21, Chap 181 (As of EP 60)' } }))
    expect((await service().of(linked(101517)))?.ends).toEqual([{ chapter: 181, until: 'episode 60' }])
    calendarHas(74347, known({ id: null }))
    expect(await service().of(linked(74347))).toBeNull()
    expect(asked).toEqual([])
    // Where the text ends with a season, AniList has a word in it, once a month.
    calendarHas(101517, known({ anime: JJK }))
    for (let week = 0; week < 6; week++) {
      expect(chapters(await service().of(linked(101517)))).toEqual([63, 137, 181])
      now += 7 * DAY
      calendarHas(101517, known({ anime: JJK }))
    }
    await expect.poll(() => asked).toEqual(['about 101517', 'about 101517'])
  })
  it('tells which entry it is, when it was read before the app looked for an anime', async () => {
    calendarHas(101517, known())
    expect(chapters(await service().of(linked(101517)))).toEqual([63, 137, 181])
    expect(asked).toEqual(['entry 777', 'about 101517'])
  })
  it('counts when it is newer', async () => {
    await service().of(linked(101517))
    now += DAY; asked = []
    calendarHas(101517, known({ anime: { ...JJK, end: JJK.end.replace('181 Page 14', '186') } }))
    expect(chapters(await service().of(linked(101517)))).toEqual([63, 137, 186])
    // What AniList said yesterday still holds.
    expect(asked).toEqual([])
  })
})

describe('a work on a site', () => {
  it('checks a name against each page, even while the first answer is on its way', async () => {
    const stops = service(), right = there('Solo Leveling'), other = there('Solo Leveling', { last: 1000 })
    const [first, second] = await Promise.all([stops.of(right), stops.of(other)])
    expect(chapters(first)).toEqual([45, 110])
    expect(second).toBeNull()
    expect(asked).toEqual(['about 105398', 'find Solo Leveling', 'entry 900'])
  })
  it('keeps the answer for the right page when another of that name contradicts it', async () => {
    const stops = service(), right = there('Solo Leveling')
    expect(chapters(await stops.of(right))).toEqual([45, 110])
    asked = []
    expect(await stops.of({ ...right, last: 1000 })).toBeNull()
    expect(await service().of({ ...right, names: ['다른 이야기'] })).toBeNull()
    expect(chapters(await service().of(right))).toEqual([45, 110])
    expect(asked).toEqual([])
  })
  it('is found by its name, and by another one it goes by', async () => {
    expect(chapters(await service().of(there('Solo Leveling')))).toEqual([45, 110])
    expect(asked).toEqual(['about 105398', 'find Solo Leveling', 'entry 900'])
    // The same work under another title: only that name is new.
    asked = []
    expect(chapters(await service().of(there('رفع المستوى منفرداً', { names: ['Solo Leveling', '나 혼자만 레벨업'], kind: 'manhwa' })))).toEqual([45, 110])
    expect(asked.filter((question) => question.startsWith('find'))).toEqual([])
    asked = []
    await service().of(there('Solo Leveling'))
    expect(asked).toEqual([])
  })
  it('that shares its name with another one needs a sure match', async () => {
    // A manga with an anime and a manhwa without one.
    expect(await service().of(there('Wind Breaker', { kind: 'manga', last: 500 }))).toBeNull()
    expect(asked).toEqual(['name Wind Breaker'])
    asked = []
    expect(await service().of(there('Wind Breaker', { kind: 'manga', last: 500 }))).toBeNull()
    expect(asked).toEqual([])
  })
  it('is looked for at AniList when it is not among the well known ones', async () => {
    const { title, native } = ANILIST[101517]
    const candidate = { id: 101517, title, romaji: title, english: title, native, synonyms: ['Sorcery Fight'], startYear: 2018, status: 'FINISHED', chapters: 272 }
    named = () => ({ ok: true, value: { match: null, candidates: [candidate, { ...candidate, id: 5, title: 'Another', romaji: null, english: null, native: null, synonyms: [] }] } } as never)
    expect(chapters(await service().of(there('A Name Nobody Knows', { names: ['Sorcery Fight'] })))).toEqual([63, 137, 181])
    expect(asked).toEqual(['name A Name Nobody Knows', 'find Jujutsu Kaisen', 'entry 777', 'about 101517'])
    // Two that are called so are one too many.
    named = () => ({ ok: true, value: { match: null, candidates: [candidate, { ...candidate, id: 6 }] } } as never)
    expect(await service().of(there('Another Name Nobody Knows', { names: ['Sorcery Fight'] }))).toBeNull()
  })
  it('is looked for at AniList by somebody who has no table of known works', async () => {
    table = null
    const { title, native } = ANILIST[105398]
    named = () => ({ ok: true, value: { match: null, candidates: [{ id: 105398, title, romaji: title, english: title, native, synonyms: [], startYear: 2018, status: 'FINISHED', chapters: 201, more: { country: 'KR' } }] } } as never)
    expect(chapters(await service().of(there('Solo Leveling')))).toEqual([45, 110])
    expect(asked[0]).toBe('name Solo Leveling')
  })
  it('without a name is asked about by nobody', async () => expect([await service().of(there('!!!')), asked]).toEqual([null, []]))
})

describe('never the anime of another work', () => {
  const found = (id: number, change: Partial<CalendarWork> = {}): CalendarWork => {
    const { title, native, country = 'JP', status = 'RELEASING', chapters: count = null } = ANILIST[id]
    return { id, title, romaji: title, native, names: ['Shingeki no Kyojin'], country, status, chapters: count, begins: '2018', cover: null, popularity: 1, page: '', ...change }
  }
  it('goes by the entry of its own name and year, and never by a novel', async () => {
    entries = { 1: { title: 'Jujutsu Kaisen', native: '別の作品', year: 2010, anime: JJK }, 2: { title: 'Jujutsu Kaisen', native: '呪術廻戦', year: 2018, type: 'Novel', anime: JJK } }
    expect(await service().of(linked(101517))).toBeNull()
  })
  it('sees that a page speaks of another one', () => {
    const page = there('Jujutsu Kaisen', { names: ['呪術廻戦'] })
    expect(isMeant(page, found(101517))).toBe(true)
    expect(isMeant({ ...page, kind: 'manhwa' }, found(101517))).toBe(false)
    // A finished work of 272 chapters does not have 600 on any site.
    expect([isMeant({ ...page, last: 300 }, found(101517)), isMeant({ ...page, last: 600 }, found(101517)), isMeant({ ...page, last: 600 }, found(101517, { status: 'RELEASING' }))]).toEqual([true, false, true])
    // Named in Korean alone; a famous manga has its own name beside that.
    expect([isMeant({ ...page, names: ['주술회전'] }, found(101517)), isMeant({ ...page, names: ['주술회전', '呪術廻戦'] }, found(101517))]).toEqual([false, true])
    const titan = found(101517, { native: '進撃の巨人' })
    expect([['進撃の巨人'], ['別のタイトル'], ['進撃の巨人 外伝'], []].map((names) => isMeant({ ...page, names }, titan))).toEqual([true, false, true, true])
    expect(isMeant(there('Solo Leveling', { names: ['나 혼자만 레벨업'] }), found(105398))).toBe(true)
    expect(isMeant(there('Solo Leveling', { names: ['다른 이야기'] }), found(105398))).toBe(false)
  })
  it('says nothing of a work whose chapters have other numbers on the web than in the volumes', async () => {
    entries[30535847369] = { title: 'One-Punch Man', native: 'ワンパンマン', year: 2012, anime: { start: 'Vol 1, Chap 1 (S1)', end: 'Vol 8, Chap 36 (S1)' } }
    expect(await service().of(linked(74347))).toBeNull()
    // Its number is known by heart.
    expect(asked).toEqual(['entry 30535847369'])
    calendarHas(74347, known({ id: 30535847369, entryAt: now + 1, anime: { start: '', end: 'Vol 8, Chap 36 (S1)' } }))
    expect(await service().of(linked(74347))).toBeNull()
  })
})

describe('when nobody is to be asked, or nobody answers', () => {
  it('says nothing and asks nobody while it is switched off', async () => {
    await service().of(linked(101517))
    asked = []; on = false
    expect([await service().of(linked(101517)), await service().of(linked(105398)), asked]).toEqual([null, null, []])
  })
  it('has what it knows while "Look up new series online" is off, however old, and asks nobody', async () => {
    await service().of(linked(101517))
    asked = []; allowed = false; now += 60 * DAY
    expect(chapters(await service().of(linked(101517)))).toEqual([63, 137, 181])
    expect([await service().of(linked(105398)), await service().of(there('Solo Leveling')), asked]).toEqual([null, null, []])
  })
  it('keeps no silence for an answer', async () => {
    silent.updates = new LookupError('offline')
    const stops = service()
    for (let turn = 0; turn < 5; turn++) expect(await stops.of(linked(101517))).toBeNull()
    // Without a connection it is tried every time.
    expect(asked).toHaveLength(5)
    silent = {}
    expect(chapters(await stops.of(linked(101517)))).toEqual([63, 137, 181])
  })
  it('leaves a server alone for a while after three failures', async () => {
    silent.updates = new LookupError('server')
    const stops = service()
    for (let turn = 0; turn < 6; turn++) await stops.of(linked(101517))
    expect(asked).toHaveLength(3)
    silent = {}; asked = []
    expect([await stops.of(linked(101517)), asked]).toEqual([null, []])
    now += 11 * 60_000
    expect(chapters(await stops.of(linked(101517)))).toEqual([63, 137, 181])
  })
  it('asks about no more than 120 works in a day', async () => {
    const stops = service()
    for (let count = 0; count < 130; count++) await stops.of(there(`Quiet Work Number ${count}`))
    expect(asked).toHaveLength(120)
    now += DAY
    await stops.of(there('Quiet Work Number 129'))
    expect(asked).toHaveLength(121)
  })
  it('starts anew when its file is broken, and keeps what is whole in it', async () => {
    const file = join(folder, 'anime.json')
    writeFileSync(file, '{"version":1,"works":{"101')
    expect(chapters(await service().of(linked(101517)))).toEqual([63, 137, 181])
    const kept = JSON.parse(readFileSync(file, 'utf8')) as { works: Record<string, unknown> }
    writeFileSync(file, JSON.stringify({ ...kept, works: { ...kept.works, 1: { entry: 'x', at: 1 }, 2: 5, 3: { entry: 3, text: null, at: 'yesterday' } }, names: { a: 3 } }))
    asked = []
    expect(chapters(await service().of(linked(101517)))).toEqual([63, 137, 181])
    expect([Object.keys(new AnimeStore(folder, () => now).get().works), asked]).toEqual([['101517'], []])
  })
  it('forgets works nobody opened for four months', async () => {
    await service().of(linked(101517))
    now += 121 * DAY
    await service().of(linked(105398))
    expect(Object.keys(new AnimeStore(folder, () => now).get().works)).toEqual(['105398'])
  })
})

describe('what comes from outside', () => {
  it('is read with care from AniList', () => {
    const node = (format: string | null, status: string, year: number | null, month: number | null = null, day: number | null = null) => ({ type: 'ANIME', format, status, startDate: { year, month, day } })
    const edge = (relationType: string, one: object) => ({ relationType, node: one })
    const read = (...edges: unknown[]) => readAired({ relations: { edges } }, '2026-12-26')
    expect(read(edge('ADAPTATION', node('TV', 'FINISHED', 2020, 10, 3)), edge('ALTERNATIVE', node('TV', 'RELEASING', 2026)), edge('ADAPTATION', node('MOVIE', 'FINISHED', 2021, 12, 24)), edge('SIDE_STORY', node('TV', 'FINISHED', 2022, 1, 1)), edge('ADAPTATION', { ...node('TV', 'FINISHED', 2019, 1, 1), type: 'MANGA' })))
      .toEqual({ series: ['2020-10-03', '2026-01-01'], films: ['2021-12-24'] })
    // Still to come: on a day, on none yet, and put off.
    expect(read(edge('ADAPTATION', node('TV', 'NOT_YET_RELEASED', 2027, 1, 10)))).toEqual({ series: ['2027-01-10'], films: [] })
    expect(read(edge('ADAPTATION', node('TV', 'NOT_YET_RELEASED', 2027, 10)))).toEqual({ series: [], films: [], awaited: true })
    expect(read(edge('ADAPTATION', node('TV', 'NOT_YET_RELEASED', 2026, 10, 1)))).toEqual({ series: [], films: [], awaited: true })
    // Some works have nothing but shorts for the web. Beside a series they are none.
    const web = (episodes: number | null, duration: number | null, year: number, status = 'FINISHED') => edge('ADAPTATION', { ...node('ONA', status, year, 6, 17), episodes, duration }), tv = edge('ADAPTATION', node('TV', 'FINISHED', 2020, 10, 3))
    expect([read(web(40, 7, 2021)), read(tv, web(25, 1, 2021)), read(tv, web(3, 2, 2021)), read(tv, web(1, 24, 2021))].map(({ series }) => series)).toEqual([['2021-06-17'], ['2020-10-03'], ['2020-10-03'], ['2020-10-03']])
    // A season can be made for the web alone, before the one on television or behind it, and its length not be known yet.
    expect([read(web(11, 24, 2025), edge('ADAPTATION', node('TV', 'NOT_YET_RELEASED', 2027, 1, 19))), read(tv, web(12, 24, 2025)), read(tv, web(null, 24, 2026, 'RELEASING')), read(tv, web(null, null, 2027, 'NOT_YET_RELEASED'))].map(({ series }) => series))
      .toEqual([['2025-06-17', '2027-01-19'], ['2020-10-03', '2025-06-17'], ['2020-10-03', '2026-06-17'], ['2020-10-03', '2027-06-17']])
    // Told, and of no kind yet.
    expect(read(web(15, 25, 2025), edge('ADAPTATION', node(null, 'NOT_YET_RELEASED', null)))).toEqual({ series: ['2025-06-17'], films: [], awaited: true })
    expect(read(edge('ADAPTATION', node('ONA', 'FINISHED', 2021, 6, 17)), edge('ADAPTATION', node('TV', 'CANCELLED', 2022, 1, 1)))).toEqual({ series: ['2021-06-17'], films: [] })
    for (const broken of [null, 5, {}, { relations: [] }, { relations: { edges: [null, { node: 3 }, {}] } }]) expect(readAired(broken, '2026-12-26')).toEqual({ series: [], films: [] })
  })
  it('is read with care from the window', () => {
    expect(readAnimeWork({ title: ' A Work ', names: ['B', 5, ''], kind: 'poem', last: -3, entry: { id: 'x', title: 'y' } })).toEqual({ title: 'A Work', names: ['B'], kind: null, last: 0, entry: null })
    expect(readAnimeWork({ title: 'A Work', names: [], kind: 'manga', last: 12, entry: { id: 5, title: 'A', native: 'あ', year: 2018, names: ['C'] } })?.entry).toEqual({ id: 5, title: 'A', romaji: null, native: 'あ', names: ['C'], country: null, year: 2018 })
    for (const nothing of [null, 'x', {}, { title: '' }, { title: 5 }]) expect(readAnimeWork(nothing)).toBeNull()
  })
})
