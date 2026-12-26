/**
 * The folder that chapters from sites are saved in. People choose "Pictures", a USB drive, or the folder their manga lie in,
 * and only wanted to say where to save: what else lies there is not the app's to take.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { scanChosen } from '../src/main/add-files'
import { AutoImporter } from '../src/main/auto-import'
import { DownloadWatcher } from '../src/main/download-watch'
import { NOTE, SavedChapters } from '../src/main/saved-chapters'
import { isSavedHere } from '../src/main/saved-works'
import { foldersToWatch, type DownloadFolder, type DownloadSeriesEvent } from '../src/shared/download-folders'
import { lacks } from '../src/shared/download-import'
import type { ScanResult, Series } from '../src/shared/types'

const dirs: string[] = []
const ends: (() => void)[] = []
afterEach(() => { for (const end of ends.splice(0)) end(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })
const folder = (): string => { const dir = mkdtempSync(join(tmpdir(), 'manga-own-')); dirs.push(dir); return dir }
const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))
const until = async (check: () => boolean, ms = 8000): Promise<void> => { for (const end = Date.now() + ms; !check() && Date.now() < end;) await wait(20) }

const WORK = 'https://site.test/work/a'
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 1, 0xff, 0xd9])
const pictures = (at: string, names = ['001.jpg', '002.jpg']): string => { mkdirSync(at, { recursive: true }); for (const name of names) writeFileSync(join(at, name), jpeg); return at }
/** A chapter as the app saves it, with its note. */
const saved = (at: string, number: number, work = WORK): string => {
  pictures(at)
  writeFileSync(join(at, NOTE), JSON.stringify({ version: 1, sourceId: 'hazelwood', workUrl: work, workTitle: 'Work', chapterUrl: `${work}/${number}`, chapterTitle: `Chapter ${number}`, pages: ['https://img.test/1.jpg', 'https://img.test/2.jpg'] }))
  return at
}

const work = (title: string, numbers: number[]): Series => ({
  id: title, title, rootPath: `D:\\Books\\${title}`, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1,
  chapters: numbers.map((number) => ({ key: String(number), number, label: `Chapter ${number}`, file: `Chapter ${number}`, kind: 'images', variants: [] }))
})

describe('the folders that are looked through', () => {
  const list: DownloadFolder[] = [{ path: 'D:\\HakuNeko', layout: 'series' }]
  it('are those somebody added, and the one the app saves in, where only its own chapters count', () => {
    expect(foldersToWatch({})).toEqual([])
    expect(foldersToWatch({ downloadFolders: list })).toEqual(list)
    expect(foldersToWatch({ downloadFolders: list, webDownloadFolder: 'E:\\' })).toEqual([...list, { path: 'E:\\', layout: 'series', own: true }])
  })
  it('one that was added on purpose, or by an earlier version, is looked through for everything', () => {
    expect(foldersToWatch({ downloadFolders: list, webDownloadFolder: 'd:/hakuneko/' })).toEqual(list)
  })
})

describe('the folder the app saves in', () => {
  function watch(root: string, chapters = new SavedChapters(folder()), own: { own?: true } = { own: true }, joins?: (seriesPath: string) => ((chapter: string) => boolean) | null) {
    const told: DownloadSeriesEvent[] = []
    const there: string[] = []
    const watcher = new DownloadWatcher({ getFolders: () => [{ path: root, layout: 'series', ...own }], own: chapters, joins, onSeries: (event) => told.push(event), onThere: ({ path }) => there.push(path), debounceMs: 20, stableMs: 100, pollMs: 100 })
    ends.push(() => watcher.stop())
    watcher.start()
    return { told, there, watcher, chapters, names: () => told.flatMap((event) => event.chapters.map((chapter) => `${event.name}/${chapter.name}`)).sort() }
  }
  /** "Pictures", as many people have it, and the two chapters the app put there. */
  function full(): string {
    const root = folder()
    pictures(join(root, 'Camera Roll', '2024-05')); pictures(join(root, 'Phone', '2023', '11')); pictures(join(root, 'Family', 'Trip 1'))
    mkdirSync(join(root, 'Signals and Systems')); writeFileSync(join(root, 'Signals and Systems', 'Chapter 1.pdf'), '%PDF-1.4')
    for (const number of [1, 2, 3]) pictures(join(root, 'Silver Charlie', `Chapter ${number}`))
    saved(join(root, 'Silver Charlie', 'Chapter 4'), 4)
    return root
  }
  it('gives what the app made there, and nothing of what else lies in it', async () => {
    const at = watch(full())
    await until(() => at.names().length > 0)
    await wait(400)
    expect(at.names()).toEqual(['Silver Charlie/Chapter 4'])
    // Read from its note: on a new PC no list knows it.
    expect(at.chapters.of(at.told[0].chapters[0].path)).toMatchObject({ workUrl: WORK, chapterUrl: `${WORK}/4` })
    expect(at.told[0]).toMatchObject({ initial: true, layout: 'series' })
  })
  it('the same folder, added as a download folder, gives everything as before', async () => {
    const at = watch(full(), undefined, {})
    await until(() => at.names().length >= 7)
    expect(at.names()).toEqual(expect.arrayContaining(['Silver Charlie/Chapter 1', 'Silver Charlie/Chapter 4', 'Signals and Systems/Chapter 1.pdf']))
  })
  it('a chapter without a note that the app saved for a folder work arrives as well, soon after it is finished', async () => {
    const root = full(), at = watch(root)
    await until(() => at.names().length > 0)
    const chapter = pictures(join(root, 'Silver Delta', 'Chapter 7'))
    at.chapters.add({ sourceId: 'hazelwood', workUrl: `${WORK}-d`, chapterUrl: `${WORK}-d/7`, folder: chapter, joined: true, pageCount: 2 })
    await until(() => at.names().length > 1)
    expect(at.names()).toEqual(['Silver Charlie/Chapter 4', 'Silver Delta/Chapter 7'])
    expect(at.told.at(-1)).toMatchObject({ initial: false, name: 'Silver Delta' })
    expect((await at.watcher.status()).map((status) => [status.exists, status.own])).toEqual([[true, true]])
  })
  it('on a new PC no list knows a chapter that joined a folder work: it counts when that work is here and lacks it', async () => {
    const root = full()
    for (const name of ['Chapter 7', 'Extra', 'Cover']) pictures(join(root, 'Silver Delta', name))
    const works = [{ ...work('Silver: Delta', [1, 2, 7]), rootPath: 'D:\\Books\\Silver Delta' }, { ...work('Silver Charlie', [1, 2]), rootPath: 'D:\\Books\\Charlie' }, work('Phone', [1])]
    const at = watch(root, undefined, undefined, (seriesPath) => lacks(works, seriesPath))
    await until(() => at.names().length > 1)
    await wait(300)
    // Chapter 7 of the one is there, and so are 1 and 2 of the other. "2023" in "Phone" is a chapter of nothing.
    expect(at.names()).toEqual(['Silver Charlie/Chapter 3', 'Silver Charlie/Chapter 4'])
  })
  it('a folder that is there again is told, for what waited for it', async () => {
    const root = full(), away = `${root}-away`
    const at = watch(root)
    await until(() => at.there.length === 1)
    renameSync(root, away)
    dirs.push(away)
    await until(() => !existsSync(root))
    await wait(400)
    renameSync(away, root)
    await until(() => at.there.length === 2)
    expect(at.there).toEqual([root, root])
  })
  it('chapters that were deleted are not told, and a folder that is gone says so', async () => {
    const root = full(), chapters = new SavedChapters(folder())
    chapters.add({ sourceId: 'hazelwood', workUrl: WORK, chapterUrl: `${WORK}/9`, folder: join(root, 'Silver Charlie', 'Chapter 9') })
    const at = watch(root, chapters)
    await until(() => at.names().length > 0)
    expect(at.names()).toEqual(['Silver Charlie/Chapter 4'])
    rmSync(root, { recursive: true, force: true })
    let gone = false
    for (let i = 0; i < 100 && !gone; i++) { await wait(50); gone = !(await at.watcher.status())[0].exists }
    expect(gone).toBe(true)
  })
})

describe('one folder for auto-import and for downloads', () => {
  function importer(root: string, chapters: SavedChapters, downloads = root, library: string[] = []) {
    let known: string[] = []
    let scans = 0
    const found: ScanResult[] = []
    const auto = new AutoImporter({
      isInLibrary: () => false, known: () => known, saveKnown: (names) => { known = names }, onImport: (scan) => found.push(scan),
      scan: async (path) => { scans++; return scanChosen([path], { importBytes: async () => 'cover.jpg' }) },
      isOwnChapter: (path) => isSavedHere(chapters, path, downloads, (work) => library.includes(work)), debounceMs: 10, pollMs: 60_000
    })
    ends.push(() => auto.stop())
    /** One look at a time: another one that is asked for meanwhile only comes afterwards. */
    const idle = async (): Promise<void> => { do await wait(20); while ((auto as unknown as { running: boolean }).running) }
    const sweep = async (): Promise<void> => { await idle(); await auto.sweep(); await idle() }
    return { sweep, look: async (at = root) => { auto.start(at); await sweep() }, titles: () => found.map((scan) => scan.folderName).sort(), scans: () => scans, known: () => known }
  }
  it('looks at everything anew when another folder is chosen', async () => {
    const root = folder(), other = folder(), chapters = new SavedChapters(folder())
    for (const number of [1, 2]) {
      saved(join(root, 'Silver Bravo', `Chapter ${number}`), number)
      pictures(join(other, 'Silver Bravo', `Chapter ${number}`))
    }
    const at = importer(root, chapters)
    await at.look()
    expect(at.titles()).toEqual([])
    // The same names, and this work the app did not download.
    await at.look(other)
    expect(at.titles()).toEqual(['Silver Bravo'])
  })
  it('takes no work the app downloaded itself, with its note or without', async () => {
    const root = folder(), chapters = new SavedChapters(folder())
    for (const number of [1, 2]) pictures(join(root, 'Old Friend', `Chapter ${number}`))
    for (const number of [1, 2]) saved(join(root, 'Silver Bravo', `Chapter ${number}`), number)
    chapters.add({ sourceId: 'hazelwood', workUrl: `${WORK}-d`, chapterUrl: `${WORK}-d/7`, folder: pictures(join(root, 'Silver Delta', 'Chapter 7')), joined: true })
    const at = importer(root, chapters)
    await at.look()
    expect(at.titles()).toEqual(['Old Friend'])
    // Not looked through again and again while nothing changes in them.
    const scans = at.scans()
    await at.sweep()
    await at.sweep()
    expect(at.scans()).toBe(scans)
    // Somebody puts chapters of their own beside those: now it is theirs, too.
    pictures(join(root, 'Silver Bravo', 'Chapter 3'))
    await at.sweep()
    expect(at.titles()).toEqual(['Old Friend', 'Silver Bravo'])
  })
  it('nor from a folder for downloads inside it', async () => {
    const root = folder(), chapters = new SavedChapters(folder())
    for (const number of [1, 2]) { saved(join(root, 'Downloads', 'Silver Bravo', `Chapter ${number}`), number); saved(join(root, 'Downloads', 'Silver Alpha', `Chapter ${number}`), number, `${WORK}-2`) }
    const at = importer(root, chapters, join(root, 'Downloads'))
    await at.look()
    expect(at.titles()).toEqual([])
    expect(readdirSync(join(root, 'Downloads'))).toHaveLength(2)
  })
  it('but one that was saved on another PC is new here, though its notes are the same', async () => {
    const root = folder(), chapters = new SavedChapters(folder())
    for (const number of [1, 2]) saved(join(root, 'Silver Bravo', `Chapter ${number}`), number)
    // Saved here at an earlier time, when this folder was the one for downloads.
    chapters.add({ sourceId: 'hazelwood', workUrl: `${WORK}-d`, chapterUrl: `${WORK}-d/7`, folder: saved(join(root, 'Silver Delta', 'Chapter 7'), 7, `${WORK}-d`) })
    const at = importer(root, chapters, folder())
    await at.look()
    expect(at.titles()).toEqual(['Silver Bravo'])
  })
  it('unless the library has that very work from its site: then the chapters are more of it', async () => {
    const root = folder(), chapters = new SavedChapters(folder())
    for (const number of [4, 5]) saved(join(root, 'Silver Bravo', `Chapter ${number}`), number)
    const at = importer(root, chapters, folder(), [WORK])
    await at.look()
    expect(at.titles()).toEqual([])
    expect((await chapters.list(WORK)).map((entry) => entry.chapterUrl)).toEqual([`${WORK}/4`, `${WORK}/5`])
  })
})
