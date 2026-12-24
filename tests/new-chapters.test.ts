import { describe, expect, it } from 'vitest'
import { addNews, agoText, currentNews, isDue, newsByDay, newsDay, newsLabel, newSince, readNews, readSeen, seenMarks, settleByList, waitingNews, type NewChapter, type WatchedWork } from '../src/shared/new-chapters'
import { releaseTime } from '../src/shared/release-time'
import type { SourceChapter } from '../src/shared/sources'

const HOUR = 3_600_000
const DAY = 24 * HOUR
/** A Thursday at 15:30, this computer's time. */
const NOW = new Date(2026, 11, 24, 15, 30).getTime()
const chapter = (number: number, dateText: string | null = null): SourceChapter => ({ url: `https://site.test/w/${number}/`, title: `Chapter ${number}`, number, dateText })
const list = (from: number, to: number): SourceChapter[] => Array.from({ length: from - to + 1 }, (_, index) => chapter(from - index))
const entry = (number: number, seenAt: number, extra: Partial<NewChapter> = {}): NewChapter => ({ sourceId: '3asq', work: 'https://site.test/w/', workTitle: 'Work', thumbnail: null, url: `https://site.test/w/${number}/`, title: `Chapter ${number}`, seenAt, ...extra })

describe('when a chapter came out', () => {
  const cases: [string, number | null][] = [
    ['منذ 4 ساعات', NOW - 4 * HOUR], ['منذ ٤ ساعات', NOW - 4 * HOUR], ['منذ ساعة واحدة', NOW - HOUR], ['منذ ساعتين', NOW - 2 * HOUR], ['قبل 3 أيام', NOW - 3 * DAY], ['منذ يومين', NOW - 2 * DAY], ['منذ يوم واحد', NOW - DAY], ['منذ أسبوع', NOW - 7 * DAY],
    ['3 days ago', NOW - 3 * DAY], ['an hour ago', NOW - HOUR], ['5h ago', NOW - 5 * HOUR], ['12 mins ago', NOW - 12 * 60_000], ['yesterday', NOW - DAY], ['just now', NOW],
    ['18 ديسمبر، 2026', new Date(2026, 11, 18, 12).getTime()], ['December 18, 2026', new Date(2026, 11, 18, 12).getTime()], ['18/12/2026', new Date(2026, 11, 18, 12).getTime()], ['12/18/2026', new Date(2026, 11, 18, 12).getTime()], ['2026-12-18', new Date(2026, 11, 18, 12).getTime()],
    ['2026-12-23T22:55:46.757Z', Date.UTC(2026, 11, 23, 22, 55, 46, 757)], ['', null], ['18', null], ['المشاهدات 151', null]
  ]
  for (const [words, time] of cases) it(`"${words}"`, () => expect(releaseTime(words, NOW)).toBe(time))
  it('never lies ahead', () => expect(releaseTime('2027-01-01', NOW)).toBe(NOW))
})

describe('what is new on a followed work', () => {
  it('a work that was followed long ago does not begin with months of old chapters', () => {
    const chapters = [chapter(5, '2 days ago'), chapter(4, '6 days ago'), chapter(3, '20 days ago'), chapter(2, '40 days ago')]
    expect(newSince(chapters, undefined, NOW - 100 * DAY, NOW).map((item) => item.number)).toEqual([4, 5])
  })
  it('is told only while the work is watched', () => {
    const library = { news: [entry(1, NOW)], series: [], progress: {}, followed: [{ sourceId: '3asq' as const, url: 'https://site.test/w/', title: 'W', thumbnail: null, followedAt: 1 }] }
    expect(currentNews(library)).toHaveLength(1)
    expect(currentNews({ ...library, followed: [] })).toEqual([])
  })
  it('is what came after the chapters seen last time', () => {
    const seen = seenMarks(list(10, 1))
    expect(newSince(list(10, 1), seen, 0, NOW)).toEqual([])
    expect(newSince(list(13, 1), seen, 0, NOW).map((item) => item.number)).toEqual([11, 12, 13])
  })
  it('is not an old chapter that was uploaded later', () => {
    const seen = seenMarks(list(10, 5))
    expect(newSince(list(10, 1), seen, 0, NOW)).toEqual([])
  })
  it('is only what the site dates after the follow, at the first look', () => {
    const chapters = [chapter(12, 'منذ 4 ساعات'), chapter(11, 'منذ يومين'), chapter(10, '1 ديسمبر، 2026')]
    expect(newSince(chapters, undefined, NOW - 3 * DAY, NOW).map((item) => item.number)).toEqual([11, 12])
    expect(newSince(list(10, 1), undefined, NOW - 3 * DAY, NOW)).toEqual([])
  })
  it('is nothing when the site gave every chapter a new address', () => {
    const moved = list(12, 1).map((item) => ({ ...item, url: item.url.replace('site.test', 'new.test') }))
    expect(newSince(moved, seenMarks(list(10, 1)), 0, NOW)).toEqual([])
  })
  it('remembers a bounded number of chapters', () => expect(seenMarks(list(3000, 1))).toHaveLength(40))
})

describe('the list of new chapters', () => {
  it('is shown by day, a work once a day', () => {
    const news = addNews([], [entry(1, NOW - HOUR), entry(2, NOW - HOUR), entry(3, NOW - 20 * HOUR), entry(4, NOW - 3 * DAY), entry(5, NOW - 10 * DAY)], NOW)
    const days = newsByDay(news, NOW)
    expect(days.map(({ day, rows }) => [day, rows.map((row) => row.chapters.map((item) => item.title))])).toEqual([['today', [['Chapter 1', 'Chapter 2']]], ['yesterday', [['Chapter 3']]], ['week', [['Chapter 4']]]])
    expect(newsLabel(days[0].rows[0])).toBe('Chapter 1 and 1 more')
    expect(waitingNews(news, NOW)).toBe(4)
  })
  it('stands under the day the chapter came out, and never hides one that is older', () => {
    expect(newsDay(entry(1, NOW, { releasedAt: NOW - DAY }), NOW)).toBe('yesterday')
    expect(newsDay(entry(1, NOW, { releasedAt: NOW - 30 * DAY }), NOW)).toBe('today')
  })
  it('opens the first chapter that was not opened yet', () => {
    const [{ rows: [row] }] = newsByDay([entry(1, NOW, { opened: true }), entry(2, NOW), entry(3, NOW)], NOW)
    expect(row.next.title).toBe('Chapter 2')
    expect(row.waiting).toBe(2)
    expect(newsLabel(row)).toBe('Chapter 2 and 1 more')
  })
  it('keeps each chapter once, forgets old ones and stays small', () => {
    const news = addNews([entry(1, NOW - DAY, { opened: true })], [entry(1, NOW), entry(2, NOW)], NOW)
    expect(news.map((item) => [item.title, item.opened])).toEqual([['Chapter 2', undefined], ['Chapter 1', true]])
    expect(addNews([entry(1, NOW - 15 * DAY)], [], NOW)).toEqual([])
    expect(addNews([], Array.from({ length: 900 }, (_, index) => entry(index, NOW)), NOW)).toHaveLength(400)
  })
  it('is read from a file without trusting it', () => {
    expect(readNews('x')).toEqual([])
    expect(readNews([null, {}, { ...entry(1, NOW), url: 'file:///c:/x' }, { ...entry(1, NOW), sourceId: 'nobody' }, { ...entry(1, 'soon' as never) }, entry(2, NOW)])).toEqual([entry(2, NOW)])
    expect(readSeen(['abc12', 5, 'NOT OK', ''])).toEqual(['abc12'])
    expect(readSeen(undefined)).toBeUndefined()
  })
  it('says how long ago', () => {
    expect([NOW, NOW - 60_000, NOW - 4 * HOUR, NOW - 3 * DAY].map((time) => agoText(time, NOW))).toEqual(['just now', '1 minute ago', '4 hours ago', '3 days ago'])
  })
})

describe('looking gently', () => {
  const work = (extra: Partial<WatchedWork> = {}): WatchedWork => ({ sourceId: '3asq', url: 'https://site.test/w/', checkedAt: NOW - 7 * HOUR, completed: false, touchedAt: NOW - DAY, ...extra })
  it('is every six hours, and rarely for finished or forgotten works', () => {
    expect(isDue(work(), NOW)).toBe(true)
    expect(isDue(work({ checkedAt: NOW - 5 * HOUR }), NOW)).toBe(false)
    expect(isDue(work({ completed: true }), NOW)).toBe(false)
    expect(isDue(work({ completed: true, checkedAt: NOW - 8 * DAY }), NOW)).toBe(true)
    expect(isDue(work({ touchedAt: NOW - 90 * DAY }), NOW)).toBe(false)
  })
  it('one list of the site answers for many works', () => {
    const listing = Array.from({ length: 20 }, (_, index) => ({ url: `https://www.site.test/w${index}/`, latestAt: NOW - index * HOUR }))
    const works = [
      work({ url: 'https://site.test/w1/' }), // changed one hour ago, looked at seven hours ago
      work({ url: 'https://site.test/w12/' }), // on the list, but its last chapter is older than the last look
      work({ url: 'https://site.test/elsewhere/' }), // not on a list that goes back 19 hours
      work({ url: 'https://site.test/long-ago/', checkedAt: NOW - 3 * DAY }) // the list does not reach back that far
    ]
    const { quiet, ask } = settleByList(works, listing)
    expect(quiet.map((item) => item.url)).toEqual(['https://site.test/w12/', 'https://site.test/elsewhere/'])
    expect(ask.map((item) => item.url)).toEqual(['https://site.test/w1/', 'https://site.test/long-ago/'])
  })
  it('an old work pinned to the top of the list does not stretch it', () => {
    const listing = [{ url: 'https://site.test/pinned/', latestAt: NOW - 90 * DAY }, ...Array.from({ length: 19 }, (_, index) => ({ url: `https://site.test/x${index}/`, latestAt: NOW - index * HOUR }))]
    // Not on the list, last looked at a day ago: the list goes back 15 hours, so the work has to be asked for.
    expect(settleByList([work({ url: 'https://site.test/elsewhere/', checkedAt: NOW - DAY })], listing).ask).toHaveLength(1)
    expect(settleByList([work({ url: 'https://site.test/elsewhere/', checkedAt: NOW - 6 * HOUR })], listing).quiet).toHaveLength(1)
  })
  it('a last look that lies ahead does not stop the looking', () => expect(isDue(work({ checkedAt: NOW + 400 * DAY }), NOW)).toBe(true))
  it('a list without times proves nothing', () => {
    expect(settleByList([work()], [{ url: 'https://site.test/a/' }, { url: 'https://site.test/b/' }]).ask).toHaveLength(1)
  })
})
