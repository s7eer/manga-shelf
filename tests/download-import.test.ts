import { describe, expect, it } from 'vitest'
import { ArrivalNotes } from '../src/shared/arrivals'
import { chaptersFrom, filesOf, isFolderOfWork, moveOut, placeDownloads } from '../src/shared/download-import'
import type { DownloadChapter } from '../src/shared/download-folders'
import { emptyLibrary, type Chapter, type Library, type Series } from '../src/shared/types'

const ROOT = 'F:\\Downloads'
const file = (series: string, name: string, number: number): DownloadChapter => ({ name, path: `${ROOT}\\${series}\\${name}`, kind: 'images', number, key: String(number), label: `Chapter ${number}` })
const chapter = (key: string, patch: Partial<Chapter> = {}): Chapter => ({ key, number: Number(key), label: `Chapter ${key}`, file: `Chapter ${key}`, variants: [], ...patch })
const series = (id: string, chapters: Chapter[], patch: Partial<Series> = {}): Series => ({
  id, title: id, rootPath: `${ROOT}\\${id}`, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', chapters, addedAt: 1, ...patch
}) as Series

describe('putting downloaded chapters into a series', () => {
  it('adds new ones in order and leaves alone what is there', () => {
    const placed = placeDownloads(series('Work', [chapter('1'), chapter('3')]), [file('Work', 'Chapter 2', 2), file('Work', 'Chapter 1', 1), file('Work', 'Chapter 10', 10)])
    expect(placed.chapters.map((entry) => entry.key)).toEqual(['1', '2', '3', '10'])
    expect([placed.added, placed.editions]).toEqual([['2', '10'], []])
  })
  it('keeps a second file of a chapter as an edition of it, never drops it', () => {
    const first = placeDownloads(series('Work', [chapter('1')]), [file('Work', '[Team] Chapter 1 [Arabic].cbz', 1), file('Work', 'Chapter 1 again.cbz', 1)])
    expect(first.editions).toEqual(['1', '1'])
    expect(first.chapters[0].variants.map((variant) => variant.name)).toEqual(['Arabic', 'copy'])
    // The same files once more change nothing.
    const again = placeDownloads(series('Work', first.chapters), [file('Work', '[Team] Chapter 1 [Arabic].cbz', 1), file('Work', 'Chapter 1 again.cbz', 1)])
    expect([again.added, again.editions]).toEqual([[], []])
    expect(again.chapters).toBe(first.chapters)
  })
  it('takes a second file for the chapter itself when the first one is gone: renamed, or the whole folder moved', () => {
    const work = series('Work', [chapter('1', { pageCount: 20, widePages: [3], variants: [{ name: 'upscaled', file: '1', kind: 'images', absolutePath: 'D:\\Enlarged\\1' }] }), chapter('2')])
    const placed = placeDownloads(work, [file('Work', 'Work - c001', 1), file('Work', 'Work - c002', 2)], new Set(['f:\\downloads\\work\\chapter 1']))
    expect([placed.added, placed.editions, placed.replaced]).toEqual([[], ['2'], 1])
    // Under its key, with what was enlarged of it; its pages are counted anew.
    expect(placed.chapters[0]).toEqual({ ...work.chapters[0], file: 'Work - c001', kind: 'images', absolutePath: `${ROOT}\\Work\\Work - c001`, pageCount: undefined, widePages: undefined })
  })
  it('knows a chapter by what its name says, whichever file came first and whatever key the folder gives it', () => {
    // Two groups in one folder: the scan calls the second file by its own name.
    const item = { ...file('Work', '[Group B] Chapter 1.cbz', 1), key: '[Group B] Chapter 1', label: '[Group B] Chapter 1' }
    expect(placeDownloads(series('Work', [chapter('1')]), [item])).toMatchObject({ added: [], editions: ['1'] })
    // Season 1 was deleted from the folder, so the scan gives the plain key to season 2: another chapter all the same.
    const seasons = placeDownloads(series('Work', [chapter('5', { file: 'S1 - Chapter 5.cbz' })]), [file('Work', 'S2 - Chapter 5.cbz', 5)])
    expect([seasons.added, seasons.editions]).toEqual([['S2 - Chapter 5'], []])
    expect(seasons.chapters.map((entry) => entry.key)).toEqual(['5', 'S2 - Chapter 5'])
    const parts = placeDownloads(series('Work', [chapter('12', { file: 'Chapter 12 Part 1.cbz' })]), [{ ...file('Work', 'Chapter 12 Part 2.cbz', 12.2), key: '12.2' }])
    expect(parts.added).toEqual(['12.2'])
  })
  it('lets in what has no number, and the editions a folder has of a chapter', () => {
    const extra: DownloadChapter = { ...file('Work', 'Extra.cbz', 0), number: Number.NaN, key: 'Extra', label: 'Extra' }
    const placed = placeDownloads(series('Work', [chapter('1')]), [extra, { ...file('Work', 'ch2.cbz', 2), variants: [{ name: 'color', file: 'ch2-color.cbz', absolutePath: `${ROOT}\\Work\\ch2-color.cbz` }] }])
    expect(placed.chapters.map((entry) => entry.key)).toEqual(['1', '2', 'Extra'])
    expect(placed.chapters[1].variants.map((variant) => variant.name)).toEqual(['color'])
  })
})

describe('a folder whose notes speak of a work on a site', () => {
  const here = [1, 2].map((number) => file('Silver Road', `Chapter ${number}`, number))
  const asked = (works: Series[]): boolean => isFolderOfWork(works, `${ROOT}\\Silver Road`, here)
  it('is left to the work of files that has it already, and to no other', () => {
    expect(asked([])).toBe(false)
    // Up to 1.9.5 a new PC made this of it.
    expect(asked([series('Silver Road', [chapter('1')])])).toBe(true)
    expect(asked([series('road', [], { rootPath: 'f:/downloads/silver road/' })])).toBe(true)
    // Its chapters joined a series that lies elsewhere.
    expect(asked([series('Other', [chapter('1', { absolutePath: `${ROOT}\\Silver Road\\Chapter 2` })])])).toBe(true)
    expect(asked([series('Other', [chapter('1', { variants: [{ name: 'copy', file: 'Chapter 1', absolutePath: `${ROOT}\\Silver Road\\chapter 1` }] })])])).toBe(true)
    // The same name in another place, and the work of the site itself.
    expect(asked([series('Silver Road', [chapter('1')], { rootPath: 'D:\\Manga\\Silver Road' })])).toBe(false)
    expect(asked([series('web', [chapter('1', { absolutePath: here[0].path })], { web: { sourceId: 'hazelwood', url: 'https://site.test/a', thumbnail: null, shelved: true, checkedAt: 1 } })])).toBe(false)
  })
})

describe('a work that was poured into another one before 1.9.4', () => {
  const inside = filesOf({ folder: ROOT, layout: 'series', name: 'Tokyo Ghoul', seriesPath: `${ROOT}\\Tokyo Ghoul` })
  const mixed = series('Tokyo Ghoul re', [chapter('1'), chapter('144', { file: 'Chapter 144', absolutePath: `${ROOT}\\Tokyo Ghoul\\Chapter 144` }), chapter('145', { file: 'Chapter 145', absolutePath: `${ROOT}\\Tokyo Ghoul\\Chapter 145` })], { newChapters: ['145'] })
  const own = series('Tokyo Ghoul', [chapter('144'), chapter('145')])
  const library: Library = {
    ...emptyLibrary(), series: [mixed, own], read: { [mixed.id]: ['1', '144'] },
    progress: { [mixed.id]: { chapterKey: '145', page: 7, variant: null, updatedAt: 5 } },
    bookmarks: { [mixed.id]: [{ chapterKey: '144', page: 3, variant: null, createdAt: 1 }, { chapterKey: '1', page: 2, variant: null, createdAt: 1 }] as never }
  }

  it('its chapters are known by where their files lie', () => {
    expect(chaptersFrom(mixed, inside).map((entry) => entry.key)).toEqual(['144', '145'])
    expect(chaptersFrom(own, inside)).toEqual([])
    const flat = filesOf({ folder: ROOT, layout: 'flat', name: 'Tokyo Ghoul', seriesPath: ROOT })
    expect(flat(`${ROOT}\\Tokyo Ghoul - Ch 5.cbz`)).toBe(true)
    expect(flat(`${ROOT}\\Tokyo Ghoul re - Ch 5.cbz`)).toBe(false)
  })
  it('leave with their marks, place and bookmarks', () => {
    const after = moveOut(library, mixed.id, own.id, inside)
    expect(after.series[0].chapters.map((entry) => entry.key)).toEqual(['1'])
    expect(after.series[0].newChapters).toBeUndefined()
    expect(after.read).toMatchObject({ [mixed.id]: ['1'], [own.id]: ['144'] })
    expect(after.progress).toEqual({ [own.id]: { chapterKey: '145', page: 7, variant: null, updatedAt: 5 } })
    expect(after.bookmarks[own.id]).toHaveLength(1)
    expect(after.bookmarks[mixed.id]).toHaveLength(1)
  })
  it('the other place goes along, or stays, with its own chapter', () => {
    const at = (chapterKey: string, other: string) => moveOut({ ...library, progress: { [mixed.id]: { chapterKey, page: 7, variant: null, updatedAt: 5, other: { chapterKey: other, page: 3, variant: null } } } }, mixed.id, own.id, inside).progress
    expect(at('144', '145')).toEqual({ [own.id]: { chapterKey: '144', page: 7, variant: null, updatedAt: 5, other: { chapterKey: '145', page: 3, variant: null } } })
    // Reading goes on in a chapter that stays, or that leaves, and the other place is in the other work now: no way leads there.
    expect(at('1', '145')).toEqual({ [mixed.id]: { chapterKey: '1', page: 7, variant: null, updatedAt: 5 } })
    expect(at('145', '1')).toEqual({ [own.id]: { chapterKey: '145', page: 7, variant: null, updatedAt: 5 } })
  })
  it('take their other editions and what is known of their pages along', () => {
    const upscaled = { name: 'upscaled', file: 'Chapter 145', kind: 'images' as const, absolutePath: 'D:\\up\\Tokyo Ghoul re\\Chapter 145', pageCount: 40 }
    const known = { ...library, series: [{ ...mixed, chapters: mixed.chapters.map((entry) => (entry.key === '145' ? { ...entry, pageCount: 40, widePages: [5], variants: [upscaled] } : entry)) }, own] }
    const [, after] = moveOut(known, mixed.id, own.id, inside).series
    expect(after.chapters.find((entry) => entry.key === '145')).toMatchObject({ file: 'Chapter 145', pageCount: 40, widePages: [5], variants: [upscaled] })
    expect(after.chapters.find((entry) => entry.key === '144')).toEqual(own.chapters[0])
  })
  it('a series without any of its files is left as it is', () => expect(moveOut(library, own.id, mixed.id, inside)).toBe(library))
})

describe('telling what arrived', () => {
  it('says the first three at once and gathers the rest', () => {
    const notes = new ArrivalNotes()
    expect([0, 1, 2].map((at) => notes.arrived('a', 1, at * 1000))).toEqual([{ tell: 1 }, { tell: 1 }, { tell: 1 }])
    const waits = [3, 4, 5].map((at) => notes.arrived('a', 1, at * 1000))
    expect(waits.every((answer) => 'wait' in answer)).toBe(true)
    expect(notes.arrived('b', 2, 5000)).toEqual({ tell: 2 })
    expect(notes.due('a', 62_000)).toBe(3)
    // Asked once for each chapter that waited: told only once.
    expect(notes.due('a', 63_000)).toBe(0)
  })
})
