/** The one sentence on when a work's next chapter comes: what it says, where it is known from, and when it stays silent. */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { addDays, type Day } from '../src/shared/calendar/days'
import { nativeKey } from '../src/shared/calendar/page-words'
import { readPage } from '../src/shared/calendar/pages'
import { expectedAfter, leastGap, newDays, paceOf, type Release } from '../src/shared/calendar/rhythm'
import { whenOf } from '../src/shared/calendar/when'
import { NO_PAGES, readAniListWork, type CalendarWork, type PagesFacts } from '../src/shared/calendar/work'

const RIYADH = 'Asia/Riyadh'
const at = (time: string): number => Date.parse(`${time}:00+03:00`)
const TODAY = '2026-12-24'
/** Days with these gaps between them, the newest first. */
const daysBack = (last: Day, ...gaps: number[]): Day[] => gaps.reduce<Day[]>((days, gap) => [...days, addDays(days.at(-1)!, -gap)], [last])
const weekly = (last: Day): Day[] => daysBack(last, 7, 7, 7, 7, 7, 7, 7)

const work = (change: Partial<CalendarWork> & { days?: Day[] | null; resting?: boolean; magazines?: string[] } = {}): CalendarWork => {
  const { days, resting, magazines, ...rest } = change
  const asked = days !== undefined || resting !== undefined || magazines !== undefined
  return {
    id: 999_999, title: 'A Work', romaji: null, native: '作品', names: [], country: 'JP', status: 'RELEASING', chapters: null, begins: '2020-05', cover: null, popularity: 1, page: 'https://anilist.co/manga/999999',
    ...(asked ? { updates: { url: 'https://www.mangaupdates.com/series/abc/a-work', magazines: magazines ?? [], entry: true, resting: resting ?? false, askedAt: 0, days: days ?? null } } : {}), ...rest
  }
}
const onePiece = work({ id: 30013, title: 'One Piece', native: 'ONE PIECE' })
const jump: PagesFacts = { issues: readPage('jump', readFileSync(resolve(__dirname, 'fixtures/calendar/wsj.html'), 'utf8'), TODAY)!.issues, own: {} }
const say = (one: CalendarWork, pages = NO_PAGES, now = '2026-12-24T14:00', zone = RIYADH): string => whenOf(one, pages, at(now), zone).text

describe('the rhythm of past chapters', () => {
  /** A row of the list as people write it: "35", "Spin-Off 8". */
  const row = (chapter: string | number, day: Day, group = 'Webtoon', season: number | null = null): Release => ({ chapter: typeof chapter === 'number' ? chapter : null, label: String(chapter), day, season, groups: [group] })
  /** `count` chapters every seven days, the last one on this day with this number. */
  const everyWeek = (last: Day, number: number, count: number, group?: string, season?: number): Release[] => Array.from({ length: count }, (_, index) => row(number - index, addDays(last, -7 * index), group, season ?? null))
  const from = (rows: Release[]) => { const days = newDays(rows, TODAY); return [days[0], expectedAfter(days, TODAY)?.day ?? null] }

  it('counts a chapter once, and no day that cannot be', () => {
    const releases = ([[12, '2026-12-20'], [12, '2026-12-13'], [11, '2026-12-22'], [11, '2026-12-06'], [10, '2026-11-29'], [13, '2027-06-01'], [9, '0001-01-01']] as [number, Day][]).map(([chapter, day], index) => row(chapter, day, `Group ${index}`))
    expect(newDays(releases, TODAY)).toEqual(['2026-12-13', '2026-12-06', '2026-11-29'])
  })
  it('goes on when a new season counts from one again', () => {
    // Infinite Leveling: Murim. Season 2 ended with chapter 120, season 3 came every Wednesday.
    const rows = [...everyWeek('2026-02-11', 120, 5, 'Webtoon', 2), ...everyWeek('2026-12-23', 35, 35, 'Webtoon', 3)]
    expect(from(rows)).toEqual(['2026-12-23', '2026-12-30'])
    // On its first day too: one chapter of the new season is news.
    expect(newDays([...everyWeek('2026-02-11', 120, 5, 'Webtoon', 2), row(1, '2026-12-23', 'Webtoon', 3)], TODAY)[0]).toBe('2026-12-23')
  })
  it('is not stopped by one wrong number', () => {
    // Nan Hao Shang Feng: a "137" of February hid 134 to 135.5.
    const rows = [row(132, '2026-01-12'), row(133, '2026-01-20'), row(137, '2026-02-03'), row(134, '2026-11-22'), row(134.5, '2026-12-01'), row(135, '2026-12-12'), row(135.5, '2026-12-23')]
    expect(newDays(rows.map((one, index) => ({ ...one, groups: [`Group ${index}`] })), TODAY)).toEqual(['2026-12-23', '2026-12-12', '2026-12-01', '2026-11-22', '2026-01-20', '2026-01-12'])
    // The next chapter by another group is no slip: one came late, not two.
    expect(newDays([row(100, '2026-12-01', 'A'), row(102, '2026-12-15', 'B'), row(101, '2026-12-16', 'A')], TODAY)).toEqual(['2026-12-15', '2026-12-01'])
  })
  it('counts side stories that have no plain number', () => {
    // The Remarried Empress: every Friday since the main story ended.
    const rows = [...everyWeek('2026-02-15', 247, 6), ...Array.from({ length: 8 }, (_, index) => row(`Spin-Off ${8 - index}`, addDays('2026-12-18', -7 * index)))]
    expect(from([...rows, row('Afterword', '2026-02-22')])).toEqual(['2026-12-18', '2026-12-25'])
  })
  it('sees the group that comes like clockwork beside one that runs ahead without a rhythm', () => {
    // Villain to Kill: the official one every Tuesday, eight chapters behind the others.
    const ahead = ['2026-12-23', '2026-12-17', '2026-12-08', '2026-12-03', '2026-11-25', '2026-11-19', '2026-11-11', '2026-11-04'].map((day, index) => row(266 - index, day, 'Scans'))
    expect(from([...ahead, ...everyWeek('2026-12-22', 258, 9)])).toEqual(['2026-12-22', '2026-12-29'])
    // Somebody who translates the first chapters once more says nothing about the next one.
    expect(from([...ahead, ...everyWeek('2026-12-22', 20, 9)])).toEqual(['2026-12-23', null])
    // And is no news either.
    expect(newDays([row(80, '2026-07-09', 'A'), row(79, '2026-03-26', 'A'), row(12, '2026-12-22', 'B')], TODAY)).toEqual(['2026-07-09', '2026-03-26'])
  })
  it('names a day only for what comes every week, or after one or two', () => {
    expect(paceOf(weekly('2026-12-20'))).toBe('week')
    expect(paceOf(daysBack('2026-12-20', 7, 7, 14, 7, 6, 8))).toBe('week')
    expect(paceOf(daysBack('2026-12-20', 14, 7, 14, 7, 7, 14))).toBe('week or two')
    // Every two weeks is right only 6 times in 10, once a month 3 times, and quick ones are translators catching up.
    expect([[14, 14, 14, 28, 14, 14], [30, 31, 30, 28, 30, 31], [2, 2, 2, 2, 2, 2], [7, 7, 7]].map((gaps) => paceOf(daysBack('2026-12-20', ...gaps)))).toEqual([null, null, null, null])
  })
  it('moves a day that passed empty on by a week, once', () => {
    const days = weekly('2026-12-20')
    expect(expectedAfter(days, '2026-12-27')?.day).toBe('2026-12-27')
    expect(expectedAfter(days, '2026-12-28')?.day).toBe('2027-01-03')
    expect(expectedAfter(days, '2027-01-04')).toBeNull()
  })
  it('knows the least that lies between two chapters', () => {
    expect([leastGap(daysBack('2026-12-20', 14, 14, 14, 14, 14, 42)), leastGap(weekly('2026-12-20')), leastGap(daysBack('2026-12-20', 33, 53, 38, 90, 112, 72))]).toEqual([14, 7, 0])
  })
})

describe('the sentence', () => {
  it('names the day an official page prints, and that a work can rest in the issue', () => {
    expect(whenOf(onePiece, jump, at('2026-12-24T14:00'), RIYADH)).toMatchObject({
      state: 'day', sure: 'printed', day: '2027-01-03', there: '2027-01-04', text: 'Sunday 3 January, in Weekly Shonen Jump, if it takes no break', short: 'In Weekly Shonen Jump',
      place: { name: 'Weekly Shonen Jump', url: 'https://www.shonenjump.com/j/weeklyshonenjump/' }, updates: false
    })
  })
  it('names the day of the reader: Monday in Japan is Sunday evening in Arabia', () => {
    expect(whenOf(onePiece, jump, Date.parse('2026-12-24T14:00:00+09:00'), 'Asia/Tokyo')).toMatchObject({ day: '2027-01-04', there: null, text: 'Monday 4 January, in Weekly Shonen Jump, if it takes no break' })
    expect(say(onePiece, jump, '2027-01-02T10:00')).toBe('Tomorrow, in Weekly Shonen Jump, if it takes no break')
    expect(say(onePiece, jump, '2027-01-03T10:00')).toBe('Today from 18:00, in Weekly Shonen Jump, if it takes no break')
    expect(say(onePiece, jump, '2027-01-03T18:05')).toBe('Out today, in Weekly Shonen Jump, if it took no break')
  })
  it('goes by the printed day and not by the rhythm: no Weekly Shonen Jump on 28 December', () => {
    const kagurabachi = work({ id: 169355, native: 'カグラバチ', days: weekly('2026-12-20') })
    expect(say(kagurabachi, jump)).toBe('Sunday 3 January, in Weekly Shonen Jump, if it takes no break')
  })
  it('speaks of the usual day when a page could not be read', () => {
    expect(say(work({ id: 98842 }))).toBe('Sunday 17 January, the usual day of Monthly G Fantasy, if it takes no break')
    expect(say(work({ id: 46765 }))).toBe('Wednesday 6 January or a week later, the usual day of Weekly Young Jump')
    // There was no Weekly Shonen Jump on Monday 28 December. Without its page that is not known, and nothing is claimed.
    expect(whenOf(onePiece, NO_PAGES, at('2026-12-24T14:00'), RIYADH)).toMatchObject({ day: '2026-12-27', or: '2027-01-03', text: 'Sunday 27 December or a week later, the usual day of Weekly Shonen Jump' })
  })
  it('does not call a day that may be a week later the day it came out', () => {
    expect(say(work({ id: 46765 }), NO_PAGES, '2027-01-06T10:00')).toBe('Today from 18:00 or a week later, the usual day of Weekly Young Jump')
    expect(say(work({ id: 46765 }), NO_PAGES, '2027-01-06T19:00')).toBe('Today or a week later, the usual day of Weekly Young Jump')
  })
  it('takes the magazine from MangaUpdates, unless the page of the magazine knows better', () => {
    const inside: PagesFacts = { ...jump, issues: { wsj: { ...jump.issues.wsj, works: ['作品', 'ONE PIECE'] } } }
    expect(say(work({ magazines: ['Shuukan Shounen Jump'] }), inside)).toBe('Sunday 3 January, in Weekly Shonen Jump, if it takes no break')
    expect(say(work({ magazines: ['Shuukan Shounen Jump'], native: '別の作品', days: [] }), inside)).toBe('No day is known')
  })
  it('finds the magazine of a work that has moved: the page of the old one does not name it any more', () => {
    // World Trigger. MangaUpdates names both, and only the page of Jump SQ. has it among its works.
    const trigger = work({ magazines: ['Shuukan Shounen Jump', 'Jump SQ'], native: 'ワールドトリガー' })
    const sq = { next: '2027-01-04', works: ['青の祓魔師', 'ワールドトリガー'] }
    expect(say(trigger, { issues: { wsj: { ...jump.issues.wsj, works: ['ONE PIECE'] }, jumpsq: sq }, own: {} })).toBe('Sunday 3 January, in Jump SQ., if it takes no break')
    // While one of the pages says nothing it stays open which of the two it is.
    expect(say({ ...trigger, updates: { ...trigger.updates!, days: [] } }, { issues: { jumpsq: sq }, own: {} })).toBe('No day is known')
  })
  it('gives no day of a magazine whose page does not know the work', () => {
    // What Did You Eat Yesterday? MangaUpdates says Morning, and Morning's own list of its works does not have it.
    const pages: PagesFacts = { issues: { morning: { next: '2027-01-07', rhythm: { weekly: 4 }, last: { [nativeKey('ブルーピリオド')]: '2026-12-24' } } }, own: {} }
    expect(say(work({ magazines: ['Morning'], days: [] }), pages)).toBe('No day is known')
    pages.issues.morning.last![nativeKey('作品')] = '2026-12-24'
    expect(say(work({ magazines: ['Morning'], days: [] }), pages)).toBe('Wednesday 6 January, in Morning, if it takes no break')
  })
  it('gives no day to a work that comes far too seldom for its magazine', () => {
    // Berserk is known for it. Of any other work the app only knows that it found no day.
    expect(say(work({ id: 30002, days: daysBack('2026-07-09', 105, 16, 75, 274, 13, 14) }))).toBe('No fixed day. MangaUpdates last noted a chapter on 9 July')
    expect(say(work({ magazines: ['Young Animal'], days: daysBack('2026-11-09', 105, 60, 75, 274, 90) }))).toBe('No day is known. MangaUpdates last noted a chapter on 9 November')
    // Black Lagoon: the older and rarer its chapters, the less its magazine says about it.
    expect(say(work({ magazines: ['Sunday GX'], days: ['2023-02-13', '2022-05-31', '2022-01-31', '2021-10-20', '2021-07-01', '2021-04-08'] }))).toBe('No day is known')
  })
  it('says when a work was in none of the last issues', () => {
    const pages: PagesFacts = { issues: { afternoon: { next: '2027-01-25', rhythm: { monthly: [25] }, last: { [nativeKey('作品')]: '2026-10-23' } } }, own: {} }
    expect(say(work({ id: 107237 }), pages)).toBe('Not in Afternoon since 23 October')
    pages.issues.afternoon.last![nativeKey('作品')] = '2026-11-25'
    expect(say(work({ id: 107237 }), pages)).toBe('Sunday 24 January, in Afternoon, if it takes no break')
  })
  it('names the weekday a web magazine gives a work, on the clock of the reader', () => {
    const pages: PagesFacts = { issues: {}, own: { jumpplus: { [nativeKey('作品')]: { weekday: 1 } } } }
    expect(say(work({ id: 108556, days: weekly('2026-12-20') }), pages)).toBe('Every Sunday, on Shonen Jump+')
    expect(whenOf(work({ id: 108556 }), pages, at('2026-12-24T14:00'), RIYADH)).toMatchObject({ sure: 'weekday', day: '2026-12-27', text: 'Sundays, on Shonen Jump+, but perhaps not every week' })
    // Its last chapters were two weeks apart: none is expected after one.
    expect(whenOf(work({ id: 108556, days: daysBack('2026-12-20', 14, 14, 14, 14, 14, 42) }), pages, at('2026-12-24T14:00'), RIYADH).day).toBe('2027-01-03')
  })
  it('names the next day of the work itself, without an if', () => {
    const pages: PagesFacts = { issues: {}, own: { kurage: { [nativeKey('作品')]: { next: '2027-01-15', hour: 12 } } } }
    // Its chapters come at noon in Japan, six in the morning in Riyadh: not the evening before, as with a magazine.
    expect(whenOf(work({ id: 101233 }), pages, at('2026-12-24T14:00'), RIYADH)).toMatchObject({ at: at('2027-01-15T06:00'), day: '2027-01-15', there: null, text: 'Friday 15 January, on Kurage Bunch' })
    expect(say(work({ id: 101233 }), pages, '2027-01-15T05:00')).toBe('Today from 06:00, on Kurage Bunch')
    expect(whenOf(work({ id: 101233 }), pages, at('2026-12-24T14:00'), 'America/New_York')).toMatchObject({ day: '2027-01-14', there: '2027-01-15' })
  })
  it('says "probably" where only past chapters speak', () => {
    const korean = (days: Day[]) => work({ country: 'KR', days })
    expect(say(korean(weekly('2026-12-23')))).toBe('Probably Wednesday 30 December: it comes every week')
    expect(say(korean(weekly('2026-12-17')))).toBe('Probably today: it comes every week')
    expect(say(korean(daysBack('2026-12-20', 14, 7, 14, 7, 7, 14)))).toBe('Probably Sunday 27 December, or a week later')
    expect(whenOf(korean(weekly('2026-12-23')), NO_PAGES, at('2026-12-24T14:00'), RIYADH)).toMatchObject({ sure: 'likely', updates: true })
  })
  it('knows that it came out today', () => expect(say(work({ days: weekly('2026-12-24') }))).toBe('Out today'))
  it('says so when there is no day', () => {
    // Choujin X had a chapter on 21 December. All that is known is what was noted last.
    expect(say(work({ days: daysBack('2026-11-10', 28, 28, 35, 35, 14, 14) }))).toBe('No day is known. MangaUpdates last noted a chapter on 10 November')
    // Translators left it two years ago: that says nothing about the work.
    expect(say(work({ days: weekly('2024-08-19') }))).toBe('No day is known')
    expect(whenOf(work(), NO_PAGES, at('2026-12-24T14:00'), RIYADH).state).toBe('unasked')
  })
  it('says finished, stopped, on a break and not out yet', () => {
    expect(say(work({ status: 'FINISHED', chapters: 271 }))).toBe('Finished, 271 chapters')
    expect(say(work({ status: 'FINISHED', chapters: 1 }))).toBe('Finished, 1 chapter')
    expect(say(work({ status: 'CANCELLED' }))).toBe('Stopped for good')
    expect(say(work({ status: 'HIATUS' }))).toBe('On a break')
    expect(say(work({ resting: true, days: daysBack('2026-10-18', 29) }))).toBe('On a break. MangaUpdates last noted a chapter on 18 October')
  })
  it('says when a work begins, as far as that is known', () => {
    const says = (begins: string | null) => say(work({ status: 'NOT_YET_RELEASED', begins }))
    expect(['2027-01-12', '2026-12-25', '2027-03', '2027', '2026-12', '2026-02-01', '2026-03', '2026', null].map(says)).toEqual([
      'Not out yet. It begins on Monday 11 January', 'Not out yet. It begins today', 'Not out yet. It begins in March 2027', 'Not out yet. It begins in 2027', 'Not out yet. It begins in December 2026',
      'Not out yet', 'Not out yet', 'Not out yet', 'Not out yet'])
    expect(whenOf(work({ status: 'NOT_YET_RELEASED', begins: '2027-01-22' }), NO_PAGES, at('2026-12-24T14:00'), RIYADH)).toMatchObject({ state: 'ahead', day: '2027-01-21', there: '2027-01-22', short: 'Begins on Thursday 21 January' })
  })
  it('believes a new chapter more than one word on a break, as long as the chapter is new', () => {
    expect(say(work({ country: 'KR', resting: true, days: weekly('2026-12-23') }))).toBe('Probably Wednesday 30 December: it comes every week')
    expect(say(work({ country: 'KR', status: 'HIATUS', days: weekly('2026-12-18') }))).toBe('Probably tomorrow: it comes every week')
    // A weekly one that has been silent for more than two weeks is not back.
    expect(say(work({ country: 'KR', status: 'HIATUS', days: weekly('2026-12-08') }))).toBe('On a break. MangaUpdates last noted a chapter on 8 December')
    // One that comes once a month is silent longer.
    expect(say(work({ id: 105011, resting: true, days: daysBack('2026-12-03', 30, 243, 28) }))).toBe('Sunday 3 January, the usual day of Young Ace, if it takes no break')
  })
  it('believes a break that both lists name: the season ended with the last chapter', () => {
    // Revenge of the Baskerville Bloodhound, two days after chapter 190.
    const bloodhound = work({ country: 'KR', status: 'HIATUS', resting: true, days: weekly('2026-11-22') })
    expect(['2026-11-24T12:00', '2026-12-04T12:00', '2026-12-24T12:00'].map((now) => say(bloodhound, NO_PAGES, now))).toEqual(Array(3).fill('On a break. MangaUpdates last noted a chapter on 22 November'))
  })
})

describe('a work as AniList sends it', () => {
  it('is read with its names, and a novel is none', () => {
    const raw = { id: 30013, title: { romaji: 'ONE PIECE', english: 'One Piece', native: 'ONE PIECE' }, synonyms: ['OP'], countryOfOrigin: 'JP', format: 'MANGA', status: 'RELEASING', popularity: 245000, chapters: null, startDate: { year: 1997, month: 7, day: 22 }, coverImage: { extraLarge: 'https://s4.anilist.co/a.jpg' }, siteUrl: 'https://anilist.co/manga/30013' }
    expect(readAniListWork(raw)).toMatchObject({ id: 30013, title: 'One Piece', begins: '1997-07-22', cover: 'https://s4.anilist.co/a.jpg', status: 'RELEASING' })
    expect([readAniListWork({ ...raw, format: 'NOVEL' }), readAniListWork({ ...raw, id: 'x' }), readAniListWork(null), readAniListWork({ id: 1, title: {} })]).toEqual([null, null, null, null])
    expect(readAniListWork({ ...raw, startDate: { year: 2027, month: null, day: null }, coverImage: { extraLarge: 'javascript:1' } })).toMatchObject({ begins: '2027', cover: null })
    expect([{ year: 2027, month: 3, day: null }, { year: 2027, month: 2, day: 30 }, null].map((startDate) => readAniListWork({ ...raw, startDate })?.begins)).toEqual(['2027-03', '2027-02', null])
  })
})
