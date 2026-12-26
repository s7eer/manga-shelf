/** A work whose chapters lie in two folders: both are looked at, and one can be taken out again. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { FolderRound, holdsOthers } from '../src/main/folder-round'
import { inspectStoredLibrary, prepareLibraryForSave } from '../src/main/library-store'
import { keepChapterKeys, withMoreChapters } from '../src/shared/chapter-list'
import { inOrder, joinLooks, partIn, withFolder, withoutFolder } from '../src/shared/more-folders'
import { parseChapterFiles } from '../src/shared/scan-rules'
import { emptyLibrary, type Chapter, type ScanResult, type Series } from '../src/shared/types'

const files = (from: number, to: number, name = (n: number) => `Chapter ${n}.cbz`): string[] => Array.from({ length: to - from + 1 }, (_, index) => name(from + index))
const scan = (rootPath: string, names: string[]): ScanResult => ({ rootPath, folderName: 'Naruto', chapters: parseChapterFiles(names, 'Naruto'), suggestedVolumeMap: null })
const [C, D] = ['C:\\Manga\\Naruto', 'D:\\More\\Naruto']
const own = (names: string[]): Series => ({ id: 'n', title: 'Naruto', rootPath: C, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, chapters: scan(C, names).chapters as Chapter[] })
/** Naruto 1 to 4 on C with 3 to 6 on D: 3 and 4 are extra versions, 5 and 6 are new. */
const both = withFolder({ ...own(files(1, 4)), chapters: withMoreChapters(own(files(1, 4)), scan(D, files(3, 6))).scan.chapters as Chapter[] }, D)
const row = (chapters: Pick<Chapter, 'key' | 'absolutePath' | 'variants'>[]): string => chapters.map(({ key, absolutePath, variants }) => `${key}${absolutePath ? '@D' : ''}${variants.length ? '+' : ''}`).join(' ')

describe('a second folder', () => {
  it('is remembered with the work, once, and not when it lies in its own', () => {
    expect([both.folders, row(both.chapters)]).toEqual([[D], '1 2 3+ 4+ 5@D 6@D'])
    expect(withFolder(both, `${D.toLowerCase()}\\`).folders).toEqual([D])
    expect(withFolder(both, `${C}\\Extra`).folders).toEqual([D])
    // Nothing of it lies there.
    expect(withFolder(both, 'E:\\Else').folders).toEqual([D])
  })
  it('leaves with its chapters and its extra versions', () => {
    const alone = withoutFolder(both, D)
    expect([row(alone.chapters), 'folders' in alone]).toEqual(['1 2 3 4', false])
  })
  it('is a part of its own for whoever compares it with the disk', () => {
    expect(partIn(both, D)).toMatchObject({ rootPath: D, chapters: [{ key: '3', absolutePath: `${D}\\Chapter 3.cbz` }, { key: '4' }, { key: '5', file: 'Chapter 5.cbz' }, { key: '6' }] })
  })
  it('is looked at with the first one: new chapters in both, and those that are gone from it', () => {
    const look = joinLooks(both, scan(C, files(1, 4)), [scan(D, ['Chapter 3.cbz', 'Chapter 5.cbz', 'Chapter 7.cbz'])])
    expect(row(look.scan.chapters as Chapter[])).toBe('1 2 3+ 4 5@D 7@D')
    expect([...look.lost]).toEqual(['6'])
    const keys = keepChapterKeys(both.chapters, look.scan.chapters, C)
    expect(keys.map(({ key }) => key)).toEqual(['1', '2', '3', '4', '5', '7'])
  })
  it('says nothing about its chapters while it is not there, or empty all of a sudden', () => {
    for (const other of [null, scan(D, [])]) expect(joinLooks(both, scan(C, files(1, 4)), [other])).toMatchObject({ scan: { chapters: { length: 4 } }, lost: { size: 0 }, stillMissing: false })
  })
  it('and neither does its own: its chapters stay, what is new in the other one comes, and the work is still missed', () => {
    for (const first of [null, scan(C, [])]) {
      const look = joinLooks(both, first, [scan(D, files(3, 7))])
      expect([row(look.scan.chapters as Chapter[]), look.lost.size, look.stillMissing]).toEqual(['1 2 3+ 4+ 5@D 6@D 7@D', 0, true])
      expect(keepChapterKeys(both.chapters, look.scan.chapters, C).map(({ key }) => key).join()).toBe('1,2,3,4,5,6,7')
    }
    // Without another folder it is as ever: an empty look, and whoever asked sees that.
    expect(joinLooks(own(files(1, 4)), scan(C, []), [])).toMatchObject({ scan: { chapters: { length: 0 } }, stillMissing: false })
  })
  it('is the own folder once everything lies there: files that were moved over one by one', () => {
    const moved = { ...both, chapters: both.chapters.map((chapter) => ({ ...chapter, absolutePath: `${D}\\${chapter.file}`, variants: [] })), editions: [{ name: 'Colour', path: `${C}\\Colour` }] }
    expect(inOrder(moved)).toMatchObject({ rootPath: D, editions: [{ name: 'Colour', path: `${D}\\Colour` }] })
    expect('folders' in inOrder(moved)).toBe(false)
    // One that is left keeps it, and so does a folder in which only extra versions lie.
    expect(inOrder({ ...moved, chapters: [both.chapters[0], ...moved.chapters.slice(1)] })).toMatchObject({ rootPath: C, folders: [D] })
    expect(inOrder({ ...moved, folders: undefined }).rootPath).toBe(C)
  })
  it('is saved and read again; what makes no sense is left out', () => {
    const stored = (folders: unknown): string[] | undefined => {
      const read = inspectStoredLibrary(JSON.parse(JSON.stringify({ ...prepareLibraryForSave({ ...emptyLibrary(), series: [both] }), series: [{ ...both, folders }], seriesCount: 1 })))
      if (!read.ok) throw new Error(read.reason)
      return read.value.library.series[0].folders
    }
    expect([stored([D]), stored([D, 5, '', D]), stored('x'), stored([])]).toEqual([[D], [D], undefined, undefined])
    expect(() => prepareLibraryForSave({ ...emptyLibrary(), series: [{ ...both, folders: [5] }] })).toThrow()
  })
})

describe('on the disk', () => {
  let dir: string
  beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'manga-more-')) })
  afterAll(() => rmSync(dir, { recursive: true, force: true }))
  const lay = (folder: string, names: string[]): string => { mkdirSync(join(dir, folder), { recursive: true }); for (const name of names) writeFileSync(join(dir, folder, name), 'x'); return join(dir, folder) }

  it('a file that became another one of the same name is noticed too, once', async () => {
    const at = lay('Same names', files(1, 3))
    const series: Series = { ...own([]), rootPath: at, chapters: parseChapterFiles(files(1, 3)) as Chapter[] }
    const told: (string[] | undefined)[] = []
    const round = new FolderRound({ worksIn: () => [series], tell: (_root, changed) => told.push(changed), pauseMs: 0 })
    await round.go([at])
    writeFileSync(join(at, 'Chapter 2.cbz'), 'a better scan')
    await round.go([at])
    await round.go([at])
    expect(told).toEqual([['chapter 2.cbz']])
  })
  it('a chapter that came into either folder is noticed, and a folder that is gone is told of', async () => {
    const [first, second] = [lay('A', files(1, 2)), lay('B', files(3, 4))]
    const series: Series = { ...own([]), rootPath: first, folders: [second], chapters: [...parseChapterFiles(files(1, 2)), ...parseChapterFiles(files(3, 4)).map((chapter) => ({ ...chapter, absolutePath: join(second, chapter.file) }))] as Chapter[] }
    expect([await holdsOthers(series), await holdsOthers(partIn(series, second))]).toEqual([false, false])
    lay('B', ['Chapter 5.cbz'])
    expect([await holdsOthers(series), await holdsOthers(partIn(series, second))]).toEqual([false, true])
    const told: string[] = [], gone: string[] = []
    const round = new FolderRound({ worksIn: (root) => (root === second ? [partIn(series, second)] : [series]), tell: (root) => told.push(root), gone: (root) => gone.push(root), pauseMs: 0 })
    await round.go([first, second])
    rmSync(second, { recursive: true })
    await round.look(second)
    expect([told, gone]).toEqual([[second], [second]])
  })
})
