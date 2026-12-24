/** Asking the doors that print a next day themselves: only where a shown work needs them, seldom, and nothing is lost when one is shut. */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { inTurns, PoliteAsker } from '../src/main/calendar/asker'
import { askIssues } from '../src/main/calendar/doors'
import { calendarFetch } from '../src/main/calendar/network'
import { CalendarService } from '../src/main/calendar/service'
import { CalendarStore } from '../src/main/calendar/store'
import { LookupError } from '../src/main/lookup'
import type { CalendarSnapshot } from '../src/shared/calendar/api'
import { whenOf } from '../src/shared/calendar/when'
import { readAniListWork } from '../src/shared/calendar/work'
import { doorAt, shopTitle } from './calendar-doors-fake'

const HOUR = 3_600_000
const DAY = 24 * HOUR
const RIYADH = 'Asia/Riyadh'
const START = Date.parse('2026-12-24T14:00:00+03:00')
const media = (id: number, title: string, native: string, change: Record<string, unknown> = {}) => ({ id, title: { romaji: title, english: title, native }, synonyms: [], countryOfOrigin: 'JP', format: 'MANGA', status: 'RELEASING', popularity: 1000, chapters: null, startDate: { year: 2020 }, coverImage: {}, ...change })
const RURI = media(150440, 'RuriDragon', 'ルリドラゴン'), KINGDOM = media(46765, 'Kingdom', 'キングダム'), HUNDRED = media(114416, 'The 100 Girlfriends', '君のことが大大大大大好きな100人の彼女')
const MIERUKO = media(105097, 'Mieruko-chan', '見える子ちゃん'), SPIDER = media(86952, "So I'm a Spider", '蜘蛛ですが、なにか？'), BERSERK = media(30002, 'Berserk', 'ベルセルク'), NOZAKI = media(59211, 'Nozaki-kun', '月刊少女野崎くん')
const CENTURIA = media(900_001, 'Centuria', 'ケントゥリア')

let folder: string
let now: number
let asked: string[]
let works: ReturnType<typeof media>[]
let door: (url: string) => Response | string | null
let snapshots: CalendarSnapshot[]
let allowed: boolean

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status })
/** MangaUpdates knows the works, and none of their chapters. */
const updates = (url: string, body: { search?: string } | null): Response => {
  if (url.endsWith('/releases/search')) return json({ results: [] })
  if (url.endsWith('/series/search')) return json({ results: [{ record: { series_id: 778, title: String(body?.search), type: 'Manga', year: '2020' } }] })
  return json({ series_id: 778, title: 'Centuria', type: 'Manga', year: '2020', status: '', associated: [{ title: 'ケントゥリア' }], publications: [{ publication_name: 'Shounen Jump +' }] })
}
function calendar(): CalendarService {
  const aniList = { query: async (query: string, variables: Record<string, unknown> = {}) => ({ Page: { media: query.includes('id_in') ? works.filter(({ id }) => (variables.ids as number[]).includes(id)) : query.includes('NOT_YET') || variables.page !== 1 ? [] : works } }) } as never
  const asker = new PoliteAsker({
    now: () => now, sleep: async (ms) => { now += ms },
    fetch: async (url, init) => {
      asked.push(url.replace(/^https:\/\//, ''))
      if (url.includes('mangaupdates')) return updates(url, init.body ? JSON.parse(init.body) as { search?: string } : null)
      const answer = door(url)
      return typeof answer === 'string' ? new Response(answer) : answer ?? new Response('nothing', { status: 404 })
    }
  })
  return new CalendarService({ store: new CalendarStore(folder, () => now), aniList, asker, allowed: () => allowed, tell: (snapshot) => { snapshots.push(snapshot) }, now: () => now, tellMs: 0 })
}
/** What the window would say of a work now. */
const say = (service: CalendarService, id: number, at = now): string => { const { works: known, pages } = service.snapshot([id]); return whenOf(known.find((one) => one.id === id)!, pages, at, RIYADH).text }
const look = (service: CalendarService, ...ids: number[]): Promise<void> => service.look({ works: ids, famous: false })
const pagesAsked = (): string[] => asked.filter((url) => !url.startsWith('api.'))

beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'doors-')); now = START; asked = []; snapshots = []; allowed = true; works = [RURI, KINGDOM, HUNDRED, MIERUKO, SPIDER, BERSERK, NOZAKI, CENTURIA]; door = doorAt })
afterEach(() => rmSync(folder, { recursive: true, force: true }))

describe('the page of a work', () => {
  it('is found through the feed, and says the exact day', async () => {
    const service = calendar()
    await look(service, 150440)
    expect(pagesAsked().filter((url) => !url.endsWith('/series'))).toEqual(['shonenjumpplus.com/rss/series/17106371853091411447', 'shonenjumpplus.com/episode/9253191258425836531'])
    expect(say(service, 150440)).toBe('Sunday 24 January, on Shonen Jump+')
    expect(service.snapshot().read).toEqual([{ name: 'Shonen Jump+', url: 'https://shonenjumpplus.com/series', at: expect.any(Number) }])
  })
  it('is asked again when its day has come, and what came stays under that day', async () => {
    await look(calendar(), 150440)
    asked = []; now = Date.parse('2027-01-24T17:00:00+03:00')
    // Shortly before: only the look at a day that is near.
    await look(calendar(), 150440)
    expect(pagesAsked().filter((url) => url.includes('/episode/'))).toHaveLength(1)
    asked = []; now = Date.parse('2027-01-24T18:35:00+03:00')
    door = (url) => doorAt(url)?.replaceAll('Sun, 13 Dec 2026 15:00:00', 'Sun, 24 Jan 2027 15:00:00').replace('01月25日', '02月22日') ?? null
    const service = calendar()
    await look(service, 150440)
    expect(pagesAsked().filter((url) => url.includes('/episode/'))).toHaveLength(1)
    expect([say(service, 150440), say(service, 150440, Date.parse('2027-01-25T10:00:00+03:00'))]).toEqual(['Out today, on Shonen Jump+', 'Sunday 21 February, on Shonen Jump+'])
  })
  it('is found for a work nobody knows by heart: by the list, then by its first chapter, once', async () => {
    const list = '<h2 class="series-list-date-week monday">月曜日</h2><a href="https://shonenjumpplus.com/episode/17106371852950440097"><h2 class="series-list-title">ケントゥリア</h2></a>'
    door = (url) => (url.endsWith('shonenjumpplus.com/series') ? list : doorAt(url))
    const service = calendar()
    await look(service, 900_001)
    expect(pagesAsked()).toEqual(['shonenjumpplus.com/series', 'shonenjumpplus.com/episode/17106371852950440097', 'shonenjumpplus.com/rss/series/17106371853091411447', 'shonenjumpplus.com/episode/9253191258425836531'])
    expect(say(service, 900_001)).toBe('Sunday 24 January, on Shonen Jump+')
    asked = []; now += 20 * DAY
    await look(calendar(), 900_001)
    expect(pagesAsked().filter((url) => !url.endsWith('/series'))).toEqual(['shonenjumpplus.com/rss/series/17106371853091411447', 'shonenjumpplus.com/episode/9253191258425836531'])
  })
  it('costs only itself when it is shut or was rebuilt: the weekday of the list stands in', async () => {
    const list = '<h2 class="series-list-date-week monday">月曜日</h2><a href="https://shonenjumpplus.com/episode/17106371853091617526"><h2 class="series-list-title">ルリドラゴン</h2></a>'
    for (const shut of [new Response('no', { status: 403 }), '<html>new</html>']) {
      rmSync(join(folder, 'calendar.json'), { force: true })
      door = (url) => (url.endsWith('/series') ? list : url.includes('/rss/') ? (typeof shut === 'string' ? shut : new Response('no', { status: 403 })) : doorAt(url))
      const service = calendar()
      await look(service, 150440)
      expect(say(service, 150440)).toBe('Sundays, on Shonen Jump+, but perhaps not every week')
      expect(snapshots.at(-1)?.silent).toEqual(['Shonen Jump+'])
    }
    // Turned away: left alone for two weeks.
    rmSync(join(folder, 'calendar.json'), { force: true })
    door = (url) => (url.endsWith('/series') ? list : new Response('no', { status: 403 }))
    const service = calendar()
    await look(service, 150440)
    asked = []
    for (let day = 0; day < 10; day++) { now += DAY; await look(service, 150440) }
    expect(asked.filter((url) => url.includes('/rss/'))).toEqual([])
  })
  it('needs no list where its place is known by heart', async () => {
    const service = calendar()
    await look(service, 59211)
    expect(pagesAsked()).toEqual(['www.ganganonline.com/title/6'])
    expect(say(service, 59211)).toBe('Wednesday 27 January, on Gangan Online')
  })
})

describe('the shop', () => {
  it('is asked once for all works of a magazine, and only for the title of its page', async () => {
    const service = calendar()
    await look(service, 46765, 114416)
    expect(pagesAsked()).toEqual(['www.fujisan.co.jp/product/2680/next/'])
    expect([say(service, 46765), say(service, 114416)]).toEqual(Array(2).fill('Wednesday 6 January, in Weekly Young Jump according to the shop Fujisan, if it takes no break'))
    expect(service.snapshot().read).toEqual([{ name: 'Fujisan', url: 'https://www.fujisan.co.jp/', at: expect.any(Number), isShop: true }])
    asked = []; now += 5 * DAY
    await look(calendar(), 46765)
    expect(pagesAsked()).toEqual([])
  })
  it('is not asked where the magazine prints its next issue itself, nor for a work that comes far too seldom', async () => {
    works = [media(30013, 'One Piece', 'ONE PIECE'), BERSERK]
    door = (url) => (url.includes('weeklyshonenjump') ? readFileSync(join(__dirname, 'fixtures/calendar/wsj.html'), 'utf8') : doorAt(url))
    await look(calendar(), 30013, 30002)
    expect(pagesAsked()).toEqual(['www.shonenjump.com/j/weeklyshonenjump/'])
  })
  it('says nothing when nobody has registered the issue, and is asked again after three days', async () => {
    door = (url) => (url.includes('fujisan') ? shopTitle('週刊ヤングジャンプ', null, '2027年01月07日') : doorAt(url))
    const service = calendar()
    await look(service, 46765)
    expect(say(service, 46765)).toBe('Wednesday 6 January or a week later, the usual day of Weekly Young Jump')
    expect(service.snapshot().read).toEqual([])
    asked = []
    for (let day = 1; day <= 3; day++) { now += DAY; await look(service, 46765) }
    expect(pagesAsked()).toHaveLength(1)
  })
  it('is left out while nothing answers, and what it said before stays', async () => {
    await look(calendar(), 46765)
    door = () => { throw new LookupError('timeout') }
    now += 15 * DAY
    const service = calendar()
    await look(service, 46765)
    expect(service.snapshot().silent).toContain('Fujisan')
    expect(say(service, 46765, START)).toBe('Wednesday 6 January, in Weekly Young Jump according to the shop Fujisan, if it takes no break')
  })
})

describe('the page of the issue on sale', () => {
  const ZOM = media(104660, 'Zom 100', 'ゾン100')
  const front = readFileSync(join(__dirname, 'fixtures/calendar/shogakukan.html'), 'utf8')
  const issue = (day: string | null) => `<div id="title_box"><h1>月刊サンデーGX</h1>${day ? `<div class="next_list">「月刊サンデーGX 2月号」は${day}に発売予定です。</div>` : ''}</div>`
  it("is the publisher's own word, so the shop is not asked", async () => {
    works = [ZOM]
    door = (url) => (url === 'https://shogakukan-comic.jp/' ? front : url.endsWith('magazine?cd=0412501127') ? issue('2027/01/19') : doorAt(url))
    const service = calendar()
    await look(service, 104660)
    expect(pagesAsked()).toEqual(['shogakukan-comic.jp/', 'shogakukan-comic.jp/magazine?cd=0412501127'])
    const { works: known, pages } = service.snapshot()
    expect(whenOf(known[0], pages, now, RIYADH)).toMatchObject({ sure: 'printed', text: 'Monday 18 January, in Sunday GX, if it takes no break', source: { name: 'the page of the issue on sale of Sunday GX', url: 'https://shogakukan-comic.jp/magazine?cd=0412501127' } })
    // Nothing new to ask the next day.
    asked = []; now += DAY
    await look(service, 104660)
    expect(pagesAsked()).toEqual([])
  })
  it('lets a work wait for the shop only where it prints no day itself', async () => {
    const zom = readAniListWork(ZOM)!
    const facts = { issues: { sundaygx: { issue: '2026-12-18', code: '0412501127' } }, own: {} }
    const waiting = async (day: string | null): Promise<number[]> => {
      const done: number[] = []
      const store = new CalendarStore(folder, () => now)
      const asker = new PoliteAsker({ now: () => now, sleep: async () => undefined, fetch: async () => new Response(issue(day)) })
      await askIssues({ store, asker, now: () => now, again: () => false, step: (_place, ask) => ask(), sideBySide: async (due, ask) => { for (const one of due) await ask(one) }, asked: (_place, ids) => { done.push(...ids) } }, [zom], facts)
      return done
    }
    expect([await waiting('2027/01/19'), await waiting(null)]).toEqual([[104660], []])
  })
  it('leaves it to the shop while the next issue is not fixed, and is another page with the next issue', async () => {
    works = [ZOM]
    door = (url) => (url === 'https://shogakukan-comic.jp/' ? front : url.includes('magazine?cd=') ? issue(null) : url.includes('fujisan') ? shopTitle('月刊サンデーGX', '2027年01月19日') : doorAt(url))
    const service = calendar()
    await look(service, 104660)
    expect(say(service, 104660)).toBe('Monday 18 January, in Sunday GX according to the shop Fujisan, if it takes no break')
    // The issue of January is on sale: the front page leads to its page, and what the old one said is over.
    asked = []; now = Date.parse('2027-01-20T10:00:00+03:00')
    door = (url) => (url === 'https://shogakukan-comic.jp/' ? front.replace('0412501127', '0412501227').replaceAll('12/18最新号', '1/19最新号') : url.endsWith('cd=0412501227') ? issue('2027/02/19') : doorAt(url))
    await look(service, 104660)
    expect(pagesAsked()).toEqual(['shogakukan-comic.jp/', 'shogakukan-comic.jp/magazine?cd=0412501227'])
    expect(say(service, 104660)).toBe('Thursday 18 February, in Sunday GX, if it takes no break')
  })
})

describe('"Try again"', () => {
  it('asks every door that did not answer once more, and not each time the round comes past it', async () => {
    door = (url) => (url.includes('fujisan') || url.includes('/rss/') ? new Response('', { status: 500 }) : doorAt(url))
    const service = calendar()
    await service.look({ works: [], famous: true })
    expect(snapshots.at(-1)?.silent).toEqual(expect.arrayContaining(['Fujisan', 'Shonen Jump+']))
    asked = []
    await service.look({ works: [], famous: true })
    expect(pagesAsked()).toEqual([])
    await service.look({ works: [], famous: true, byHand: true })
    expect(asked.filter((url) => url.includes('/product/2680/'))).toHaveLength(1)
    expect(asked.filter((url) => url.includes('/rss/'))).toHaveLength(1)
  })
})

describe('KadoComi', () => {
  it('is read further only while a work that is shown was not found', async () => {
    const pager = (page: number) => `<a aria-current="page" href="/label/youngaceup/serialization?p=${page}">${page}</a>${page < 3 ? `<a href="/label/youngaceup/serialization?p=${page + 1}">${page + 1}</a>` : ''}`
    const row = (name: string, day: string) => `<span class="WorkThumbnail_title__EmZ6E" lang="ja">${name}</span><span class="x">次回更新予定日：<!-- -->${day}</span>`
    door = (url) => (url.includes('/label/youngaceup/') ? (url.endsWith('?p=2') ? row('蜘蛛ですが、なにか？', '未定') + pager(2) : url.endsWith('?p=3') ? row('別の作品', '未定') + pager(3) : row('帰ってください! 阿久津さん', '2026/12/28') + pager(1)) : doorAt(url))
    works = [SPIDER, media(113501, 'Please Go Home, Miss Akutsu!', '帰ってください! 阿久津さん')]
    const service = calendar()
    await look(service, 113501)
    expect(pagesAsked()).toEqual(['comic-walker.com/label/youngaceup/serialization'])
    expect(say(service, 113501)).toBe('Monday 28 December, on Young Ace UP')
    // The next work is asked for a little later: only what follows is read.
    asked = []; now += HOUR / 6
    await look(service, 113501, 86952)
    expect(pagesAsked()).toEqual(['comic-walker.com/label/youngaceup/serialization?p=2'])
    expect([say(service, 86952), say(service, 113501)]).toEqual(['No day for the next chapter yet on Young Ace UP', 'Monday 28 December, on Young Ace UP'])
  })
  it('is not gone through again and again for a work that is nowhere on it', async () => {
    const page = (number: number) => `<span class="WorkThumbnail_title__EmZ6E" lang="ja">作品${number}</span><span class="x">次回更新予定日：<!-- -->2027/01/0${number}</span><a aria-current="page" href="/label/youngaceup/serialization?p=${number}">x</a><a href="/label/youngaceup/serialization?p=${number + 1}">y</a>`
    door = (url) => (url.includes('/label/youngaceup/') ? page(Number(/p=(\d)/.exec(url)?.[1] ?? 1)) : doorAt(url))
    const service = calendar()
    await look(service, 86952)
    expect(pagesAsked()).toHaveLength(4)
    asked = []; now += HOUR
    await look(service, 86952)
    expect(pagesAsked()).toEqual([])
  })
})

describe('the first look', () => {
  it('shows a famous work only when its own page was asked: no day jumps', async () => {
    await calendar().look({ works: [], famous: true })
    const days = snapshots.flatMap(({ famous, works: known, pages }) => (famous.includes(150440) ? [whenOf(known.find(({ id }) => id === 150440)!, pages, START, RIYADH).day] : []))
    expect(days.length).toBeGreaterThan(0)
    expect(new Set(days)).toEqual(new Set(['2027-01-24']))
    expect(snapshots.at(-1)?.famous).toHaveLength(8)
  })
  it('shows it all the same when that page does not answer', async () => {
    door = (url) => (url.includes('shonenjumpplus') ? new Response('', { status: 500 }) : doorAt(url))
    await calendar().look({ works: [], famous: true })
    expect(snapshots.at(-1)?.famous).toContain(150440)
  })
})

describe('several servers side by side', () => {
  it('begins with one question for each, so that nobody waits behind a server that is asked slowly', () =>
    expect(inTurns(['a1', 'a2', 'a3', 'b1', 'c1', 'b2'], (question) => question[0])).toEqual(['a1', 'b1', 'c1', 'a2', 'b2', 'a3']))
})

describe('the switches', () => {
  it('"Look up new series online" off: no door is asked by itself, and all of them when somebody presses the button', async () => {
    allowed = false
    const service = calendar()
    await service.look({ works: [150440, 46765, 105097], famous: true })
    expect(asked).toEqual([])
    await service.look({ works: [150440, 46765, 105097], famous: false, byHand: true })
    expect(new Set(pagesAsked().map((url) => url.split('/')[0]))).toEqual(new Set(['shonenjumpplus.com', 'www.fujisan.co.jp', 'comic-walker.com']))
  })
  it('keep a suite without a network off all of them', async () => {
    const real = vi.fn(async () => new Response(''))
    const doors = ['https://www.fujisan.co.jp/product/2680/next/', 'https://shonenjumpplus.com/rss/series/1', 'https://comic-walker.com/label/apanta/serialization']
      const fetch = calendarFetch({ env: { [name]: '1' }, real, local: real })
      for (const url of doors) await expect(fetch(url, { method: 'GET', headers: {}, signal: new AbortController().signal })).rejects.toThrow('fetch failed')
    }
    expect(real).not.toHaveBeenCalled()
  })
})

describe('what is kept', () => {
  it('is read back, forgotten with its work, and survives a broken file', async () => {
    await look(calendar(), 150440, 46765)
    const kept = JSON.parse(readFileSync(join(folder, 'calendar.json'), 'utf8'))
    expect(kept.workPages[150440].read).toEqual({ url: 'https://shonenjumpplus.com/episode/9253191258425836531', came: '2026-12-14', next: '2027-01-25', days: ['2026-12-14', '2026-11-02', '2026-10-19'] })
    expect(kept.shop.youngjump.read).toEqual({ next: '2027-01-07' })
    now += 61 * DAY
    await calendar().look({ works: [46765], famous: false })
    expect(Object.keys(JSON.parse(readFileSync(join(folder, 'calendar.json'), 'utf8')).workPages)).toEqual([])
  })
})
