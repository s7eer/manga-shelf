/** What a library must survive besides damage: another version, a mistake noticed late, and going back. */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { CarriedFields } from '../src/main/library-carry'
import { inspectStoredLibrary, LibraryStore, NewerLibraryError, normalizeLibrary, parseStoredLibrary, prepareLibraryForSave } from '../src/main/library-store'
import { withMovedSites } from '../src/shared/site-moves'
import { emptyLibrary, type Library, type Series } from '../src/shared/types'

const dirs: string[] = []
const fresh = (): string => { const dir = mkdtempSync(join(tmpdir(), 'manga-safety-')); dirs.push(dir); return dir }
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })

const series = (id: string, chapters = 1, extra: Partial<Series> = {}): Series => ({
  id, title: `Work ${id}`, rootPath: `C:\\books\\${id}`, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1,
  chapters: Array.from({ length: chapters }, (_, index) => ({ key: String(index + 1), number: index + 1, label: `Chapter ${index + 1}`, file: `ch${index + 1}.cbz`, kind: 'zip' as const, variants: [] })), ...extra
})
const library = (...works: Series[]): Library => ({ ...emptyLibrary(), series: works })
const saved = (dir: string, name = 'library.json') => JSON.parse(readFileSync(join(dir, name), 'utf8'))
const names = (dir: string, start: string): string[] => readdirSync(dir).filter((name) => name.startsWith(start)).sort()

describe('data of a newer version', () => {
  const newer = {
    version: 1, generation: 5, seriesCount: 1, savedAt: 9,
    collections: [{ name: 'To read', works: ['s1'] }], novelPrefs: { size: 18, theme: 'night' },
    readerPrefs: { mode: 'spread', fit: 'height', zoom: 1, columns: 2 },
    series: [{
      ...series('s1', 2), mood: 'dark', workKind: { kind: 'picture-book', from: 'you' }, web: undefined,
      chapters: [
        { key: '1', number: 1, label: 'Chapter 1', file: 'ch1.cbz', kind: 'zip', season: 2, variants: [{ name: 'colour', file: 'ch1-colour.cbz', kind: 'zip', madeBy: 'me' }] },
        { key: '2', number: 2, label: 'Chapter 2', file: 'ch2.mp3', kind: 'audio', variants: [] }
      ]
    }],
    progress: {}, read: {}, bookmarks: { s1: [{ id: 'b', chapterKey: '1', page: 2, variant: null, createdAt: 1, note: 'here' }] },
    followed: [{ sourceId: 'site-of-tomorrow', url: 'https://tomorrow.com/x', title: 'X', thumbnail: null, followedAt: 1, seen: ['4'] }]
  }

  it('is still there after this version has loaded, changed and saved the library', async () => {
    const dir = fresh()
    writeFileSync(join(dir, 'library.json'), JSON.stringify(newer))
    const store = new LibraryStore(dir)
    const loaded = store.load().library
    // The window knows nothing of them.
    expect('collections' in loaded || 'mood' in loaded.series[0]).toBe(false)
    loaded.series[0].title = 'Another title'
    loaded.series[0].chapters.reverse()
    loaded.series.push(series('s2'))
    await store.save(prepareLibraryForSave(structuredClone(loaded)))
    const now = saved(dir)
    expect(now).toMatchObject({ version: 1, collections: newer.collections, novelPrefs: newer.novelPrefs, readerPrefs: { columns: 2 } })
    expect(now.series[0]).toMatchObject({ title: 'Another title', mood: 'dark', workKind: { kind: 'picture-book', from: 'you' } })
    expect(now.series[0].chapters[1]).toMatchObject({ season: 2, variants: [{ madeBy: 'me' }] })
    expect(now.series[0].chapters[0]).toMatchObject({ file: 'ch2.mp3', kind: 'audio' })
    expect(now.series[1]).not.toHaveProperty('mood')
    expect(now.bookmarks.s1[0].note).toBe('here')
    // A site this version does not have counts like one that was removed.
    expect(now.followed[0]).toMatchObject({ sourceId: 'site-of-tomorrow', seen: ['4'] })
    // And through the next start as well.
    const again = new LibraryStore(dir)
    await again.save(prepareLibraryForSave(again.load().library))
    expect(saved(dir)).toMatchObject({ collections: newer.collections, series: [{ mood: 'dark' }, {}] })
  })

  it('gives way to what this version sets itself, and goes with a removed work', async () => {
    const dir = fresh()
    writeFileSync(join(dir, 'library.json'), JSON.stringify(newer))
    const store = new LibraryStore(dir)
    const loaded = store.load().library
    loaded.series[0].workKind = { kind: 'manga', from: 'you' }
    await store.save(loaded)
    expect(saved(dir).series[0].workKind).toEqual({ kind: 'manga', from: 'you' })
    loaded.series = [series('s2')]
    await store.save(loaded)
    expect(JSON.stringify(saved(dir).series)).not.toContain('dark')
  })

  it('stays with a chapter whose file was replaced, but for the kind of the old file', async () => {
    const dir = fresh()
    writeFileSync(join(dir, 'library.json'), JSON.stringify({ ...newer, series: [{ ...newer.series[0], chapters: [{ ...newer.series[0].chapters[1], season: 3 }] }] }))
    const store = new LibraryStore(dir)
    const loaded = store.load().library
    loaded.series[0].chapters = [{ key: '2', number: 2, label: 'Chapter 2', file: 'ch2.cbz', kind: 'zip', variants: [] }]
    await store.save(loaded)
    expect(saved(dir).series[0].chapters[0]).toMatchObject({ file: 'ch2.cbz', kind: 'zip', season: 3 })
  })

  it('stays with a followed work whose site has another address now', async () => {
    const dir = fresh()
    const work = { sourceId: 'hazelwood', url: 'https://hazelwood.example/manga/a/', title: 'A', thumbnail: null, followedAt: 1, seen: ['4'], group: 'For the summer' }
    writeFileSync(join(dir, 'library.json'), JSON.stringify({ ...newer, followed: [{ ...work, url: 'https://hazelwood.example/manga/b/', group: 'Another' }, work] }))
    const store = new LibraryStore(dir)
    await store.save(withMovedSites(store.load().library, [{ id: 'hazelwood', baseUrl: 'https://hazelwood.new', former: ['https://hazelwood.example'] }]))
    expect(saved(dir).followed.map((entry: { url: string; group: string }) => [entry.url, entry.group])).toEqual([['https://hazelwood.new/manga/b/', 'Another'], ['https://hazelwood.new/manga/a/', 'For the summer']])
  })

  it('is only kept within limits: never too large, never too deep, never reaching into the object', async () => {
    const dir = fresh()
    const text = JSON.stringify({ ...newer, huge: 'x'.repeat(2 * 1024 * 1024), small: 1 }).replace('"small":1', `"small":1,"__proto__":{"polluted":true},"deep":${'['.repeat(5000)}${']'.repeat(5000)}`)
    writeFileSync(join(dir, 'library.json'), text)
    const store = new LibraryStore(dir)
    await store.save(store.load().library)
    const now = saved(dir)
    expect(now.small).toBe(1)
    expect(['huge', 'deep'].filter((name) => name in now)).toEqual([])
    expect(readFileSync(join(dir, 'library.json'), 'utf8')).not.toContain('polluted')
  })

  it('tells what a chapter is by its file when an older version dropped the word for it', () => {
    const kinds = (files: string[]) => normalizeLibrary({ series: [{ ...series('s1'), chapters: files.map((file, index) => ({ key: String(index), number: index, label: file, file, variants: [{ name: 'other', file }] })) }] }).series[0].chapters.map((chapter) => [chapter.kind, chapter.variants[0].kind])
    expect(kinds(['Book.epub#12', 'My #1 story.txt#3', 'ch1.cbz', 'ch2.zip', 'ch3.pdf', 'Chapter 4', 'https://site.com/chapter-1.zip'])).toEqual([
      ['text', 'text'], ['text', 'text'], ['zip', 'zip'], ['zip', 'zip'], [undefined, undefined], [undefined, undefined], [undefined, undefined]
    ])
  })
})

describe('new words and shapes in fields this version knows', () => {
  const chapters = [1, 2, 3].map((number) => ({ key: String(number), number, label: `Chapter ${number}`, file: `ch${number}.cbz`, kind: 'zip', variants: [] as object[] }))
  const base = {
    version: 1, generation: 50, seriesCount: 2, savedAt: 5000, read: { a: ['1'] }, bookmarks: {}, followed: [], readerPrefs: { mode: 'single', fit: 'height', zoom: 1 },
    progress: { a: { chapterKey: '2', page: 7, variant: null, updatedAt: 5 } } as object,
    series: ['a', 'b'].map((id) => ({ id, title: `Work ${id}`, rootPath: `C:\\books\\${id}`, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, chapters: structuredClone(chapters) }))
  }
  const withWork = (extra: object, more: object = {}) => ({ ...base, ...more, series: [{ ...base.series[0], ...extra }, base.series[1]] })
  const withChapter = (extra: object) => withWork({ chapters: [chapters[0], { ...chapters[1], ...extra }, chapters[2]] })
  /** The newer library, and beside it only what is weeks old. */
  const opened = (newer: object) => {
    const dir = fresh()
    const old = JSON.stringify({ ...base, generation: 3, savedAt: 100, seriesCount: 1, series: [base.series[1]], progress: {}, read: {} })
    for (const name of ['library.json', 'library.json.bak', 'library.json.bak2']) writeFileSync(join(dir, name), JSON.stringify(newer))
    for (const name of ['library.before-1.10.0.json', 'library.day-2026-12-01.json']) writeFileSync(join(dir, name), old)
    const store = new LibraryStore(dir)
    return { dir, store, loaded: store.load() }
  }
  const cases: [string, object, (now: any) => unknown, unknown][] = [
    ['another source of a volume split', withWork({ volumeMap: [2, 1], volumeMapSource: 'anilist' }), (now) => now.series[0].volumeMapSource, 'anilist'],
    ['another reading direction', withWork({ readingDirection: 'vertical' }), (now) => now.series[0].readingDirection, 'vertical'],
    ['a switch that became a choice', withWork({ spreadOffset: 'auto' }), (now) => now.series[0].spreadOffset, 'auto'],
    ['a list that became a table', withWork({ volumeMap: { volumes: [1, 2] } }), (now) => now.series[0].volumeMap, { volumes: [1, 2] }],
    ['more about what a work is', withWork({ workKind: { kind: 'manga', from: 'you', since: 7 } }), (now) => now.series[0].workKind, { kind: 'manga', from: 'you', since: 7 }],
    ['an edition that is no folder', withWork({ editions: [{ name: 'Colour', site: 'https://x.com' }, { name: 'Raw', path: 'D:\\Raw' }] }), (now) => now.series[0].editions.map((edition: { name: string }) => edition.name), ['Colour', 'Raw']],
    ['a chapter without a file', withChapter({ file: undefined, missing: true }), (now) => now.series[0].chapters.map((chapter: { missing?: boolean }) => chapter.missing === true), [false, true, false]],
    ['an edition of a chapter without a file', withChapter({ variants: [{ name: 'audio', stream: 'x' }] }), (now) => now.series[0].chapters[1].variants, [{ name: 'audio', stream: 'x' }]],
    ['a work without a folder', withWork({ rootPath: undefined, stream: 'x' }), (now) => now.series.map((work: { stream?: string }) => work.stream), ['x', undefined]],
    ['a bookmark without a page', { ...base, bookmarks: { a: [{ id: 'x', chapterKey: '1', line: 40 }, { id: 'y', chapterKey: '1', page: 2, variant: null, createdAt: 1 }] } }, (now) => now.bookmarks.a.map((entry: { id: string }) => entry.id), ['x', 'y']],
    ['another way to follow', { ...base, followed: [{ feed: 'https://x.com/rss' }] }, (now) => now.followed, [{ feed: 'https://x.com/rss' }]],
    ['another mode of the reader', { ...base, readerPrefs: { mode: 'panels', fit: 'height', zoom: 1 } }, (now) => now.readerPrefs.mode, 'panels'],
    ['a place with more to it', { ...base, progress: { a: { chapterKey: '2', page: 7, variant: null, updatedAt: 5, line: 40 } } }, (now) => now.progress.a.line, 40],
    ['places as a list', { ...base, progress: [{ id: 'a' }] }, (now) => now.progress, [{ id: 'a' }]],
    ['a time as text', { ...base, savedAt: '2027-01-01T00:00:00Z' }, (now) => typeof now.savedAt, 'number']
  ]
  it.each(cases)('are no damage: %s', async (_name, newer, look, value) => {
    const { dir, store, loaded } = opened(newer)
    expect(loaded.recovery).toBeUndefined()
    expect(loaded.recovered).toBe(false)
    expect(loaded.library.series.map((work) => work.id)).toContain('b')
    expect(names(dir, 'library.json.corrupt')).toEqual([])
    // This version changes something else, and what it did not understand is still there.
    loaded.library.series.at(-1)!.title = 'Another title'
    await store.save(prepareLibraryForSave(structuredClone(loaded.library)))
    const now = saved(dir)
    expect(now.series.find((work: Series) => work.id === 'b').title).toBe('Another title')
    expect(look(now)).toEqual(value)
    // Also after the next start, and nothing piles up.
    const again = new LibraryStore(dir)
    await again.save(prepareLibraryForSave(structuredClone(again.load().library)))
    expect(look(saved(dir))).toEqual(value)
    expect(saved(dir).series).toHaveLength(2)
  })

  it('give way to what the person sets in this version', async () => {
    const { dir, store, loaded } = opened(withWork({ readingDirection: 'vertical', volumeMap: { volumes: [1, 2] } }))
    loaded.library.series[0].readingDirection = 'ltr'
    loaded.library.series[0].volumeMap = [3]
    loaded.library.progress.a = { chapterKey: '3', page: 1, variant: null, updatedAt: 9 }
    await store.save(prepareLibraryForSave(structuredClone(loaded.library)))
    expect(saved(dir).series[0]).toMatchObject({ readingDirection: 'ltr', volumeMap: [3] })
    expect(saved(dir).progress.a).toEqual({ chapterKey: '3', page: 1, variant: null, updatedAt: 9 })
  })

  it('that hide a work or a chapter are named, and the shelf can still be emptied', async () => {
    const { dir, store, loaded } = opened(withWork({ rootPath: undefined, stream: 'x' }))
    expect(loaded.library.series.map((work) => work.id)).toEqual(['b'])
    expect(loaded.notice).toMatch(/could not be read by this version and was skipped \(a series was incomplete\).*stays in the file/)
    await expect(store.save(emptyLibrary())).rejects.toThrow(/empty library/)
    await store.save(emptyLibrary(), { allowEmpty: true })
    const next = new LibraryStore(dir)
    expect(next.load().recovery).toBeUndefined()
    expect(next.load().library.series).toEqual([])
    // An empty shelf can be saved again, and the work is still in the file for the version that knows it.
    await next.save(emptyLibrary())
    expect(saved(dir).series).toMatchObject([{ id: 'a', stream: 'x' }])
  })

  it('say nothing when all of the library is shown', () => {
    expect(opened(withWork({ volumeMapSource: 'anilist', readingDirection: 'vertical' })).loaded.notice).toBeUndefined()
  })

  it('cost a library of this version nothing: there is nothing to put back', () => {
    const own = { ...library(series('s1', 3, { volumeMap: [2, 1], volumeMapSource: 'known', aliases: ['One'], customCovers: { 1: 'a.jpg' }, workKind: { kind: 'manga', from: 'you' } })), read: { s1: ['1'] }, progress: { s1: { chapterKey: '1', page: 2, share: 0.5, variant: null, updatedAt: 1 } } }
    own.series[0].chapters[1].number = Number.NaN
    own.series[0].chapters[2].widePages = [3]
    const raw = JSON.parse(JSON.stringify({ ...own, generation: 1, savedAt: 1, seriesCount: 1 }))
    const read = inspectStoredLibrary(raw)
    expect(read.ok && new CarriedFields(raw, read.value.library, read.value.became).size).toBe(0)
  })
})

describe('a whole library with something wrong in its frame', () => {
  const text = (count: number, extra: object = {}) => JSON.stringify({ ...library(series('s1'), series('s2')), generation: 9, savedAt: 5000, seriesCount: count, ...extra })
  const old = JSON.stringify({ ...library(series('s1')), generation: 2, savedAt: 1000, seriesCount: 1 })

  it('never gives way to a copy of another day by itself: the person is asked', () => {
    const dir = fresh()
    writeFileSync(join(dir, 'library.json'), text(5))
    writeFileSync(join(dir, 'library.before-1.10.0.json'), old)
    // Also when somebody checks again, or starts the app once more.
    for (let start = 0; start < 3; start++) {
      const loaded = new LibraryStore(dir).load()
      expect(loaded.recovery).toMatchObject({ blocked: true, olderCopies: true })
      expect(loaded.library.series).toEqual([])
    }
    const store = new LibraryStore(dir)
    store.load()
    const [copy] = store.listCopies()
    store.goBackTo(copy.id)
    expect(store.loadForWindow().library.series.map((work) => work.id)).toEqual(['s1'])
    expect(names(dir, 'library.replaced-').map((name) => readFileSync(join(dir, name), 'utf8'))).toEqual([text(5)])
  })
  it('still takes the state from a moment ago', () => {
    const dir = fresh()
    writeFileSync(join(dir, 'library.json'), text(5))
    writeFileSync(join(dir, 'library.json.bak'), text(2))
    expect(new LibraryStore(dir).load()).toMatchObject({ recovered: true, library: { series: [{ id: 's1' }, { id: 's2' }] } })
  })
  it('that was cut off is brought back from any copy there is', () => {
    const dir = fresh()
    writeFileSync(join(dir, 'library.json'), text(2).slice(0, 300))
    writeFileSync(join(dir, 'library.day-2026-12-01.json'), old)
    expect(new LibraryStore(dir).load()).toMatchObject({ recovered: true, library: { series: [{ id: 's1' }] } })
  })
})

describe('a library only a newer version can read', () => {
  const text = JSON.stringify({ ...library(series('s1')), version: 2, seriesCount: 1 })
  it('is not called damaged, stays where it is and is never written over', async () => {
    const dir = fresh()
    for (const name of ['library.json', 'library.json.bak']) writeFileSync(join(dir, name), text)
    const store = new LibraryStore(dir)
    const loaded = store.load()
    expect(loaded.recovery).toMatchObject({ blocked: true, newer: true })
    expect(loaded.recovery?.message).toMatch(/saved by a newer Manga Shelf/)
    expect(loaded.recovery?.message).not.toMatch(/damaged/)
    await expect(store.save(library(series('s2')))).rejects.toThrow(/newer Manga Shelf/)
    expect(() => store.saveSync(library(series('s2')))).toThrow(/newer Manga Shelf/)
    expect(() => store.startEmpty()).toThrow()
    expect(readdirSync(dir).sort()).toEqual(['library.json', 'library.json.bak'])
    expect(readFileSync(join(dir, 'library.json'), 'utf8')).toBe(text)
  })
  it('is not replaced by older data when only its copy is left', () => {
    const dir = fresh()
    writeFileSync(join(dir, 'library.json'), '{"version":2,"ser')
    writeFileSync(join(dir, 'library.json.bak'), text)
    writeFileSync(join(dir, 'library.day-2026-12-01.json'), JSON.stringify(library(series('old'))))
    expect(new LibraryStore(dir).load().recovery?.newer).toBe(true)
    expect(() => parseStoredLibrary(text)).toThrow(NewerLibraryError)
  })
  it('can be put aside for an older copy, and is kept whole', () => {
    const dir = fresh()
    writeFileSync(join(dir, 'library.json'), text)
    writeFileSync(join(dir, 'library.before-2.0.0.json'), JSON.stringify({ ...library(series('s1', 3)), generation: 7, savedAt: 1000 }))
    const store = new LibraryStore(dir)
    store.load()
    const [copy] = store.listCopies()
    expect(copy).toMatchObject({ savedAt: 1000, works: 1, chapters: 3, why: 'update' })
    store.goBackTo(copy.id)
    expect(store.load().recovery).toBeUndefined()
    expect(store.load().library.series[0].chapters).toHaveLength(3)
    expect(readFileSync(join(dir, names(dir, 'library.replaced-')[0]), 'utf8')).toBe(text)
  })
})

describe('copies of the library', () => {
  const DAY = 24 * 60 * 60_000
  /** A store in a time of its own. */
  const inTime = (dir: string, start = Date.now()) => {
    const clock = { now: start }
    const store = new LibraryStore(dir, { now: () => clock.now, appVersion: '1.9.4' })
    /** Files get their time from the disk: the newest copy is set back by hand. */
    const later = (ms: number) => {
      clock.now += ms
      for (const name of readdirSync(dir)) { const at = statSync(join(dir, name)).mtimeMs / 1000 - ms / 1000; utimesSync(join(dir, name), at, at) }
      clock.now -= ms
    }
    return { clock, store, later }
  }
  const pagesIn = (dir: string): number[] => names(dir, 'library.json.bak').map((name) => saved(dir, name).progress.s1?.page ?? 0)

  it('still hold the state from before an evening of reading', async () => {
    const dir = fresh()
    writeFileSync(join(dir, 'library.json'), JSON.stringify(library(series('s1'))))
    const store = new LibraryStore(dir)
    const loaded = store.load().library
    for (let page = 1; page <= 12; page++) { loaded.progress.s1 = { chapterKey: '1', page, variant: null, updatedAt: page }; await store.save(loaded) }
    expect(saved(dir).progress.s1.page).toBe(12)
    expect(Math.min(...pagesIn(dir))).toBe(0)
  })

  it('move on after ten minutes, and always before a work is taken out', async () => {
    const dir = fresh()
    const { store, later } = inTime(dir)
    const now = library(series('s1'), series('s2'))
    const read = async (page: number) => { now.progress.s1 = { chapterKey: '1', page, variant: null, updatedAt: page }; await store.save(now) }
    await read(1); await read(2); await read(3)
    expect(pagesIn(dir)).toEqual([1])
    later(11 * 60_000)
    await read(4); await read(5)
    expect(pagesIn(dir)).toEqual([3, 1])
    now.series.pop()
    await store.save(now)
    expect(saved(dir, 'library.json.bak').series).toHaveLength(2)
    expect(pagesIn(dir)).toEqual([5, 3, 1])
    // A clock that was set back does not stop them.
    for (const name of names(dir, 'library.json.bak')) utimesSync(join(dir, name), Date.now() / 1000 + 90_000, Date.now() / 1000 + 90_000)
    await read(9)
    expect(pagesIn(dir)[0]).toBe(5)
  })

  it('are kept one for each day, for two weeks of use', async () => {
    const dir = fresh()
    const { store, clock } = inTime(dir, new Date(2026, 11, 1, 12).getTime())
    const now = library(series('s1'))
    for (let day = 1; day <= 16; day++) {
      for (const page of [1, 2]) { now.progress.s1 = { chapterKey: '1', page: day * 10 + page, variant: null, updatedAt: 1 }; await store.save(now) }
      clock.now += DAY
    }
    const days = names(dir, 'library.day-')
    expect(days).toHaveLength(14)
    expect(days.at(-1)).toBe('library.day-2026-12-16.json')
    // Each is the library as it was before that day began.
    expect(saved(dir, 'library.day-2026-12-16.json').progress.s1.page).toBe(152)
  })

  it('do not repeat a day on which nothing had changed', async () => {
    const dir = fresh()
    const { store, clock } = inTime(dir)
    await store.save(library(series('s1')))
    await store.save(library(series('s1', 2)))
    const [first] = names(dir, 'library.day-')
    // The state of that copy comes back to the main file, and the next day begins with it.
    writeFileSync(join(dir, 'library.json'), readFileSync(join(dir, first)))
    clock.now += DAY
    const later = new LibraryStore(dir, { now: () => clock.now })
    later.load()
    await later.save(library(series('s1', 3)))
    expect(names(dir, 'library.day-')).toEqual([first])
  })

  it('bring the library back when the main file and all rolling copies are damaged', async () => {
    const dir = fresh()
    const store = new LibraryStore(dir)
    await store.save(library(series('s1')))
    await store.save(library(series('s1'), series('s2')))
    for (const name of ['library.json', ...names(dir, 'library.json.bak')]) writeFileSync(join(dir, name), '{"version":1,"ser')
    const loaded = new LibraryStore(dir).load()
    expect(loaded.recovered).toBe(true)
    expect(loaded.library.series.map((entry) => entry.id)).toEqual(['s1'])
    expect(loaded.notice).toMatch(/backup/)
  })

  it('keep the library as it was before a new version opened it, for the last three versions', () => {
    const dir = fresh()
    writeFileSync(join(dir, 'library.json'), JSON.stringify(library(series('s1'))))
    const before = readFileSync(join(dir, 'library.json'), 'utf8')
    for (const [index, version] of ['1.9.4', '1.9.5', '1.9.5', '1.10.0', '1.11.0'].entries()) {
      new LibraryStore(dir, { appVersion: version }).load()
      const at = Date.now() / 1000 - 100 + index
      if (existsSync(join(dir, `library.before-${version}.json`))) utimesSync(join(dir, `library.before-${version}.json`), at, at)
    }
    expect(names(dir, 'library.before-')).toEqual(['library.before-1.10.0.json', 'library.before-1.11.0.json', 'library.before-1.9.5.json'])
    expect(readFileSync(join(dir, 'library.before-1.11.0.json'), 'utf8')).toBe(before)
  })

  it('never stop a save when they cannot be written', async () => {
    const dir = fresh()
    const store = new LibraryStore(dir)
    await store.save(library(series('s1')))
    // A folder stands where today's copy would go.
    const at = new Date()
    const day = `library.day-${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}.json`
    mkdirSync(join(dir, day))
    await store.save(library(series('s1', 5)))
    expect(saved(dir).series[0].chapters).toHaveLength(5)
  })
})

describe('taking works out', () => {
  it('several in a row keeps the state from before the first of them', async () => {
    const dir = fresh()
    const store = new LibraryStore(dir)
    await store.save(library(series('old')))
    const works = [series('old'), ...Array.from({ length: 10 }, (_, index) => series(`new${index}`, 4))]
    await store.save(library(...structuredClone(works)))
    for (let removed = 0; removed < 5; removed++) { works.pop(); await store.save(library(...structuredClone(works))) }
    expect(Math.max(...store.listCopies().map((copy) => copy.works))).toBe(11)
  })
})

describe('after an evening with a wrong clock', () => {
  it('real days still get their copies, and the wrong ones go first', async () => {
    const dir = fresh()
    const clock = { now: new Date(2036, 0, 1, 20).getTime() }
    const store = new LibraryStore(dir, { now: () => clock.now })
    const use = async (days: number) => { for (let day = 0; day < days; day++) { await store.save(library(series('s1', ++count))); clock.now += 24 * 60 * 60_000 } }
    let count = 0
    await use(17)
    expect(names(dir, 'library.day-2036')).toHaveLength(14)
    clock.now = new Date(2026, 11, 1, 20).getTime()
    await use(5)
    expect(names(dir, 'library.day-')).toHaveLength(14)
    expect(names(dir, 'library.day-2026')).toHaveLength(5)
    await use(12)
    expect(names(dir, 'library.day-2036')).toEqual([])
    expect(names(dir, 'library.day-2026')).toHaveLength(14)
  })
})

describe('going back to an older copy', () => {
  const setup = async () => {
    const dir = fresh()
    const store = new LibraryStore(dir, { copyEveryMs: 0 })
    await store.save({ ...library(series('s1', 3), series('s2', 4)), read: { s1: ['1', '2'] } })
    await store.save({ ...library(series('s1', 3), series('s2', 4), series('s3')), read: { s1: ['1', '2'] } })
    await store.save(library(series('s3')))
    return { dir, store }
  }

  it('lists what can be opened, with the number of works and chapters', async () => {
    const { dir, store } = await setup()
    writeFileSync(join(dir, 'library.day-2026-01-02.json'), 'damaged')
    writeFileSync(join(dir, 'library.day-2026-01-03.json'), JSON.stringify({ ...library(series('s1', 9), series('seen', 50, { web: { sourceId: 'hazelwood', url: 'https://x.com/a', thumbnail: null, shelved: false, checkedAt: 0 } })), generation: 1, savedAt: 5000 }))
    const copies = store.listCopies()
    // The state before the last change, the one before it (today's first), and the old one; never what is open now, never twice.
    expect(copies.map(({ works, chapters, why }) => [works, chapters, why])).toEqual([[3, 8, 'recent'], [2, 7, 'day'], [1, 9, 'day']])
  })

  it('puts the copy in place and keeps the present state as a copy of its own', async () => {
    const { dir, store } = await setup()
    // This version has just opened the library for the first time: the same state is kept twice.
    writeFileSync(join(dir, 'library.before-1.9.4.json'), readFileSync(join(dir, 'library.json')))
    const present = readFileSync(join(dir, 'library.json'), 'utf8')
    const copy = store.listCopies().find((entry) => entry.works === 2)!
    const waiting = store.save(library(series('late')))
    store.goBackTo(copy.id)
    await waiting
    // The window has not loaded it yet: what it still holds must not be written over it,
    // also when somebody else (the enlarging queue) reads the library in between.
    store.load()
    await expect(store.save(library(series('late')))).rejects.toThrow(/older copy/)
    store.loadForWindow()
    const now = new LibraryStore(dir).load().library
    expect(now.series.map((entry) => entry.id)).toEqual(['s1', 's2'])
    expect(now.read.s1).toEqual(['1', '2'])
    expect(readFileSync(join(dir, names(dir, 'library.replaced-')[0]), 'utf8')).toBe(present)
    // The way back is in the same list.
    const back = store.listCopies().find((entry) => entry.why === 'replaced')!
    store.goBackTo(back.id)
    expect(store.loadForWindow().library.series.map((entry) => entry.id)).toEqual(['s3'])
    // And saving goes on.
    await store.save(library(series('s3'), series('s4')))
    expect(saved(dir).series).toHaveLength(2)
  })

  it('changes nothing when the copy is gone, damaged or no copy at all', async () => {
    const { dir, store } = await setup()
    writeFileSync(join(dir, 'library.day-2026-01-02.json'), '{"version":1')
    writeFileSync(join(dir, 'settings.json'), JSON.stringify(library(series('s1'))))
    const before = readFileSync(join(dir, 'library.json'), 'utf8')
    const { generation, savedAt } = JSON.parse(before)
    for (const id of ['library.day-2026-01-02.json 1 1', 'library.day-1999-01-01.json 1 1', 'settings.json 0 undefined', '..\\library.json 1 1', `library.json ${generation} ${savedAt}`, 'library.json.bak', '', ' ']) expect(() => store.goBackTo(id), id).toThrow(/not changed/)
    expect(readFileSync(join(dir, 'library.json'), 'utf8')).toBe(before)
    expect(names(dir, 'library.replaced-')).toEqual([])
  })

  /** A library of six days and a busy evening: 26 works now, one more on each day before. */
  const lookingBack = async () => {
    const dir = fresh()
    const clock = { now: new Date(2026, 11, 18, 12).getTime() }
    const store = new LibraryStore(dir, { now: () => clock.now, copyEveryMs: 0 })
    const works: Series[] = []
    for (let day = 0; day < 6; day++) {
      works.push(series(`w${day}`, 3))
      await store.save(library(...structuredClone(works)))
      clock.now += 24 * 60 * 60_000
    }
    for (let extra = 0; extra < 20; extra++) works.push(series(`today${extra}`, 5))
    await store.save({ ...library(...structuredClone(works)), read: { today1: ['1', '2', '3'] } })
    /** One step of somebody who looks for the right day. */
    const goTo = (count: number) => {
      const copy = store.listCopies().find((entry) => entry.works === count)!
      expect(store.goBackTo(copy.id).series).toHaveLength(count)
      expect(store.loadForWindow().library.series).toHaveLength(count)
      clock.now += 60_000
    }
    return { dir, clock, store, goTo }
  }

  it('again and again keeps what was there before the first step, and the list stays as it is', async () => {
    const { dir, store, goTo } = await lookingBack()
    const rolling = names(dir, 'library.json.bak').map((name) => readFileSync(join(dir, name), 'utf8'))
    for (const count of [5, 4, 3, 2, 1, 5]) goTo(count)
    // Copies that were only looked at are not kept once more, and push nothing out.
    expect(store.listCopies().map(({ works, why }) => `${works} ${why}`)).toEqual(['26 replaced', '6 day', '5 day', '4 day', '3 day', '2 day', '1 day'])
    expect(store.listCopies().filter((copy) => copy.open).map((copy) => copy.works)).toEqual([5])
    expect(names(dir, 'library.json.bak').map((name) => readFileSync(join(dir, name), 'utf8'))).toEqual(rolling)
    goTo(26)
    expect(store.load().library.read.today1).toEqual(['1', '2', '3'])
  })

  it('keeps every state that was used, for two weeks of days on which the app was used', async () => {
    const { dir, clock, store, goTo } = await lookingBack()
    for (const count of [5, 4, 3, 2, 1]) {
      goTo(count)
      const now = store.load().library
      now.progress.w0 = { chapterKey: '1', page: 10 + count, variant: null, updatedAt: 1 }
      await store.save(now)
    }
    expect(names(dir, 'library.replaced-').map((name) => saved(dir, name).series.length)).toEqual([26, 5, 4, 3, 2])
    const use = async (days: number) => {
      for (let day = 0; day < days; day++) {
        // Nothing for a month: the calendar alone takes nothing away.
        clock.now += 30 * 24 * 60 * 60_000
        const now = store.load().library
        now.progress.w0 = { chapterKey: '1', page: 100 + day, variant: null, updatedAt: day }
        await store.save(now)
      }
    }
    await use(13)
    expect(names(dir, 'library.replaced-')).toHaveLength(5)
    await use(3)
    // Then they go, but for the last three.
    expect(names(dir, 'library.replaced-').map((name) => saved(dir, name).series.length)).toEqual([4, 3, 2])
  })

  it('never lets go of a library that only a newer version can read', async () => {
    const { dir, clock, store } = await lookingBack()
    for (let second = 0; second < 5; second++) writeFileSync(join(dir, `library.replaced-20250101-00000${second}.json`), JSON.stringify({ ...library(series('s1')), version: second === 0 ? 2 : 1 }))
    for (let day = 0; day < 15; day++) {
      clock.now += 24 * 60 * 60_000
      await store.save(library(series('s1', day + 1)), {})
    }
    expect(names(dir, 'library.replaced-')).toEqual(['00', '02', '03', '04'].map((second) => `library.replaced-20250101-0000${second}.json`))
  })

  it('takes the copy that was chosen, wherever it lies by now, and never another one in its place', async () => {
    const dir = fresh()
    const store = new LibraryStore(dir, { copyEveryMs: 0 })
    const works = Array.from({ length: 8 }, (_, index) => series(`w${index}`))
    for (let count = 1; count <= 4; count++) await store.save(library(...works.slice(0, count)))
    const listed = store.listCopies()
    const copy = (count: number) => listed.find((entry) => entry.works === count)!
    // The list is on the screen, and the library is saved meanwhile: the copies move on.
    await store.save(library(...works.slice(0, 5)))
    expect(store.goBackTo(copy(3).id).series).toHaveLength(3)
    expect(store.loadForWindow().library.series).toHaveLength(3)
    for (let count = 5; count <= 8; count++) await store.save(library(...works.slice(0, count)))
    const before = readFileSync(join(dir, 'library.json'), 'utf8')
    expect(() => store.goBackTo(copy(2).id)).toThrow(/no longer there.*not changed/)
    expect(readFileSync(join(dir, 'library.json'), 'utf8')).toBe(before)
  })

  it('that cannot be written loses no save that was still waiting', async () => {
    const dir = fresh()
    let full = false
    const rename = (from: string, to: string) => { if (full && to.endsWith('library.json')) throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' }); renameSync(from, to) }
    const store = new LibraryStore(dir, { copyEveryMs: 0, writeOptions: { io: { rename } } })
    await store.save(library(series('a')))
    await store.save(library(series('a'), series('b')))
    const [copy] = store.listCopies()
    const waiting = store.save(library(series('a'), series('b'), series('c')))
    full = true
    expect(() => store.goBackTo(copy.id)).toThrow()
    full = false
    await waiting
    expect(saved(dir).series).toHaveLength(3)
  })

  it('offers what an earlier version put aside as damaged, when it can be read by now', () => {
    const dir = fresh()
    writeFileSync(join(dir, 'library.json'), JSON.stringify({ ...library(series('s1')), generation: 1, savedAt: 1000 }))
    writeFileSync(join(dir, 'library.json.corrupt-1798082414711'), JSON.stringify({ ...library(series('s1'), series('s2')), generation: 9, savedAt: 900 }))
    writeFileSync(join(dir, 'library.json.corrupt-1798082414712'), '{"version":1,"ser')
    expect(new LibraryStore(dir).listCopies()).toMatchObject([{ works: 2, why: 'aside' }])
  })
})
