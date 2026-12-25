/** The days on which a magazine can come out in Japan at all, against the yearly calendar of the wholesalers and against printed days. */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { addDays, dayHere, isHoliday, isSaleDay, saleDayFrom, startInTokyo, weekdayOf, workdayUpTo, type Day } from '../src/shared/calendar/days'
import { MAGAZINES } from '../src/shared/calendar/magazine-list'
import { issueAfter, magazineById, nextIssue, type Magazine, type Rhythm } from '../src/shared/calendar/magazines'

/** Typed by hand from the association's PDFs, day by day. The app has the same in a few lines. */
const printed = JSON.parse(readFileSync(resolve(__dirname, 'fixtures/calendar/next-days/no-sale-days.json'), 'utf8')) as { days: string[]; everySaturdayFrom: string; knownUntil: string }

describe('days of sale', () => {
  it('are the ones the wholesalers print, every day until March 2028', () => {
    const wrong: string[] = []
    for (let day = '2026-04-01'; day <= printed.knownUntil; day = addDays(day, 1)) {
      const closed = printed.days.includes(day) || weekdayOf(day) === 7 || isHoliday(day) || (weekdayOf(day) === 6 && day >= printed.everySaturdayFrom)
      if (isSaleDay(day) === closed) wrong.push(day)
    }
    expect(wrong).toEqual([])
  })
  it('have a few Saturdays among them until March 2027, and none later', () => {
    expect(['2026-11-28', '2027-02-27', '2027-03-27', '2026-12-26', '2027-04-24', '2028-05-27'].map(isSaleDay)).toEqual([true, true, true, false, false, false])
  })
  it('begin on 4 January 2027, and on the 5th from 2028 on', () =>
    expect(['2026-12-28', '2026-12-29', '2027-01-03', '2027-01-04', '2028-01-04', '2028-01-05', '2029-01-04', '2029-01-05'].map(isSaleDay)).toEqual([true, false, false, true, false, true, false, true]))
  it('are what a day of the month falls back on', () =>
    // Monthly Flowers and Zero-Sum came out on Saturday 28 November. In July the wholesalers also rest on Friday the 9th.
    expect(['2026-11-28', '2027-02-28', '2027-07-10', '2027-08-14', '2028-01-03'].map(workdayUpTo)).toEqual(['2026-11-28', '2027-02-27', '2027-07-08', '2027-08-10', '2027-12-28']))
})

describe('counting with them', () => {
  const at = (time: string): number => Date.parse(`${time}:00+03:00`)
  it('was right for the days the official pages print, more often than with every Saturday closed', () => {
    const rows: [string, string, string][] = [
      ['afternoon', '2026-12-25', '2027-01-25'], ['kiss', '2026-12-25', '2027-01-25'], ['belove', '2026-12-01', '2026-12-28'], ['monthlyyoungmagazine', '2026-12-18', '2027-01-20'], ['goodafternoon', '2026-12-07', '2027-01-07'],
      ['nakayoshi', '2026-12-03', '2026-12-28'], ['nakayoshi', '2026-11-02', '2026-12-03'], ['betsufure', '2026-12-11', '2027-01-13'], ['betsufure', '2026-11-13', '2026-12-11'], ['dessert', '2026-12-24', '2027-01-22'], ['dessert', '2026-11-24', '2026-12-24'],
      ['sirius', '2026-12-25', '2027-01-26'], ['monthlymagazine', '2026-12-04', '2027-01-06'], ['jumpsq', '2026-12-04', '2027-01-04'], ['betsuma', '2026-12-11', '2027-01-13'], ['ribon', '2026-12-03', '2026-12-28'], ['margaret', '2026-12-18', '2027-01-04'],
      ['gessan', '2026-12-11', '2027-01-12'], ['yurihime', '2026-12-17', '2027-01-18'], ['zerosum', '2026-11-28', '2026-12-25'], ['zerosum', '2026-10-28', '2026-11-28'], ['flowers', '2026-10-28', '2026-11-28'], ['rex', '2026-12-25', '2027-01-27'],
      ['daioh', '2026-11-27', '2026-12-25'], ['bigcomic', '2026-11-25', '2026-12-10'], ['bigcomicoriginal', '2026-12-04', '2026-12-18'], ['superior', '2026-11-27', '2026-12-11'], ['sundaygx', '2026-11-19', '2026-12-18'], ['corocoro', '2026-11-13', '2026-12-15'],
      ['ciao', '2026-11-02', '2026-12-03'], ['shocomi', '2026-12-04', '2026-12-18'], ['cheese', '2026-11-24', '2026-12-24'], ['petitcomic', '2026-11-06', '2026-12-08'], ['gangan', '2026-11-12', '2026-12-11'], ['biggangan', '2026-10-23', '2026-11-25'],
      ['joker', '2026-11-20', '2026-12-22'], ['joker', '2026-10-22', '2026-11-20'], ['joker', '2026-08-21', '2026-09-18'], ['joker', '2026-07-22', '2026-08-21'], ['ultrajump', '2026-11-19', '2026-12-18'], ['lala', '2026-11-24', '2026-12-24'],
      ['youngchampion', '2026-12-08', '2026-12-22'], ['championred', '2026-11-19', '2026-12-18'], ['youngace', '2026-11-04', '2026-12-04'], ['compace', '2026-10-26', '2026-11-26'], ['harta', '2026-10-15', '2026-11-13']
    ]
    const wrong = rows.filter(([id, issue, day]) => issueAfter(magazineById(id)!.rhythm!, issue) !== day).map(([id]) => id)
    // Margaret and Zero-Sum moved an issue by a day or three around New Year: that nobody can count.
    expect(wrong).toEqual(['margaret', 'zerosum'])
  })
  it('knows magazines that come every second month', () => {
    const after = (id: string, day: string) => issueAfter(magazineById(id)!.rhythm!, day)
    expect([after('cookie', '2026-11-26'), after('cookie', '2027-01-26'), after('melody', '2026-12-25')]).toEqual(['2027-01-26', '2027-03-26', '2027-02-27'])
  })
  it('leaves out the week of Obon, as Weekly Shonen Champion and Weekly Young Jump both did in 2026', () => {
    const after = (id: string, day: string) => issueAfter(magazineById(id)!.rhythm!, day)
    expect([after('champion', '2026-08-06'), after('youngjump', '2026-08-06'), after('champion', '2027-08-05')]).toEqual(['2026-08-20', '2026-08-20', '2027-08-19'])
    // In 2028 the first day of sale is the 5th: a Tuesday the 4th is empty.
    expect(issueAfter({ weekly: 2 }, '2027-12-28')).toBe('2028-01-11')
  })
  it('names no day where the second Monday or Friday of a month is a holiday: what comes instead nobody can count', () =>
    // The second Monday is the 11th, a holiday. Until the 17th in Japan the issue can still be on its way.
    expect(['2027-01-05T12:00', '2027-01-13T12:00', '2027-01-18T12:00'].map((time) => nextIssue(magazineById('youngking')!, undefined, at(time), 'Asia/Riyadh')?.day ?? null)).toEqual([null, null, '2027-01-25']))
  it('goes on counting at once from an issue that is known to have come', () =>
    expect(nextIssue(magazineById('youngking')!, { issue: '2027-01-12' }, at('2027-01-13T12:00'), 'Asia/Riyadh')?.day).toBe('2027-01-25'))
})

// Every seven hours of a year for many magazines: longer while the PC is busy with something else.
describe('a usual day that is a holiday', { timeout: 60_000 }, () => {
  /** The days of sale of 45 real issues and the three registered next, from the lists of past issues at the shop Fujisan, read on 24 December 2026. */
  const REAL: Record<string, Day[]> = {
    youngking: ['2026-05-11', '2026-05-25', '2026-06-08', '2026-06-22', '2026-07-13', '2026-07-27', '2026-08-10', '2026-08-24', '2026-09-14', '2026-09-28', '2026-10-09', '2026-10-26', '2026-11-09', '2026-11-20', '2026-12-14', '2026-12-28'],
    action: ['2026-05-19', '2026-06-02', '2026-06-16', '2026-07-07', '2026-07-21', '2026-08-04', '2026-08-18', '2026-09-01', '2026-09-15', '2026-10-06', '2026-10-20', '2026-11-02', '2026-11-17', '2026-12-01', '2026-12-15', '2027-01-05'],
    youngchampion: ['2026-05-26', '2026-06-09', '2026-06-23', '2026-07-14', '2026-07-28', '2026-08-10', '2026-08-25', '2026-09-08', '2026-09-29', '2026-10-13', '2026-10-27', '2026-11-10', '2026-11-24', '2026-12-08', '2026-12-22', '2027-01-12']
  }
  const ZONES = ['Asia/Riyadh', 'America/Los_Angeles']
  /** Looks every seven hours, without a page and without the shop: what is named wrongly, and how often a day is named at all. */
  function lookThrough(magazine: Magazine, real: Day[], from: Day, to: Day): { wrong: string[]; named: number; silent: number } {
    const seen = { wrong: [] as string[], named: 0, silent: 0 }
    for (let now = startInTokyo(from); now < startInTokyo(to); now += 7 * 3_600_000) {
      for (const zone of ZONES) {
        const next = nextIssue(magazine, undefined, now, zone)
        if (!next) { seen.silent++; continue }
        seen.named++
        const first = real.find((day) => dayHere(startInTokyo(day), zone) >= dayHere(now, zone))
        if (next.day !== first) seen.wrong.push(`${magazine.name}, ${new Date(now).toISOString()}: ${next.day}, really ${first}`)
      }
    }
    return seen
  }

  it('is never counted past: the real issues of three magazines, with five holidays among them', () => {
    for (const [id, days] of Object.entries(REAL)) {
      const { wrong, named, silent } = lookThrough(magazineById(id)!, days, days[1], '2026-12-24')
      expect(wrong.slice(0, 5)).toEqual([])
      expect(named / (named + silent)).toBeGreaterThan(0.7)
    }
  })

  // The same for every magazine that comes on "the first and third Friday", through the holidays of 2027.
  const counted = MAGAZINES.filter(({ rhythm }) => rhythm && 'nth' in rhythm)
  const usualDays = ({ rhythm }: Magazine): Day[] => {
    const { weekday, nth } = rhythm as Extract<Rhythm, { nth: readonly number[] }>
    const days: Day[] = []
    for (let day: Day = '2026-12-05'; day < '2028-02-01'; day = addDays(day, 1)) if (weekdayOf(day) === weekday && nth.includes(Math.ceil(Number(day.slice(8)) / 7))) days.push(day)
    return days
  }
  const MOVED: [string, (day: Day) => Day][] = [
    ['comes before it', workdayUpTo],
    ['comes on the first day of sale after it', saleDayFrom],
    ['comes a week later', (day) => (isSaleDay(day) ? day : workdayUpTo(addDays(saleDayFrom(day), 5)))]
  ]
  for (const [words, move] of MOVED) {
    it(`is never counted past in 2027 either, when the issue ${words}`, () => {
      expect(counted.length).toBeGreaterThan(5)
      const all = counted.map((magazine) => lookThrough(magazine, usualDays(magazine).map(move), '2026-12-27', '2027-12-27'))
      expect(all.flatMap(({ wrong }) => wrong).slice(0, 5)).toEqual([])
      // It is silent around the holidays only.
      const sum = (part: 'named' | 'silent'): number => all.reduce((total, one) => total + one[part], 0)
      expect(sum('named') / (sum('named') + sum('silent'))).toBeGreaterThan(0.7)
    })
  }
})
