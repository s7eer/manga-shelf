/** The calendar's page, put in order. */
import { describe, expect, it } from 'vitest'
import type { CalendarSnapshot } from '../src/shared/calendar/api'
import { addDays } from '../src/shared/calendar/days'
import type { CalendarWork } from '../src/shared/calendar/work'
import type { Library, Series } from '../src/shared/types'
import type { When } from '../src/shared/calendar/when'
import type { Reminder } from '../src/shared/calendar/reminders'
import { calendarPage, foldedYours, isWorthAsking, searchCalendar, tellApart } from '../src/renderer/src/calendar/calendar-days'
import { GAP, rowOf } from '../src/renderer/src/calendar/row-plan'
import { nextChapterWords } from '../src/renderer/src/home/next-chapter-words'
import { fromMetadata, identified, ownWorks, pagesFor, placesOf, type OwnWork } from '../src/renderer/src/calendar/own-works'

const RIYADH = 'Asia/Riyadh'
const NOW = Date.parse('2026-12-24T14:00:00+03:00')
const weekly = (last: string): string[] => Array.from({ length: 8 }, (_, index) => addDays(last, -7 * index))
const work = (id: number, title: string, change: Partial<CalendarWork> & { days?: string[] } = {}): CalendarWork => {
  const { days, ...rest } = change
  return { id, title, romaji: null, native: null, names: [], country: 'KR', status: 'RELEASING', chapters: null, begins: null, cover: null, popularity: 1000 - (id % 1000), page: '', ...(days ? { updates: { url: null, entry: true, magazines: [], resting: false, askedAt: NOW, days } } : {}), ...rest }
}
const snapshot = (works: CalendarWork[], change: Partial<CalendarSnapshot> = {}): CalendarSnapshot => ({
  works, famous: works.filter(({ status }) => status === 'RELEASING').map(({ id }) => id), coming: works.filter(({ status }) => status === 'NOT_YET_RELEASED').map(({ id }) => id),
  pages: { issues: { wsj: { issue: '2026-12-21', double: true, next: '2027-01-04' }, afternoon: { next: '2027-01-25' } }, own: {} }, asking: null, lookedAt: NOW, silent: [], offline: false, allowed: true, ...change
})
const own = (id: number | null, title: string, change: Partial<OwnWork> = {}): OwnWork => ({ key: `own-${title}`, title, names: [title], id, series: null, thumbnail: null, kept: true, site: null, watched: false, route: { name: 'shelf', seriesId: 'x' }, ...change })

const ONE_PIECE = work(30013, 'One Piece', { country: 'JP' })
const KAGURABACHI = work(169355, 'Kagurabachi', { country: 'JP', popularity: 5000 })
const LOOKISM = work(1, 'Lookism', { days: weekly('2026-12-17') })
const NANO = work(2, 'Nano Machine', { days: weekly('2026-12-23') })
const PERIOD = work(107237, 'Blue Period', { country: 'JP' })
const BERSERK = work(30002, 'Berserk', { country: 'JP', days: ['2026-07-09'] })
const works = [ONE_PIECE, KAGURABACHI, LOOKISM, NANO, PERIOD, BERSERK, work(9, 'Shadow Rising', { status: 'NOT_YET_RELEASED', begins: '2027' })]

describe("the calendar's page", () => {
  const page = calendarPage(snapshot(works), [own(30013, 'One Piece'), own(30002, 'Berserk'), own(77, 'Usogui')], [], NOW, RIYADH)
  it("has the person's works first, the ones with a day before the others", () => expect(page.yours.map(({ title }) => title)).toEqual(['One Piece', 'Berserk']))
  it('goes by day: today always, then the days something comes on, own works first and probable ones last', () =>
    expect(page.days.map(({ day, entries }) => [day, ...entries.map(({ title }) => title)])).toEqual([['2026-12-24', 'Lookism'], ['2026-12-30', 'Nano Machine'], ['2027-01-03', 'One Piece', 'Kagurabachi']]))
  it('keeps what comes after two weeks, and new works, apart', () => {
    expect(page.later.map(({ title }) => title)).toEqual(['Blue Period'])
    expect(page.coming.map(({ title, when }) => [title, when?.short])).toEqual([['Shadow Rising', 'Begins in 2027']])
  })
  it('has a place for today when nothing comes', () => expect(calendarPage(snapshot([BERSERK]), [], [], NOW, RIYADH).days).toEqual([{ day: '2026-12-24', entries: [] }]))
  it('leaves out works that are finished, and ones that were only opened', () =>
    expect(calendarPage(snapshot([work(5, 'Done', { status: 'FINISHED' }), ONE_PIECE]), [own(5, 'Done'), own(30013, 'One Piece', { kept: false })], [], NOW, RIYADH).yours).toEqual([]))

  const bell = (id: number, title: string): Reminder => ({ id, title, cover: 'https://s4.anilist.co/a.jpg', since: 1, told: [] })
  it('shows every bell that is on: of a stranger, of a work that is finished by now, of one nothing is known of', () => {
    const quiet = work(800001, 'Quiet Garden', { days: weekly('2026-12-20') })
    const known = snapshot([ONE_PIECE, quiet, work(5, 'Done', { status: 'FINISHED', chapters: 88 })], { famous: [30013] })
    const { yours, days } = calendarPage(known, [own(30013, 'One Piece', { kept: false })], [bell(800001, 'Quiet Garden'), bell(5, 'Done'), bell(900, 'Lost Work'), bell(30013, 'One Piece')], NOW, RIYADH)
    expect(yours.map(({ title, when }) => [title, when?.text])).toEqual([
      ['Quiet Garden', 'Probably Sunday 27 December'], ['One Piece', 'Sunday 3 January, in Weekly Shonen Jump, if it takes no break'], ['Lost Work', 'Not looked up yet'], ['Done', 'Finished, 88 chapters']])
    expect(yours.at(2)?.work?.cover).toBe('https://s4.anilist.co/a.jpg')
    // It has its place among the days, too.
    expect(days.map(({ day, entries }) => [day, ...entries.map(({ title }) => title)])).toEqual([['2026-12-24'], ['2026-12-27', 'Quiet Garden'], ['2027-01-03', 'One Piece']])
  })
  it('folds away many works, and never one with a bell', () => {
    const many = Array.from({ length: 12 }, (_, index) => work(100 + index, `Work ${index}`, { days: ['2026-10-01'] }))
    const { yours } = calendarPage(snapshot(many), many.map(({ id, title }) => own(id, title)), [bell(110, 'Work 10')], NOW, RIYADH)
    expect(foldedYours(yours, (id) => id === 110).map(({ title }) => title)).toEqual(['Work 0', 'Work 1', 'Work 2', 'Work 3', 'Work 4', 'Work 5', 'Work 10'])
  })
})

describe('a search in the calendar', () => {
  const library = (one: OwnWork): CalendarWork | null => (one.title === 'Jujutsu Kaisen' ? work(101517, 'Jujutsu Kaisen', { status: 'FINISHED', chapters: 271 }) : null)
  const mine = [own(30013, 'One Piece', { names: ['One Piece', 'ون بيس'] }), own(101517, 'Jujutsu Kaisen'), own(null, 'Usogui')]
  const find = (words: string, found: number[] = [], known: CalendarWork[] = []) => searchCalendar(words, { snapshot: snapshot(works), own: mine, library, known, found }, NOW, RIYADH).map(({ title, when }) => [title, when?.text ?? null])
  it("finds the person's works by any name, in Arabic letters too, and says what is known of them", () => {
    expect(find('ون بيس')[0]).toEqual(['One Piece', 'Sunday 3 January, in Weekly Shonen Jump, if it takes no break'])
    expect(find('jujutsu')).toEqual([['Jujutsu Kaisen', 'Finished, 271 chapters']])
    expect(find('usogui')).toEqual([['Usogui', null]])
  })
  it('finds the works the calendar knows, also by sound', () => {
    expect(find('بيرسيرك').map(([title]) => title)).toEqual(['Berserk'])
    expect(find('kagura')).toEqual([['Kagurabachi', 'Sunday 3 January, in Weekly Shonen Jump, if it takes no break']])
  })
  it('puts what AniList means behind what is called so, and finds nothing for nothing', () => {
    expect(find('nano', [2, 30002]).map(([title]) => title)).toEqual(['Nano Machine', 'Berserk'])
    expect(find('zzzzzz')).toEqual([])
    expect(find('  ')).toEqual([])
    // No letter and no number: that is no name, and not "113 works found".
    expect(['???', '...', '😀'].map((words) => find(words, [30002]))).toEqual([[], [], []])
  })
  it('knows the most famous works of any state, by their Arabic translations too', () => {
    const known = [work(30025, 'Fullmetal Alchemist', { status: 'FINISHED', chapters: 116, popularity: 82_000 }), work(105778, 'Chainsaw Man', { status: 'FINISHED', chapters: 232, popularity: 340_000 }), work(119257, 'Omniscient Reader', { popularity: 138_000 })]
    expect(find('chainsawman', [], known)[0]).toEqual(['Chainsaw Man', 'Finished, 232 chapters'])
    expect(['الخيميائي الفولاذي', 'القارئ العليم'].map((words) => find(words, [], known).map(([title]) => title))).toEqual([['Fullmetal Alchemist'], ['Omniscient Reader']])
    expect(find('chainsawman')).toEqual([])
  })
  it('asks once more where it knows only half: a break of one list, or no day at all', () => {
    const ask = (change: Parameters<typeof work>[2]) => isWorthAsking({ key: '1', title: 'x', work: work(1, 'x', change), when: searchCalendar('x', { snapshot: snapshot([work(1, 'x', change)]), own: [], library: () => null, known: [], found: [] }, NOW, RIYADH)[0].when, own: null, site: null })
    const half = { url: null, entry: false, magazines: [], resting: false, askedAt: NOW, days: ['2026-10-01'] }
    // Return of the Blossoming Blade: AniList alone says that it rests. Martial Peak: nobody has asked yet whether it does.
    expect([ask({}), ask({ status: 'HIATUS' }), ask({ updates: half })]).toEqual([true, true, true])
    expect([ask({ status: 'HIATUS', updates: { ...half, entry: true } }), ask({ updates: { ...half, entry: true } }), ask({ days: weekly('2026-12-23') }), ask({ status: 'FINISHED' })]).toEqual([false, false, false, false])
  })
  it('tells works of one name apart', () => {
    const avatar = (id: number, begins: string, country = 'CN') => ({ key: `${id}`, title: "The King's Avatar", work: work(id, "The King's Avatar", { begins, country }), when: null, own: null })
    const entries = [avatar(1, '2015-05'), avatar(2, '2020'), { key: '3', title: 'Another', work: null, when: null, own: null }]
    expect([...tellApart(entries)]).toEqual([['1', 'Manhua, 2015'], ['2', 'Manhua, 2020']])
  })
  it('works before anything was read', () => expect(searchCalendar('one piece', { snapshot: null, own: mine, library, known: [], found: [] }, NOW, RIYADH).map(({ title }) => title)).toEqual(['One Piece']))
})

describe("the person's own works", () => {
  const series = (id: string, title: string, change: Partial<Series> = {}): Series => ({ id, title, rootPath: '', volumeMap: null, spreadOffset: false, readingDirection: 'rtl', chapters: [], addedAt: 1, ...change })
  const web = (url: string, shelved: boolean) => ({ sourceId: 'hazelwood' as const, url, thumbnail: null, shelved, checkedAt: 0 })
  it('are the library and what is followed, each once, without novels', () => {
    const library = {
      series: [series('a', 'One Piece', { web: web('https://x.com/manga/one-piece/', true) }), series('b', 'Opened Once', { web: web('https://x.com/manga/opened/', false) }), series('c', 'Followed And Opened', { web: web('https://x.com/manga/both/', false) }), series('d', 'A Novel', { workKind: { kind: 'novel', from: 'you' } })],
      followed: [{ sourceId: 'hazelwood', url: 'https://x.com/manga/both/', title: 'Both', thumbnail: null, followedAt: 1 }, { sourceId: 'hazelwood', url: 'https://x.com/manga/lookism/', title: 'لوكيزم', thumbnail: null, followedAt: 1 }, { sourceId: 'larkspur', url: 'https://k.com/n/', title: 'رواية', kind: 'novel', thumbnail: null, followedAt: 1 }]
    } as unknown as Pick<Library, 'series' | 'followed'>
    expect(ownWorks(library).map(({ title, kept, site }) => [title, kept, !!site])).toEqual([['One Piece', true, true], ['Opened Once', false, true], ['Followed And Opened', true, true], ['لوكيزم', true, true]])
    expect(ownWorks(library).at(-1)).toMatchObject({ names: ['لوكيزم', 'lookism'], route: { name: 'source-manga', url: 'https://x.com/manga/lookism/' } })
  })
  it('say what the library knows from AniList', () =>
    expect(fromMetadata({ id: 1, title: 'X', romaji: null, english: null, native: 'ク', synonyms: ['Y'], description: null, genres: [], tags: [], staff: [], startYear: 2014, status: 'FINISHED', chapters: 179, volumes: 16, averageScore: null, siteUrl: 's', coverUrl: null, updatedAt: 1, confidence: 100 })).toMatchObject({ id: 1, begins: '2014', chapters: 179, names: ['Y'] }))
})

describe('what a bell waits for', () => {
  const HAZEL = 'https://hazelwood-old.example/manga/one-piece/'
  const series = (id: string, title: string, change: Partial<Series> = {}): Series => ({ id, title, rootPath: '', volumeMap: null, spreadOffset: false, readingDirection: 'rtl', chapters: [], addedAt: 1, ...change })
  const known = { anilist: { id: 30013, title: 'One Piece', romaji: null, english: null, native: null, synonyms: [], status: 'RELEASING' } } as unknown as Partial<Series>
  const web = (shelved = true): Partial<Series> => ({ web: { sourceId: 'hazelwood', url: HAZEL, thumbnail: null, shelved, checkedAt: 0 } })
  const bell: Reminder = { id: 30013, title: 'One Piece', cover: null, since: 1, told: [] }
  /** What the page says of the bell, and what the bell goes by itself: both ask the same place. */
  const of = (library: { series?: Series[]; followed?: { sourceId: 'hazelwood'; url: string; title: string; thumbnail: null; followedAt: number }[] }, isThere = () => true) => {
    const own = identified(ownWorks({ series: [], followed: [], ...library }, new Map(), isThere), works)
    const [entry] = calendarPage(snapshot(works), own, [bell], NOW, RIYADH).yours.filter(({ work: is }) => is?.id === 30013)
    const [found] = searchCalendar('one piece', { snapshot: snapshot(works), own, library: () => null, known: [], found: [] }, NOW, RIYADH)
    expect(found.site).toBe(entry.site)
    expect(placesOf(own, 30013, bell.site).map(({ site }) => site?.url)).toEqual(entry.site ? [entry.site] : [])
    return entry
  }
  const followed = [{ sourceId: 'hazelwood' as const, url: HAZEL, title: 'One Piece', thumbnail: null, followedAt: 1 }]
  it('is the chapter on the site also when the work was followed there after the bell was switched on, and is only known by its name', () =>
    // The page said "You are told when the chapter is on your site", and the bell rang on the day of the magazine.
    expect(of({ followed })).toMatchObject({ site: HAZEL, own: { id: 30013 } }))
  it('is the same for a work of files that is also on the shelf from a site', () => {
    // The page said "You are told on the day", and on the day nothing was told.
    expect(of({ series: [series('files', 'One Piece', known), series('site', 'One Piece', { ...known, ...web() })] })).toMatchObject({ site: HAZEL, own: { key: 'files' } })
  })
  it('is the day again when the site was removed from the app, or the work was only opened there once', () => {
    expect(of({ series: [series('site', 'One Piece', { ...known, ...web() })] }, () => false).site).toBeNull()
    expect(of({ series: [series('files', 'One Piece', known), series('site', 'One Piece', { ...known, ...web(false) })] }).site).toBeNull()
    expect(of({ followed }, () => false).site).toBeNull()
    expect(of({}).site).toBeNull()
  })
  it('stays the page it was switched on with while nobody knows which work that is, and no longer when it is another one', () => {
    const own = (id: number | null) => [{ ...ownWorks({ series: [series('site', 'ون بيس', web())], followed: [] })[0], id }]
    expect(placesOf(own(null), 30013, HAZEL)).toHaveLength(1)
    expect(placesOf(own(null), 30013)).toHaveLength(0)
    expect(placesOf(own(7), 30013, HAZEL)).toHaveLength(0)
  })
  it('of two sites is the one it was read on last, and not one that was read while the clock of the PC stood ahead', () => {
    const on = (id: string, url: string) => series(id, 'One Piece', { ...known, web: { ...web().web!, url } })
    const read = (at: string) => ({ chapterKey: '1', page: 1, variant: null, updatedAt: Date.parse(at) })
    const first = (progress: Library['progress'], site?: string) => {
      const library = { series: [on('one', 'https://one.test/op/'), on('two', 'https://two.test/op/')], followed: [], progress }
      return pagesFor({ id: 30013, ...(site ? { site } : {}) }, ownWorks(library), library).map(({ key }) => key)
    }
    expect(first({ one: read('2026-12-01'), two: read('2026-12-20') })).toEqual(['two', 'one'])
    expect(first({ one: read('2036-01-01'), two: read('2026-12-20') })).toEqual(['two', 'one'])
    expect(first({ one: read('2036-01-01') }, 'https://two.test/op/')).toEqual(['one', 'two'])
    expect(first({}, 'https://two.test/op/')).toEqual(['two', 'one'])
  })
})

describe("Home's line for the work in front", () => {
  const when = (change: Partial<When>): When => ({ state: 'day', sure: 'printed', at: Date.parse('2027-01-03T18:00:00+03:00'), day: '2027-01-03', or: null, there: '2027-01-04', place: null, source: null, text: '', short: '', last: null, updates: false, ...change })
  const say = (change: Partial<When>, now = NOW) => nextChapterWords(when(change), now, RIYADH)
  it('names the day, and says "probably" for everything no page prints', () => {
    expect(say({})).toBe('New chapter on Sunday 3 January')
    expect(['usual', 'weekday', 'likely'].map((sure) => say({ sure: sure as When['sure'] }))).toEqual(Array(3).fill('New chapter probably on Sunday 3 January'))
    expect(say({}, NOW + 9 * 86_400_000)).toBe('New chapter tomorrow')
    expect(say({}, Date.parse('2027-01-03T10:00:00+03:00'))).toBe('New chapter today from 18:00')
    expect(say({}, Date.parse('2027-01-03T20:00:00+03:00'))).toBe('New chapter today')
    expect(say({ sure: 'out' })).toBe('A new chapter came out today')
  })
  it('does not choose between two days either', () => {
    expect(say({ sure: 'usual', or: '2027-01-10' })).toBe('New chapter on Sunday 3 January or a week later')
    expect(say({ sure: 'usual', or: '2027-01-10' }, Date.parse('2027-01-03T20:00:00+03:00'))).toBe('New chapter today or a week later')
  })
  it('says nothing where nobody names a day', () => expect([nextChapterWords(null, NOW, RIYADH), say({ state: 'open', sure: null, day: null, at: null }), say({ state: 'resting', sure: null, day: null })]).toEqual([null, null, null]))
})

describe('the covers of one day', () => {
  const total = ({ sizes }: { sizes: number[] }): number => sizes.reduce((sum, size) => sum + size + GAP, -GAP)
  it('share a row, large to small, and never leave it', () => {
    for (const width of [300, 620, 780, 1176, 2000]) for (const count of [1, 2, 5, 9, 14, 40]) {
      const plan = rowOf(count, width)
      expect(plan.shown).toBe(plan.sizes.length)
      expect(plan.shown).toBeGreaterThan(0)
      expect([...plan.sizes].sort((a, b) => b - a)).toEqual(plan.sizes)
      expect(total(plan) + (plan.shown < count ? 64 + GAP : 0)).toBeLessThanOrEqual(width)
    }
  })
  it('become a little smaller before one hides behind "+1"', () => {
    expect(rowOf(9, 1176).shown).toBe(9)
    expect(rowOf(12, 1176).shown).toBeLessThan(12)
    expect(rowOf(12, 1176, true)).toMatchObject({ shown: 12 })
    expect(rowOf(0, 1176)).toEqual({ sizes: [], shown: 0 })
  })
})
