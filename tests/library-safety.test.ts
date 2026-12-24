/** What a library must survive besides damage: another version, a mistake noticed late, and going back. */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { LibraryStore, NewerLibraryError, normalizeLibrary, parseStoredLibrary, prepareLibraryForSave } from '../src/main/library-store'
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
    expect(store.listCopies()).toEqual([{ id: 'library.before-2.0.0.json', savedAt: 1000, works: 1, chapters: 3, why: 'update' }])
    store.goBackTo('library.before-2.0.0.json')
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
    writeFileSync(join(dir, 'library.day-2026-01-03.json'), JSON.stringify({ ...library(series('s1', 9), series('seen', 50, { web: { sourceId: '3asq', url: 'https://x.com/a', thumbnail: null, shelved: false, checkedAt: 0 } })), generation: 1, savedAt: 5000 }))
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
    for (const id of ['library.day-2026-01-02.json', 'library.day-1999-01-01.json', 'settings.json', '..\\library.json', 'library.json']) expect(() => store.goBackTo(id), id).toThrow(/not changed/)
    expect(readFileSync(join(dir, 'library.json'), 'utf8')).toBe(before)
    expect(names(dir, 'library.replaced-')).toEqual([])
  })
})
