/** Which source a day comes from: the publisher's own page before the shop, the shop before counting, and the sentence names the one that spoke. */
import { describe, expect, it } from 'vitest'
import { addDays, type Day } from '../src/shared/calendar/days'
import { nativeKey } from '../src/shared/calendar/page-words'
import { whenOf, type When } from '../src/shared/calendar/when'
import type { CalendarWork, PagesFacts } from '../src/shared/calendar/work'

const RIYADH = 'Asia/Riyadh'
const at = (time: string): number => Date.parse(`${time}:00+03:00`)
const weekly = (last: Day): Day[] => Array.from({ length: 8 }, (_, index) => addDays(last, -7 * index))
const work = (id: number, change: Partial<CalendarWork> & { days?: Day[]; resting?: boolean } = {}): CalendarWork => {
  const { days, resting, ...rest } = change
  return {
    id, title: 'A Work', romaji: null, native: '作品', names: [], country: 'JP', status: 'RELEASING', chapters: null, begins: '2020', cover: null, popularity: 1, page: '',
    ...(days || resting !== undefined ? { updates: { url: 'https://www.mangaupdates.com/series/abc', entry: true, magazines: [], resting: resting ?? false, days: days ?? [], askedAt: 1 } } : {}), ...rest
  }
}
const KEY = nativeKey('作品')
const pages = (change: Partial<PagesFacts>): PagesFacts => ({ issues: {}, own: {}, ...change })
const when = (one: CalendarWork, facts: PagesFacts, now = '2026-12-24T14:00', zone = RIYADH): When => whenOf(one, facts, at(now), zone)
const say = (...rest: Parameters<typeof when>): string => when(...rest).text
/** Kingdom, in Weekly Young Jump: the app reads no page of that. Blue Lock, in Weekly Shonen Magazine: its page prints only the issue on sale. */
const KINGDOM = 46765, BLUE_LOCK = 106130, ONE_PIECE = 30013, SPY = 108556, CHOUJIN = 126693, AKUTSU = 113501, SPIDER = 86952, RAGNAROK = 107098, ANJO = 101315, HOUSEHUSBAND = 101233, FRAGRANT = 140475

describe('the shop', () => {
  it('speaks where the magazine has no page, and is named', () => {
    expect(when(work(KINGDOM), pages({ shop: { youngjump: { next: '2027-01-07' } } }))).toMatchObject({
      sure: 'shop', day: '2027-01-06', there: '2027-01-07', or: null, short: 'In Weekly Young Jump',
      text: 'Wednesday 6 January, in Weekly Young Jump, if it takes no break',
      source: { name: 'the magazine shop Fujisan', url: 'https://www.fujisan.co.jp/product/2680/next/' }
    })
  })
  it('is worth more than counting from the issue on sale', () => {
    const issues = { wsm: { issue: '2026-12-23', double: true } }
    expect(say(work(BLUE_LOCK), pages({ issues }))).toBe('Tuesday 5 January, the usual day of Weekly Shonen Magazine, if it takes no break')
    expect(say(work(BLUE_LOCK), pages({ issues, shop: { wsm: { next: '2027-01-06' } } }))).toBe('Tuesday 5 January, in Weekly Shonen Magazine, if it takes no break')
  })
  it('is worth less than the page of the magazine: when the two differ, the magazine is right', () => {
    const facts = pages({ issues: { wsj: { issue: '2026-12-21', next: '2027-01-04' } }, shop: { wsj: { next: '2027-01-12' } } })
    expect(when(work(ONE_PIECE), facts)).toMatchObject({ sure: 'printed', text: 'Sunday 3 January, in Weekly Shonen Jump, if it takes no break', source: { name: 'the page of Weekly Shonen Jump', url: 'https://www.shonenjump.com/j/weeklyshonenjump/' } })
    // An issue the page has on sale already is no news from the shop.
    expect(say(work(BLUE_LOCK), pages({ issues: { wsm: { issue: '2027-01-06', double: false } }, shop: { wsm: { next: '2027-01-06' } } }), '2027-01-07T14:00')).toBe('Tuesday 12 January, the usual day of Weekly Shonen Magazine, if it takes no break')
  })
  it('keeps the issue of today under today when it names the next one already', () => {
    const facts = pages({ shop: { youngjump: { came: '2027-01-07', next: '2027-01-21' } } })
    expect(say(work(KINGDOM), facts, '2027-01-06T17:00')).toBe('Today from 18:00, in Weekly Young Jump, if it takes no break')
    expect(say(work(KINGDOM), facts, '2027-01-06T19:00')).toBe('Out today, in Weekly Young Jump, if it took no break')
    expect(say(work(KINGDOM), facts, '2027-01-07T19:00')).toBe('Wednesday 20 January, in Weekly Young Jump, if it takes no break')
  })
  it('names the next issue on the evening one comes: whoever opens the calendar for the first time then still sees that one, on its usual day', () => {
    // The Apothecary Diaries on 24 December: the page showed the issue of November, the shop the one of January, and the calendar said "Sunday 24 January".
    const APOTHECARY = 99022, facts = pages({ issues: { biggangan: { issue: '2026-11-25' } }, shop: { biggangan: { next: '2027-01-25' } } })
    expect(when(work(APOTHECARY), facts, '2026-12-24T19:00')).toMatchObject({ sure: 'usual', day: '2026-12-24', source: null, text: 'Out today, the usual day of Monthly Big Gangan, if it took no break' })
    expect(say(work(APOTHECARY), facts, '2026-12-25T10:00')).toBe('Sunday 24 January, in Monthly Big Gangan, if it takes no break')
    // The same for a page that names nothing but the next one.
    expect(say(work(101177), pages({ issues: { sunday: { next: '2027-02-17' } } }), '2027-02-09T19:00')).toBe('Out today, the usual day of Weekly Shonen Sunday, if it took no break')
    // One that names the issue on sale too knows of no other: this one was double.
    expect(say(work(ONE_PIECE), pages({ issues: { wsj: { issue: '2027-02-08', double: true, next: '2027-02-22' } } }), '2027-02-14T19:00')).toBe('Sunday 21 February, in Weekly Shonen Jump, if it takes no break')
    // And in the weeks in which magazines skip an issue nothing is claimed.
    expect(say(work(KINGDOM), pages({ shop: { youngjump: { next: '2027-01-21' } } }), '2027-01-13T19:00')).toBe('Wednesday 20 January, in Weekly Young Jump, if it takes no break')
    expect(say(work(BLUE_LOCK), pages({ issues: { wsm: { issue: '2026-12-23', next: '2027-01-06', absent: ['作品'] } } }), '2026-12-22T19:00')).toBe('Tuesday 5 January, in Weekly Shonen Magazine, if it takes no break. It was not in the issue of 22 December')
  })
  it('is where counting goes on from when nobody has registered the next issue yet', () => {
    // Not from the calendar on the wall: the first and third Friday of January 2027 is New Year itself.
    expect(when(work(5, { days: [] , updates: { url: null, entry: true, magazines: ['Young Gangan'], resting: false, days: [], askedAt: 1 } }), pages({ shop: { younggangan: { came: '2027-01-04', next: null } } }), '2027-01-06T12:00')).toMatchObject({ sure: 'usual', day: '2027-01-14', there: '2027-01-15' })
    expect(say(work(KINGDOM), pages({ shop: { youngjump: { came: '2027-01-07', next: null } } }), '2027-01-08T14:00')).toBe('Wednesday 13 January or a week later, the usual day of Weekly Young Jump')
  })
  it('gives a day to a magazine nobody else speaks for', () => expect(say(work(ANJO), pages({ shop: { youngking: { next: '2026-12-28' } } }))).toBe('Sunday 27 December, in Young King, if it takes no break'))
  it('says nothing about works that come far too seldom for their magazine', () =>
    expect(say(work(30002, { days: ['2026-07-09'] }), pages({ shop: { younganimal: { next: '2026-12-25' } } }))).toBe('No fixed day. Last translated on 9 July'))
})

describe('the page of the work itself', () => {
  const page = 'https://shonenjumpplus.com/episode/9253191258425837710'
  it('comes first, without an if, and the link leads to where the day stands', () => {
    const facts = pages({ own: { jumpplus: { [KEY]: { weekday: 1 } } }, works: { [SPY]: { url: page, came: '2026-12-21', next: '2027-01-04' } } })
    expect(when(work(SPY, { days: weekly('2026-12-20') }), facts)).toMatchObject({
      sure: 'own', day: '2027-01-03', there: '2027-01-04', text: 'Sunday 3 January, on Shonen Jump+', short: 'On Shonen Jump+', source: { name: 'the page of its newest chapter', url: page }, updates: false
    })
  })
  it('knows better than a list that calls the work resting', () => {
    const facts = pages({ works: { [SPY]: { url: page, came: '2026-12-21', next: '2027-01-04' } } })
    expect(say(work(SPY, { status: 'HIATUS' }), facts)).toBe('Sunday 3 January, on Shonen Jump+')
    expect(say(work(SPY, { resting: true }), facts)).toBe('Sunday 3 January, on Shonen Jump+')
    expect(say(work(SPY, { status: 'FINISHED', chapters: 146 }), facts)).toBe('Finished, 146 chapters')
  })
  it('leaves the chapter of today under today', () => {
    const facts = pages({ works: { [SPY]: { url: page, came: '2027-01-04', next: '2027-01-18' } } })
    expect(when(work(SPY), facts, '2027-01-03T18:30')).toMatchObject({ sure: 'own', text: 'Out today, on Shonen Jump+', day: '2027-01-03' })
    expect(say(work(SPY), facts, '2027-01-04T10:00')).toBe('Sunday 17 January, on Shonen Jump+')
  })
  it('gives way to the weekday when its day is over and nobody has looked since', () => {
    const facts = pages({ own: { jumpplus: { [KEY]: { weekday: 1 } } }, works: { [SPY]: { url: page, came: '2026-12-21', next: '2027-01-04' } } })
    expect(say(work(SPY), facts, '2027-01-05T10:00')).toBe('Sundays, on Shonen Jump+, but perhaps not every week')
  })
  it("goes by the site's own days then: a work that always took two weeks is not expected after one", () => {
    const days = [21, 7].map((day) => `2026-12-${String(day).padStart(2, '0')}`).concat(['2026-11-23', '2026-11-09', '2026-10-26', '2026-10-12', '2026-09-14', '2026-08-31'])
    const facts = pages({ own: { jumpplus: { [KEY]: { weekday: 1 } } }, works: { [SPY]: { url: page, came: '2026-12-21', next: '2027-01-04', days } } })
    expect(when(work(SPY), facts, '2027-01-04T10:00')).toMatchObject({ sure: 'weekday', day: '2027-01-17' })
    const weeklyDays = Array.from({ length: 8 }, (_, index) => addDays('2026-12-28', -7 * index))
    expect(when(work(SPY), pages({ own: { jumpplus: { [KEY]: { weekday: 1 } } }, works: { [SPY]: { url: page, came: '2026-12-28', next: '2027-01-04', days: weeklyDays } } }), '2027-01-04T10:00')).toMatchObject({ day: '2027-01-10', text: 'Every Sunday, on Shonen Jump+' })
  })
  it('names no day when the page that always prints one prints none: neither its weekday nor translations know better', () => {
    const facts = pages({ own: { jumpplus: { [KEY]: { weekday: 1 } } }, works: { [SPY]: { url: page, came: '2026-12-21' } } })
    expect(when(work(SPY, { days: weekly('2026-12-20') }), facts)).toMatchObject({ state: 'open', day: null, updates: false, text: 'No release day yet for the next chapter on Shonen Jump+. The last one came out on 20 December', source: { name: 'the page of its newest chapter', url: page } })
    // What came today still does.
    expect(say(work(SPY), pages({ works: { [SPY]: { url: page, came: '2026-12-21' } } }), '2026-12-20T20:00')).toBe('Out today, on Shonen Jump+')
  })
  it('leaves the weekday to Magazine Pocket, whose pages of works from paper magazines name no day', () => {
    const facts = pages({ own: { magapoke: { [KEY]: { weekday: 3, at: '00617/episode/213491' } } }, works: { [FRAGRANT]: { url: 'https://pocket.shonenmagazine.com/title/00617/episode/213491' } } })
    expect(say(work(FRAGRANT), facts)).toBe('Tuesdays, on Magazine Pocket, but perhaps not every week')
  })
  it('goes by the hour the chapters of this work come at', () => {
    // Choujin X came at 18:00 in Japan the last time: noon in Riyadh.
    const facts = pages({ works: { [CHOUJIN]: { url: 'https://tonarinoyj.jp/episode/1', came: '2026-12-21', next: '2027-01-14', hour: 18 } } })
    expect(when(work(CHOUJIN), facts)).toMatchObject({ day: '2027-01-14', at: at('2027-01-14T12:00'), text: 'Thursday 14 January, on Tonari no Young Jump' })
  })
  it('is called the page of the work where it is one', () =>
    expect(when(work(FRAGRANT), pages({ works: { [FRAGRANT]: { url: 'https://pocket.shonenmagazine.com/title/01524/episode/329599', next: '2026-12-31' } } }))).toMatchObject({ text: 'Wednesday 30 December, on Magazine Pocket', source: { name: 'its page on Magazine Pocket' } }))
})

describe('a list with a day for each work', () => {
  it('names the day on the clock of the reader: a site that brings its chapters at eleven in Japan does so in the morning in Riyadh, not the evening before', () => {
    const facts = pages({ own: { youngaceup: { [KEY]: { next: '2026-12-28', hour: 11 } } } })
    expect(when(work(AKUTSU), facts)).toMatchObject({ sure: 'own', at: at('2026-12-28T05:00'), day: '2026-12-28', there: null, text: 'Monday 28 December, on Young Ace UP', source: { name: 'the page of Young Ace UP', url: 'https://comic-walker.com/label/youngaceup/serialization' } })
    expect(say(work(AKUTSU), facts, '2026-12-28T04:00')).toBe('Today from 05:00, on Young Ace UP')
    expect(say(work(AKUTSU), facts, '2026-12-28T06:00')).toBe('Out today, on Young Ace UP')
    // West of Greenwich it is the evening before.
    expect(when(work(AKUTSU), facts, '2026-12-24T14:00', 'America/New_York')).toMatchObject({ day: '2026-12-27', there: '2026-12-28' })
    expect(say(work(HOUSEHUSBAND), pages({ own: { kurage: { [KEY]: { next: '2027-01-15', hour: 12 } } } }))).toBe('Friday 15 January, on Kurage Bunch')
  })
  it('says so where the site itself has fixed no day', () => {
    const facts = pages({ own: { youngaceup: { [KEY]: { open: true } } } })
    expect(when(work(SPIDER), facts)).toMatchObject({ state: 'open', day: null, text: 'No release day yet for the next chapter on Young Ace UP', source: { name: 'the page of Young Ace UP' } })
    expect(say(work(SPIDER, { days: ['2026-10-05', '2026-06-01'] }), facts)).toBe('No release day yet for the next chapter on Young Ace UP. Last translated on 5 October')
  })
  it('keeps what came today', () =>
    expect(say(work(AKUTSU), pages({ own: { youngaceup: { [KEY]: { came: '2026-12-28', next: '2027-01-11', hour: 11 } } } }), '2026-12-28T12:00')).toBe('Out today, on Young Ace UP'))
  it('gives a weekday with its hour', () => {
    const facts = pages({ own: { zenonplus: { [KEY]: { weekday: 3, hour: 12 } } } })
    expect(when(work(RAGNAROK, { days: weekly('2026-12-23') }), facts)).toMatchObject({ sure: 'weekday', day: '2026-12-30', at: at('2026-12-30T06:00'), text: 'Every Wednesday, on Zenon Plus' })
    expect(say(work(RAGNAROK), facts)).toBe('Wednesdays, on Zenon Plus, but perhaps not every week')
  })
})

describe('a work that MangaUpdates finds in two magazines', () => {
  const twice = (...magazines: string[]) => work(5, { updates: { url: null, entry: true, magazines, resting: false, days: [], askedAt: 1 } })
  it('belongs to the one whose page names it', () => {
    const issues = { bessatsumagazine: { next: '2027-01-08', works: ['作品', '別の作品'] }, champion: { issue: '2026-12-24', double: true } }
    expect(say(twice('Bessatsu Shounen Magazine', 'Shuukan Shounen Champion'), pages({ issues }))).toBe('Thursday 7 January, in Bessatsu Shonen Magazine, if it takes no break')
  })
  it('belongs to print when a site of the same house lists it as well, and to the site when nobody else does', () => {
    const own = { magapoke: { [KEY]: { weekday: 5 as const, at: '01234/episode/5' } }, jumpplus: { [KEY]: { weekday: 1 as const } } }
    expect(say(twice('Bessatsu Shounen Magazine', 'Magazine Pocket'), pages({ own, issues: { bessatsumagazine: { next: '2027-01-08', works: ['作品'] } } }))).toBe('Thursday 7 January, in Bessatsu Shonen Magazine, if it takes no break')
    expect(say(twice('Saikyou Jump', 'Shounen Jump +'), pages({ own }))).toBe('Sundays, on Shonen Jump+, but perhaps not every week')
  })
  it('gets no day while nobody can tell', () => expect(say(twice('Saikyou Jump', 'Shounen Jump +'), pages({}))).toBe('No day is known'))
})

describe('a holiday on the usual day', () => {
  it('leaves the day open, and does not let the rhythm of translations speak for the magazine', () => {
    // The second Monday of January is always a holiday in Japan. The shop has not registered the next issue yet.
    const facts = pages({ shop: { youngking: { came: '2026-12-28', next: null } } })
    expect(when(work(ANJO, { days: weekly('2026-12-27') }), facts, '2026-12-30T10:00')).toMatchObject({ state: 'open', day: null, text: 'No day known yet' })
  })
})
