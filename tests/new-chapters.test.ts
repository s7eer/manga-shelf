import { describe, expect, it } from 'vitest'
import { addNews, agoText, currentNews, isDue, lookedAt, newsByDay, newsDay, newsLabel, newSince, readNews, readSeen, seenMarks, settleByList, waitingNews, watchedWorks, type NewChapter, type WatchedWork } from '../src/shared/new-chapters'
import { bySiteClock, latestTimes, releaseTime } from '../src/shared/release-time'
import type { SourceChapter } from '../src/shared/sources'
import { madeUpSite, THEME } from './made-up-site'

const HOUR = 3_600_000
const DAY = 24 * HOUR
/** A Thursday at 15:30, this computer's time. */
const NOW = new Date(2026, 11, 24, 15, 30).getTime()
const chapter = (number: number, dateText: string | null = null): SourceChapter => ({ url: `https://site.test/w/${number}/`, title: `Chapter ${number}`, number, dateText })
const list = (from: number, to: number): SourceChapter[] => Array.from({ length: from - to + 1 }, (_, index) => chapter(from - index))
const entry = (number: number, seenAt: number, extra: Partial<NewChapter> = {}): NewChapter => ({ sourceId: 'hazelwood', work: 'https://site.test/w/', workTitle: 'Work', thumbnail: null, url: `https://site.test/w/${number}/`, title: `Chapter ${number}`, seenAt, ...extra })

describe('when a chapter came out', () => {
  const cases: [string, number | null][] = [
    ['منذ 4 ساعات', NOW - 4 * HOUR], ['منذ ٤ ساعات', NOW - 4 * HOUR], ['منذ ساعة واحدة', NOW - HOUR], ['منذ ساعتين', NOW - 2 * HOUR], ['قبل 3 أيام', NOW - 3 * DAY], ['منذ يومين', NOW - 2 * DAY], ['منذ يوم واحد', NOW - DAY], ['منذ أسبوع', NOW - 7 * DAY],
    ['3 days ago', NOW - 3 * DAY], ['an hour ago', NOW - HOUR], ['5h ago', NOW - 5 * HOUR], ['12 mins ago', NOW - 12 * 60_000], ['yesterday', NOW - DAY], ['just now', NOW],
    ['18 ديسمبر، 2026', new Date(2026, 11, 18, 12).getTime()], ['December 18, 2026', new Date(2026, 11, 18, 12).getTime()], ['18/12/2026', new Date(2026, 11, 18, 12).getTime()], ['12/18/2026', new Date(2026, 11, 18, 12).getTime()], ['2026-12-18', new Date(2026, 11, 18, 12).getTime()],
    ['2026-12-23T22:55:46.757Z', Date.UTC(2026, 11, 23, 22, 55, 46, 757)], ['', null], ['18', null], ['المشاهدات 151', null],
    ['33 دقيقة', NOW - 33 * 60_000], ['2 ساعة', NOW - 2 * HOUR], ['1 يوم', NOW - DAY], ['12 فصل', null], ['7 Kingdoms', null],
    ['منذ يومان', NOW - 2 * DAY], ['منذ شهران', NOW - 60 * DAY], ['منذ ساعتان', NOW - 2 * HOUR], ['منذ أسبوعان', NOW - 14 * DAY], ['منذ شهر واحد', NOW - 30 * DAY],
    // Without a year it is the last such day there was.
    ['Dec 24', new Date(2026, 11, 24, 12).getTime()], ['December 31', new Date(2025, 11, 31, 12).getTime()], ['3 يناير', new Date(2026, 0, 3, 12).getTime()], ['Mars 3', null], ['Juni 7', null], ['May 40', null]
  ]
  for (const [words, time] of cases) it(`"${words}"`, () => expect(releaseTime(words, NOW)).toBe(time))
  it('never lies ahead', () => expect(releaseTime('2027-01-01', NOW)).toBe(NOW))
  it('nor before there were such sites: that is a day nobody has filled in', () => expect(['56 years ago', '99999999999999 days ago', 'منذ 99999999999999 يوم', '1970-01-01'].map((words) => releaseTime(words, NOW))).toEqual([null, null, null, null]))
  it('without a year on the last evening of one: the first of January has begun where the site is', () => {
    const evening = new Date(2026, 11, 31, 21).getTime(), morning = evening + 12 * HOUR
    expect(['Jan 1', '1 يناير', 'Dec 31', 'Jan 3'].map((words) => releaseTime(words, evening))).toEqual([evening, evening, new Date(2026, 11, 31, 12).getTime(), new Date(2026, 0, 3, 12).getTime()])
    expect(['Jan 1', 'Dec 31'].map((words) => releaseTime(words, morning))).toEqual([morning, new Date(2026, 11, 31, 12).getTime()])
    // The same on every other day: a site in Japan writes the date of tomorrow while it is morning in America.
    expect(releaseTime('Dec 25', new Date(2026, 11, 24, 8).getTime())).toBe(new Date(2026, 11, 24, 8).getTime())
  })

  it('a moment by the clock of a site is one for everybody, once it is known how that clock stands', () => {
    expect(latestTimes(bySiteClock(' 2026-12-24 09:26:56 ', '+03:00'), NOW + DAY)).toEqual({ latestAt: Date.UTC(2026, 11, 24, 6, 26, 56) })
    expect(latestTimes(bySiteClock('2026-12-24 05:26', '-04:00'), NOW + DAY)).toEqual({ latestAt: Date.UTC(2026, 11, 24, 9, 26) })
    // Not known: it is read as this computer's, and can be fourteen hours later.
    expect(latestTimes(bySiteClock('2026-12-23 05:26:56'), NOW + DAY)).toEqual({ latestAt: new Date(2026, 11, 23, 5, 26, 56).getTime(), latestBy: new Date(2026, 11, 23, 19, 26, 56).getTime() })
    expect(['منذ يومين', '2026-12-18', ''].map((words) => bySiteClock(words, '+03:00'))).toEqual(['منذ يومين', '2026-12-18', ''])
  })
  it('a listing also says how late it can have been', () => {
    const late = (words: string): number | null => { const { latestAt, latestBy } = latestTimes(words, NOW); return latestAt === undefined ? null : ((latestBy ?? latestAt) - latestAt) / HOUR }
    // A moment is a moment.
    expect([late('2026-12-23T22:55:46.757Z'), late('2026-12-23T22:55:46+03:00')]).toEqual([0, 0])
    // Sites round: "2 days" can be a day and a half.
    expect([late('منذ 4 ساعات'), late('منذ يومين'), late('3 weeks ago')]).toEqual([0.5, 12, 84])
    // A date: until the end of that day, wherever on earth the site counts its days. The same for a time without its zone.
    expect([late('18 ديسمبر، 2026'), late('2026-12-18'), late('2026-12-18T10:00:00')]).toEqual([26, 26, 14])
    // Never later than now, and nothing when the words say nothing.
    expect([late('24 ديسمبر، 2026'), late('just now'), late('قريبا')]).toEqual([3.5, 0, null])
  })
})

describe('what is new on a followed work', () => {
  it('a work that was followed long ago does not begin with months of old chapters', () => {
    const chapters = [chapter(5, '2 days ago'), chapter(4, '6 days ago'), chapter(3, '20 days ago'), chapter(2, '40 days ago')]
    expect(newSince(chapters, undefined, NOW - 100 * DAY, NOW).map((item) => item.number)).toEqual([4, 5])
  })
  it('is told only while the work is watched', () => {
    const library = { news: [entry(1, NOW)], series: [], progress: {}, followed: [{ sourceId: 'hazelwood' as const, url: 'https://site.test/w/', title: 'W', thumbnail: null, followedAt: 1 }] }
    expect(currentNews(library)).toHaveLength(1)
    expect(currentNews({ ...library, followed: [] })).toEqual([])
  })
  it('is no chapter that its site took back', () => {
    const url = 'https://site.test/w/'
    const chapters = list(31, 1).reverse().map((one) => ({ key: String(one.number), number: one.number!, label: one.title, file: one.url, variants: [] }))
    const web = (more: object) => ({ id: 'w', title: 'Work', rootPath: url, volumeMap: null, spreadOffset: false, readingDirection: 'rtl' as const, chapters, addedAt: 1, web: { sourceId: 'hazelwood' as const, url, thumbnail: null, shelved: true, checkedAt: NOW }, ...more })
    const told = (series: ReturnType<typeof web>[], news: NewChapter[]) => currentNews({ news, followed: [{ sourceId: 'hazelwood', url, title: 'Work', thumbnail: null, followedAt: 1 }], series, progress: {} }).map(({ title }) => title)
    const special = entry(0, NOW, { url: `${url}extra/`, title: 'Extra' }), moved = entry(30, NOW, { url: `${url}30-again/` })
    expect(told([web({})], [entry(31, NOW), entry(32, NOW), moved, special])).toEqual(['Chapter 31', 'Chapter 30', 'Extra'])
    // Of a work that is only followed nobody knows its list.
    expect(told([], [entry(32, NOW)])).toEqual(['Chapter 32'])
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
  it('is still told after its site was in trouble and listed no chapter at all', () => {
    const followed = { sourceId: 'hazelwood' as const, url: 'https://site.test/w/', title: 'W', thumbnail: null, followedAt: 1, seen: seenMarks(list(10, 1)) }
    const after = lookedAt(followed, { url: followed.url, seen: seenMarks([]), completed: false }, NOW)
    expect(after).toEqual({ ...followed, checkedAt: NOW })
    expect(newSince(list(11, 1), after.seen, 0, NOW).map((item) => item.number)).toEqual([11])
    // A list that settled the work without its page says nothing about chapters, and nothing about its end.
    expect(lookedAt({ ...after, completed: true }, { url: followed.url }, NOW + 1)).toEqual({ ...followed, checkedAt: NOW + 1, completed: true })
    expect(lookedAt({ ...after, completed: true }, { url: followed.url, seen: seenMarks(list(11, 1)), completed: false, kind: 'novel' }, NOW)).toEqual({ ...followed, checkedAt: NOW, seen: seenMarks(list(11, 1)), kind: 'novel' })
  })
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
  it('does not believe a clock that stood ahead: no chapter is of today for a whole year', () => {
    const ahead = NOW + 365 * DAY
    const [dated, undated] = [entry(1, ahead, { releasedAt: NOW - 2 * DAY }), entry(2, ahead)]
    expect([newsDay(dated, NOW), newsDay(undated, NOW)]).toEqual(['week', null])
    // Nine days later the first one is no news any more either. Both stand behind the others, where they leave first.
    expect(newsDay(dated, NOW + 9 * DAY)).toBeNull()
    expect(addNews([undated, dated], [entry(3, NOW)], NOW).map((item) => item.title)).toEqual(['Chapter 3', 'Chapter 1', 'Chapter 2'])
  })
  it('loses nothing to a clock that stands some days behind', () => {
    const news = [entry(1, NOW), entry(2, NOW - DAY)]
    const behind = addNews(news, [], NOW - 3 * DAY)
    expect(newsByDay(addNews(behind, [], NOW), NOW).map(({ day }) => day)).toEqual(['today', 'yesterday'])
  })
  it('is read from a file without trusting it', () => {
    expect(readNews('x')).toEqual([])
    expect(readNews([null, {}, { ...entry(1, NOW), url: 'file:///c:/x' }, { ...entry(1, NOW), sourceId: 'No Site' }, { ...entry(1, 'soon' as never) }, entry(2, NOW)])).toEqual([entry(2, NOW)])
    expect(readSeen(['abc12', 5, 'NOT OK', ''])).toEqual(['abc12'])
    expect(readSeen(undefined)).toBeUndefined()
  })
  it('says how long ago', () => {
    expect([NOW, NOW - 60_000, NOW - 4 * HOUR, NOW - 3 * DAY].map((time) => agoText(time, NOW))).toEqual(['just now', '1 minute ago', '4 hours ago', '3 days ago'])
  })
})

describe('looking gently', () => {
  const work = (extra: Partial<WatchedWork> = {}): WatchedWork => ({ sourceId: 'hazelwood', url: 'https://site.test/w/', checkedAt: NOW - 7 * HOUR, completed: false, touchedAt: NOW - DAY, ...extra })
  it('is every six hours, and rarely for finished or forgotten works', () => {
    expect(isDue(work(), NOW)).toBe(true)
    expect(isDue(work({ checkedAt: NOW - 5 * HOUR }), NOW)).toBe(false)
    expect(isDue(work({ completed: true }), NOW)).toBe(false)
    expect(isDue(work({ completed: true, checkedAt: NOW - 8 * DAY }), NOW)).toBe(true)
    expect(isDue(work({ touchedAt: NOW - 90 * DAY }), NOW)).toBe(false)
  })
  it('is every hour for a work with a bell, however long ago it was opened, and at every start of the app', () => {
    // A chapter was there since 18:00, the app was opened at 19:00, and the bell rang at midnight; for a work nobody had opened for ten weeks two days later.
    const bell = (extra: Partial<WatchedWork> = {}): WatchedWork => work({ bell: true, ...extra })
    for (const touchedAt of [NOW - DAY, NOW - 70 * DAY]) expect([50, 60].map((minutes) => isDue(bell({ touchedAt, checkedAt: NOW - minutes * 60_000 }), NOW))).toEqual([false, true])
    expect([4, 5].map((minutes) => isDue(bell({ checkedAt: NOW - minutes * 60_000 }), NOW, true))).toEqual([false, true])
    // The others are not asked for at every start.
    expect(isDue(work({ checkedAt: NOW - 5 * HOUR }), NOW, true)).toBe(false)
    expect([5, 6].map((hours) => isDue(bell({ completed: true, checkedAt: NOW - hours * HOUR }), NOW))).toEqual([false, true])
    const followed = (url: string) => ({ sourceId: 'hazelwood' as const, url, title: 'W', thumbnail: null, followedAt: 1 })
    expect(watchedWorks({ series: [], progress: {}, followed: [followed('https://site.test/a/'), followed('https://site.test/b/')] }, new Set(['https://site.test/b/'])).map(({ bell: has }) => has)).toEqual([undefined, true])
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
  it('a list that is not in order of time speaks only for the works on it', () => {
    // Hours since the newest chapter, in the order of the list: ten works have opened old chapters.
    const hours = [1, 1, 2, 2, 2, 2, 3, 3, 4, 4, 677, 764, 1051, 622, 701, 284, 701, 71, 719, 621]
    const listing = hours.map((ago, index) => ({ url: `https://site.test/x${index}/`, latestAt: NOW - ago * HOUR }))
    // It had a chapter four hours ago and stands behind the twentieth place. The list seems to go back a month.
    expect(settleByList([work({ url: 'https://site.test/elsewhere/', checkedAt: NOW - 6 * HOUR })], listing).ask).toHaveLength(1)
    // What is on it is settled by its own time, as always.
    const { quiet, ask } = settleByList([work({ url: 'https://site.test/x10/', checkedAt: NOW - 6 * HOUR }), work({ url: 'https://site.test/x3/', checkedAt: NOW - 6 * HOUR })], listing)
    expect([quiet, ask].map((items) => items.map((item) => item.url))).toEqual([['https://site.test/x10/'], ['https://site.test/x3/']])
    // The same works in order of time say how far back they go.
    const sorted = [...listing].sort((a, b) => b.latestAt - a.latestAt)
    expect(settleByList([work({ url: 'https://site.test/elsewhere/', checkedAt: NOW - 6 * HOUR })], sorted).quiet).toHaveLength(1)
  })
  it('a day is not a moment: a chapter that came out on the evening after the last look is asked for', () => {
    const day = latestTimes('18 ديسمبر، 2026', NOW)
    const evening = new Date(2026, 11, 18, 19).getTime()
    const others = Array.from({ length: 6 }, (_, index) => ({ url: `https://site.test/o${index}/`, ...(index < 3 ? { latestAt: NOW - index * HOUR } : day) }))
    const listed = [...others, { url: 'https://site.test/w/', ...day }]
    expect(settleByList([work({ checkedAt: evening })], listed).ask).toHaveLength(1)
    // The same for a work that is not on the list any more, which goes back to that day.
    expect(settleByList([work({ checkedAt: evening })], others).ask).toHaveLength(1)
    // Two days later nothing of that day can be missing.
    expect(settleByList([work({ checkedAt: evening + 2 * DAY })], listed).quiet).toHaveLength(1)
  })
  it('a weekly series is found by somebody who opens the app on that evening every week', async () => {
    const friday = (week: number, hour: number): number => new Date(2026, 10, 27 + week * 7, hour).getTime()
    const months = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر']
    /** As the site writes it: hours, then days, then the date. */
    const words = (time: number, now: number): string => {
      const hours = (now - time) / HOUR
      if (hours < 24) return `منذ ${Math.round(hours)} ساعات`
      if (hours < 72) return hours < 36 ? 'منذ يوم واحد' : 'منذ يومين'
      const date = new Date(time)
      return `${date.getDate()} ${months[date.getMonth()]}، ${date.getFullYear()}`
    }
    const card = (slug: string, text: string): string => `<div class="post-title"><h3 class="h5"><a href="https://hazelwood.example/manga/${slug}/">${slug}</a></h3></div><div class="list-chapter"><div class="chapter-item"><span class="chapter font-meta"><a href="https://hazelwood.example/manga/${slug}/9/" class="btn-link"> 9 </a></span><span class="post-on font-meta">${text}</span></div></div>`
    for (const week of [1, 2, 3, 4]) {
      const now = friday(week, 18)
      const html = [...Array.from({ length: 9 }, (_, index) => card(`daily-${index}`, words(now - (index * 14 + 3) * HOUR, now))), card('weekly', words(friday(week - 1, 21), now))].join('')
      const site = madeUpSite('hazelwood.example', THEME, async (url) => new Response(url.includes('/manga/') ? html : ''), { now: () => now })
      const { items } = await site.browse(1)
      expect(items).toHaveLength(10)
      const { ask } = settleByList([work({ url: 'https://hazelwood.example/manga/weekly/', checkedAt: friday(week - 1, 18) })], items)
      expect(ask, `week ${week}: "${words(friday(week - 1, 21), now)}"`).toHaveLength(1)
    }
  })
  it('a last look that lies ahead does not stop the looking', () => expect(isDue(work({ checkedAt: NOW + 400 * DAY }), NOW)).toBe(true))
  it('nor does it prove that nothing came since: the page of the work is asked for', () => {
    const listing = Array.from({ length: 20 }, (_, index) => ({ url: `https://site.test/w${index}/`, latestAt: NOW - index * HOUR }))
    const ahead = NOW + 365 * DAY
    // One on the list, and one that is not.
    const works = ['https://site.test/w1/', 'https://site.test/elsewhere/'].map((url) => work({ url, checkedAt: ahead }))
    expect(settleByList(works, listing, () => NOW - DAY, NOW).ask).toHaveLength(2)
    // The same for its own page, which has the last word once a week.
    expect(settleByList([work({ url: 'https://site.test/elsewhere/' })], listing, () => ahead, NOW).ask).toHaveLength(1)
  })
  it('however quiet the list says a work is, its own page has the last word once a week', () => {
    const listing = Array.from({ length: 20 }, (_, index) => ({ url: `https://site.test/w${index}/`, latestAt: NOW - index * HOUR }))
    // The site gave this work a new address: under the old one it is never on the list.
    const moved = work({ url: 'https://site.test/old-address/' })
    expect(settleByList([moved], listing, () => NOW - 2 * DAY, NOW).quiet).toHaveLength(1)
    expect(settleByList([moved], listing, () => NOW - 8 * DAY, NOW).ask).toHaveLength(1)
    expect(settleByList([moved], listing, () => 0, NOW).ask).toHaveLength(1)
  })
  it('a list without times proves nothing', () => {
    expect(settleByList([work()], [{ url: 'https://site.test/a/' }, { url: 'https://site.test/b/' }]).ask).toHaveLength(1)
  })
})
