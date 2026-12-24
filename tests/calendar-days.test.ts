/** The days of the magazines: Japan's holidays, double issues, the end of a month, and what day it then is for the reader. */
import { describe, expect, it } from 'vitest'
import { aheadWords, clockHere, dateWords, dayHere, dayWords, isDay, isHoliday, makeDay, morningInAmerica, startInTokyo, tomorrowFrom, weekdayOf, workdayUpTo } from '../src/shared/calendar/days'
import { MAGAZINES } from '../src/shared/calendar/magazine-list'
import { KNOWN_WORKS } from '../src/shared/calendar/known-works'
import { issueAfter, magazineById, magazinesNamed, nextIssue, type IssueRead } from '../src/shared/calendar/magazines'

const RIYADH = 'Asia/Riyadh'
/** A moment on Riyadh's clock. */
const at = (time: string): number => Date.parse(`${time}:00+03:00`)
const next = (id: string, read: IssueRead | undefined, now: string, zone = RIYADH) => nextIssue(magazineById(id)!, read, at(now), zone)

describe('days', () => {
  it('knows its weekdays and refuses days that do not exist', () => {
    expect(['2026-12-24', '2027-01-04', '1970-01-01', '1969-12-28'].map(weekdayOf)).toEqual([4, 1, 4, 7])
    expect([isDay('2028-02-29'), isDay('2027-02-29'), isDay('2027-1-4'), makeDay(2027, 2, 31)]).toEqual([true, false, false, null])
  })

  it("has Japan's public holidays as its government lists them", () => {
    const official = '2025-05-06 2025-11-24 2026-01-01 2026-01-12 2026-02-11 2026-02-23 2026-03-20 2026-04-29 2026-05-03 2026-05-04 2026-05-05 2026-05-06 2026-07-20 2026-08-11 2026-09-21 2026-09-22 2026-09-23 2026-10-12 2026-11-03 2026-11-23 2027-01-01 2027-01-11 2027-02-11 2027-02-23 2027-03-21 2027-03-22 2027-04-29 2027-05-03 2027-05-04 2027-05-05 2027-07-19 2027-08-11 2027-09-20 2027-09-23 2027-10-11 2027-11-03 2027-11-23'.split(' ')
    const found: string[] = []
    for (let day = Date.UTC(2026, 0, 1); day < Date.UTC(2028, 0, 1); day += 86_400_000) { const text = new Date(day).toISOString().slice(0, 10); if (isHoliday(text)) found.push(text) }
    expect([...['2025-05-06', '2025-11-24'].filter(isHoliday), ...found]).toEqual(official)
  })

  it('goes back to the last working day before a weekend, a holiday and New Year', () => {
    expect(['2026-12-12', '2026-11-22', '2027-01-01', '2027-01-03', '2027-05-05'].map(workdayUpTo)).toEqual(['2026-12-11', '2026-11-20', '2026-12-28', '2026-12-28', '2027-04-30'])
  })

  it('says what day it is for the reader when a day begins in Japan', () => {
    const monday = startInTokyo('2027-01-04')
    expect([dayHere(monday, RIYADH), clockHere(monday, RIYADH)]).toEqual(['2027-01-03', '18:00'])
    expect([dayHere(monday, 'America/New_York'), clockHere(monday, 'America/New_York')]).toEqual(['2027-01-03', '10:00'])
    expect([dayHere(monday, 'Asia/Tokyo'), dayHere(monday, 'Australia/Sydney')]).toEqual(['2027-01-04', '2027-01-04'])
    // London has summer time and Japan has none.
    expect([clockHere(monday, 'Europe/London'), clockHere(startInTokyo('2027-07-05'), 'Europe/London')]).toEqual(['15:00', '16:00'])
  })

  it('knows a moment of the next day, also when the clocks are changed in between', () => {
    const next = (time: string, zone: string) => dayHere(tomorrowFrom(Date.parse(time), zone), zone)
    expect([next('2026-12-24T14:01:00+03:00', RIYADH), next('2026-12-24T00:00:00+03:00', RIYADH), next('2026-12-24T23:59:00+03:00', RIYADH)]).toEqual(Array(3).fill('2026-12-25'))
    // The night of 25 October 2026 has an hour more in London, the one of 28 March 2027 an hour less.
    expect([next('2026-10-25T00:10:00+01:00', 'Europe/London'), next('2027-03-28T00:10:00Z', 'Europe/London')]).toEqual(['2026-10-26', '2027-03-29'])
  })

  it('keeps an American day the same day in Arabia', () => {
    expect([RIYADH, 'Asia/Dubai', 'America/Los_Angeles', 'Asia/Seoul'].map((zone) => dayHere(morningInAmerica('2026-12-20'), zone))).toEqual(['2026-12-20', '2026-12-20', '2026-12-20', '2026-12-21'])
  })

  it('calls days by their names', () => {
    expect(['2026-12-24', '2026-12-25', '2027-01-04', '2028-01-04'].map((day) => dayWords(day, '2026-12-24'))).toEqual(['Today', 'Tomorrow', 'Monday 4 January', 'Tuesday 4 January 2028'])
    expect([dateWords('2026-07-09', '2026-12-24'), dateWords('2025-07-09', '2026-12-24')]).toEqual(['9 July', '9 July 2025'])
    expect(['2026-12-25', '2027-01-03', '2027-01-24'].map((day) => aheadWords(day, '2026-12-24'))).toEqual(['', 'in 10 days', 'in 4 weeks'])
  })
})

describe('the next issue', () => {
  it('is the day the page prints, seen from the clock of the reader', () => {
    expect(next('wsj', { issue: '2026-12-21', double: true, next: '2027-01-04' }, '2026-12-24T14:00')).toEqual({ day: '2027-01-04', printed: true })
  })

  it('stays the one of today until the day is over here, although in Japan it is the next day', () => {
    const read = { issue: '2026-12-21', double: true, next: '2027-01-04' }
    // Sunday evening in Riyadh is Monday in Japan: the issue came at 18:00.
    expect(next('wsj', read, '2027-01-03T23:30')?.day).toBe('2027-01-04')
    expect(next('wsj', read, '2027-01-04T00:30')?.day).toBe('2027-01-11')
    // The page was read again meanwhile: what came out today still stands under today.
    expect(next('wsj', { issue: '2027-01-04', double: true, next: '2027-01-18' }, '2027-01-03T20:00')).toEqual({ day: '2027-01-04', printed: true })
  })

  it('comes after two weeks when the number is a double one: New Year, Golden Week, Obon', () => {
    // No Weekly Shonen Magazine on 30 December.
    expect(next('wsm', { issue: '2026-12-23', double: true }, '2026-12-24T12:00')).toEqual({ day: '2027-01-06', printed: false })
    expect(next('wsm', { issue: '2027-04-28', double: true }, '2027-04-29T12:00')).toEqual({ day: '2027-05-12', printed: false })
    expect(next('wsm', { issue: '2027-08-11', double: true }, '2027-08-12T12:00')).toEqual({ day: '2027-08-25', printed: false })
    // And after one when the page shows a plain number in the same weeks.
    expect(next('wsm', { issue: '2027-04-21', double: false }, '2027-04-22T12:00')).toEqual({ day: '2027-04-28', printed: false })
  })

  it('may come a week later around the holidays when nothing told the number', () => {
    expect(next('youngjump', undefined, '2027-04-26T12:00')).toEqual({ day: '2027-04-28', printed: false, orLater: '2027-05-06' })
    // Nothing is sold on Thursday 12 August: in 2026 Weekly Shonen Champion and Weekly Young Jump both left out the week of Obon.
    expect(next('champion', undefined, '2027-08-10T12:00')).toEqual({ day: '2027-08-19', printed: false, orLater: '2027-08-26' })
    expect(next('youngjump', undefined, '2027-06-08T12:00')).toEqual({ day: '2027-06-10', printed: false })
  })

  it('is not sure of 28 December: in 2026 nearly every weekly magazine left it out', () => {
    // The page of Weekly Shonen Jump did not answer. The next issue really came on 4 January.
    expect(next('wsj', undefined, '2026-12-24T14:00')).toEqual({ day: '2026-12-28', printed: false, orLater: '2027-01-04' })
    // The page of Big Comic Spirits shows that the issue of 21 December is a double one.
    expect(next('spirits', { issue: '2026-12-21', double: true }, '2026-12-24T14:00')).toEqual({ day: '2027-01-04', printed: false })
  })

  it('is not sure of the second week of January and of weeks with several holidays', () => {
    // Weekly Young Jump: 9 and 23 January 2025, 8 and 22 January 2026. And 17 September, 1 October 2026: three holidays in a row.
    expect(next('youngjump', undefined, '2026-01-10T12:00')).toEqual({ day: '2026-01-15', printed: false, orLater: '2026-01-22' })
    expect(next('youngjump', undefined, '2026-01-16T12:00')).toEqual({ day: '2026-01-22', printed: false })
    expect(next('youngjump', undefined, '2026-09-19T12:00')).toEqual({ day: '2026-09-24', printed: false, orLater: '2026-10-01' })
    expect(next('youngjump', undefined, '2026-02-07T12:00')).toEqual({ day: '2026-02-12', printed: false })
  })

  it('comes on the working day before when its own is a holiday, where the magazine does so', () => {
    const after = (id: string, day: string) => issueAfter(magazineById(id)!.rhythm!, day)
    expect([after('spirits', '2026-10-05'), after('spirits', '2026-11-16'), after('youngjump', '2025-03-13'), after('youngjump', '2027-02-04')]).toEqual(['2026-10-09', '2026-11-20', '2025-03-19', '2027-02-10'])
    // And then on its own day again.
    expect([after('spirits', '2026-10-09'), after('youngjump', '2025-03-19')]).toEqual(['2026-10-19', '2025-03-27'])
    // The chapters of Weekly Shonen Jump came on Monday 12 October all the same.
    expect(after('wsj', '2026-10-05')).toBe('2026-10-12')
  })

  it('is not looked for in months in which a magazine never comes', () => {
    // Harta: 15 December 2026, then February. 15 June, then August.
    expect(next('harta', undefined, '2026-12-24T12:00')).toEqual({ day: '2027-02-15', printed: false })
    // Its own page said 12 August: from the 13th to the 15th nothing is sold.
    expect(issueAfter(magazineById('harta')!.rhythm!, '2026-06-15')).toBe('2026-08-12')
  })

  it('is never in the days of New Year', () => {
    expect(next('youngjump', undefined, '2026-12-25T12:00')?.day).toBe('2027-01-07')
    expect(issueAfter({ weekly: 5 }, '2026-12-25')).toBe('2027-01-08')
    // The first Friday of January 2027 is New Year itself. What comes instead nobody can count.
    expect(next('younggangan', undefined, '2026-12-28T12:00')).toBeNull()
    // It came on the 4th, by the shop. Without the shop that is not known on the 5th: only later the one after it is sure to be the next.
    expect(next('younggangan', undefined, '2027-01-05T12:00')).toBeNull()
    expect(next('younggangan', { issue: '2027-01-04' }, '2027-01-05T12:00')?.day).toBe('2027-01-15')
    expect(next('younggangan', undefined, '2027-01-11T12:00')?.day).toBe('2027-01-15')
  })

  it('finds its weekday again after an issue that came a day late', () => {
    expect(issueAfter({ weekly: 1 }, '2025-08-12')).toBe('2025-08-18')
    expect(issueAfter({ weekly: 1 }, '2025-08-12', true)).toBe('2025-08-25')
    expect(issueAfter({ weekly: 1 }, '2026-12-19')).toBe('2026-12-28')
  })

  it('knows the end of a month, and a first of January that is printed in December', () => {
    // Saturday 27 February 2027 is a day of sale, 26 February 2028 is none.
    expect([issueAfter({ monthly: [31] }, '2027-01-29'), issueAfter({ monthly: [31] }, '2028-01-31')]).toEqual(['2027-02-27', '2028-02-29'])
    expect(issueAfter({ monthly: [1] }, '2026-12-01')).toBe('2026-12-28')
    expect(issueAfter({ monthly: [25] }, '2026-12-25')).toBe('2027-01-25')
    // An issue a day early is not mixed up with the one of the same month.
    expect(issueAfter({ monthly: [27] }, '2026-12-24')).toBe('2027-01-27')
    expect(issueAfter({ monthly: [5, 20] }, '2026-12-18')).toBe('2027-01-05')
  })

  it('gives nothing for a web magazine that says no days', () => expect(next('tonari', undefined, '2026-12-24T12:00')).toBeNull())

  it('was right for the days the pages print', () => {
    const printed: [string, string, string][] = [
      ['afternoon', '2026-12-25', '2027-01-25'], ['dessert', '2026-12-24', '2027-01-22'], ['goodafternoon', '2026-12-07', '2027-01-07'], ['sirius', '2026-12-25', '2027-01-26'], ['jumpsq', '2026-12-04', '2027-01-04'],
      ['jumpsq', '2026-11-04', '2026-12-04'], ['joker', '2026-11-20', '2026-12-22'], ['joker', '2026-08-21', '2026-09-18'], ['biggangan', '2026-10-23', '2026-11-25'], ['gangan', '2026-11-12', '2026-12-11'],
      ['ultrajump', '2026-11-19', '2026-12-18'], ['gessan', '2026-12-11', '2027-01-12'], ['nakayoshi', '2026-12-03', '2026-12-28'], ['compace', '2026-10-26', '2026-11-26'], ['superior', '2026-11-27', '2026-12-11']
    ]
    for (const [id, issue, day] of printed) expect([id, issueAfter(magazineById(id)!.rhythm!, issue)]).toEqual([id, day])
  })
})

describe('the list of magazines', () => {
  it('has each of them once, and a home for every known work', () => {
    const ids = MAGAZINES.map(({ id }) => id)
    expect(new Set(ids).size).toBe(ids.length)
    const homeless = Object.values(KNOWN_WORKS).map(([, magazine]) => magazine).filter((id) => !magazineById(id))
    expect([...new Set(homeless)].sort()).toEqual(['china', 'twitter'])
  })
  it('takes the names of MangaUpdates as far as it knows them', () => {
    const named = (...names: string[]) => magazinesNamed(names).map(({ id }) => id)
    expect([named('Shuukan Shounen Jump'), named('Animal House', 'Young Animal'), named('Good! Afternoon', 'good! Afternoon'), named()]).toEqual([['wsj'], ['younganimal'], ['goodafternoon'], []])
    expect(named('Shuukan Shounen Jump', 'Shounen Jump +')).toEqual(['wsj', 'jumpplus'])
  })
})
