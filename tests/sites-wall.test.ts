import { describe, expect, it } from 'vitest'
import type { FeedWork } from '../src/shared/feed'
import type { Library, Series } from '../src/shared/types'
import { emptyLibrary } from '../src/shared/types'
import { newWords, ownWorks, placeIn } from '../src/renderer/src/sites/own-works'
import { chooseSites, chooseWord, EVERYTHING, noWorksWords, siteWords, sitesFor, withoutGone, type Choice, type Site } from '../src/renderer/src/sites/site-choice'
import { beganAt, bestOf, daysOf, frameOf, goOn, inOneRun, plateOf, type Day } from '../src/renderer/src/sites/wall-days'
import { agoShort, momentWords, sinceWords } from '../src/renderer/src/sites/words'
import { wallRows } from '../src/renderer/src/strips/strip-rows'

const HOUR = 3_600_000
const at = (day: number, hour: number, minute = 0): number => new Date(2026, 11, day, hour, minute).getTime()

/* ---------- which sites ---------- */
const SITES: Site[] = [
  { id: 'custom:first.com', name: 'First', language: 'ar' }, { id: 'lotus', name: 'Lotus — اللوتس', language: 'ar', alsoNovels: true }, { id: 'larkspur', name: 'Larkspur', language: 'ar', novels: true },
  { id: 'northwind', name: 'Northwind', language: 'en' }, { id: 'inkwell', name: 'Inkwell', language: 'multi' }
]
const names = (choice: Choice): string => sitesFor(SITES, choice).map(({ name }) => name.split(' ')[0]).join()

describe('what the page of sites shows', () => {
  it('goes by kind, language and sites', () => {
    expect(names(EVERYTHING)).toBe('First,Lotus,Larkspur,Northwind,Inkwell')
    expect(names({ ...EVERYTHING, kind: 'novel' })).toBe('Lotus,Larkspur')
    expect(names({ ...EVERYTHING, kind: 'manhwa', language: 'ar' })).toBe('First,Lotus,Inkwell')
    expect(siteWords(SITES)).toBe('5 sites')
    expect(siteWords(SITES.slice(1, 2))).toBe('Lotus')
  })
  it('takes one site with the first press, more with the next ones, and all when none is left', () => {
    const one = chooseSites(SITES, EVERYTHING, ['northwind'])
    expect(names(one)).toBe('Northwind')
    const two = chooseSites(SITES, one, ['lotus'])
    expect(names(two)).toBe('Lotus,Northwind')
    expect(names(chooseSites(SITES, two, ['inkwell'], true))).toBe('Inkwell')
    expect(names(chooseSites(SITES, two, ['northwind']))).toBe('Lotus')
    expect(chooseSites(SITES, one, ['northwind']).sites).toBeNull()
    expect(chooseSites(SITES, one, SITES.map(({ id }) => id)).sites).toBeNull()
  })
  it('never leads to an empty page: the last press wins', () => {
    const comics = chooseSites(SITES, EVERYTHING, ['northwind'])
    expect(chooseWord(SITES, comics, { kind: 'novel' })).toEqual({ order: 'new', kind: 'novel', language: null, sites: null })
    expect(chooseWord(SITES, comics, { language: 'ar' })).toMatchObject({ sites: null, language: 'ar' })
    expect(chooseWord(SITES, { ...EVERYTHING, kind: 'novel' }, { language: 'en' })).toMatchObject({ kind: null, language: 'en' })
    expect(chooseSites(SITES, { ...EVERYTHING, kind: 'novel', language: 'ar' }, ['northwind'])).toMatchObject({ kind: null, language: null, sites: ['northwind'] })
    // The only one with novels leaves: what stays is shown.
    const mixed: Choice = { ...EVERYTHING, kind: 'novel', sites: ['larkspur', 'northwind'] }
    expect(names(chooseSites(SITES, mixed, ['larkspur']))).toBe('Northwind')
  })
  it('says when none of the sites can have what was chosen', () => {
    const words = (sites: Site[], change: Partial<Choice>): string => noWorksWords(sites, { ...EVERYTHING, ...change }), few = SITES.slice(3, 4), novels = SITES.slice(2, 3)
    expect([words(SITES, { kind: 'novel' }), words(few, {})]).toEqual(['Nothing here now', 'Nothing here now'])
    expect([words(few, { kind: 'novel' }), words(few, { language: 'ar' }), words(few, { kind: 'novel', language: 'ar' }), words(novels, { kind: 'manhwa' })])
      .toEqual(['None of your sites has novels', 'None of your sites is in Arabic', 'None of your sites has novels in Arabic', 'None of your sites has manhwa'])
  })
  it('forgets a site that is gone', () => {
    expect(withoutGone(SITES, { ...EVERYTHING, sites: ['custom:gone.com', 'inkwell'] }).sites).toEqual(['inkwell'])
    expect(withoutGone(SITES, { ...EVERYTHING, sites: ['custom:gone.com'] }).sites).toBeNull()
    // The list of sites is not here yet.
    expect(withoutGone([], { ...EVERYTHING, sites: ['inkwell'] }).sites).toEqual(['inkwell'])
  })
})

/* ---------- days ---------- */
const NOW = at(24, 22)
let made = 0
const work = (title: string, time: number | undefined, fame = 3, known = true): FeedWork => ({ id: `t ${title}`, title, thumbnail: null, places: [], latestChapter: String(++made), time, fame, known })
const many = (name: string, count: number, time: number, known = true): FeedWork[] => Array.from({ length: count }, (_, i) => work(`${name}${i}`, time - i * 60_000, 5 - i / 100, known))
const said = (days: ReturnType<typeof daysOf>): string[] => days.map(({ key, name, known, rest, line, seen }) => `${key}${name ? ` "${name}"` : ''}${line ? ' |' : ''}${seen ? ' seen' : ''}: ${known.map(({ title }) => title).join()}${rest.length ? ` + ${rest.map(({ title }) => title).join()}` : ''}`)
const wall = (works: FeedWork[], since: number | null = null, now = NOW, whole = false) => daysOf(works, frameOf(works, now, since, whole), whole)

describe('the wall by days', () => {
  it('puts the best known of a day first, and what few know behind them', () => {
    const works = [...many('a', 8, at(24, 12)), work('famous', at(24, 1), 6), work('nobody', at(24, 21), 1.5, false), work('only its kind is known', at(24, 20), 1.5), work('late', at(23, 23), 4), work('week', at(19, 3)), work('old', at(12, 3)), work('no time', undefined)]
    expect(said(wall(works))).toEqual(['today "Today": famous,a0,a1,a2,a3,a4,a5,a6,a7 + nobody,only its kind is known', 'yesterday "Yesterday": late', 'week "This week": week', 'before "Before": old', 'undated: no time'])
  })
  it('joins today and yesterday when little has come since midnight', () => {
    const morning = at(24, 7), night = [work('early', at(24, 2), 2), ...many('y', 9, at(23, 20))]
    expect(said(wall(night, null, morning))).toEqual(['today "Since yesterday": y0,y1,y2,y3,y4,y5,y6,y7,y8,early'])
    expect(wall([...night, ...many('t', 7, at(24, 6))], null, morning).map(({ name }) => name)).toEqual(['Today', 'Yesterday'])
    // What nobody knows does not count.
    expect(wall([...night, ...many('t', 7, at(24, 6)).map((one) => ({ ...one, fame: 1.5 }))], null, morning)[0].name).toBe('Since yesterday')
    // Nothing at all today is no reason to speak of it, and neither is a today without a yesterday.
    expect(wall(night.slice(1), null, morning).map(({ name }) => name)).toEqual(['Yesterday'])
    expect(wall(night.slice(0, 1), null, morning).map(({ name }) => name)).toEqual(['Today'])
  })
  it('draws the red line where the last visit ended, and what was there before is quieter', () => {
    const works = [...many('a', 8, at(24, 12)), work('new', at(23, 23)), work('seen', at(23, 20)), work('week', at(19, 3))]
    expect(said(wall([...works, work('famous', at(13, 3), 6)], at(23, 21, 40)))).toEqual(['today "Today": a0,a1,a2,a3,a4,a5,a6,a7', 'yesterday "Yesterday": new', 'seen | seen: famous,seen,week'])
    expect(wall(works, at(23, 21, 40)).map(({ leads }) => leads)).toEqual([undefined, undefined, false])
  })
  it('keeps its colours for somebody who was here a few hours ago', () => {
    const works = [...many('a', 8, at(24, 12)), work('new', at(24, 21)), work('week', at(19, 3))]
    expect(said(wall(works, at(24, 18, 50)))).toEqual(['today "Today": new', 'today seen |: a0,a1,a2,a3,a4,a5,a6,a7', 'week seen "This week": week'])
  })
  it('draws no line with nothing before it', () => {
    const works = [work('yesterday', at(23, 20)), work('week', at(19, 3))]
    expect(said(wall(works, at(24, 18)))).toEqual(['yesterday seen "Yesterday": yesterday', 'week seen "This week": week'])
    expect(wall(works, at(1, 1)).every(({ line, seen }) => !line && !seen)).toBe(true)
  })
  it('hides nothing of one site', () => {
    const works = [work('nobody', at(24, 21), 1.5, false), work('known', at(24, 1), 2)]
    expect(said(wall(works, null, NOW, true))).toEqual(['today "Today": known,nobody'])
    expect(said(inOneRun(works))).toEqual(['all: nobody,known'])
  })
  it('gives its best ones to the first row, what few know only where a day has hardly anything else', () => {
    const works = [work('nobody', at(24, 21), 1.5, false), ...many('a', 3, at(24, 12)), ...many('y', 5, at(23, 12))]
    const days = daysOf(works, { now: NOW, since: null, together: false, dims: false })
    expect(bestOf(days, 6).map(({ title }) => title)).toEqual(['a0', 'a1', 'a2', 'nobody', 'y0', 'y1'])
    // Both days together have enough of their own.
    expect(bestOf(wall(works), 20)).toHaveLength(8)
  })
})

describe('works that come later', () => {
  const frame = { now: NOW, since: null, together: false, dims: false }
  const today = many('a', 6, at(24, 12)), yesterday = many('y', 6, at(23, 12)), ids = (...works: FeedWork[]) => new Set(works.map(({ id }) => id))
  it('go where they belong, below what was drawn', () => {
    const before = daysOf([...today, ...yesterday], frame), famous = work('famous', at(24, 20), 6), second = work('second', at(23, 20), 6)
    const { days, late } = goOn(before, daysOf([...today, ...yesterday, famous, second], frame), ids(...today.slice(0, 3)))
    expect(said(days)).toEqual(['today "Today": a0,a1,a2,famous,a3,a4,a5', 'yesterday "Yesterday": second,y0,y1,y2,y3,y4,y5'])
    expect(late).toEqual([])
  })
  it('wait for the next visit where a day is drawn to its end', () => {
    const before = daysOf([...today, ...yesterday], frame), famous = work('famous', at(24, 20), 6), fewKnow = work('nobody', at(24, 20), 1.5, false)
    const { days, late } = goOn(before, daysOf([...today, ...yesterday, famous, fewKnow], frame), ids(...today, yesterday[0]))
    expect(said(days)).toEqual(['today "Today": a0,a1,a2,a3,a4,a5', 'yesterday "Yesterday": y0,y1,y2,y3,y4,y5'])
    expect(late.map(({ title }) => title)).toEqual(['famous'])
  })
  it('go on under a day that is drawn to its end when somebody scrolls further', () => {
    const few = many('n', 4, at(23, 9), false), all = [...today, ...yesterday, ...few], drawn = new Set([...ids(...today, ...yesterday), plateOf('yesterday')])
    const further = [...all, ...many('z', 3, at(23, 2)), ...many('m', 2, at(23, 1), false), work('old', at(12, 3))]
    // Nobody scrolled: these are late.
    expect(goOn(daysOf(all, frame), daysOf(further, frame), drawn).late).toHaveLength(3)
    const { days, late } = goOn(daysOf(all, frame), daysOf(further, frame), drawn, 0, new Set()), [first, second] = ['today "Today": a0,a1,a2,a3,a4,a5', 'yesterday "Yesterday": y0,y1,y2,y3,y4,y5 + n0,n1,n2,n3']
    expect(said(days)).toEqual([first, second, 'yesterday+1: z0,z1,z2 + m0,m1', 'before "Before": old'])
    expect([days[2].apart, days[2].leads, late.length, beganAt(days[2].key, frame) === beganAt('yesterday', frame)]).toEqual([true, false, 0, true])
    // What was late before that stays late, or the plate that says so would come and go.
    expect(goOn(daysOf(all, frame), daysOf(further, frame), drawn, 0, ids(...further.slice(-6, -4))).late.map(({ title }) => title)).toEqual(['z0', 'z1'])
    // Nobody saw them yet: the next ones stand with them. Then these are drawn as well, and it goes on below.
    const more = daysOf([...further, ...many('x', 2, at(23, 0, 30))], frame)
    expect(said(goOn(days, more, drawn, 0, new Set()).days).slice(2)).toEqual(['yesterday+1: z0,x0,z1,x1,z2 + m0,m1', 'before "Before": old'])
    expect(said(goOn(days, more, new Set([...drawn, ...ids(...further.slice(-6)), plateOf('yesterday+1')]), 0, new Set()).days).slice(2, 4)).toEqual(['yesterday+1: z0,z1,z2 + m0,m1', 'before "Before": old'])
    expect(said(goOn(days.slice(0, 3), more, new Set([...drawn, ...ids(...many('z', 3, 0)), plateOf('yesterday+1')]), 0, new Set()).days).slice(2)).toEqual(['yesterday+1: z0,z1,z2 + m0,m1', 'yesterday+2: x0,x1', 'before "Before": old'])
  })
  it('take the places that were kept for them', () => {
    const before = daysOf(today, frame), more = many('b', 3, at(24, 20))
    const { days, late } = goOn(before, daysOf([...today, ...more], frame), ids(...today), 2)
    expect(said(days)).toEqual(['today "Today": a0,a1,a2,a3,a4,a5,b0,b1'])
    expect(late.map(({ title }) => title)).toEqual(['b2'])
    // The plate of those few know needs a place, too.
    expect(said(goOn(before, daysOf([...today, ...more, work('nobody', at(24, 20), 1.5, false)], frame), ids(...today), 2).days)).toEqual(['today "Today": a0,a1,a2,a3,a4,a5,b0 + nobody'])
  })
  it('find no free place any more once what few know stands there', () => {
    // A site that answers after everybody has stopped waiting for it.
    const few = many('n', 9, at(24, 9), false), before = daysOf([...today, ...few], frame), shown = new Set([...ids(...today, ...few.slice(0, 3)), plateOf('today')])
    const { days, late } = goOn(before, daysOf([...today, ...few, ...many('b', 3, at(24, 20))], frame), shown, 4)
    expect(days[0].known).toHaveLength(6)
    expect(late).toHaveLength(3)
  })
  it('never move a row that stands, however many come before the last site has answered', () => {
    const room = { wide: 1450, high: 1000 }, strips = (works: readonly FeedWork[]) => works.map(({ id, title }) => ({ key: id, name: title, cover: null }))
    /** The rows as the page draws them, and the free places at the end of the first day. */
    const drawnAs = (days: readonly Day[], waiting: boolean, free: number) => {
      const rows = wallRows(days.map((day, at) => { const fills = at ? undefined : waiting ? 'bone' as const : free ? 'gap' as const : undefined; return { key: day.key, name: day.name, known: strips(day.known), rest: strips(day.rest), leads: !at && fills ? true : undefined, fills } }), room, { more: true })
      return { rows, free: rows.flatMap(({ slots }) => slots).filter(({ kind }) => kind === 'bone').length }
    }
    for (const waits of [0, 1, 2, 30]) for (let first = 1; first < 27; first++) for (const later of [0, 1, 3, 12, 40]) for (const few of [0, 1, 25]) {
      const early = [...many('a', first, at(24, 12)), ...many('n', waits, at(24, 11), false), ...many('y', 14, at(23, 12))]
      const before = drawnAs(daysOf(early, frame), true, 0), stood = before.rows.map(({ slots }) => slots.filter(({ kind }) => kind === 'work').map(({ key }) => key))
      const works = [...early, ...many('b', later, at(24, 20)), ...many('m', few, at(24, 19), false)]
      const { days } = goOn(daysOf(early, frame), daysOf(works, frame), new Set(stood.flat()), before.free)
      const after = drawnAs(days, false, before.free).rows.map(({ slots }) => slots.map(({ key }) => key))
      const moved = stood.flatMap((row, i) => row.filter((key) => !after[i]?.includes(key)))
      expect({ waits, first, later, few, moved }).toEqual({ waits, first, later, few, moved: [] })
    }
  })
  it('stay behind their plate once it was seen', () => {
    const few = many('n', 4, at(24, 9), false), before = daysOf([...today, ...few], frame), grown = daysOf([...today, ...few, ...many('m', 2, at(24, 19), false)], frame)
    expect(goOn(before, grown, new Set([...ids(...today), plateOf('today')])).days[0].rest).toHaveLength(4)
    expect(goOn(before, grown, ids(today[0])).days[0].rest).toHaveLength(6)
  })
  it('change what they say, not their place or their picture', () => {
    const before = daysOf(today, frame), changed = today.map((one, i) => ({ ...one, fame: i, art: 'https://art', latestChapter: '900' }))
    const [day] = goOn(before, daysOf(changed, frame), ids(...today)).days
    expect(day.known.map(({ title, art, latestChapter }) => `${title} ${art} ${latestChapter}`)).toEqual(['a0', 'a1', 'a2', 'a3', 'a4', 'a5'].map((name) => `${name} undefined 900`))
  })
  it('take the place of one that turned out to be none for this page', () => {
    const before = daysOf(today, frame), without = [...today.slice(0, 2), ...today.slice(3)]
    // One that waits below, one that came late, or nobody.
    expect(said(goOn(before, daysOf(without, frame), ids(...today.slice(0, 4))).days)).toEqual(['today "Today": a0,a1,a4,a3,a5'])
    expect(said(goOn(before, daysOf([...without, work('late', at(24, 1), 2)], frame), ids(...today)).days)).toEqual(['today "Today": a0,a1,late,a3,a4,a5'])
    expect(said(goOn(before, daysOf(without, frame), ids(...today)).days)).toEqual(['today "Today": a0,a1,a3,a4,a5'])
  })
  it('come twice without changing anything', () => {
    const fresh = daysOf([...today, ...yesterday, work('famous', at(24, 20), 6)], frame), drawn = ids(...today.slice(0, 3))
    const once = goOn(daysOf([...today, ...yesterday], frame), fresh, drawn).days
    expect(said(goOn(once, fresh, drawn).days)).toEqual(said(once))
  })
})

/* ---------- the reader's own ---------- */
describe('the reader’s own works', () => {
  const url = (name: string) => `https://site.com/${name}`
  const series = (name: string, read: number | null, page = 1): Series => ({
    id: name, title: name, rootPath: url(name), addedAt: 1, chapters: Array.from({ length: 12 }, (_, i) => ({ key: `c${i + 1}`, number: i + 1, label: `Chapter ${i + 1}`, file: `${url(name)}/${i + 1}`, kind: 'images', pageCount: 16, variants: [] })),
    web: { sourceId: 'hazelwood', url: url(name), thumbnail: null, shelved: false, checkedAt: 1 }, ...(read ? { page } : {})
  }) as never
  const chapter = (name: string, number: number, hours: number, more = {}) => ({ sourceId: 'hazelwood' as const, work: url(name), workTitle: name, thumbnail: null, url: `${url(name)}/${number}`, title: `Chapter ${number}`, seenAt: NOW - hours * HOUR, ...more })
  const library: Library = {
    ...emptyLibrary(), series: [series('first', 10), series('second', 5), series('third', 12), series('left', 3)],
    progress: { first: { chapterKey: 'c10', page: 16, variant: null, updatedAt: 50 }, second: { chapterKey: 'c5', page: 4, variant: null, updatedAt: 90 }, third: { chapterKey: 'c12', page: 16, variant: null, updatedAt: 95 }, left: { chapterKey: 'c3', page: 2, variant: null, updatedAt: 40 } },
    read: { first: ['c10'], third: ['c12'] },
    followed: [{ sourceId: 'hazelwood', url: url('first'), title: 'first', thumbnail: null, followedAt: 1 }, { sourceId: 'larkspur', url: url('only'), title: 'only', thumbnail: 'https://p', followedAt: 1, kind: 'novel' }],
    news: [chapter('first', 11, 5), chapter('first', 12, 5), chapter('only', 86, 1), chapter('only', 85, 30, { opened: true }), chapter('gone', 4, 1)]
  }
  const own = ownWorks(library, NOW)
  it('come first with new chapters, the newest first', () => {
    expect(own.fresh.map(({ title, news, at: place, kind }) => [title, news!.number, place, kind])).toEqual([['only', '86', null, 'novel'], ['first', '12', '10', 'manga']])
    expect(own.fresh.map(newWords)).toEqual(['1 new', '2 new, you are at 10'])
    expect(own.fresh[1].next?.chapter.number).toBe(11)
  })
  it('then those that are being read, not one that was read to its end', () => {
    expect(own.going.map(({ title, next }) => [title, placeIn(next!)])).toEqual([['second', 'Page 4 of 16'], ['left', 'Page 2 of 16']])
  })
  it('are known on the wall by their page, or as the work of the library they are', () => {
    const place = (name: string) => [{ sourceId: 'hazelwood' as const, url: url(name), language: 'ar' as const, latestChapter: null }]
    expect(own.at({ places: place('second') })).toBe('5')
    expect(own.at({ places: place('elsewhere'), seriesId: 'left' })).toBe('3')
    expect(own.at({ places: place('elsewhere'), seriesId: 'gone' })).toBeNull()
    expect(own.at({ places: place('only') })).toBeNull()
  })
  it('are found by their page when they have moved from one to the other', () => {
    expect(ownWorks({ ...library, news: [] }, NOW).of(url('first'))).toMatchObject({ news: null, at: '10', next: { step: 'next' } })
    expect(own.of(url('nobody'))).toBeNull()
  })
})

describe('the words for a time', () => {
  it('are short', () => {
    expect([10_000, 30 * 60_000, 3 * HOUR, 23.4 * HOUR, 24 * HOUR, 50 * HOUR, 24 * 90 * HOUR].map((ago) => agoShort(NOW - ago, NOW))).toEqual(['1 min', '30 min', '3 h', '23 h', '1 day', '2 days', '3 months'])
    expect([at(24, 14, 5), at(23, 23, 59), at(20, 21, 40), at(13, 9)].map((time) => sinceWords(time, NOW))).toEqual(['Since 14:05', 'Since yesterday', 'Since Sunday', 'Since 13 Dec'])
    expect([at(24, 18, 50), at(20, 21, 40), at(13, 9)].map((time) => momentWords(time, NOW))).toEqual(['Today, 18:50', 'Sunday, 21:40', '13 Dec, 09:00'])
  })
})
