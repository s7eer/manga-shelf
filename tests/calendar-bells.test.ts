/** Bells in the cases their first rules did not think of. Each of them told something wrong, twice, late or never before. */
import { describe, expect, it } from 'vitest'
import { chapterWords, type Arrival } from '../src/shared/calendar/arrivals'
import { addDays, dayHere, startInTokyo, type Day } from '../src/shared/calendar/days'
import { checkReminder, readReminder, saidOn, type Reminder } from '../src/shared/calendar/reminders'
import { whenOf } from '../src/shared/calendar/when'
import type { CalendarWork, PagesFacts } from '../src/shared/calendar/work'
import { at, life, live, RIYADH, weekly, type Life } from './calendar-life'

const bell = (id: number, title: string, since: string, told: Day[] = []): Reminder => ({ id, title, cover: null, since: at(since), told })
/** What MangaUpdates has noted by then: a chapter dated so came in the evening of that day in Riyadh. */
const notedBy = (now: number, days: Day[]): Day[] => days.filter((day) => at(`${day}T19:00`) <= now).sort().reverse()
const day = (month: string, from: number, to: number): string[] => Array.from({ length: to - from + 1 }, (_, index) => `${month}-${String(from + index).padStart(2, '0')}`)
/** An hour every evening. */
const evenings = (days: string[]): [string, string][] => days.map((one) => [`${one}T19:00`, `${one}T20:00`])

describe('a chapter is told once', { timeout: 60_000 }, () => {
  const CHOUJIN = { id: 126693, title: 'Choujin X', native: '超人X' }
  /** On its site on these days in Japan, and noted some days later. The site names the next day until the last one. */
  const [came, notes] = [['2026-12-21', '2027-01-21', '2027-02-18'], ['2026-08-20', '2026-10-01', '2026-11-10', '2026-12-26', '2027-01-26', '2027-03-02']]
  const choujin = (now: number): Life => {
    const [out, next] = [came.filter((one) => startInTokyo(one) <= now), came.find((one) => startInTokyo(one) > now)]
    return { ...life(CHOUJIN, notedBy(now, notes), { issues: {}, own: {}, works: { 126693: { came: out.at(-1), ...(next ? { next } : {}), url: 'https://tonarinoyj.jp/episode/1' } } }), askedAt: now }
  }
  const TOLD = ['12-20 19:00 Out today on Tonari no Young Jump', '01-20 19:00 Out today on Tonari no Young Jump', '02-17 19:00 Out today on Tonari no Young Jump']
  it('on its day, and not again when its translation is noted, also when its site names no next day', () => {
    const all = [...day('2026-12', 10, 31), ...day('2027-01', 1, 31), ...day('2027-02', 1, 28), ...day('2027-03', 1, 31)]
    expect(live(bell(126693, 'Choujin X', '2026-12-10T12:00'), evenings(all), choujin).told).toEqual(TOLD)
  })
  it('and an old one is no news when nobody names a day any more', () => {
    // Opened again a day after the chapter: "Came out on Wednesday", and beside it stood "MangaUpdates noted it on 26 January".
    const { told } = live(bell(126693, 'Choujin X', '2027-01-02T12:00', ['2026-12-26']), evenings(['2027-01-15', '2027-01-21', '2027-01-29', '2027-02-18', '2027-02-19']), choujin)
    expect(told).toEqual(['01-21 19:00 Came out on Wednesday 20 January on Tonari no Young Jump', '02-18 19:00 Came out on Wednesday 17 February on Tonari no Young Jump'])
  })

  const PERIOD = { id: 107237, title: 'Blue Period', native: 'ブルーピリオド' }
  /** In Afternoon on the 25th, translated ten days later. In March it takes a break, and comes back in the summer. */
  const period = (now: number): Life => {
    const issues = ['2026-12-25', '2027-01-25', '2027-02-25', '2027-03-25', '2027-04-24', '2027-05-25', '2027-06-25', '2027-07-24', '2027-08-25'], rests = now > at('2027-03-05T12:00')
    const [out, next] = [issues.filter((one) => startInTokyo(one) <= now).at(-1), issues.find((one) => startInTokyo(one) > now)]
    const known = life({ ...PERIOD, status: rests ? 'HIATUS' : 'RELEASING' }, notedBy(now, ['2026-10-05', '2026-11-05', '2026-12-05', '2027-01-04', '2027-02-04', '2027-03-06', '2027-07-02', '2027-08-03']), { issues: { afternoon: { issue: out, next, rhythm: { monthly: [25] } } }, own: {} })
    return { ...known, work: { ...known.work, updates: { ...known.work.updates!, resting: rests } }, askedAt: now }
  }
  it('also at the moment its work goes on a break; the first one after the break is told', () => {
    const all = ['2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06', '2027-07', '2027-08'].flatMap((month) => day(month, month === '2027-01' ? 10 : 1, 28))
    expect(live(bell(107237, 'Blue Period', '2027-01-10T12:00', ['2027-01-04']), evenings(all), period).told).toEqual([
      '01-24 19:00 Out today in Afternoon, if it took no break', '02-24 19:00 Out today in Afternoon, if it took no break',
      '07-02 19:00 A new chapter is out', '08-03 19:00 A new chapter is out'])
  })
  it('a guess that was wrong is told again when the chapter is there', () => {
    const LOOKISM = { id: 86848, title: 'Lookism', country: 'KR' }
    const late = (now: number): Life => ({ ...life(LOOKISM, [...notedBy(now, ['2026-12-28']), ...weekly('2026-12-17')]), askedAt: now })
    expect(live(bell(86848, 'Lookism', '2026-12-19T10:00', ['2026-12-17']), evenings(day('2026-12', 19, 30)), late).told).toEqual(['12-24 19:00 Probably out today', '12-28 19:00 A new chapter is out'])
  })
})

describe('after some days away', () => {
  const ONE_PIECE = { id: 30013, title: 'One Piece' }
  const jump = (issue: Day, next: Day): PagesFacts => ({ issues: { wsj: { issue, double: true, next } }, own: {} })
  /** The page of Jump as it was read last. The app asks it again after the start: that takes a minute. */
  const start = (opened: string, before: PagesFacts, after: PagesFacts | null) => (now: number): Life => {
    const isAsking = now >= at(opened) && now < at(opened) + 60_000
    return { ...life(ONE_PIECE, null, after && now >= at(opened) + 60_000 ? after : before), isAsking: isAsking && !!after }
  }
  const [old, fresh] = [jump('2026-12-21', '2027-01-04'), jump('2027-01-04', '2027-01-18')]
  const since = bell(30013, 'One Piece', '2026-12-24T12:00', ['2026-12-20'])
  it('the issue that was printed is told, and not a week in which none came', () => {
    // No Weekly Shonen Jump on 11 January. The app counted one, and never told the issue of the 4th.
    const open: [string, string][] = [['2027-01-02T19:00', '2027-01-02T20:00'], ['2027-01-12T10:00', '2027-01-12T11:00']]
    const { told, kept } = live(since, open, start('2027-01-12T10:00', old, fresh))
    expect(told).toEqual(['01-12 10:01 Came out on Sunday 3 January in Weekly Shonen Jump, if it took no break'])
    expect(kept.next?.day).toBe('2027-01-17')
    // Without a connection it stays with what is sure.
    expect(live(since, open, start('2027-01-12T10:00', old, null)).told).toEqual(['01-12 10:00 Came out on Sunday 3 January in Weekly Shonen Jump, if it took no break'])
  })
  it('it is not forgotten when the app is closed again before anybody has answered', () => {
    // The bell was switched on and the app closed at once: no day was noted yet. Then it was open for half a minute only.
    const { kept } = live(since, [['2027-01-03T18:30', '2027-01-03T18:30']], start('2027-01-03T18:30', old, fresh))
    expect(kept.next?.day).toBe('2027-01-03')
    expect(live(kept, [['2027-01-06T10:00', '2027-01-06T10:05']], start('2027-01-06T10:00', old, fresh)).told).toEqual(['01-06 10:01 Came out on Sunday 3 January in Weekly Shonen Jump, if it took no break'])
  })
  it('nothing is told when nothing came', () => {
    const open: [string, string][] = [['2027-01-03T17:00', '2027-01-03T19:00'], ['2027-01-12T10:00', '2027-01-12T11:00']]
    expect(live(since, open, start('2027-01-12T10:00', old, fresh)).told).toEqual(['01-03 18:00 Out today in Weekly Shonen Jump, if it took no break'])
  })
  it('a day that was moved while the app was closed is not told', () => {
    const { kept } = live(since, [['2027-01-02T19:00', '2027-01-02T20:00']], () => life(ONE_PIECE, null, old))
    const moved = jump('2026-12-21', '2027-01-11')
    const { told } = live(kept, [['2027-01-05T10:00', '2027-01-05T11:00'], ['2027-01-10T17:30', '2027-01-10T18:30']], start('2027-01-05T10:00', old, moved))
    expect(told).toEqual(['01-10 18:00 Out today in Weekly Shonen Jump, if it took no break'])
  })
  it('nor one on which its work rested', () => {
    const { kept } = live(since, [['2027-01-02T19:00', '2027-01-02T20:00']], () => life(ONE_PIECE, null, old))
    const rests = life({ ...ONE_PIECE, status: 'HIATUS' }, [], fresh)
    const { work, pages } = { ...rests, work: { ...rests.work, updates: { ...rests.work.updates!, resting: true } } }
    expect(live(kept, [['2027-01-05T10:00', '2027-01-05T11:00']], () => ({ work, pages })).told).toEqual([])
  })
  it('of a weekday whose chapter was noted on the same day one is still told', () => {
    // Shonen Jump+ gives the work its Sunday, and its translation comes on the same day.
    const sundays = (now: number): Life => life({ id: 999, native: '作品', updates: { url: null, entry: true, magazines: ['Shounen Jump +'], resting: false, days: null, askedAt: now } }, notedBy(now, [0, 7, 14, 21, 28, 35, 42, 49].map((ago) => addDays('2027-01-03', -ago))), { issues: {}, own: { jumpplus: { 作品: { weekday: 1 } } } })
    const { told } = live(bell(999, 'A Work', '2026-12-29T12:00', ['2026-12-27']), [['2026-12-30T19:00', '2026-12-30T20:00'], ['2027-01-03T20:00', '2027-01-03T21:00'], ['2027-01-04T10:00', '2027-01-04T11:00']], sundays)
    expect(told).toEqual(['01-03 20:00 Today is its day on Shonen Jump+'])
  })
})

describe('a work that is read on two sites', () => {
  const [HAZEL, SECOND] = ['https://hazelwood-old.example/manga/one-piece/', 'https://second.site/comic/one-piece/']
  const chapter = (page: string, number: number, time: string, title = `Chapter ${number}`): Arrival => ({ url: `${page}${number}/`, title, seenAt: at(time), page, site: page === HAZEL ? 'hazelwood' : 'Second Site' })
  const since = bell(30013, 'One Piece', '2027-01-02T12:00')
  const told = (open: [string, string][], found: Arrival[], places = [HAZEL, SECOND], one = since) => live(one, open, (now) => ({ ...life({ id: 30013 }), arrivals: found.filter(({ seenAt }) => seenAt <= now), places }))
  const DAYS: [string, string][] = [['2027-01-03T17:00', '2027-01-03T23:00'], ['2027-01-04T09:00', '2027-01-04T12:00']]

  it('has one notice for a chapter that both bring at once', () => {
    expect(told(DAYS, [chapter(SECOND, 4, '2027-01-03T18:00'), chapter(HAZEL, 4, '2027-01-03T18:00')]).told).toEqual(['01-03 18:00 Chapter 4 is here, on hazelwood'])
  })
  it('is told where the chapter is first, and not again where it comes later', () => {
    const { told: said, kept } = told(DAYS, [chapter(SECOND, 4, '2027-01-03T18:00', '4 - The End'), chapter(HAZEL, 4, '2027-01-04T10:00', 'الفصل ٤'), chapter(HAZEL, 5, '2027-01-04T11:00')])
    expect(said).toEqual(['01-03 18:00 Chapter 4 is here, on Second Site', '01-04 11:00 Chapter 5 is here, on hazelwood'])
    expect(kept.heard).toEqual({ page: HAZEL, number: 5 })
    expect(readReminder(JSON.parse(JSON.stringify(kept)))).toEqual(kept)
  })
  it('hears of the one that is behind as soon as it is the only one', () => {
    const { kept } = told(DAYS, [chapter(SECOND, 9, '2027-01-03T18:00')])
    expect(told([['2027-01-06T09:00', '2027-01-06T12:00']], [chapter(HAZEL, 8, '2027-01-06T10:00')], [HAZEL, SECOND], kept).told).toEqual([])
    expect(told([['2027-01-06T09:00', '2027-01-06T12:00']], [chapter(HAZEL, 8, '2027-01-06T10:00')], [HAZEL], kept).told).toEqual(['01-06 10:00 Chapter 8 is here, on hazelwood'])
  })
  it('does not mix up what is counted in seasons on one of them, or not at all', () => {
    const found = [chapter(HAZEL, 135, '2027-01-03T18:00'), chapter(SECOND, 35, '2027-01-03T19:00', 'S3 - Episode 35'), chapter(SECOND, 0, '2027-01-03T20:00', 'Notice')]
    expect(told(DAYS, found).told).toEqual(['01-03 18:00 Chapter 135 is here, on hazelwood', '01-03 19:00 Season 3 chapter 35 is here, on Second Site', '01-03 20:00 A new chapter is here, on Second Site'])
  })
  it('is not told of the same chapter by MangaUpdates when it leaves its site', () => {
    const { kept } = told(DAYS, [chapter(HAZEL, 4, '2027-01-04T10:00')])
    const alone = (now: number): Life => ({ ...life({ id: 86848, country: 'KR' }, notedBy(now, ['2027-01-08', '2027-01-15', '2026-12-10', '2026-11-02'])), askedAt: now })
    expect(live({ ...kept, id: 86848 }, evenings(day('2027-01', 5, 16)), alone).told).toEqual(['01-15 19:00 A new chapter is out'])
  })
})

describe('the words of a notice', () => {
  it('have the number of a chapter and never its name: that tells how it goes on', () => {
    const say = ['852 - The Name That Tells The End', 'Chapter 852: He Dies', 'الفصل ٨٥٢: موت البطل', '852 The 2 of Us', '852', 'S2 Ep. 35 - The Death', 'Chapter 12 Part 2', '0B - The Brand', 'Side Story 4: Her Secret', 'Epilogue', 'Hiatus announcement']
    expect(say.map(chapterWords)).toEqual(['Chapter 852', 'Chapter 852', 'Chapter 852', 'Chapter 852', 'Chapter 852', 'Season 2 chapter 35', 'Chapter 12 Part 2', 'Chapter 0B', 'An extra chapter', 'An extra chapter', 'A new chapter'])
  })
  it('name no magazine for the day of a translation, as the calendar does', () => {
    const work: CalendarWork = life({ id: 128067, title: 'SSS-Class Revival Hunter', country: 'KR' }, ['2026-12-17', '2026-12-10', '2026-11-26', '2026-11-19', '2026-11-05', '2026-10-29', '2026-10-15']).work
    const pages = { issues: {}, own: {} }, evening = at('2026-12-24T19:30')
    const when = whenOf(work, pages, evening, RIYADH)
    expect(when).toMatchObject({ sure: 'likely', place: { name: 'KakaoPage' }, text: 'Probably today, or a week later' })
    const { due } = checkReminder({ ...bell(128067, 'SSS-Class Revival Hunter', '2026-12-20T12:00', ['2026-12-17']) }, { whenAt: (moment) => whenOf(work, pages, moment, RIYADH), noted: work.updates!.days!, askedAt: 0, arrivals: null }, evening, RIYADH)
    expect(due?.text).toBe('May be out today, or a week later')
    // Seen a day later only, because the window was minimised.
    expect(saidOn(due!, dayHere(at('2026-12-25T09:00'), RIYADH))).toMatchObject({ text: 'May have come out on Thursday 24 December, or a week later', today: false })
  })
})

describe('a PC whose clock stands wrong', () => {
  const PAGE = 'https://hazelwood-old.example/manga/lookism/'
  const arrivals: Arrival[] = [{ url: `${PAGE}3/`, title: 'Chapter 3', seenAt: at('2026-12-19T10:00'), page: PAGE, site: 'hazelwood' }]
  const look = (one: Reminder, now: string, found = arrivals) => checkReminder(one, { whenAt: null, askedAt: 0, arrivals: found, pages: [PAGE] }, at(now), RIYADH)
  it('is not told again and again when it falls back at every start', () => {
    let one: Reminder = { ...bell(86848, 'Lookism', '2026-12-10T12:00'), seen: at('2026-12-19T10:00') }
    for (const now of ['2026-12-24T12:00', '2020-01-01T03:00', '2026-12-24T19:00', '2020-01-01T03:00', '2026-12-25T19:00', '2009-01-01T02:00', '2026-12-26T19:00']) {
      const { due, kept } = look(one, now)
      expect(due, now).toBeNull()
      expect(kept).toBe(one)
      one = kept
    }
  })
  it('counts from the moment it is right, when the bell was switched on before that', () => {
    const { due, kept } = look(bell(86848, 'Lookism', '2020-01-01T03:00'), '2026-12-24T12:00')
    expect([due, kept.since]).toEqual([null, at('2026-12-24T12:00')])
  })
  it('hears of the next chapter after it stood ahead for a while', () => {
    const wrong: Reminder = { ...bell(86848, 'Lookism', '2026-12-10T12:00', ['2029-05-01']), seen: at('2029-05-01T10:00'), issue: '2029-05-01' }
    const { due, kept } = look(wrong, '2026-12-24T12:00', [...arrivals, { ...arrivals[0], url: 'x', title: 'Chapter 9', seenAt: at('2029-05-01T10:00') }])
    expect(due).toBeNull()
    expect(kept).toMatchObject({ seen: at('2026-12-24T12:00'), told: [] })
    expect(look(kept, '2026-12-25T12:00', [{ ...arrivals[0], url: 'y', title: 'Chapter 4', seenAt: at('2026-12-25T11:00') }]).due?.text).toBe('Chapter 4 is here, on hazelwood')
  })
})
