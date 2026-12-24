/** Who is told what and when: on the day, once, also after the app was closed, and on the real arrival for a work on a site. */
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ReminderStore } from '../src/main/calendar/reminder-store'
import { announcements, checkReminder, readReminder, type Arrival, type Reminder } from '../src/shared/calendar/reminders'
import { addDays, type Day } from '../src/shared/calendar/days'
import { whenOf, type When } from '../src/shared/calendar/when'
import type { CalendarWork, PagesFacts } from '../src/shared/calendar/work'

const RIYADH = 'Asia/Riyadh'
const at = (time: string): number => Date.parse(`${time}:00+03:00`)
const reminder: Reminder = { id: 30013, title: 'One Piece', cover: null, since: at('2026-12-24T14:00'), told: [] }
const when = (change: Partial<When> = {}): When => ({
  state: 'day', sure: 'printed', at: at('2027-01-03T18:00'), day: '2027-01-03', or: null, there: '2027-01-04', place: { name: 'Weekly Shonen Jump', url: null }, source: null, text: '', short: '', last: null, updates: false, ...change
})
const check = (one: Reminder, fresh: When | null, now: string, arrivals: Arrival[] | null = null) => checkReminder(one, { whenAt: fresh && (() => fresh), askedAt: 0, arrivals }, at(now), RIYADH)

/** A work and what the calendar knows of it, with the app's own rules for every moment. */
interface Life { work: CalendarWork; pages: PagesFacts; askedAt?: number }
const life = (change: Partial<CalendarWork>, days: Day[] | null = null, pages: PagesFacts = { issues: {}, own: {} }): Life => ({
  work: { id: 999_999, title: 'A Work', romaji: null, native: '作品', names: [], country: 'JP', status: 'RELEASING', chapters: null, begins: '2020', cover: null, popularity: 1, page: '', ...change, updates: { url: null, entry: true, magazines: [], resting: false, askedAt: 0, days } }, pages
})
const weekly = (last: Day): Day[] => Array.from({ length: 8 }, (_, index) => addDays(last, -7 * index))
/** The app is open at these times, and looks once a minute. What it tells, with the time. `lifeAt`: what is known then. */
function live(one: Reminder, open: [from: string, to: string][], lifeAt: (now: number) => Life): { told: string[]; kept: Reminder } {
  const told: string[] = []
  let kept = one
  for (const [from, to] of open) for (let now = at(from); now <= at(to); now += 60_000) {
    const { work, pages, askedAt = 0 } = lifeAt(now)
    const answer = checkReminder(kept, { whenAt: (moment) => whenOf(work, pages, moment, RIYADH), askedAt, arrivals: null }, now, RIYADH)
    if (answer.due) told.push(`${new Date(now + 3 * 3_600_000).toISOString().slice(5, 16).replace('T', ' ')} ${answer.due.text}`)
    kept = answer.kept
  }
  return { told, kept }
}

describe('a reminder', () => {
  it('keeps the day that is expected, and tells when it begins, once', () => {
    const first = check(reminder, when(), '2026-12-24T14:01')
    expect(first).toEqual({ due: null, kept: { ...reminder, next: { at: at('2027-01-03T18:00'), day: '2027-01-03', sure: 'printed', place: 'Weekly Shonen Jump' } } })
    // Nothing changed: the same object, so nothing is written.
    expect(check(first.kept, when(), '2026-12-25T14:00').kept).toBe(first.kept)
    expect(check(first.kept, when(), '2027-01-03T17:59').due).toBeNull()
    const told = check(first.kept, when(), '2027-01-03T18:00')
    expect(told.due).toEqual({ id: 30013, title: 'One Piece', cover: null, text: 'Out today in Weekly Shonen Jump, if it took no break', today: true })
    expect(told.kept).toEqual({ ...reminder, told: ['2027-01-03'] })
    expect(check(told.kept, when(), '2027-01-03T18:01').due).toBeNull()
    // The next issue is another chapter.
    const later = check(told.kept, when({ at: at('2027-01-17T18:00'), day: '2027-01-17' }), '2027-01-04T10:00')
    expect(later.kept.next?.day).toBe('2027-01-17')
    expect(check(later.kept, null, '2027-01-17T18:05').due?.text).toBe('Out today in Weekly Shonen Jump, if it took no break')
  })
  it('tells at the next start when the day passed while the app was closed, also without a connection', () => {
    const { kept } = check(reminder, when(), '2026-12-24T14:01')
    expect(check(kept, null, '2027-01-05T09:00').due).toMatchObject({ text: 'Came out on Sunday 3 January in Weekly Shonen Jump, if it took no break', today: false })
    expect(check(kept, null, '2027-02-20T09:00')).toMatchObject({ due: null, kept: { told: [] } })
  })
  it('follows a day that was moved before it came', () => {
    const { kept } = check(reminder, when(), '2026-12-24T14:01')
    const moved = check(kept, when({ at: at('2027-01-10T18:00'), day: '2027-01-10' }), '2026-12-30T10:00')
    expect(moved.kept.next?.day).toBe('2027-01-10')
    expect(check(moved.kept, null, '2027-01-04T10:00').due).toBeNull()
  })
  it('says how sure it is', () => {
    const on = (change: Partial<When>, now: string) => check(check(reminder, when(change), '2026-12-24T14:01').kept, null, now).due?.text
    expect(on({ sure: 'likely', place: null }, '2027-01-03T19:00')).toBe('Probably out today')
    expect(on({ sure: 'likely', place: null, or: '2027-01-10' }, '2027-01-03T19:00')).toBe('May be out today, or a week later')
    expect(on({ sure: 'likely', place: null }, '2027-01-05T19:00')).toBe('Probably came out on Sunday 3 January')
    expect(on({ sure: 'weekday', place: { name: 'Shonen Jump+', url: null, web: true } }, '2027-01-03T19:00')).toBe('Today is its day on Shonen Jump+')
  })
  it('is never surer than the calendar itself', () => {
    const on = (change: Partial<When>, now: string) => check(check(reminder, when(change), '2026-12-24T14:01').kept, null, now).due?.text
    // "Wednesday 6 January or a week later, the usual day of Weekly Young Jump"
    const kingdom = { sure: 'usual' as const, place: { name: 'Weekly Young Jump', url: null }, or: '2027-01-10' }
    expect([on(kingdom, '2027-01-03T18:01'), on(kingdom, '2027-01-05T09:00')]).toEqual(['May be out today in Weekly Young Jump, or a week later', 'May have come out on Sunday 3 January in Weekly Young Jump, or a week later'])
    // A day that is only counted, and one of a web magazine that "perhaps not every week" brings a chapter.
    const counted = { sure: 'usual' as const, place: { name: 'Monthly G Fantasy', url: null } }
    expect([on(counted, '2027-01-03T18:01'), on(counted, '2027-01-05T09:00')]).toEqual(['Today is the usual day of Monthly G Fantasy', 'Sunday 3 January was the usual day of Monthly G Fantasy'])
    expect(on({ sure: 'weekday', place: { name: 'Shonen Jump+', url: null, web: true } }, '2027-01-05T09:00')).toBe('Sunday 3 January was its day on Shonen Jump+')
    // The site prints the day of the work itself: no "if".
    expect(on({ place: { name: 'Kurage Bunch', url: null, web: true } }, '2027-01-03T18:01')).toBe('Out today on Kurage Bunch')
  })
  it('tells of a new work on the day it begins', () => {
    const { kept } = check(reminder, when({ state: 'ahead', sure: null, place: null }), '2026-12-24T14:01')
    expect([check(kept, null, '2027-01-03T19:00').due?.text, check(kept, null, '2027-01-05T19:00').due?.text]).toEqual(['It begins today', 'It began on Sunday 3 January'])
  })
  it('is not told of a day that was over when it was switched on', () =>
    expect(check({ ...reminder, since: at('2027-01-03T20:00') }, when(), '2027-01-03T20:01').due).toBeNull())

  it('waits for the chapter itself when the work is read on a site, and does not tell both', () => {
    const day = { ...reminder, next: { at: at('2027-01-03T18:00'), day: '2027-01-03', sure: 'printed' as const, place: 'Weekly Shonen Jump' } }
    expect(check(day, when(), '2027-01-03T18:05', [])).toEqual({ due: null, kept: reminder })
    const told = check(reminder, when(), '2027-01-03T18:05', [arrival])
    expect(check(told.kept, when(), '2027-01-03T18:06', [arrival]).due).toBeNull()
    expect(check(reminder, when(), '2027-01-03T18:05', [{ ...arrival, seenAt: at('2026-12-20T10:00') }]).due).toBeNull()
  })
  it('tells of many chapters at once a single time, however long they stay in the news', () => {
    // Somebody put 34 chapters of Silver Golf online: it rang every minute.
    const many = Array.from({ length: 34 }, (_, index) => ({ ...arrival, url: `${arrival.url}${index}`, title: `Chapter ${7 + index}` }))
    const told: string[] = []
    let kept = reminder
    const minutes = (from: string, count: number, news: Arrival[]) => { for (let minute = 0; minute < count; minute++) { const answer = checkReminder(kept, { whenAt: null, askedAt: 0, arrivals: news }, at(from) + minute * 60_000, RIYADH); if (answer.due) told.push(answer.due.text); kept = answer.kept } }
    minutes('2027-01-03T18:05', 120, many)
    minutes('2027-01-05T10:00', 120, [...many, { ...arrival, url: 'new', title: 'Chapter 41', seenAt: at('2027-01-05T09:59') }])
    // Two a day for two weeks, and nobody opens one.
    told.length = 0
    const two: Arrival[] = Array.from({ length: 28 }, (_, index) => ({ ...arrival, url: `two-${index}`, seenAt: at('2027-01-10T09:00') + index * 12 * 3_600_000 }))
    for (let day = 0; day < 16; day++) minutes(`2027-01-${10 + day}T22:00`, 60, two.filter(({ seenAt }) => seenAt <= at(`2027-01-${10 + day}T21:59`)))
    expect(told).toHaveLength(14)
  })
  it('tells of a new chapter where nobody names a day', () => {
    const open = when({ state: 'open', sure: null, at: null, day: null, place: null, last: '2027-01-06' })
    const told = check(reminder, open, '2027-01-07T10:00')
    expect(told.due?.text).toBe('A new chapter is out. MangaUpdates noted it on 6 January')
    expect(check(told.kept, open, '2027-01-07T10:01').due).toBeNull()
    expect(check(reminder, { ...open, last: '2026-11-10' }, '2027-01-07T10:00').due).toBeNull()
  })
  it('counts from now on when it was switched on while the clock stood ahead', () => {
    const wrong = { ...reminder, since: at('2029-12-23T10:00') }
    const { kept } = check(wrong, when(), '2026-12-24T14:01')
    expect(kept.since).toBe(at('2026-12-24T14:01'))
    expect(check(kept, null, '2027-01-03T18:01').due?.text).toBe('Out today in Weekly Shonen Jump, if it took no break')
  })
})

// Minute by minute through whole months: longer while the PC is busy with something else.
describe('a reminder, evening after evening', { timeout: 60_000 }, () => {
  const ONE_PIECE = { id: 30013, title: 'One Piece' }
  const jump = (read: object): PagesFacts => ({ issues: { wsj: read }, own: {} })
  /** What the page of Weekly Shonen Jump said at that time. */
  const issues = (now: number): Life => life(ONE_PIECE, null, jump(now < at('2027-01-03T18:00') ? { issue: '2026-12-21', double: true, next: '2027-01-04' } : { issue: '2027-01-04', double: true, next: '2027-01-18' }))

  it('tells somebody who opens the app only on the evenings of the issues of every one', () => {
    const evenings = ['2027-01-03', '2027-01-17', '2027-01-24'].map((day): [string, string] => [`${day}T19:00`, `${day}T20:00`])
    expect(live(reminder, [['2026-12-24T14:01', '2026-12-24T15:00'], ...evenings], issues).told).toEqual([
      '01-03 19:00 Out today in Weekly Shonen Jump, if it took no break', '01-17 19:00 Out today in Weekly Shonen Jump, if it took no break', '01-24 19:00 Today is the usual day of Weekly Shonen Jump'])
  })
  it('tells of the newest issue alone after three weeks, and then of the next ones', () => {
    const { told, kept } = live(reminder, [['2027-01-03T17:00', '2027-01-03T19:00'], ['2027-01-25T10:00', '2027-01-25T11:00']], issues)
    expect(told).toEqual(['01-03 18:00 Out today in Weekly Shonen Jump, if it took no break', '01-25 10:00 Sunday 24 January was the usual day of Weekly Shonen Jump'])
    expect(kept.next?.day).toBe('2027-01-31')
  })
  it('still tells of the issue when its chapter was noted on MangaUpdates some hours or days before', () => {
    const early = (noted: Day) => (now: number): Life => { const known = issues(now); return now < at(`${noted}T15:00`) ? known : { ...known, work: { ...known.work, updates: { ...known.work.updates!, days: [noted] } } } }
    for (const noted of ['2027-01-03', '2027-01-01']) expect(live(reminder, [['2026-12-24T14:01', '2027-01-04T12:00']], early(noted)).told).toEqual(['01-03 18:00 Out today in Weekly Shonen Jump, if it took no break'])
  })

  const LOOKISM = { id: 86848, title: 'Lookism', country: 'KR' }
  /** Every Thursday until the 17th. Then the chapter of the 24th is noted on this day, and the app knows it from this time on. */
  const noted = (day: Day, from: string) => (now: number): Life => ({ ...life(LOOKISM, now < at(from) ? weekly('2026-12-17') : [day, ...weekly('2026-12-17')]), askedAt: now < at(from) ? at('2026-12-17T20:00') : at(from) })
  const since: Reminder = { ...reminder, ...LOOKISM, since: at('2026-12-19T10:00') }
  const always: [string, string][] = [['2026-12-19T10:00', '2026-12-29T12:00']]
  it('tells of a chapter as soon as it is known to be out, early in the day or days before', () => {
    expect(live(since, always, noted('2026-12-24', '2026-12-24T14:00')).told).toEqual(['12-24 14:00 A new chapter is out. MangaUpdates noted it today'])
    expect(live(since, always, noted('2026-12-24', '2026-12-24T18:59')).told).toEqual(['12-24 18:59 A new chapter is out. MangaUpdates noted it today'])
    expect(live(since, always, noted('2026-12-23', '2026-12-23T21:00')).told).toEqual(['12-23 21:00 A new chapter is out. MangaUpdates noted it today'])
    expect(live(since, always, noted('2026-12-22', '2026-12-23T09:00')).told).toEqual(['12-23 09:00 A new chapter is out. MangaUpdates noted it on 22 December'])
  })
  it('tells of it once when it was noted after its day had begun', () => {
    expect(live(since, always, noted('2026-12-24', '2026-12-24T21:00')).told).toEqual(['12-24 19:00 Probably out today'])
    expect(live(since, always, noted('2026-12-25', '2026-12-25T21:00')).told).toEqual(['12-24 19:00 Probably out today'])
  })
  it('does not miss a chapter when the app is open for two hours a day', () => {
    for (const hour of ['16', '18', '21']) {
      const open = [19, 20, 21, 22, 23, 24, 25, 26].map((day): [string, string] => [`2026-12-${day}T${hour}:00`, `2026-12-${day}T${Number(hour) + 2}:00`])
      expect(live(since, open, noted('2026-12-24', '2026-12-24T14:00')).told).toHaveLength(1)
      expect(live(since, open, noted('2026-12-24', '2026-12-25T01:00')).told).toHaveLength(1)
    }
  })
  it('does not claim that a chapter came while the app was closed when MangaUpdates knows better, and waits a moment for its answer', () => {
    const { kept } = live(since, [['2026-12-19T10:00', '2026-12-19T11:00']], noted('2026-12-24', '2027-12-24T00:00'))
    const start = at('2026-12-26T10:00')
    const ask = (askedAt: number, isAsking: boolean, days: Day[]) => { const { work, pages } = life(LOOKISM, days); return checkReminder(kept, { whenAt: (moment) => whenOf(work, pages, moment, RIYADH), askedAt, isAsking, arrivals: null }, start, RIYADH) }
    // The app has just been opened: the answer is on its way.
    expect(ask(at('2026-12-19T10:30'), true, weekly('2026-12-17'))).toEqual({ due: null, kept })
    // It took a break this week.
    expect(ask(start, false, weekly('2026-12-17'))).toMatchObject({ due: null, kept: { next: { day: '2026-12-31' } } })
    expect(ask(start, false, weekly('2026-12-24')).due?.text).toBe('A new chapter is out. MangaUpdates noted it on 24 December')
    // No answer comes: then what was expected is said as what it is.
    expect(ask(at('2026-12-19T10:30'), false, weekly('2026-12-17')).due?.text).toBe('Probably came out on Thursday 24 December')
  })
  it('does not tell of what stood on the page already when it was switched on', () => {
    const today = life(LOOKISM, weekly('2026-12-24'))
    const fresh = { ...reminder, ...LOOKISM, since: at('2026-12-24T15:00') }
    expect(live({ ...fresh, told: ['2026-12-24'] }, [['2026-12-24T15:00', '2026-12-25T12:00']], () => today)).toMatchObject({ told: [], kept: { next: { day: '2026-12-31' } } })
  })
})

describe('what stands on a notification', () => {
  const due = (id: number, title: string, today = true) => ({ id, title, cover: null, text: 'Out today', today })
  it('is one for each work, and one for all when many come at once', () => {
    expect(announcements([due(1, 'One Piece'), due(2, 'Berserk')])).toEqual([{ title: 'One Piece', text: 'Out today', ids: [1] }, { title: 'Berserk', text: 'Out today', ids: [2] }])
    expect(announcements(['One Piece', 'Kagurabachi', 'Ichi the Witch', 'Akane-banashi', 'Blue Lock'].map((title, id) => due(id, title)))).toEqual([{ title: 'Due today', text: 'One Piece, Kagurabachi, Ichi the Witch and 2 more', ids: [0, 1, 2, 3, 4] }])
    expect(announcements([due(1, 'A'), due(2, 'B', false), due(3, 'C')])[0]).toMatchObject({ title: 'Due while you were away', text: 'A, B, C' })
    expect(announcements([])).toEqual([])
    // Found on the sites: they are there, and not only due.
    const here = (id: number, title: string) => ({ ...due(id, title), text: 'Chapter 5 is here, on My Site', chapter: `https://site/${id}` })
    expect(announcements([here(1, 'Silver Alpha'), here(2, 'Silver Golf'), here(3, 'Silver Bravo')])).toEqual([{ title: 'New chapters', text: 'Silver Alpha, Silver Golf, Silver Bravo', ids: [1, 2, 3] }])
  })
})

describe('reminders read back', () => {
  it('keeps what is whole and leaves out what is not', () => {
    const next = { at: 5, day: '2027-01-03', sure: 'printed', place: null }
    expect(readReminder({ ...reminder, next, cover: 'https://s4.anilist.co/a.jpg' })).toEqual({ ...reminder, next, cover: 'https://s4.anilist.co/a.jpg' })
    expect(readReminder({ ...reminder, next: { ...next, day: '2027-13-03' }, cover: 'javascript:1', told: ['a', 3, '2027-01-03'], seen: 'x' })).toEqual({ ...reminder, told: ['2027-01-03'] })
    expect(readReminder({ ...reminder, next: { ...next, web: true, orLater: true }, seen: 7 })).toEqual({ ...reminder, next: { ...next, web: true, orLater: true }, seen: 7 })
    expect([null, {}, { ...reminder, id: 0 }, { ...reminder, title: '' }, { ...reminder, since: 'x' }].map(readReminder)).toEqual([null, null, null, null, null])
  })
})

describe('the file they are kept in', () => {
  let folder: string
  beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'reminders-')) })
  afterEach(() => rmSync(folder, { recursive: true, force: true }))
  const file = (): string => join(folder, 'reminders.json')
  const work = { id: 30013, title: 'One Piece', cover: null }

  it('switches on and off, and is there after a new start', () => {
    const store = new ReminderStore(folder, () => 1000)
    expect(store.set(work, true)).toEqual([{ ...work, since: 1000, told: [] }])
    store.set(work, true)
    store.set({ id: 86848, title: 'Lookism', cover: null }, true)
    expect(new ReminderStore(folder).list().map(({ id }) => id)).toEqual([86848, 30013])
    store.keep([{ ...work, since: 7000, told: ['2027-01-03'] }, { ...work, id: 5, since: 5, told: [] }])
    // What was told is kept; when it was switched on stays, and one that is switched off does not come back.
    expect(new ReminderStore(folder).list()).toEqual([{ id: 86848, title: 'Lookism', cover: null, since: 1000, told: [] }, { ...work, since: 1000, told: ['2027-01-03'] }])
    expect(store.set(work, false).map(({ id }) => id)).toEqual([86848])
  })
  it('notes which chapter was out already when it was switched on, and puts a wrong clock right', () => {
    const store = new ReminderStore(folder, () => 5000)
    expect(store.set({ ...work, last: '2026-12-20' }, true)).toEqual([{ ...work, since: 5000, told: ['2026-12-20'] }])
    store.keep([{ ...work, title: 'Another Name', since: 3000, told: [] }])
    expect(new ReminderStore(folder).list()).toEqual([{ ...work, title: 'Another Name', since: 3000, told: [] }])
  })
  it('keeps what a later version wrote', () => {
    writeFileSync(file(), JSON.stringify({ version: 1, sound: 'bell', works: [{ ...work, since: 1000, told: [], colour: 'red' }, { shape: 'unknown' }] }))
    new ReminderStore(folder).set({ id: 86848, title: 'Lookism', cover: null }, true)
    const written = JSON.parse(readFileSync(file(), 'utf8'))
    expect(written.sound).toBe('bell')
    expect(written.works.find((one: { id: number }) => one.id === 30013).colour).toBe('red')
    expect(written.works).toContainEqual({ shape: 'unknown' })
  })
  it('takes the last good copy when it is broken, and keeps the broken one', () => {
    const store = new ReminderStore(folder, () => 1000)
    store.set(work, true)
    store.set({ id: 86848, title: 'Lookism', cover: null }, true)
    writeFileSync(file(), '{"works":[')
    expect(new ReminderStore(folder, () => 7).list().map(({ id }) => id)).toEqual([30013])
    expect(readdirSync(folder)).toContain('reminders.json.corrupt-7')
  })
})
