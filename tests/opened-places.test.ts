import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { OpenedPlaces } from '../src/main/opened/opened-places'
import { moveIn, sameChapters } from '../src/renderer/src/opened/move-in'
import { changed, givenChapters, givenName, grown, openedAt, openWith, startInLibrary, startOf, toOpened } from '../src/renderer/src/opened/opened-work'
import { fileOfChapter, findInLibrary, noteOf, openedKey, readOpenedPlace, recall, startAmong, type GivenWork, type OpenedPlace, type OpenedWork } from '../src/shared/opened'
import { emptyLibrary, type Chapter, type Library, type Progress, type ScanResult, type Series } from '../src/shared/types'

const comic = (n: number, more: Partial<Chapter> = {}): Chapter => ({ key: String(n), number: n, label: `Chapter ${n}`, file: `Chapter ${n}.cbz`, kind: 'zip', variants: [], ...more })
const text = (id: string, n: number, book = 'Overlord v01.epub'): Chapter => ({ key: `v1-${id}`, number: n, label: `Chapter ${n}`, file: `${book}#${id}`, kind: 'text', variants: [], absolutePath: `D:\\Books\\${book}` })
const series = (chapters: Chapter[], more: Partial<Series> = {}): Series => ({ id: 'a', title: 'Berserk', rootPath: 'D:\\Manga\\Berserk', volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, chapters, ...more })
const place = (path: string, more: Partial<OpenedPlace> = {}): OpenedPlace => ({ path, at: 10, chapter: '', page: 1, read: [], bookmarks: [], look: {}, ...more })
const progress = (chapterKey: string, page: number, more: Partial<Progress> = {}): Progress => ({ chapterKey, page, variant: null, updatedAt: 5, ...more })

describe('what is remembered of a file', () => {
  it('is found however it is opened: alone, or in its folder', () => {
    const known = [place('D:\\Manga\\Berserk\\Chapter 2.cbz', { page: 14, share: 0.4, at: 20, pages: 30, look: { readingDirection: 'ltr', view: { mode: 'single' } } }), place('d:/manga/berserk/chapter 1.cbz', { page: 20, at: 10, read: [''] })]
    const alone = recall(series([comic(2, { absolutePath: 'D:\\Manga\\Berserk\\Chapter 2.cbz' })]), known)
    expect(alone.progress).toEqual({ chapterKey: '2', page: 14, share: 0.4, variant: null, updatedAt: 20 })
    expect(alone.series).toMatchObject({ readingDirection: 'ltr', view: { mode: 'single' }, chapters: [{ pageCount: 30 }] })
    const whole = recall(series([comic(1), comic(2), comic(3)]), known)
    expect([whole.progress?.chapterKey, whole.read]).toEqual(['2', ['1']])
    expect(recall(series([comic(3)]), known)).toMatchObject({ read: [], bookmarks: [] })
    expect(recall(series([comic(3)]), known).progress).toBeUndefined()
  })

  it('in a book is a chapter of it, its marks and what was read', () => {
    const work = series([text('one', 1), text('two', 2), text('three', 3)])
    const known = recall(work, [place('D:\\Books\\Overlord v01.epub', { chapter: 'two', page: 55, read: ['one', 'gone'], bookmarks: [{ chapter: 'three', page: 7 }] })])
    expect(known.progress).toMatchObject({ chapterKey: 'v1-two', page: 55 })
    expect(known.read).toEqual(['v1-one'])
    expect(known.bookmarks).toMatchObject([{ chapterKey: 'v1-three', page: 7 }])
    // A chapter the book does not have any more: it opens at its beginning, and nothing else is forgotten.
    expect(recall(work, [place('D:\\Books\\Overlord v01.epub', { chapter: 'gone', page: 55, read: ['one'] })])).toMatchObject({ read: ['v1-one'] })
    const after = noteOf({ ...known, progress: progress('v1-three', 8), read: ['v1-one', 'v1-two'] }, 'v1-three', 99)
    expect(after).toEqual(place('D:\\Books\\Overlord v01.epub', { at: 99, chapter: 'three', page: 8, read: ['gone', 'one', 'two'], bookmarks: [{ chapter: 'three', page: 7 }], look: { readingDirection: 'rtl' } }))
  })

  it('each file of a folder has its own', () => {
    const work: OpenedWork = recall(series([comic(1, { pageCount: 20 }), comic(2)]), [])
    const first = noteOf({ ...work, progress: progress('1', 20) }, '1', 1)!
    expect(first).toEqual(place('D:\\Manga\\Berserk\\Chapter 1.cbz', { at: 1, page: 20, pages: 20, look: { readingDirection: 'rtl' } }))
    // Read on into the next one: the end of the first is marked while the place is in the second already.
    const files = new Map([[openedKey(first.path), first]])
    expect(noteOf({ ...work, files, progress: progress('2', 1), read: ['1'] }, '1', 2)).toMatchObject({ page: 20, read: [''] })
    expect(noteOf({ ...work, files, progress: progress('2', 3, { variant: 'color' }) }, '2', 3)).toMatchObject({ path: 'D:\\Manga\\Berserk\\Chapter 2.cbz', page: 3, variant: 'color' })
    expect(noteOf(work, 'nobody', 1)).toBeNull()
  })

  it('leads to the page reading stopped at, and to the beginning of what is finished', () => {
    const work = series([comic(1, { pageCount: 20 }), comic(2, { pageCount: 20 }), comic(3)])
    const all = new Set(['1', '2', '3'])
    expect(startAmong(work, all, progress('2', 7), ['1'])).toMatchObject({ chapter: { key: '2' }, page: 7, step: 'resume' })
    expect(startAmong(work, all, progress('2', 20), ['1', '2'])).toMatchObject({ chapter: { key: '3' }, page: 1 })
    // Somebody opened chapter 1, whatever comes next elsewhere.
    expect(startAmong(work, new Set(['1']), progress('2', 7), ['1'])).toMatchObject({ chapter: { key: '1' }, page: 1 })
    expect(startAmong(work, new Set(['1']), progress('1', 12), ['1'])).toMatchObject({ page: 12 })
    expect(startAmong(work, new Set(), undefined, [])).toBeNull()
  })

  it('is only taken when it is a place', () => {
    const good = place('\\\\nas\\manga\\a.cbz', { size: 5, share: 0.5 })
    expect(readOpenedPlace(JSON.parse(JSON.stringify(good)))).toEqual(good)
    for (const bad of [null, 'x', {}, { ...good, path: 'a.cbz' }, { ...good, page: 0 }, { ...good, page: '3' }, { ...good, at: null }, { ...good, chapter: 'x'.repeat(500) }]) expect(readOpenedPlace(bad)).toBeNull()
    expect(readOpenedPlace({ ...good, share: 7, size: -1, read: ['', 3, null], bookmarks: [{ chapter: '', page: 2 }, { page: 1 }, null], look: { view: { mode: 'sideways' }, workKind: { kind: 'x' }, readingDirection: 'up' } }))
      .toEqual({ ...place('\\\\nas\\manga\\a.cbz'), read: [''], bookmarks: [{ chapter: '', page: 2 }] })
  })
})

describe('a work that is open without being in the library', () => {
  const scanned = (...numbers: number[]): ScanResult => ({ rootPath: 'D:\\Downloads', folderName: 'One Piece', suggestedVolumeMap: null, loose: true, chapters: numbers.map((n) => ({ key: String(n), number: n, label: `Chapter ${n}`, file: `One Piece ${n}.cbz`, kind: 'zip', absolutePath: `D:\\Downloads\\One Piece ${n}.cbz`, variants: [] })) })
  const given = (numbers: number[], own: number[], places: OpenedPlace[] = []): GivenWork => ({ scan: scanned(...numbers), given: own.map((n) => `D:\\Downloads\\One Piece ${n}.cbz`), around: 'everything', places })

  it('opens at the file that was given, at its page, or at the picture', () => {
    const one = given([1099, 1100, 1101], [1100], [place('D:\\Downloads\\One Piece 1100.cbz', { page: 12 }), place('D:\\Downloads\\One Piece 1099.cbz', { page: 3, at: 99 })])
    const work = toOpened(one)
    // The other file was read later, but this one was opened.
    expect(startOf(work, one)).toMatchObject({ chapter: { key: '1100' }, page: 12 })
    expect(startOf(work, { given: one.given, page: 5 })).toMatchObject({ chapter: { key: '1100' }, page: 5 })
    expect(startOf(work, { given: ['D:\\Downloads'] })).toMatchObject({ chapter: { key: '1099' }, page: 3 })
    expect(openedAt(work, startOf(work, one)!).progress).toMatchObject({ chapterKey: '1100', page: 12 })
    const anew = given([1099, 1101], [1101], [place('D:\\Downloads\\One Piece 1099.cbz', { page: 3 })])
    expect(startOf(toOpened(anew), anew)).toMatchObject({ chapter: { key: '1101' }, page: 1 })
    expect(openedAt(toOpened(anew), startOf(toOpened(anew), anew)!).progress).toBeUndefined()
    expect(work.series).toMatchObject({ title: 'One Piece', downloadSource: { layout: 'flat' }, readingDirection: 'rtl' })
  })

  it('a file that is an edition of a chapter opens as that edition', () => {
    const scan: ScanResult = { rootPath: 'D:\\Manga\\Berserk', folderName: 'Berserk', suggestedVolumeMap: [3], loose: true, chapters: [comic(11), comic(12, { variants: [{ name: 'color', file: 'ch12-color.pdf', absolutePath: 'D:\\Manga\\Berserk\\ch12-color.pdf' }] })] }
    const one: GivenWork = { scan, given: ['D:\\Manga\\Berserk\\ch12-color.pdf'], around: 'own', places: [] }
    expect([...givenChapters(toOpened(one).series, one.given)]).toEqual([['12', 'color']])
    expect(openWith([toOpened(one)], one.given)).toBeDefined()
    expect(startOf(toOpened(one), one)).toMatchObject({ chapter: { key: '12' }, page: 1, variant: 'color' })
    const read: GivenWork = { ...one, places: [place('D:\\Manga\\Berserk\\Chapter 12.cbz', { page: 9, variant: 'color' })] }
    expect(startOf(toOpened(read), read)).toMatchObject({ page: 9, variant: 'color' })
    // The chapter itself was given: the edition that was open last does not count.
    expect(startOf(toOpened(read), { given: ['D:\\Manga\\Berserk\\Chapter 12.cbz'] })).toMatchObject({ page: 9, variant: null })
    expect(startOf(toOpened(read), { given: ['D:\\Manga\\Berserk'] })).toMatchObject({ page: 9, variant: 'color' })
    // Of single files nobody knows the volumes.
    expect(toOpened(one).series.volumeMap).toBeNull()
  })

  it('grows when more of its files arrive, and keeps its place and its look', () => {
    const first = toOpened(given([1100], [1100]))
    const reading = changed(first, '1100', (work) => ({ ...work, progress: progress('1100', 4), series: { ...work.series, readingDirection: 'ltr', chapters: work.series.chapters.map((chapter) => ({ ...chapter, pageCount: 20 })) } })).work
    const both = given([1099, 1100], [1099, 1100], [place('D:\\Downloads\\One Piece 1099.cbz', { page: 9, read: [''] })])
    const more = grown(reading, both)
    expect(more.series.id).toBe(first.series.id)
    expect(more).toMatchObject({ progress: { chapterKey: '1100', page: 4 }, read: ['1099'], series: { readingDirection: 'ltr', chapters: [{ key: '1099' }, { key: '1100', pageCount: 20 }] } })
    expect([...givenChapters(more.series, both.given).keys()]).toEqual(['1099', '1100'])
    // Another file lies there now: its place is not that of the one before it.
    expect(startOf(grown(reading, given([1100], [1100])), { given: ['D:\\Downloads\\One Piece 1100.cbz'] })).toMatchObject({ chapter: { key: '1100' }, page: 1 })
  })

  it('the first file alone and all of them later are one work under one name', () => {
    const alone = toOpened({ ...given([12], [12]), scan: { ...scanned(12), folderName: 'Chapter 12' } })
    const all = { ...given([12, 13], [12, 13]), scan: { ...scanned(12, 13), folderName: 'Downloads' } }
    expect(openWith([alone], all.given)).toBe(alone)
    expect(grown(alone, all).series).toMatchObject({ id: alone.series.id, title: 'Chapter 12', chapters: [{ key: '12' }, { key: '13' }] })
    // Downloads itself is no work because a file in it is open.
    expect(openWith([alone], ['D:\\Downloads'])).toBeUndefined()
  })

  it('tells what to remember only when something changed', () => {
    const work = toOpened(given([1100], [1100]))
    expect(changed(work, '1100', (same) => same).note).toBeNull()
    const read = changed(work, '1100', (now) => ({ ...now, progress: progress('1100', 7) }), 50)
    expect(read.note).toMatchObject({ path: 'D:\\Downloads\\One Piece 1100.cbz', page: 7, at: 50 })
    expect(read.work.files.size).toBe(1)
  })

  it('remembers the turned pages of a chapter beside the place', () => {
    const work: OpenedWork = { ...toOpened(given([1099, 1100], [1100])), progress: progress('1100', 2) }
    const next = changed(work, '1099', (now) => ({ ...now, series: { ...now.series, chapters: now.series.chapters.map((chapter) => (chapter.key === '1099' ? { ...chapter, pageCount: 4, turned: '2200' } : chapter)) } }))
    expect(next.note).toMatchObject({ path: 'D:\\Downloads\\One Piece 1099.cbz', pages: 4, turned: '2200' })
    const back = recall(next.work.series, [next.note!])
    expect(back.series.chapters.find(({ key }) => key === '1099')).toMatchObject({ pageCount: 4, turned: '2200' })
  })

  it('is found again in the library by its files, also as an edition or in a book', () => {
    const work = toOpened(given([1100], [1100])).series
    const there = (to: Series, from = work) => [...sameChapters(from, to)]
    expect(there(series([comic(1100, { key: 'x', absolutePath: 'd:/downloads/one piece 1100.CBZ' })]))).toEqual([['1100', { key: 'x', variant: null }]])
    expect(there(series([comic(1100, { variants: [{ name: 'copy', file: 'a', kind: 'zip', absolutePath: 'D:\\Downloads\\One Piece 1100.cbz' }] })]))).toEqual([['1100', { key: '1100', variant: 'copy' }]])
    expect(there(series([comic(1100)]))).toEqual([])
    expect(there(series([text('one', 1), { ...text('two', 9), key: 'other' }]), series([text('two', 2)]))).toEqual([['v1-two', { key: 'other', variant: null }]])
  })

  it('goes on in the library with its place, its marks and its look, and takes nothing from what was read there later', () => {
    const work: OpenedWork = {
      ...recall(series([comic(1), comic(2)], { readingDirection: 'ltr', view: { mode: 'single' }, workKind: { kind: 'manhwa', from: 'pages' } }), []),
      progress: progress('2', 7, { updatedAt: 50 }), read: ['1'], bookmarks: [{ id: 'x', chapterKey: '2', page: 3, variant: null, createdAt: 1 }]
    }
    const into = (library: Partial<Library>) => {
      const said: unknown[] = []
      const note = (name: string) => (...words: unknown[]) => { said.push([name, ...words]) }
      const actions = { learnKind: note('kind'), markRead: note('read'), setProgress: note('place'), toggleBookmark: note('mark'), updateSeries: note('look') }
      const to = series([comic(1, { key: 'a1' }), comic(2, { key: 'a2' })], { id: 'there' })
      moveIn(work, to, sameChapters(work.series, to), { ...emptyLibrary(), ...library }, actions)
      return said
    }
    expect(into({})).toEqual([
      ['place', 'there', { chapterKey: 'a2', page: 7, variant: null }], ['read', 'there', 'a1'], ['mark', 'there', 'a2', 3, null, undefined],
      ['look', 'there', { view: { mode: 'single' }, readingDirection: 'ltr', spreadOffset: false }], ['kind', 'there', { kind: 'manhwa', from: 'pages' }]
    ])
    // The place somebody had there stays beside it, for the way back; one nobody read at does not.
    const placed = (library: Partial<Library>) => (into(library)[0] as [string, string, Progress])[2]
    expect(placed({ progress: { there: progress('a1', 2, { updatedAt: 40 }) } })).toEqual({ chapterKey: 'a2', page: 7, variant: null, other: { chapterKey: 'a1', page: 2, variant: null } })
    expect(placed({ progress: { there: progress('a1', 2, { updatedAt: 40, glance: true }) } })).not.toHaveProperty('other')
    work.progress = { ...work.progress!, other: { chapterKey: '1', page: 3, variant: null } }
    expect(placed({})).toMatchObject({ chapterKey: 'a2', other: { chapterKey: 'a1', page: 3 } })
    work.progress.other = { chapterKey: 'gone', page: 3, variant: null }
    expect(placed({})).not.toHaveProperty('other')
    expect(into({ progress: { there: progress('a1', 2, { updatedAt: 99 }) }, bookmarks: { there: [{ id: 'y', chapterKey: 'a2', page: 3, variant: null, createdAt: 1 }] } })).toEqual([['read', 'there', 'a1']])
  })

  it('brings the turned pages and pairs of the opened file into the chapters of the library', () => {
    const known = [place('D:\\Manga\\Berserk\\Chapter 1.cbz', { pages: 4, turned: '2200', pairedFrom: [2] })]
    const work: OpenedWork = { ...recall(series([comic(1)]), known), progress: progress('1', 2) }
    const to = series([comic(1, { key: 'a1' })], { id: 'there' })
    const patches: Partial<Series>[] = []
    moveIn(work, to, sameChapters(work.series, to), { ...emptyLibrary(), progress: { there: progress('a1', 2, { updatedAt: 99 }) } }, {
      setProgress: () => {}, markRead: () => {}, toggleBookmark: () => {}, learnKind: () => {},
      updateSeries: (_id, patch) => { patches.push(patch) }
    })
    const chapters = patches.find((patch) => 'chapters' in patch)?.chapters
    expect(chapters?.[0]).toMatchObject({ key: 'a1', pageCount: 4, turned: '2200', pairedFrom: [2] })
  })

  it('is called by its title, and by its chapter where that says more', () => {
    expect(givenName(given([1099, 1100], [1100]))).toEqual(['One Piece', 'Chapter 1100'])
    const [chapter] = scanned(1).chapters
    expect(givenName({ scan: { ...scanned(1), folderName: 'Look Back', chapters: [{ ...chapter, label: 'Look Back' }] }, given: [] })).toEqual(['Look Back'])
    expect(givenName({ scan: { ...scanned(1, 2), loose: undefined }, given: ['D:\\Downloads'] })).toEqual(['One Piece'])
  })
})

describe('a file that is in the library', () => {
  const folder = series([comic(1), comic(2, { variants: [{ name: 'color', file: 'Chapter 2-color.pdf' }] })])
  const loose = series([comic(1100, { absolutePath: 'D:\\Downloads\\One Piece 1100.cbz' })], { id: 'b', title: 'One Piece', rootPath: 'D:\\Downloads', downloadSource: { folder: 'D:\\Downloads', layout: 'flat', name: 'One Piece' } })
  const novel = series([text('one', 1), text('two', 2)], { id: 'c', title: 'Overlord', rootPath: 'D:\\Books' })
  const web = series([{ ...comic(5), file: 'https://site.test/5', absolutePath: 'D:\\Saved\\Naruto\\Chapter 5', kind: 'images' }, { ...comic(6), file: 'https://site.test/6' }], { id: 'd', rootPath: 'https://site.test/naruto', web: { sourceId: 'hazelwood', url: 'https://site.test/naruto', thumbnail: null, shelved: true, checkedAt: 1 } })
  const library = { series: [folder, loose, novel, web], progress: {} }
  const found = (...paths: string[]) => { const hit = findInLibrary(library, paths); return hit && [hit.series.id, ...hit.chapters] }

  it('is found by its path: a chapter, an edition, a book, a saved chapter, a whole folder', () => {
    expect(found('d:/manga/BERSERK/chapter 1.cbz')).toEqual(['a', ['1', null]])
    expect(found('D:\\Manga\\Berserk\\Chapter 2-color.pdf')).toEqual(['a', ['2', 'color']])
    expect(found('D:\\Downloads\\One Piece 1100.cbz')).toEqual(['b', ['1100', null]])
    expect(found('D:\\Books\\Overlord v01.epub')).toEqual(['c', ['v1-one', null], ['v1-two', null]])
    expect(found('D:\\Saved\\Naruto\\Chapter 5')).toEqual(['d', ['5', null]])
    // A folder does not say which edition.
    expect(found('D:\\Manga\\Berserk\\')).toEqual(['a', ['1', undefined], ['2', undefined]])
    // Files that were chosen one by one do not make the folder theirs.
    expect(found('D:\\Downloads')).toBeNull()
    expect(found('D:\\Manga\\Berserk\\Chapter 3.cbz')).toBeNull()
  })

  it('is found by any of its folders', () => {
    const two = { series: [{ ...folder, folders: ['E:\\More\\Berserk'], chapters: [...folder.chapters, comic(3, { absolutePath: 'E:\\More\\Berserk\\Chapter 3.cbz' })] }], progress: {} }
    expect([...findInLibrary(two, ['E:\\More\\Berserk'])!.chapters.keys()]).toEqual(['1', '2', '3'])
    expect(findInLibrary(two, ['E:\\More'])).toBeNull()
  })

  it('pictures that lie loose in the folder of a work are not that work', () => {
    const chapter = series([comic(7, { kind: 'images', file: 'Chapter 7', absolutePath: 'D:\\Manga\\Berserk' })], { id: 'f' })
    expect(findInLibrary(library, ['D:\\Manga\\Berserk'], false)).toBeNull()
    expect(findInLibrary({ series: [folder, chapter], progress: {} }, ['D:\\Manga\\Berserk'], false)?.series.id).toBe('f')
  })

  it('opens where it was left before it came into the library, until it is read there', () => {
    const before = [place('D:\\Manga\\Berserk\\Chapter 1.cbz', { page: 12, at: 50 }), place('D:\\Manga\\Berserk\\Chapter 2.cbz', { page: 3, at: 40 })]
    const start = (path: string, progressThere?: Progress, read: string[] = []) => {
      const at = startInLibrary(findInLibrary(library, [path])!, before, progressThere, read)!
      return [at.chapter.key, at.page]
    }
    expect(start('D:\\Manga\\Berserk\\Chapter 1.cbz')).toEqual(['1', 12])
    expect(start('D:\\Manga\\Berserk\\Chapter 1.cbz', progress('2', 9))).toEqual(['1', 12])
    expect(start('D:\\Manga\\Berserk\\Chapter 1.cbz', progress('1', 4))).toEqual(['1', 4])
    // Finished in the library since then.
    expect(start('D:\\Manga\\Berserk\\Chapter 1.cbz', progress('2', 9), ['1'])).toEqual(['1', 1])
    // The folder goes on where the library stopped, or without a place there where the files did.
    expect(start('D:\\Manga\\Berserk')).toEqual(['1', 12])
    expect(start('D:\\Manga\\Berserk', progress('2', 9))).toEqual(['2', 9])
  })

  it('of several files only when one work has them all', () => {
    expect(found('D:\\Manga\\Berserk\\Chapter 2-color.pdf', 'D:\\Manga\\Berserk\\Chapter 1.cbz')).toEqual(['a', ['1', null], ['2', 'color']])
    expect(found('D:\\Manga\\Berserk\\Chapter 1.cbz', 'D:\\Manga\\Berserk\\Chapter 3.cbz')).toBeNull()
    expect(found('D:\\Manga\\Berserk\\Chapter 1.cbz', 'D:\\Downloads\\One Piece 1100.cbz')).toBeNull()
    expect(found()).toBeNull()
  })

  it('of two works that have it, the one that was read last', () => {
    const twice = { series: [folder, { ...folder, id: 'e' }], progress: { a: progress('1', 1, { updatedAt: 1 }), e: progress('1', 1, { updatedAt: 2 }) } }
    expect(findInLibrary(twice, ['D:\\Manga\\Berserk\\Chapter 1.cbz'])?.series.id).toBe('e')
  })

  it('a "#" in the name of an archive is only a sign', () => {
    expect(fileOfChapter(folder, comic(1, { file: 'Chapter #1.cbz' }))).toEqual({ path: 'D:\\Manga\\Berserk\\Chapter #1.cbz', chapter: '' })
  })
})

describe('the file of places', () => {
  let dir: string
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'manga-places-')) })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))
  const stored = (): OpenedPlace[] => JSON.parse(readFileSync(join(dir, 'opened.json'), 'utf8')).files

  it('keeps places over a restart, writes when the app closes, and drops the oldest', () => {
    const places = new OpenedPlaces(dir)
    for (let n = 1; n <= 1003; n++) places.remember(place(`D:\\a${n}.cbz`, { size: n, at: n, page: n }))
    places.remember(place('D:\\A5.cbz', { size: 5, at: 5000, page: 9 }))
    places.flush()
    expect(stored()).toHaveLength(1000)
    const again = new OpenedPlaces(dir)
    expect(again.of([{ path: 'D:\\a5.cbz', size: 5 }])).toMatchObject([{ page: 9 }])
    expect(again.of([{ path: 'D:\\a1.cbz' }, { path: 'D:\\a2.cbz' }, { path: 'D:\\a4.cbz' }]).map(({ page }) => page)).toEqual([4])
  })

  it('another file of the same name begins anew; a book that has grown does not', () => {
    const places = new OpenedPlaces(dir)
    places.remember(place('D:\\Chapter 1.cbz', { size: 100, page: 7 }))
    places.remember(place('D:\\Overlord.txt', { size: 100, chapter: 'one', page: 7 }))
    expect(places.of([{ path: 'D:\\Chapter 1.cbz', size: 200 }, { path: 'D:\\Overlord.txt', size: 200 }]).map(({ path }) => path)).toEqual(['D:\\Overlord.txt'])
    // Beside the one that was opened nobody has looked at the size.
    expect(places.of([{ path: 'D:\\Chapter 1.cbz' }])).toHaveLength(1)
  })

  it('a file that was moved is the same by its name and size', () => {
    const places = new OpenedPlaces(dir)
    places.remember(place('D:\\Downloads\\One Piece 1100.cbz', { size: 100, page: 7 }))
    expect(places.of([{ path: 'E:\\Manga\\One Piece 1100.cbz', size: 100 }])).toMatchObject([{ path: 'E:\\Manga\\One Piece 1100.cbz', page: 7 }])
    expect(places.of([{ path: 'E:\\Manga\\One Piece 1100.cbz', size: 101 }, { path: 'E:\\Manga\\One Piece 1100.cbz' }])).toEqual([])
  })

  it('looks at the size of a file by itself', async () => {
    const path = join(dir, 'a.cbz')
    writeFileSync(path, 'four')
    const places = new OpenedPlaces(dir, 1)
    places.remember(place(path, { page: 2 }))
    await expect.poll(() => { try { return stored()[0].size } catch { return 0 } }).toBe(4)
    places.remember(place(path, { page: 3 }))
    places.flush()
    expect(stored()).toMatchObject([{ size: 4, page: 3 }])
  })

  it('a damaged file is no trouble: places begin anew', () => {
    writeFileSync(join(dir, 'opened.json'), '{"files":[{"path"')
    const places = new OpenedPlaces(dir)
    expect(places.of([{ path: 'D:\\a.cbz' }])).toEqual([])
    places.remember(place('D:\\a.cbz', { size: 1 }))
    places.remember({ path: 'nothing' })
    places.flush()
    expect(stored()).toHaveLength(1)
  })
})
