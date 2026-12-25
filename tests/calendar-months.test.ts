/**
 * Half a year in a played world whose issues and chapters are known beforehand, with double issues, holidays and breaks. The
 * app is opened on some mornings and evenings, and not at all on other days. Whatever the calendar says then has to be right.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PoliteAsker } from '../src/main/calendar/asker'
import { CalendarService } from '../src/main/calendar/service'
import { CalendarStore } from '../src/main/calendar/store'
import { addDays, dayHere, dayInTokyo, daysBetween, isRestWeek, startInTokyo, WEEKDAYS, weekdayOf, type Day } from '../src/shared/calendar/days'
import { whenOf } from '../src/shared/calendar/when'

const HOUR = 3_600_000
const DAY = 24 * HOUR
const issues = (first: Day, ...gaps: number[]): Day[] => gaps.reduce((days, gap) => [...days, addDays(days.at(-1)!, gap)], [first])
const weeks = (count: number): number[] => Array.from({ length: count }, () => 7)

/** What really comes: `hour` in Japan. A gap of 14 after a weekly is a double issue. */
const TRUTH = {
  // Read nowhere but at the shop. Its own weekday is a holiday on 11 February, 29 April and 6 May.
  youngjump: { id: 46765, native: 'キングダム', hour: 0, days: issues('2026-12-24', 14, 14, 7, 7, 6, 8, ...weeks(9), 6, 15, ...weeks(8)) },
  // Its page prints both, and there is no issue on 28 December and 11 January.
  wsj: { id: 30013, native: 'ONE PIECE', hour: 0, days: issues('2026-12-21', 14, 14, ...weeks(14), 14, ...weeks(8)) },
  // Its page names only the next one, and changes in the morning there.
  sunday: { id: 101177, native: 'トニカクカワイイ', hour: 0, days: issues('2026-12-23', 14, ...weeks(16), 14, ...weeks(8)) },
  // Its page names only the issue on sale.
  gfantasy: { id: 33866, native: '黒執事', hour: 0, days: ['2026-12-18', '2027-01-18', '2027-02-18', '2027-03-18', '2027-04-16', '2027-05-18', '2027-06-18', '2027-07-16'] },
  // Sites that print the next day of the work itself, with breaks.
  jumpplus: { id: 108556, native: 'SPY×FAMILY', hour: 0, days: issues('2026-12-21', 14, 14, 14, 21, 14, 14, 14, 21, 14, 14, 14, 14, 14) },
  tonari: { id: 126693, native: '超人X', hour: 18, days: issues('2026-12-21', 31, 28, 21, 35, 35, 35, 28) },
  youngaceup: { id: 113501, native: '帰ってください! 阿久津さん', hour: 11, days: issues('2026-12-14', 14, 14, 14, 14, 14, 14, 14, 21, 14, 14, 14, 14, 14, 14) }
}
type Place = keyof typeof TRUTH
const PLACES = Object.keys(TRUTH) as Place[]
const PRODUCTS: Record<string, Place> = { 2680: 'youngjump', 1130: 'wsj', 1129: 'sunday', 733: 'gfantasy' }

let folder: string
let now: number
const last = (place: Place): Day => TRUTH[place].days.filter((day) => startInTokyo(day, TRUTH[place].hour) <= now).at(-1)!
const next = (place: Place, from = TRUTH[place].hour): Day => TRUTH[place].days.find((day) => startInTokyo(day, from) > now)!
const [month, date] = [(day: Day) => Number(day.slice(5, 7)), (day: Day) => Number(day.slice(8))]
const sign = (day: Day): string => '月火水木金土日'[weekdayOf(day) - 1]
const isDouble = (day: Day): boolean => { const { days } = TRUTH.wsj; return daysBetween(day, days[days.indexOf(day) + 1]) > 10 }
const number = (day: Day): string => (isDouble(day) ? '4・5合併特大' : '6')

function page(url: string): string | null {
  const { host, pathname } = new URL(url)
  const sold = PRODUCTS[/\/product\/(\d+)\/next/.exec(pathname)?.[1] ?? '']
  if (sold) {
    // In the morning of an issue the shop goes on to the next one, and knows it twelve days before. Until then it shows a usual day that is wrong.
    const day = next(sold, 5), [year, m, d] = (daysBetween(dayInTokyo(now), day) <= 12 ? day : addDays(day, 3)).split('-')
    return `<title>雑誌の次号【${daysBetween(dayInTokyo(now), day) <= 12 ? `2027年1/30号 (発売日${year}年${m}月${d}日)` : `${year}年${m}月${d}日発売号`}】| 雑誌/定期購読の予約はFujisan</title>`
  }
  if (host === 'www.shonenjump.com') return `<p>${month(last('wsj'))}/${date(last('wsj'))}(${sign(last('wsj'))})発売 2027年 ${number(last('wsj'))}号</p><h1>次号のジャンプ情報</h1><p>2027年 ${number(next('wsj'))}号 ${month(next('wsj'))}/${date(next('wsj'))}(${sign(next('wsj'))})発売</p>`
  if (host === 'websunday.net') { const day = next('sunday', 10); return `<p>次号のサンデー 2027年 6 号 ${month(day)}月${date(day)}日(${sign(day)}) 発売</p>` }
  if (pathname === '/gfantasy/') return `<p>${last('gfantasy').replaceAll('-', '/')} 月刊「Gファンタジー」1月号本日発売!</p>`
  if (host === 'comic-walker.com') return `<span class="WorkThumbnail_title__x">${TRUTH.youngaceup.native}</span><span class="x">次回更新予定日：<!-- -->${next('youngaceup').replaceAll('-', '/')}</span>`
  const site = host === 'tonarinoyj.jp' ? 'tonari' : host === 'shonenjumpplus.com' ? 'jumpplus' : null
  if (site && pathname.startsWith('/rss/')) return TRUTH[site].days.filter((day) => startInTokyo(day, TRUTH[site].hour) <= now).reverse().slice(0, 6).map((day, index) => `<item><title>第${90 - index}話</title><link>https://${host}/episode/${dayInTokyo(startInTokyo(day)).replaceAll('-', '')}</link><pubDate>${new Date(startInTokyo(day, TRUTH[site].hour)).toUTCString()}</pubDate></item>`).join('')
  if (site && pathname.startsWith('/episode/')) return `<div class="viewer-colophon-update-container"><p class="viewer-colophon-next-update">次回更新： ${next(site).slice(5, 7)}月${next(site).slice(8)}日</p></div>`
  if (host === 'shonenjumpplus.com') return '<h2 class="series-list-date-week monday">月曜日</h2><h2 class="series-list-title">SPY×FAMILY</h2>'
  return host === 'api.mangaupdates.com' ? JSON.stringify({ series_id: 1, title: 'x', type: 'Manga', year: '2020', status: '', results: [] }) : null
}

function calendar(): CalendarService {
  const media = PLACES.map((place) => ({ id: TRUTH[place].id, title: { english: place, native: TRUTH[place].native }, countryOfOrigin: 'JP', format: 'MANGA', status: 'RELEASING', popularity: 1, startDate: { year: 2000 } }))
  return new CalendarService({
    store: new CalendarStore(folder, () => now), allowed: () => true, tell: () => undefined, now: () => now, tellMs: 0,
    aniList: { query: async (_query: string, { ids = [] }: { ids?: number[] } = {}) => ({ Page: { media: media.filter(({ id }) => ids.includes(id)) } }) } as never,
    asker: new PoliteAsker({ now: () => now, sleep: async (ms) => { now += ms }, fetch: async (url) => { const text = page(url); return new Response(text ?? 'no', { status: text === null ? 500 : 200 }) } })
  })
}

beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'months-')) })
afterEach(() => rmSync(folder, { recursive: true, force: true }))

// It takes about a second, and longer while the PC is busy with something else.
describe('half a year with the calendar', { timeout: 60_000 }, () => {
  for (const zone of ['Asia/Riyadh', 'America/Los_Angeles']) {
    it(`never names a wrong day, on the clock of ${zone}`, async () => {
      const wrong: string[] = []
      const named = new Map<Place, number>()
      let openings = 0
      for (let day = 0; day < 180; day++) {
        // Not on every day, and at other hours each time.
        if (day % 7 === 3 || day % 11 === 5) continue
        for (const hour of [6 + (day * 5) % 9, 15 + (day * 3) % 9]) {
          now = Date.parse('2026-12-24T11:00:00Z') + day * DAY + (hour - 11) * HOUR
          if (now < Date.parse('2026-12-24T11:00:00Z')) continue
          openings++
          const service = calendar()
          await service.look({ works: PLACES.map((place) => TRUTH[place].id), famous: false })
          const { works, pages } = service.snapshot()
          for (const place of PLACES) {
            const today = dayHere(now, zone)
            const really = TRUTH[place].days.map((one) => dayHere(startInTokyo(one, TRUTH[place].hour), zone)).find((one) => one >= today)
            const { day: said, or, text } = whenOf(works.find(({ id }) => id === TRUTH[place].id)!, pages, now, zone)
            if (said) named.set(place, (named.get(place) ?? 0) + 1)
            if (said !== really && or !== really) wrong.push(`${new Date(now).toISOString()} ${place}: ${text}, really ${WEEKDAYS[weekdayOf(really!) - 1]} ${really}`)
          }
        }
      }
      expect(wrong).toEqual([])
      // And it did name one, every time.
      expect([...named.values()]).toEqual(PLACES.map(() => openings))
    })
    it(`has the issue of today when it is opened for the first time that evening, on the clock of ${zone}`, async () => {
      const wrong: string[] = []
      for (const place of ['youngjump', 'wsj', 'sunday', 'gfantasy'] satisfies Place[]) for (const issue of TRUTH[place].days.slice(0, -1)) for (const hours of [1, 6, 14]) {
        now = startInTokyo(issue) + hours * HOUR
        // Around New Year and in Golden Week, when magazines skip an issue, none is claimed that nobody names any more.
        if (now < Date.parse('2026-12-24T11:00:00Z') || (hours > 9 && isRestWeek(issue))) continue
        rmSync(folder, { recursive: true, force: true })
        const service = calendar()
        await service.look({ works: [TRUTH[place].id], famous: false })
        const { works, pages } = service.snapshot()
        const really = TRUTH[place].days.map((one) => dayHere(startInTokyo(one), zone)).find((one) => one >= dayHere(now, zone))
        const { day: said, or, text } = whenOf(works[0], pages, now, zone)
        if (said !== really && or !== really) wrong.push(`${new Date(now).toISOString()} ${place}: ${text}, really ${really}`)
      }
      expect(wrong).toEqual([])
    })
  }
})
