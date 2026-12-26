/** Bringing a library back into one that is there: it adds, never removes, and the further place counts. */
import { describe, expect, it } from 'vitest'
import { joinLibraries, lostBy } from '../src/main/backup/join-library'
import { emptyLibrary, type Bookmark, type Chapter, type Library, type Progress, type Series } from '../src/shared/types'

const NOW = Date.parse('2026-12-24T20:00:00')
const chapter = (number: number, extra: Partial<Chapter> = {}): Chapter => ({ key: String(number), number, label: `Chapter ${number}`, file: `ch${number}.cbz`, kind: 'zip', variants: [], ...extra })
const upTo = (last: number, from = 1): Chapter[] => Array.from({ length: last - from + 1 }, (_, index) => chapter(from + index))
const work = (id: string, extra: Partial<Series> = {}): Series => ({
  id, title: `Work ${id}`, rootPath: `D:\\Manga\\${id}`, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, chapters: upTo(5), ...extra
})
const onSite = (id: string, url: string, last: number, extra: Partial<Series> = {}): Series => work(id, {
  rootPath: url, web: { sourceId: 'hazelwood', url, thumbnail: null, shelved: true, checkedAt: 5 },
  chapters: Array.from({ length: last }, (_, index) => chapter(index + 1, { file: `${url}${index + 1}/`, kind: undefined })), ...extra
})
const place = (chapterKey: string, page = 1, extra: Partial<Progress> = {}): Progress => ({ chapterKey, page, variant: null, updatedAt: 100, ...extra })
const mark = (id: string, chapterKey: string, page: number): Bookmark => ({ id, chapterKey, page, variant: null, createdAt: 1 })
const library = (series: Series[], extra: Partial<Library> = {}): Library => ({ ...emptyLibrary(), series, ...extra })
const join = (own: Library, other: Library, lost: string[] = []) => joinLibraries(own, other, { lost: new Set(lost), now: NOW })

const FULL = library([work('a', { aliases: ['Alpha'], customCovers: { 1: 'a_v1_0123456789.jpg' } }), onSite('b', 'https://hazelwood.example/manga/b/', 9)], {
  progress: { a: place('3', 7), b: place('9', 2, { share: 0.4 }), gone: place('1') }, read: { a: ['1', '2'], b: ['8'] }, bookmarks: { a: [mark('m1', '2', 4)] },
  readerPrefs: { mode: 'single', fit: 'width', zoom: 1.4 },
  followed: [{ sourceId: 'hazelwood', url: 'https://hazelwood.example/manga/c/', title: 'C', thumbnail: null, followedAt: 7, seen: ['1a'] }],
  news: [{ sourceId: 'hazelwood', work: 'https://hazelwood.example/manga/c/', workTitle: 'C', thumbnail: null, url: 'https://hazelwood.example/manga/c/4/', title: 'Chapter 4', seenAt: NOW - 1000 }]
})

it('puts a missing cover back on that book when the backup and shelf hold different volumes', () => {
  const book = (n: number) => [1, 2].map((i) => chapter(n * 2 + i, { kind: 'text', file: `Book ${n}.epub#c${i}`, key: `v${n}-c${i}` }))
  const here = work('a', { chapters: [...book(1), ...book(2), ...book(3)], customCovers: { 1: 'mine.png' } })
  const there = work('a', { chapters: [...book(1), ...book(3)], away: book(2), customCovers: { 2: 'three.png' }, awayCovers: { 'v2-c1': 'two.png' } })
  const now = join(library([here]), library([there])).library.series[0]
  expect(now.customCovers).toEqual({ 1: 'mine.png', 2: 'two.png', 3: 'three.png' })
  expect(now.awayCovers).toBeUndefined()
})

describe('into an empty app', () => {
  it('comes back exactly as it was', () => {
    const { library: now, added, further, ids } = join(emptyLibrary(), FULL)
    expect(now).toEqual(FULL)
    expect(added).toEqual(['a', 'b'])
    expect(further).toEqual([])
    expect([...ids]).toEqual([['a', 'a'], ['b', 'b']])
  })

  it('and a second time nothing changes, nor when an empty backup is brought back', () => {
    expect(join(FULL, FULL).library).toEqual(FULL)
    expect(join(FULL, FULL).added).toEqual([])
    expect(join(FULL, emptyLibrary()).library).toEqual(FULL)
  })
})

describe('into an app that is used', () => {
  it('adds the works that are not there and leaves the others as they are', () => {
    const own = library([work('x', { title: 'Mine' })], { progress: { x: place('2') }, readerPrefs: { mode: 'vertical', fit: 'height', zoom: 1 } })
    const { library: now, added } = join(own, FULL)
    expect(now.series.map(({ id }) => id)).toEqual(['x', 'a', 'b'])
    expect(now.series[0]).toBe(own.series[0])
    expect(added).toEqual(['a', 'b'])
    expect(now.progress).toEqual({ ...FULL.progress, x: place('2') })
    // The view was chosen here.
    expect(now.readerPrefs.mode).toBe('vertical')
  })

  it('puts together what was read of a work both know, and keeps the further place', () => {
    const own = library([work('a')], { progress: { a: place('2', 9, { updatedAt: 500 }) }, read: { a: ['1'] }, bookmarks: { a: [mark('own', '1', 3), mark('m1', '2', 4)] } })
    const { library: now, added, further } = join(own, FULL)
    expect(now.progress.a).toEqual(place('3', 7, { updatedAt: 500 }))
    expect(now.read.a).toEqual(['1', '2'])
    expect(now.bookmarks.a.map(({ id }) => id)).toEqual(['own', 'm1'])
    expect(added).toEqual(['b'])
    expect(further).toEqual(['a'])
    // The other way round the place here is the further one and stays.
    const back = join(FULL, own)
    expect(back.library.progress.a).toEqual(place('3', 7, { updatedAt: 500 }))
    expect(back.further).toEqual([])
  })

  it('compares places by the order of the chapters, then by the page, then by how far down it', () => {
    const chapters = [...upTo(2), chapter(2.5), chapter(3), chapter(Number.NaN, { key: 'extra', label: 'Extra', file: 'extra.cbz' })]
    const further = (one: Progress, two: Progress): string => {
      const { progress } = join(library([work('a', { chapters })], { progress: { a: one } }), library([work('a', { chapters })], { progress: { a: two } })).library
      return `${progress.a.chapterKey} ${progress.a.page} ${progress.a.share ?? 0}`
    }
    expect(further(place('2'), place('2.5'))).toBe('2.5 1 0')
    expect(further(place('extra'), place('3', 30))).toBe('extra 1 0')
    expect(further(place('3', 4), place('3', 11))).toBe('3 11 0')
    expect(further(place('3', 4, { share: 0.2 }), place('3', 4, { share: 0.8 }))).toBe('3 4 0.8')
  })

  it('takes no place that lies behind what was marked as read here', () => {
    const own = library([work('a')], { read: { a: ['1', '2', '3', '4'] } })
    expect(join(own, library([work('a')], { progress: { a: place('2') } })).library.progress.a).toBeUndefined()
    expect(join(own, library([work('a')], { progress: { a: place('5', 3) } })).library.progress.a).toEqual(place('5', 3))
  })

  it('keeps one bookmark for a page, and all others', () => {
    const own = library([work('a')], { bookmarks: { a: [mark('here', '2', 4)] } })
    const other = library([work('a')], { bookmarks: { a: [mark('there', '2', 4), mark('second', '2', 5)] } })
    expect(join(own, other).library.bookmarks.a.map(({ id }) => id)).toEqual(['here', 'second'])
  })

  it('unites followed works and what is new, the last followed first', () => {
    const own = library([], { followed: [{ sourceId: 'inkwell', url: 'https://inkwell.example/title/1', title: 'M', thumbnail: null, followedAt: 3 }], news: [{ ...FULL.news[0], opened: true }] })
    const { followed, news } = join(own, FULL).library
    expect(followed.map(({ title }) => title)).toEqual(['C', 'M'])
    expect(news).toEqual([{ ...FULL.news[0], opened: true }])
  })

  it('follows a work once, also when its site has moved since the backup', () => {
    const own = library([], { followed: [{ ...FULL.followed[0], url: 'https://hazelwood-old.example/manga/c/', followedAt: 9 }] })
    expect(join(own, FULL).library.followed).toEqual(own.followed)
  })
})

describe('what a later version notes', () => {
  const spot = (chapterKey: string, page = 1) => ({ chapterKey, page, variant: null })
  /** The place in one work of thirty chapters, from both of these. */
  const joined = (own: object, theirs: object) => {
    const of = (progress: object) => library([work('a', { chapters: upTo(30) })], { progress: { a: progress as Progress } })
    const { library: now, further } = join(of(own), of(theirs))
    expect(lostBy(of(own), now)).toBeNull()
    return { place: now.progress.a, further }
  }

  it('the place somebody really is at, while they read an old chapter again, is never lost', () => {
    const before = { ...place('3'), other: spot('10', 4) }
    expect(joined(before, place('8')).place).toEqual({ ...place('8'), other: spot('10', 4) })
    expect(joined(place('8'), before)).toEqual({ place: { ...place('8'), other: spot('10', 4) }, further: [] })
    expect(joined(before, { ...place('4'), other: spot('20') }).place).toEqual({ ...place('4'), other: spot('20') })
    // Reading has come past it: then it says nothing any more.
    expect(joined(place('12'), before)).toEqual({ place: place('12'), further: [] })
    expect(joined(before, before)).toEqual({ place: before, further: [] })
  })

  it('a way back to a place that lies behind stays with the place it was noted beside', () => {
    const ahead = { ...place('15'), other: spot('6', 2) }
    expect(joined(ahead, place('9'))).toEqual({ place: ahead, further: [] })
    expect(joined(place('9'), ahead)).toEqual({ place: ahead, further: ['a'] })
    expect(joined(ahead, place('18')).place).toEqual(place('18'))
  })

  it('a chapter that was only opened is no place anybody has come to', () => {
    const opened = { ...place('20'), glance: true }
    expect(joined(place('3', 5), opened)).toEqual({ place: place('3', 5), further: [] })
    expect(joined(opened, place('3', 5))).toEqual({ place: place('3', 5), further: ['a'] })
    expect(joined(opened, { ...place('21'), glance: true }).place).toEqual({ ...place('21'), glance: true })
  })

  it('and its places are found when the chapters have other keys here', () => {
    const own = library([work('a', { chapters: [chapter(1, { key: 'one' }), chapter(2, { key: 'two' })] })])
    const other = library([work('a', { chapters: upTo(2) })], { progress: { a: { ...place('1'), other: spot('2') } as Progress } })
    expect(join(own, other).library.progress.a).toEqual({ ...place('one'), other: spot('two') })
  })

  it('two bookmarks on one long page stay two', () => {
    const at = (id: string, share?: number) => ({ ...mark(id, '2', 1), ...(share === undefined ? {} : { share }) }) as Bookmark
    const marks = (...list: Bookmark[]) => library([work('a')], { bookmarks: { a: list } })
    expect(join(marks(at('m1', 0.2)), marks(at('m2', 0.7), at('m3', 0.2))).library.bookmarks.a.map(({ id }) => id)).toEqual(['m1', 'm2'])
    // As it is now: one for each page, whichever copy of the chapter was open.
    expect(join(marks(at('m1')), marks({ ...at('m2'), variant: 'Color' })).library.bookmarks.a.map(({ id }) => id)).toEqual(['m1'])
  })

  it('a work that is read on another site by now gets no chapters of the old one', () => {
    const moved = onSite('b', 'https://inkwell.example/title/b', 5)
    const own = library([{ ...moved, web: { ...moved.web!, sourceId: 'inkwell' } }], { progress: { b: place('4') } })
    const { series, progress, read } = join(own, library([onSite('b', 'https://hazelwood.example/manga/b/', 7)], { progress: { b: place('6') }, read: { b: ['6'] } })).library
    expect(series[0].chapters).toEqual(own.series[0].chapters)
    expect([progress.b.chapterKey, read.b]).toEqual(['6', ['6']])
  })
})

describe('the same work under another name in the library', () => {
  it('is known by its address on the site, also when the site has moved', () => {
    const own = library([onSite('new', 'https://hazelwood-old.example/manga/b/', 10)], { progress: { new: place('4') } })
    const { library: now, ids, added } = join(own, FULL)
    expect(now.series.map(({ id }) => id)).toEqual(['new', 'a'])
    expect(ids.get('b')).toBe('new')
    expect(added).toEqual(['a'])
    expect(now.progress.new).toMatchObject({ chapterKey: '9', page: 2, share: 0.4 })
    expect(now.read.new).toEqual(['8'])
    // A work of that address on another site is another work.
    const elsewhere = onSite('m', 'https://northwind.example/manga/b/', 3)
    expect(join(library([{ ...elsewhere, web: { ...elsewhere.web!, sourceId: 'northwind' } }]), FULL).library.series).toHaveLength(3)
  })

  it('is known by its folder; its chapters keep the keys they have here', () => {
    const own = library([work('fresh', { title: 'Renamed', rootPath: 'd:/manga/A/', chapters: [chapter(1, { key: 'one' }), ...upTo(5, 2)] })])
    const other = library([work('A', { rootPath: 'D:\\Manga\\A', preferredVariants: { 1: 'Color' } })], { progress: { A: place('1', 6) }, read: { A: ['1', '4'] }, bookmarks: { A: [mark('m', '1', 2)] } })
    const { library: now, ids } = join(own, other)
    expect(now.series).toHaveLength(1)
    expect(now.series[0]).toMatchObject({ id: 'fresh', title: 'Renamed', preferredVariants: { one: 'Color' } })
    expect([now.progress.fresh.chapterKey, now.read.fresh, now.bookmarks.fresh[0].chapterKey, ids.get('A')]).toEqual(['one', ['one', '4'], 'one', 'fresh'])
  })

  it('is known by its files when it is made of single ones', () => {
    const loose = (id: string, folder: string, names: string[]): Series => work(id, {
      title: id, rootPath: folder, downloadSource: { folder, layout: 'flat', name: id }, chapters: names.map((name, index) => chapter(index + 1, { file: name, absolutePath: `${folder}\\${name}` }))
    })
    const own = library([loose('one', 'D:\\Files', ['A 1.cbz', 'A 2.cbz'])])
    expect(join(own, library([loose('two', 'D:\\Files', ['A 1.cbz', 'A 2.cbz'])])).library.series).toHaveLength(1)
    // Another work beside it in the same folder.
    expect(join(own, library([loose('two', 'D:\\Files', ['B 1.cbz'])])).library.series).toHaveLength(2)
  })

  it('is known by its name only when its folder is not on this PC', () => {
    const own = library([work('here', { title: 'Berserk', rootPath: 'E:\\Books\\Berserk', chapters: upTo(20) })])
    const other = (extra: Partial<Series> = {}): Library => library([work('there', { title: 'Alias', aliases: ['BERSERK!'], rootPath: 'F:\\Old\\Berserk', chapters: upTo(18), ...extra })], { progress: { there: place('17') } })
    const joined = join(own, other(), ['there'])
    expect(joined.library.series).toHaveLength(1)
    expect(joined.library.progress.here.chapterKey).toBe('17')
    // Its folder is here: these are two works of one name.
    expect(join(own, other()).library.series).toHaveLength(2)
    // A novel of that name, and one whose chapters are not the same.
    expect(join(own, other({ chapters: upTo(18).map((entry) => ({ ...entry, kind: 'text' as const, file: `Berserk.epub#${entry.key}` })) }), ['there']).library.series).toHaveLength(2)
    expect(join(own, other({ chapters: upTo(300, 200) }), ['there']).library.series).toHaveLength(2)
    // Two of that name here: nobody can say which.
    expect(join(library([...own.series, work('second', { title: 'Berserk', chapters: upTo(20) })]), other(), ['there']).library.series).toHaveLength(3)
  })
})

describe('chapters only the backup knows', () => {
  it('wait until their files come back, with all that belongs to them', () => {
    const own = library([work('a', { chapters: upTo(3) })], { progress: { a: place('3') } })
    const other = library([work('a', { chapters: [...upTo(4), chapter(5, { pageCount: 20, absolutePath: 'D:\\Manga\\a\\ch5.cbz' }), chapter(6, { absolutePath: 'X:\\Elsewhere\\ch6.cbz' })] })], { progress: { a: place('5', 12) }, read: { a: ['4', '6'] } })
    const { library: now, further } = join(own, other)
    expect(now.series[0].chapters).toHaveLength(3)
    expect(now.series[0].away?.map(({ key, pageCount, absolutePath }) => [key, pageCount, absolutePath])).toEqual([['4', undefined, undefined], ['5', 20, undefined]])
    expect(now.progress.a).toMatchObject({ chapterKey: '5', page: 12 })
    expect(further).toEqual(['a'])
    expect(now.read.a).toEqual(['4', '6'])
  })

  it('stand in their place when they are of a site', () => {
    const own = onSite('b', 'https://hazelwood.example/manga/b/', 6)
    const without = { ...own, chapters: own.chapters.filter(({ key }) => key !== '3') }
    const other = library([onSite('b', 'https://hazelwood.example/manga/b/', 4)], { progress: { b: place('3', 5) } })
    const { library: now } = join(library([without]), other)
    expect(now.series[0].chapters.map(({ key }) => key)).toEqual(['1', '2', '3', '4', '5', '6'])
    expect(now.progress.b.chapterKey).toBe('3')
  })

  it('bring along what was learned of a chapter both have', () => {
    const enlarged = { name: 'upscaled', file: 'Chapter 2', kind: 'images' as const, absolutePath: 'D:\\Up\\Chapter 2', pageCount: 30 }
    const other = library([work('a', { chapters: [chapter(1, { pageCount: 18, widePages: [4] }), chapter(2, { variants: [enlarged] }), ...upTo(5, 3)] })])
    const { series } = join(library([work('a', { chapters: [chapter(1, { pageCount: 19 }), ...upTo(5, 2)] })]), other).library
    // Counted here, so counted right.
    expect(series[0].chapters[0]).toMatchObject({ pageCount: 19 })
    expect(series[0].chapters[0].widePages).toBeUndefined()
    expect(series[0].chapters[1].variants).toEqual([enlarged])
    // But no edition that nobody could open.
    const without = joinLibraries(library([work('a')]), other, { gone: new Set([enlarged.absolutePath]), now: NOW })
    expect(without.library.series[0].chapters[1].variants).toEqual([])
  })
})

describe('choices for a work both know', () => {
  const chosen: Partial<Series> = { readingDirection: 'ltr', spreadOffset: true, volumeMap: [3, 2], volumeMapSource: 'manual', view: { mode: 'vertical' }, workKind: { kind: 'manhwa', from: 'you' }, aliases: ['Other'], customCovers: { 1: 'old_v1_aaaaaaaaaa.jpg', 2: 'old_v2_bbbbbbbbbb.jpg' }, editions: [{ name: 'Color', path: 'D:\\Color' }] }

  it('come from the backup where nothing was chosen here', () => {
    const own = library([work('new', { rootPath: 'D:\\Manga\\a', volumeMap: [10], volumeMapSource: 'known', workKind: { kind: 'manga', from: 'site' }, customCovers: { 1: 'new_v1_cccccccccc.jpg' }, aliases: ['Mine'] })])
    const [now] = join(own, library([work('a', chosen)])).library.series
    expect(now).toMatchObject({ readingDirection: 'ltr', spreadOffset: true, volumeMap: [3, 2], volumeMapSource: 'manual', view: { mode: 'vertical' }, workKind: { kind: 'manhwa', from: 'you' }, aliases: ['Mine', 'Other'], editions: chosen.editions })
    // A cover that is here stays, the gap is filled.
    expect(now.customCovers).toEqual({ 1: 'new_v1_cccccccccc.jpg', 2: 'old_v2_bbbbbbbbbb.jpg' })
  })

  it('stay as they are when it is the very same entry, only older', () => {
    const [now] = join(library([work('a')]), library([work('a', chosen)])).library.series
    expect(now).toMatchObject({ readingDirection: 'rtl', spreadOffset: false })
    // Nobody ever chose against these.
    expect(now).toMatchObject({ view: { mode: 'vertical' }, workKind: { kind: 'manhwa', from: 'you' } })
  })

  it('a second folder is one of the work here as well when it is on this PC', () => {
    const theirs = work('a', { folders: ['D:\\More\\a', 'Q:\\Gone\\a'], chapters: [...upTo(5), chapter(6, { absolutePath: 'D:\\More\\a\\ch6.cbz' }), chapter(7, { absolutePath: 'Q:\\Gone\\a\\ch7.cbz' })] })
    const with2 = (own: Partial<Series>): string[] | undefined => joinLibraries(library([work('a', own)]), library([theirs]), { gone: new Set(['Q:\\Gone\\a\\ch7.cbz']), now: NOW }).library.series[0].folders
    expect(with2({})).toEqual(['D:\\More\\a'])
    expect(with2({ folders: ['E:\\Third'] })).toEqual(['E:\\Third', 'D:\\More\\a'])
    expect(with2({ folders: ['d:\\more\\A'] })).toEqual(['d:\\more\\A'])
    // Its own folder is looked at anyway.
    expect(with2({ rootPath: 'D:\\More' })).toBeUndefined()
  })

  it('a split typed here is not replaced by another typed one', () => {
    const own = library([work('a', { volumeMap: [5], volumeMapSource: 'manual' })])
    expect(join(own, library([work('a', chosen)])).library.series[0].volumeMap).toEqual([5])
  })
})

describe('nothing is ever lost', () => {
  /** The same numbers for the same seed. */
  const dice = (seed: number) => () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff }

  it('whatever the two libraries hold, and in whichever order they come together', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const roll = dice(seed)
      const some = (most: number): number => Math.floor(roll() * most)
      const made = (): Library => {
        const series = Array.from({ length: some(5) }, () => {
          const id = `w${some(6)}`
          const last = 1 + some(12)
          return roll() < 0.4 ? onSite(id, `https://hazelwood.${roll() < 0.5 ? 'online' : 'org'}/manga/${some(4)}/`, last) : work(id, { rootPath: `D:\\Manga\\${some(5)}`, title: `T${some(3)}`, chapters: upTo(last) })
        }).filter((entry, index, all) => all.findIndex((other) => other.id === entry.id || (entry.web ? other.web?.url === entry.web.url : !other.web && other.rootPath === entry.rootPath)) === index)
        const of = <T,>(make: (entry: Series) => T): Record<string, T> => Object.fromEntries(series.filter(() => roll() < 0.7).map((entry) => [entry.id, make(entry)]))
        const key = (entry: Series): string => entry.chapters[some(entry.chapters.length)].key
        return library(series, {
          progress: of((entry) => place(key(entry), 1 + some(20), { updatedAt: 1 + some(999) })), read: of((entry) => [...new Set([key(entry), key(entry)])]),
          bookmarks: of((entry) => [mark(`b${some(1e6)}`, key(entry), 1 + some(9))]), followed: Array.from({ length: some(3) }, (_, index) => ({ sourceId: 'hazelwood' as const, url: `https://hazelwood.example/manga/f${some(4)}${index}/`, title: 'F', thumbnail: null, followedAt: some(99) }))
        })
      }
      const own = made()
      const other = made()
      const lost = new Set(other.series.filter(() => roll() < 0.3).map(({ id }) => id))
      const { library: now, ids } = joinLibraries(own, other, { lost, now: NOW })
      expect(lostBy(own, now), `seed ${seed}`).toBeNull()
      // Every work of the backup has its place now, each one its own.
      expect(new Set(ids.values()).size, `seed ${seed}`).toBe(other.series.length)
      for (const { id } of other.series) {
        const mine = ids.get(id)!
        expect(now.series.some((entry) => entry.id === mine), `seed ${seed}`).toBe(true)
        expect(now.read[mine]?.length ?? 0, `seed ${seed}`).toBeGreaterThanOrEqual(other.read[id]?.length ?? 0)
        expect((now.bookmarks[mine] ?? []).length, `seed ${seed}`).toBeGreaterThanOrEqual(other.bookmarks[id]?.length ?? 0)
        if (other.progress[id] && !own.read[mine]) expect(now.progress[mine], `seed ${seed}`).toBeDefined()
      }
      const again = joinLibraries(now, other, { lost, now: NOW })
      expect(again.added, `seed ${seed}`).toEqual([])
      expect(again.library, `seed ${seed}`).toEqual(now)
    }
  })

  it('and a result with less in it is recognised', () => {
    expect(lostBy(FULL, FULL)).toBeNull()
    expect(lostBy(FULL, { ...FULL, series: FULL.series.slice(1) })).toMatch(/work/i)
    expect(lostBy(FULL, { ...FULL, series: FULL.series.map((entry) => ({ ...entry, chapters: entry.chapters.slice(1) })) })).toMatch(/chapter/i)
    expect(lostBy(FULL, { ...FULL, read: { ...FULL.read, a: ['1'] } })).toMatch(/read/i)
    expect(lostBy(FULL, { ...FULL, bookmarks: {} })).toMatch(/bookmark/i)
    expect(lostBy(FULL, { ...FULL, followed: [] })).toMatch(/follow/i)
    expect(lostBy(FULL, { ...FULL, progress: {} })).toMatch(/place/i)
  })
})
