/** How seldom the new doors are asked: when their day has come, and now and then before, because a day can be moved. */
import { describe, expect, it } from 'vitest'
import { isDayDue, isPageDue, SHOP_TAKES } from '../src/main/calendar/due'
import type { Stored, StoredPage } from '../src/main/calendar/store'
import { cameOf, withCame } from '../src/shared/calendar/came'
import type { OwnDays } from '../src/shared/calendar/lists'

const HOUR = 3_600_000
const DAY = 24 * HOUR
/** Midnight in Japan. */
const tokyo = (day: string, hour = 0): number => Date.parse(`${day}T00:00:00+09:00`) + hour * HOUR
const answer = (at: number, next: string | null, change: Partial<Stored<{ next: string | null }>> = {}) => ({ at, triedAt: at, last: 'fine' as const, read: { next }, ...change })

describe('a door that names one day', () => {
  it('is asked once, and then when that day has come', () => {
    expect(isDayDue(undefined, tokyo('2026-12-24'))).toBe(true)
    const known = answer(tokyo('2026-12-24'), '2026-12-29')
    expect([tokyo('2026-12-25'), tokyo('2026-12-28', 23), tokyo('2026-12-29'), tokyo('2026-12-29', 0.5)].map((now) => isDayDue(known, now))).toEqual([false, false, false, true])
    // At noon there, where the chapters come at noon.
    expect([tokyo('2026-12-29', 12), tokyo('2026-12-29', 12.5)].map((now) => isDayDue(known, now, { hour: 12 }))).toEqual([false, true])
  })
  it('is asked when its day has come, although somebody looked shortly before', () => {
    const known = answer(tokyo('2026-12-28', 23), '2026-12-29')
    expect(isDayDue(known, tokyo('2026-12-29', 0.5))).toBe(true)
    // It still named the old day: once a day from then on.
    const late = answer(tokyo('2026-12-29', 0.5), '2026-12-29')
    expect([tokyo('2026-12-29', 6), tokyo('2026-12-30')].map((now) => isDayDue(late, now))).toEqual([false, true])
  })
  it('is given its time: the shop still had the issues of 25 December as the next ones after midnight', () => {
    const known = answer(tokyo('2026-12-24'), '2026-12-25')
    expect([tokyo('2026-12-25', 1), tokyo('2026-12-25', 11), tokyo('2026-12-25', 12)].map((now) => isDayDue(known, now, { takes: SHOP_TAKES }))).toEqual([false, false, true])
  })
  it('is looked at again before a day that lies far off: it may have been moved', () => {
    const far = answer(tokyo('2026-12-14'), '2027-01-25')
    const asked = Array.from({ length: 43 }, (_, day) => day).reduce<{ known: ReturnType<typeof answer>; days: number[] }>((so, day) => {
      const now = tokyo('2026-12-14', 1) + day * DAY
      return isDayDue(so.known, now) ? { known: answer(now, '2027-01-25'), days: [...so.days, day] } : so
    }, { known: far, days: [] })
    // Twice on the way, once when it is near, and on the day itself.
    expect(asked.days).toEqual([14, 29, 38, 42])
  })
  it('is asked every third day while nobody has printed the next one', () => {
    const none = answer(tokyo('2026-12-24'), null)
    expect([1, 2, 3].map((days) => isDayDue(none, tokyo('2026-12-24', 1) + days * DAY))).toEqual([false, false, true])
  })
  it('is left alone where programs are turned away, and tried again the next day after a silence', () => {
    const [refused, silent] = (['refused', 'silent'] as const).map((last) => ({ at: 0, triedAt: tokyo('2026-12-24'), last, read: null }))
    expect([5, 15].map((days) => isDayDue(refused, tokyo('2026-12-24') + days * DAY))).toEqual([false, true])
    expect([isDayDue(silent, tokyo('2026-12-24', 5)), isDayDue(silent, tokyo('2026-12-25')), isDayDue(silent, tokyo('2026-12-24', 5), { again: true })]).toEqual([false, true, true])
  })
})

describe('a list with a day for each work', () => {
  const page = (own: OwnDays): StoredPage => ({ at: tokyo('2026-12-24'), triedAt: tokyo('2026-12-24'), last: 'fine', read: { issues: {}, own } })
  const shown = (...keys: string[]) => new Set(keys)
  it('is read again for the works that are shown, not for every other one on it', () => {
    const list = page({ mine: { next: '2027-01-15' }, other: { next: '2026-12-25' } })
    const later = tokyo('2026-12-26', 1)
    expect(isPageDue(list, later, false, shown('other'))).toBe(true)
    expect(isPageDue(list, later, false, shown('mine'))).toBe(false)
  })
  it('goes by the hour of the site', () => {
    const list = page({ mine: { next: '2026-12-26', hour: 12 } })
    const due = (hour: number) => isPageDue(list, tokyo('2026-12-26', hour), false, shown('mine'))
    expect([due(11), due(12)]).toEqual([false, true])
  })
  it('is read further when a work that is shown was not on the pages that were read', () => {
    const list = page({ mine: { next: '2027-01-15' } })
    list.read!.more = 'https://comic-walker.com/label/youngaceup/serialization?p=2'
    // At once, and not only the next day.
    const later = tokyo('2026-12-24', 1)
    expect([isPageDue(list, later, false, shown('mine')), isPageDue(list, later, false, shown('mine', 'stranger'))]).toEqual([false, true])
  })
})

describe('a printed day that has come', () => {
  it('stays known beside the next one', () => {
    const now = tokyo('2027-01-04', 1)
    expect(cameOf({ next: '2027-01-04' }, { next: '2027-01-18' }, now)).toBe('2027-01-04')
    // Nobody has registered the next issue yet.
    expect(cameOf({ next: '2027-01-04' }, { next: null }, now)).toBe('2027-01-04')
    expect(cameOf({ came: '2027-01-04', next: '2027-01-18' }, { next: '2027-01-18' }, now)).toBe('2027-01-04')
    // Moved before it came.
    expect(cameOf({ came: '2026-12-21', next: '2027-01-11' }, { next: '2027-01-18' }, now)).toBe('2026-12-21')
    expect(cameOf(null, { next: '2027-01-18' }, now)).toBeUndefined()
    expect(cameOf({ next: '2027-01-04' }, { next: '2027-01-11' }, tokyo('2027-01-04', 11), 12)).toBeUndefined()
  })
  it('is kept for a page of a magazine that prints only the next issue, and for the works of a list', () => {
    const fresh = withCame({ issues: { sunday: { next: '2027-01-06' } }, own: { a: { next: '2027-01-06' } } }, { issues: { sunday: { next: '2027-01-13' } }, own: { a: { next: '2027-01-20' }, b: { next: '2027-01-09' } } }, tokyo('2027-01-06', 1))
    expect(fresh).toEqual({ issues: { sunday: { issue: '2027-01-06', next: '2027-01-13' } }, own: { a: { came: '2027-01-06', next: '2027-01-20' }, b: { next: '2027-01-09' } } })
  })
  it('does not stand in for the issue a page names itself', () =>
    expect(withCame({ issues: { wsj: { next: '2027-01-04' } }, own: {} }, { issues: { wsj: { issue: '2027-01-05', next: '2027-01-18' } }, own: {} }, tokyo('2027-01-06')).issues.wsj.issue).toBe('2027-01-05'))
})
