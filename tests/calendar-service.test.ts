/** Asking for the calendar: only what is due, politely, and nothing is lost when somebody does not answer. No network here. */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PoliteAsker } from '../src/main/calendar/asker'
import { areDaysDue, isPageDue, needsOf } from '../src/main/calendar/due'
import { CalendarService } from '../src/main/calendar/service'
import { CalendarStore, type StoredPage, type StoredUpdates } from '../src/main/calendar/store'
import { LookupError } from '../src/main/lookup'
import type { CalendarSnapshot } from '../src/shared/calendar/api'
import { addDays } from '../src/shared/calendar/days'
import { KNOWN_WORKS } from '../src/shared/calendar/known-works'
import { magazineById } from '../src/shared/calendar/magazines'
import { ONLY_PLACES, PAGES } from '../src/shared/calendar/pages'
import { NO_PAGES, type CalendarWork } from '../src/shared/calendar/work'
import { doorAt } from './calendar-doors-fake'

const HOUR = 3_600_000
const DAY = 24 * HOUR
const START = Date.parse('2026-12-24T14:00:00+03:00')
const page = (name: string): string => readFileSync(resolve(__dirname, 'fixtures/calendar', `${name}.html`), 'utf8')
const media = (id: number, title: string, native: string, change: Record<string, unknown> = {}) => ({ id, title: { romaji: title, english: title, native }, synonyms: [], countryOfOrigin: 'JP', format: 'MANGA', status: 'RELEASING', popularity: 1000, chapters: null, startDate: { year: 2020 }, coverImage: {}, ...change })
const FAMOUS = [media(30013, 'One Piece', 'ONE PIECE'), media(86848, 'Lookism', '외모지상주의', { countryOfOrigin: 'KR' }), media(108556, 'SPY x FAMILY', 'ケントゥリア')]
const LIBRARY = [media(500_001, 'My Quiet Work', '静かな作品')]
/** The most famous works of any state, for the search. */
const KNOWN = [FAMOUS[0], media(30011, 'Naruto', 'NARUTO -ナルト-', { status: 'FINISHED', chapters: 700, popularity: 160_000 })]
const SEARCHES: Record<string, object[]> = {
  'One Piece': [FAMOUS[0]], Naruto: [media(87_000, 'Naruto Gaiden', '外伝'), KNOWN[1]], ناروتو: [media(97_938, 'Boruto', 'BORUTO', { synonyms: ['بوروتو: ناروتو الجيل التالي'] })],
  'Sakamoto Days': [media(125_828, 'Sakamoto Days', 'SAKAMOTO DAYS')], 'Meitantei Conan': [media(30_235, 'Detective Conan', '名探偵コナン', { synonyms: ['Meitantei Conan'] })]
}

let folder: string
let now: number
/** Every question to a page or to MangaUpdates, in order. */
let asked: string[]
let toAniList: string[]
let answer: (url: string, body: any) => Response | Promise<Response>
let snapshots: CalendarSnapshot[]
let allowed: boolean
/** What AniList says instead of a list, by the kind of question. */
let broken: (kind: string) => unknown

const json = (body: unknown, status = 200, headers: Record<string, string> = {}): Response => new Response(JSON.stringify(body), { status, headers })
const releases = (last: string, gap: number, count = 8) => json({ results: Array.from({ length: count }, (_, index) => ({ record: { chapter: String(200 - index), release_date: addDays(last, -gap * index) } })) })
/** The pages of the magazines, each from its saved piece. */
const saved = new Map(Object.entries(PAGES).map(([id, { url }]) => [url, ({ jump: 'wsj' } as Record<string, string>)[id] ?? id]))
const usual = (url: string, body: any): Response => {
  const door = doorAt(url)
  if (door) return new Response(door)
  if (saved.has(url)) return new Response(page(saved.get(url)!))
  if (url.endsWith('/releases/search')) return releases(body.search === '1837085795' ? '2026-12-17' : '2026-12-20', 7)
  if (url.endsWith('/series/search')) return json({ results: [{ record: { series_id: 777, title: 'My Quiet Work', type: 'Manga', year: '2020' } }] })
  if (url.includes('/v1/series/')) return json({ series_id: Number(url.split('/').pop()), title: 'x', type: 'Manga', year: '2020', status: '3 Volumes (Ongoing)', associated: [{ title: '静かな作品' }], publications: [{ publication_name: 'Shuukan Shounen Jump' }] })
  return new Response('nothing', { status: 500 })
}

function calendar(): CalendarService {
  const aniList = { query: async (query: string, variables: Record<string, unknown> = {}) => {
    const kind = query.includes('NOT_YET') ? 'coming' : query.includes('id_in') ? `ids ${variables.ids}` : query.includes('$search') ? `search ${variables.search}` : `${query.includes('RELEASING') ? 'famous' : 'known'} ${variables.page}`
    toAniList.push(kind)
    if (answer === offline) throw new LookupError('offline')
    const wrong = broken(kind)
    if (wrong !== undefined) return wrong
    const list = kind === 'famous 1' ? FAMOUS : kind === 'known 1' ? KNOWN : kind.startsWith('ids') ? LIBRARY.filter(({ id }) => (variables.ids as number[]).includes(id)) : Object.entries(SEARCHES).find(([name]) => name.toLowerCase() === kind.replace('search ', '').toLowerCase())?.[1] ?? []
    return { Page: { media: list } }
  } } as never
  const asker = new PoliteAsker({ now: () => now, sleep: async (ms) => { now += ms }, fetch: async (url, init) => { asked.push(url.replace(/^https:\/\//, '')); return answer(url, init.body ? JSON.parse(init.body) : null) } })
  return new CalendarService({ store: new CalendarStore(folder, () => now), aniList, asker, allowed: () => allowed, tell: (snapshot) => { snapshots.push(snapshot) }, now: () => now, tellMs: 0 })
}
const offline = (): never => { throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } }) }

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'calendar-'))
  now = START; asked = []; toAniList = []; snapshots = []; allowed = true; answer = usual; broken = () => undefined
})
afterEach(() => rmSync(folder, { recursive: true, force: true }))

describe('the first look', () => {
  it('asks for the famous works, the pages of their magazines, and MangaUpdates for what those do not say', async () => {
    await calendar().look({ works: [], famous: true })
    expect(toAniList).toEqual(['famous 1', 'famous 2', 'known 1', 'known 2', 'known 3', 'known 4', 'coming'])
    // Each page once: which ones will be needed is known by heart before AniList has answered. The third work has a page of its own besides.
    const needed = new Set(Object.values(KNOWN_WORKS).flatMap(([, id]) => { const known = magazineById(id)?.page; return known && !ONLY_PLACES.has(known) ? [PAGES[known].url.replace('https://', '')] : [] }))
    expect(asked.filter((url) => !url.startsWith('api.')).sort()).toEqual([...needed, 'shonenjumpplus.com/rss/series/10834108156648240732', 'shonenjumpplus.com/episode/9253191258425836531'].sort())
    expect(needed.size).toBe(21)
    // One Piece has its day from the magazine: of it only whether it rests. Lookism has none, and of the third one everything is known.
    expect(asked.filter((url) => url.startsWith('api.'))).toEqual(['api.mangaupdates.com/v1/series/55099564912', 'api.mangaupdates.com/v1/releases/search'])
    const last = snapshots.at(-1)!
    expect([last.famous, last.asking, last.offline, last.silent, last.lookedAt !== null]).toEqual([[30013, 86848, 108556], null, false, [], true])
    expect(last.pages.issues.wsj.next).toBe('2027-01-04')
    expect(last.works.find(({ id }) => id === 86848)?.updates).toMatchObject({ url: 'https://www.mangaupdates.com/series/0udr4gz' })
    // The famous works waited for their magazines: no day that was only counted was ever shown and moved again.
    expect(snapshots.filter(({ famous }) => famous.length).every(({ pages }) => pages.issues.wsj?.next === '2027-01-04')).toBe(true)
    expect(snapshots[0].asking).toEqual({ done: 0, total: 0 })
  })
  it('asks for nothing a second time, not even after a new start', async () => {
    await calendar().look({ works: [], famous: true })
    asked = []; toAniList = []
    now += HOUR
    await calendar().look({ works: [], famous: true })
    expect([asked, toAniList]).toEqual([[], []])
    expect(snapshots.at(-1)?.pages.issues.wsj.next).toBe('2027-01-04')
  })
  it("looks after the person's own works first, and finds their entry and their magazine", async () => {
    const service = calendar()
    await service.look({ works: [500_001], famous: false })
    expect(toAniList).toEqual(['ids 500001'])
    expect(asked).toEqual(['api.mangaupdates.com/v1/series/search', 'api.mangaupdates.com/v1/series/777', 'api.mangaupdates.com/v1/releases/search', 'www.shonenjump.com/j/weeklyshonenjump/'])
    expect(service.snapshot().works).toMatchObject([{ id: 500_001, updates: { magazines: ['Shuukan Shounen Jump'] } }])
  })
  it('keeps what an entry says of the anime of a work, and tells the window nothing of it', async () => {
    const anime = { start: 'Vol 1, Chap 1', end: 'Vol 5, Chap 40 (S1)' }
    answer = (url, body) => (/\/v1\/series\/\d+$/.test(url) ? json({ series_id: 777, title: 'x', type: 'Manga', year: '2020', associated: [{ title: '静かな作品' }], anime }) : usual(url, body))
    await calendar().look({ works: [500_001], famous: false })
    expect(new CalendarStore(folder, () => now).get().updates[500_001].anime).toEqual(anime)
    expect(JSON.stringify(snapshots.at(-1))).not.toContain('Chap 40')
  })
  it('knows the most famous works of any state for a search, and does not send them with every change', async () => {
    const service = calendar()
    await service.look({ works: [], famous: true })
    expect(service.known().map(({ title }) => title)).toEqual(['One Piece', 'Naruto'])
    expect(service.snapshot().works.map(({ title }) => title)).not.toContain('Naruto')
    // Once a week is enough for that.
    toAniList = []; now += 2 * DAY
    await calendar().look({ works: [], famous: true })
    expect(toAniList.filter((kind) => kind.startsWith('known'))).toEqual([])
    now += 6 * DAY
    await calendar().look({ works: [], famous: true })
    expect(toAniList.filter((kind) => kind.startsWith('known'))).toHaveLength(4)
  })
  it('makes room for a work somebody has just looked for', async () => {
    const service = calendar()
    let after = -1
    // The first look has just begun with MangaUpdates, which takes minutes with the real pauses.
    answer = (url, body) => {
      if (url.includes('mangaupdates') && after < 0) { after = asked.length; void service.look({ works: [500_001], famous: false, byHand: true }) }
      return usual(url, body)
    }
    await service.look({ works: [], famous: true })
    // Its questions come right behind the one that was on its way: which entry it is, what stands there, its chapters.
    expect(asked.slice(after).filter((url) => url.startsWith('api.')).slice(0, 3)).toEqual(['api.mangaupdates.com/v1/series/search', 'api.mangaupdates.com/v1/series/777', 'api.mangaupdates.com/v1/releases/search'])
    expect(snapshots.at(-1)?.works.find(({ id }) => id === 500_001)?.updates?.magazines).toEqual(['Shuukan Shounen Jump'])
    // The page of its magazine was asked for once, not by each of the two.
    expect(asked.filter((url) => url.includes('weeklyshonenjump'))).toHaveLength(1)
  })
  it('leaves a moment between two questions to one server', async () => {
    const times: number[] = []
    answer = (url, body) => { if (url.includes('mangaupdates')) times.push(now); return usual(url, body) }
    await calendar().look({ works: [500_001], famous: false })
    expect(times.slice(1).every((time, index) => time - times[index] >= 1000)).toBe(true)
  })
})

describe('when something does not answer', () => {
  it('keeps what it knows without a connection, and says so', async () => {
    await calendar().look({ works: [], famous: true })
    now += 6 * DAY
    answer = offline; asked = []; toAniList = []
    const service = calendar()
    await service.look({ works: [], famous: true })
    expect(snapshots.at(-1)).toMatchObject({ offline: true, famous: [30013, 86848, 108556] })
    expect(snapshots.at(-1)?.pages.issues.wsj.next).toBe('2027-01-04')
    // It gave up after a few tries, and nothing counts as asked.
    expect(asked.length + toAniList.length).toBeLessThan(20)
    answer = usual; asked = []
    await service.look({ works: [], famous: true })
    expect(snapshots.at(-1)?.offline).toBe(false)
    expect(asked).toContain('shonenjumpplus.com/series')
  })
  it('goes on when a page was rebuilt: the others count, and the magazine keeps its usual day', async () => {
    answer = (url, body) => (url.includes('weeklyshonenjump') ? new Response('<h1>New home page</h1>') : usual(url, body))
    const service = calendar()
    await service.look({ works: [], famous: true })
    expect(snapshots.at(-1)).toMatchObject({ silent: ['Weekly Shonen Jump'], offline: false })
    expect(Object.keys(service.snapshot().pages.own).sort()).toEqual(['apanta', 'jumpplus', 'kurage', 'magapoke', 'youngaceup', 'zenonplus'])
    // It is tried again the next day, not at once.
    asked = []
    await service.look({ works: [], famous: true })
    now += DAY
    await service.look({ works: [], famous: true })
    expect(asked.filter((url) => url.includes('weeklyshonenjump'))).toHaveLength(1)
  })
  it('asks the pages again when somebody has signed in to the network of a hotel and presses "Try again"', async () => {
    answer = () => new Response('<h1>Welcome to our hotel. Please sign in</h1>')
    const service = calendar()
    await service.look({ works: [], famous: true })
    expect(snapshots.at(-1)?.silent).toContain('Weekly Shonen Jump')
    // The warning is not forgotten with the next look, nor with a new start.
    now += HOUR
    await service.look({ works: [], famous: true })
    expect(snapshots.at(-1)?.silent).toContain('Weekly Shonen Jump')
    expect(calendar().snapshot().silent).toContain('Weekly Shonen Jump')
    answer = usual; asked = []
    // Looking for one work is not that button.
    await service.look({ works: [30013], famous: false, byHand: true })
    expect(asked).not.toContain('www.shonenjump.com/j/weeklyshonenjump/')
    await service.look({ works: [], famous: true, byHand: true })
    expect(asked).toContain('www.shonenjump.com/j/weeklyshonenjump/')
    expect(snapshots.at(-1)).toMatchObject({ silent: [], pages: { issues: { wsj: { next: '2027-01-04' } } } })
    // Pressed again and again it does not ask for what has come.
    asked = []
    await service.look({ works: [], famous: true, byHand: true })
    expect(asked).toEqual([])
  })
  it('names AniList before the magazines, also when it was the last one to fail: only the first names are shown', async () => {
    answer = () => new Response('<h1>Welcome to our hotel. Please sign in</h1>')
    broken = () => new Promise((_, refuse) => { setTimeout(() => refuse(new LookupError('server')), 20) })
    await calendar().look({ works: [], famous: true })
    const { silent } = snapshots.at(-1)!
    expect(silent.length).toBeGreaterThan(3)
    expect(silent[0]).toBe('AniList')
  })
  it('keeps the famous works when AniList sends something else than its list, and asks again', async () => {
    await calendar().look({ works: [], famous: true })
    for (const [wrong, name] of [[null, 'nothing'], [{ Page: { media: [{ id: 'x' }, 5] } }, 'junk'], [{ Page: { media: [] } }, 'an empty list'], [{ Page: { media: [FAMOUS[0]] } }, 'a third of it']] as const) {
      now += DAY; broken = (kind) => (kind.startsWith('famous') ? wrong : undefined)
      const service = calendar()
      await service.look({ works: [], famous: true })
      expect([name, snapshots.at(-1)?.famous.length, snapshots.at(-1)?.silent]).toEqual([name, 3, ['AniList']])
      // It is not taken for today's list: the button really asks.
      broken = () => undefined; toAniList = []
      await service.look({ works: [], famous: true, byHand: true })
      expect([name, toAniList[0], snapshots.at(-1)?.famous.length, snapshots.at(-1)?.silent]).toEqual([name, 'famous 1', 3, []])
    }
  })
  it('keeps the chapters it knows when MangaUpdates answers with something else, or with nothing for every work', async () => {
    await calendar().look({ works: [500_001], famous: true })
    const known = () => Object.fromEntries(Object.entries(new CalendarStore(folder, () => now).get().updates).map(([id, { days }]) => [id, days.length]))
    const before = known()
    expect(Object.values(before).filter(Boolean).length).toBeGreaterThan(1)
    // A field has another name, the rows are of another kind, or all of them are gone.
    for (const changed of [{ releases: [] }, { results: [{ entry: { day: 5 } }] }, { results: [] }, null]) {
      now += 9 * DAY; asked = []
      answer = (url, body) => (url.endsWith('/releases/search') ? json(changed) : usual(url, body))
      await calendar().look({ works: [500_001], famous: true })
      expect(snapshots.at(-1)?.silent, JSON.stringify(changed)).toEqual(['MangaUpdates'])
      expect(known()).toMatchObject(before)
      // It is left alone after a few tries.
      expect(asked.filter((url) => url.endsWith('/releases/search')).length).toBeLessThanOrEqual(3)
    }
  })
  it('believes that one work alone lost its chapters there, and does not ask for them again and again', async () => {
    await calendar().look({ works: [500_001], famous: true })
    now += 9 * DAY; asked = []
    answer = (url, body) => (url.endsWith('/releases/search') && body.search === '777' ? json({ results: [] }) : usual(url, body))
    const service = calendar()
    await service.look({ works: [500_001], famous: true })
    expect(snapshots.at(-1)?.silent).toEqual([])
    expect(service.snapshot().works.find(({ id }) => id === 500_001)?.updates?.days).toHaveLength(8)
    asked = []
    await service.look({ works: [500_001], famous: true })
    expect(asked).toEqual([])
  })
  it("has the days of the person's own works on the first day while AniList is silent, and waits for it only once", async () => {
    const own: CalendarWork = { id: 30013, title: 'One Piece', romaji: 'ONE PIECE', native: 'ONE PIECE', names: [], country: 'JP', status: 'RELEASING', chapters: null, begins: '1997', cover: null, popularity: 0, page: 'https://anilist.co/manga/30013' }
    broken = () => { throw new LookupError('timeout') }
    const service = calendar()
    await service.look({ works: [30013], famous: true, known: [own] })
    const last = snapshots.at(-1)!
    expect(last).toMatchObject({ famous: [], silent: ['AniList'], works: [{ id: 30013, title: 'One Piece' }] })
    expect(last.pages.issues.wsj.next).toBe('2027-01-04')
    // Four questions waited a quarter of a minute each before.
    expect(toAniList).toHaveLength(1)
    // Once it answers its word counts, and everything else is asked for.
    broken = () => undefined; toAniList = []
    await service.look({ works: [30013], famous: true, byHand: true })
    expect(toAniList.slice(0, 2)).toEqual(['ids 30013', 'famous 1'])
    expect(snapshots.at(-1)).toMatchObject({ famous: [30013, 86848, 108556], silent: [] })
  })
  it('leaves a page alone that turns programs away', async () => {
    answer = (url, body) => (url.includes('weeklyshonenjump') ? new Response('no', { status: 403 }) : usual(url, body))
    const service = calendar()
    for (let day = 0; day < 10; day++) { await service.look({ works: [], famous: true, byHand: true }); now += DAY }
    expect(asked.filter((url) => url.includes('weeklyshonenjump'))).toHaveLength(1)
  })
  it('stops when a server asks for quiet, for as long as it says', async () => {
    answer = (url, body) => (url.includes('mangaupdates') ? json({}, 429, { 'retry-after': '7200' }) : usual(url, body))
    const service = calendar()
    await service.look({ works: [], famous: true })
    expect(asked.filter((url) => url.includes('mangaupdates'))).toHaveLength(1)
    now += HOUR
    await service.look({ works: [], famous: true })
    expect(asked.filter((url) => url.includes('mangaupdates'))).toHaveLength(1)
    now += 2 * HOUR; answer = usual
    await service.look({ works: [], famous: true })
    expect(snapshots.at(-1)?.silent).toEqual([])
    expect(asked.filter((url) => url.includes('mangaupdates')).length).toBeGreaterThan(2)
  })
  it('forgets works nobody looked at for two months, and keeps the famous ones', async () => {
    const service = calendar()
    await service.find('One Piece')
    await service.look({ works: [500_001], famous: true })
    now += 61 * DAY
    await calendar().look({ works: [], famous: true })
    const kept = JSON.parse(readFileSync(join(folder, 'calendar.json'), 'utf8'))
    expect([Object.keys(kept.works), Object.keys(kept.updates)].map((ids) => ids.includes('500001'))).toEqual([false, false])
    expect(Object.keys(kept.works)).toEqual(expect.arrayContaining(['30013', '86848', '108556']))
  })
  it('starts anew when its file is broken', async () => {
    writeFileSync(join(folder, 'calendar.json'), '{"version":1,"works":{"1":{"work":3}},"pages":{"jump":{"at":"x"},"evil":{"at":1,"triedAt":1,"read":null}}')
    expect(calendar().snapshot([1])).toMatchObject({ works: [], famous: [], lookedAt: null })
    writeFileSync(join(folder, 'calendar.json'), JSON.stringify({ version: 1, works: { 1: { work: 3 } }, pages: { jump: { at: 'x' }, evil: { at: 1, triedAt: 1, read: null } } }))
    expect(calendar().snapshot([1])).toMatchObject({ works: [], famous: [], lookedAt: null })
  })
})

describe('"Look up new series online" is off', () => {
  it('asks for nothing by itself, but for what a person asks', async () => {
    allowed = false
    const service = calendar()
    await service.look({ works: [500_001], famous: true })
    expect([asked, toAniList, snapshots.at(-1)?.allowed]).toEqual([[], [], false])
    expect(await service.find('One Piece')).toEqual({ ok: true, value: [30013] })
    await service.look({ works: [30013], famous: false, byHand: true })
    expect(asked).toContain('www.shonenjump.com/j/weeklyshonenjump/')
  })
})

describe('"Look up new series online" is switched off in the middle of a look', () => {
  it('asks for nothing more', async () => {
    answer = (url, body) => { if (asked.length === 5) allowed = false; return usual(url, body) }
    await calendar().look({ works: [], famous: true })
    // The four servers that were being asked at that moment, and no other.
    expect(asked.length).toBeLessThan(9)
    expect(snapshots.at(-1)).toMatchObject({ asking: null, allowed: false })
    expect(snapshots.at(-1)?.silent).toEqual([])
  })
})

describe('a search', () => {
  it('is asked once, and says when it could not be', async () => {
    const service = calendar()
    expect(await service.find('One Piece')).toEqual({ ok: true, value: [30013] })
    expect(await service.find('one  piece ')).toEqual({ ok: true, value: [30013] })
    expect(toAniList).toEqual(['search One Piece'])
    expect(await service.find('  ')).toEqual({ ok: true, value: [] })
    expect(await service.find('zzz')).toEqual({ ok: true, value: [] })
    answer = offline
    expect(await service.find('Berserk')).toMatchObject({ ok: false, error: 'offline' })
  })
  const named = (...found: [hit: string, title: string, type?: string][]) => { answer = (url, body) => (url.endsWith('/series/search') ? json({ results: found.map(([hit, title, type = 'Manga'], index) => ({ hit_title: hit, record: { series_id: 5000 + index, title, type } })) }) : usual(url, body)) }
  it('finds a name in Arabic letters through MangaUpdates', async () => {
    named(['ون بيس', 'One Piece'])
    expect(await calendar().find('ون بيس')).toEqual({ ok: true, value: [30013] })
    expect(toAniList.sort()).toEqual(['search One Piece', 'search ون بيس'].sort())
  })
  it('asks MangaUpdates also when AniList has found something: that may be a side work', async () => {
    named(['ناروتو', 'Naruto'], ['ناروتو ريتسودين', 'Naruto Retsuden (Novel)', 'Novel'])
    expect(await calendar().find('مذكرة الموت')).toMatchObject({ ok: true })
    // As it was typed, not in the letters the app compares with.
    expect(toAniList).toEqual(['search مذكرة الموت'])
    // The one that is called so first, and not what AniList names first for "Naruto".
    expect(await calendar().find('ناروتو')).toEqual({ ok: true, value: [30011, 97_938] })
  })
  it('hears a name that is written in another way, in the name that was found or in its title', async () => {
    named(['أيام ساكاموتو', 'Sakamoto Days'], ['الم تسمع بي؟ أنا ساكاموتو', 'Sakamoto Desu ga?'])
    expect(await calendar().find('ساكاموتو دايز')).toEqual({ ok: true, value: [125_828] })
  })
  it('finds the work itself when only its films and side works are known by that name', async () => {
    named(['المحقق  كونان :اصدار الخاص', 'Meitantei Conan: Tokubetsu Hen'], ['المحقق كونان: جلاد زيرو', 'Meitantei Conan: Zero no Shikkounin'])
    expect(await calendar().find('المحقق كونان')).toEqual({ ok: true, value: [30_235] })
  })
  it('asks for the name alone when nothing is called what was typed', async () => {
    expect(await calendar().find('Sakamoto Days season 2')).toEqual({ ok: true, value: [125_828] })
    expect(toAniList).toEqual(['search Sakamoto Days season 2', 'search sakamoto days'])
  })
  it('asks nobody for signs without a letter', async () => {
    expect([await calendar().find('???'), await calendar().find('😀')]).toEqual([{ ok: true, value: [] }, { ok: true, value: [] }])
    expect([asked, toAniList]).toEqual([[], []])
  })
  it('does not take a work that only shares a word with the name for the one that is meant', async () => {
    answer = (url, body) => (url.endsWith('/series/search') ? json({ results: [{ hit_title: 'قهوة و فانيليا', record: { series_id: 5, title: 'One Piece', type: 'Manga' } }] }) : usual(url, body))
    expect(await calendar().find('قهوة الصباح')).toEqual({ ok: true, value: [] })
  })
})

describe('what is due', () => {
  const read = (issue: object): StoredPage => ({ at: START, triedAt: START, last: 'fine', read: { issues: { wsj: issue }, own: {} } })
  it('a page once a day at most, and only when its day has come or it is old', () => {
    const jump = read({ issue: '2026-12-21', double: true, next: '2027-01-04' })
    expect([1 * HOUR, 2 * DAY, 6 * DAY].map((later) => isPageDue(jump, START + later))).toEqual([false, false, true])
    const monday = Date.parse('2027-01-04T00:00:00+09:00')
    expect([isPageDue({ ...jump, at: monday - 2 * DAY, triedAt: monday - 2 * DAY }, monday - HOUR), isPageDue({ ...jump, at: monday - 2 * DAY, triedAt: monday - 2 * DAY }, monday)]).toEqual([false, true])
    expect(isPageDue({ ...jump, at: monday - 2 * DAY, triedAt: monday - HOUR }, monday)).toBe(false)
    expect(isPageDue(undefined, START)).toBe(true)
  })
  const work = (change: Partial<CalendarWork>): CalendarWork => ({ id: 1, title: 'x', romaji: null, native: null, names: [], country: 'JP', status: 'RELEASING', chapters: null, begins: null, cover: null, popularity: 0, page: '', ...change })
  const days = (last: string, ...gaps: number[]): string[] => gaps.reduce((list, gap) => [...list, addDays(list.at(-1)!, -gap)], [last])
  const updates = (change: Partial<StoredUpdates> = {}): StoredUpdates => ({ id: 1, magazines: [], resting: false, entryAt: START, days: days('2026-12-23', 7, 7, 7, 7, 7, 7), daysAt: START, triedAt: START, ...change })
  it('chapters again once the day they were expected on has come', () => {
    expect([DAY, 3 * DAY, 6 * DAY + 12 * HOUR].map((later) => areDaysDue(updates(), START + later, false))).toEqual([false, false, true])
    expect(areDaysDue(updates({ days: ['2026-11-10'] }), START + 5 * DAY, false)).toBe(false)
    expect(areDaysDue(updates({ days: ['2026-11-10'] }), START + 5 * DAY, true)).toBe(true)
  })
  it('chapters every six hours for a bell that has nobody else to go by: the work rests, or no day is known', () => {
    // Hunter x Hunter came back, and its bell rang up to seven days later: AniList still said that it rests.
    const rests = (own: boolean | 'bell', hours: number) => needsOf(work({ id: 30002, status: 'HIATUS', updates: { url: null, entry: true, magazines: [], resting: true, days: ['2026-07-09'], askedAt: START } }), updates({ id: 1, days: ['2026-07-09'], entryAt: START }), NO_PAGES, own, START + hours * HOUR)
    expect([5, 7, 30].map((hours) => rests('bell', hours))).toEqual([[], ['days'], ['days']])
    expect([7, 30].map((hours) => rests(true, hours))).toEqual([[], []])
    // One whose day stands on the page of its magazine is told by that.
    const pages = { issues: { wsj: { issue: '2026-12-21', next: '2027-01-04' } }, own: {} }
    const printed = (hours: number) => needsOf(work({ id: 30013 }), updates({ id: 1, days: ['2026-12-20'], entryAt: START }), pages, 'bell', START + hours * HOUR)
    expect([7, 21, 23].map(printed)).toEqual([[], [], ['days']])
  })
  it('nothing for a work that is finished, and of a stranger only every two weeks', () => {
    expect(needsOf(work({ status: 'FINISHED' }), undefined, NO_PAGES, true, START)).toEqual([])
    expect(needsOf(work({}), undefined, NO_PAGES, true, START)).toEqual(['find', 'days'])
    expect(needsOf(work({}), updates({ id: null }), NO_PAGES, true, START + DAY)).toEqual([])
    // The clock stood a year ahead when it was asked for.
    expect(needsOf(work({}), updates({ id: null, triedAt: START + 365 * DAY }), NO_PAGES, true, START)).toEqual(['find', 'days'])
    expect(needsOf(work({ id: 86848 }), updates({ entryAt: START + 365 * DAY }), NO_PAGES, true, START)).toEqual(['entry'])
    expect(needsOf(work({ id: 86848 }), undefined, NO_PAGES, false, START)).toEqual(['days'])
    expect(needsOf(work({ id: 86848 }), undefined, NO_PAGES, true, START)).toEqual(['entry', 'days'])
  })
})
