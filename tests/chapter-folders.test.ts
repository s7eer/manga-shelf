import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { DownloadWatcher } from '../src/main/download-watch'
import { scanFolder } from '../src/main/scanner'

const root = mkdtempSync(join(tmpdir(), 'manga-shelf-folders-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))
let count = 0
/** A series folder with these files; a name ending in "/" is a chapter folder with one picture. */
function series(files: string[]): { downloads: string; folder: string } {
  const downloads = join(root, `case-${++count}`)
  const folder = join(downloads, 'Some Series')
  for (const file of files) { const path = join(folder, file.endsWith('/') ? `${file}001.jpg` : file); mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, 'x') }
  return { downloads, folder }
}
const names = async (folder: string): Promise<string[]> => (await scanFolder(folder)).chapters.map((chapter) => chapter.file)
/** The chapters that a download folder gives the library: one for each key. */
async function watched(downloads: string): Promise<string[]> {
  const keys = new Map<string, string>()
  const watcher = new DownloadWatcher({ getFolders: () => [{ path: downloads, layout: 'series' }], onSeries: (event) => { for (const chapter of event.chapters) if (!keys.has(chapter.key)) keys.set(chapter.key, chapter.name) }, debounceMs: 10, stableMs: 60, pollMs: 100 })
  watcher.start()
  // Until something came and nothing more does: how long that takes depends on the computer.
  for (let quiet = 0, seen = 0; quiet < 5; seen = keys.size) {
    await new Promise((done) => setTimeout(done, 100))
    quiet = keys.size && keys.size === seen ? quiet + 1 : 0
  }
  watcher.stop()
  return [...keys.values()]
}
const seasons = [1, 2].flatMap((season) => [1, 2, 3].map((n) => `S${season} - Chapter ${n}.cbz`))

describe('whole folders', () => {
  it('reads the seasons of a webtoon one after the other', async () => {
    expect(await names(series(seasons).folder)).toEqual(seasons)
  })

  it('loses no season in a download folder', async () => {
    expect((await watched(series(seasons).downloads)).sort()).toEqual(seasons)
  })

  it('loses no chapter named in Arabic in a download folder', async () => {
    expect(await watched(series(['الفصل 1/', 'الفصل 2/', 'الفصل 3/']).downloads)).toHaveLength(3)
  })

  it('finds chapters inside volume folders', async () => {
    expect((await scanFolder(series(['Volume 1/Chapter 1/', 'Volume 1/Chapter 2/', 'Volume 2/Chapter 3.cbz']).folder)).chapters).toHaveLength(3)
  })

  it('takes a folder of pictures as one chapter', async () => {
    expect((await scanFolder(series(['001.jpg', '002.jpg']).folder)).chapters).toHaveLength(1)
  })

  it('takes pages that a browser saved as .jfif, and names a chapter of pictures that nobody can show', async () => {
    const at = series(['Chapter 1/1.png', 'Chapter 1/2.jfif', 'Chapter 2/1.jfif', 'Chapter 2/2.JPE', 'Chapter 3/1.bmp', 'Chapter 4/1.tif', 'Chapter 4/2.tif'])
    const scan = await scanFolder(at.folder)
    expect(scan.chapters.map((chapter) => chapter.file)).toEqual(['Chapter 1', 'Chapter 2', 'Chapter 3'])
    expect(scan.skipped).toEqual(['Chapter 4'])
    // A scan of the cover beside the chapters is no chapter that is missing.
    writeFileSync(join(at.folder, 'cover.tif'), 'x')
    expect((await scanFolder(at.folder)).skipped).toEqual(['Chapter 4'])
    expect((await scanFolder(join(at.folder, 'Chapter 4'))).skipped).toEqual(['Chapter 4'])
  })

  it('takes a chapter that is called incomplete, but nothing that is still being written', async () => {
    const files = ['.5 Prologue.cbz', 'Chapter 1.cbz', 'Chapter 2 - Incomplete.cbz', 'Chapter 3.cbz']
    const at = series([...files, 'Chapter 4.cbz.part', 'Chapter 5.part/', '._Chapter 1.cbz'])
    expect((await names(at.folder)).sort()).toEqual(files)
    // Where files still arrive, that word is written by the program that brings them.
    expect((await watched(at.downloads)).sort()).toEqual(['Chapter 1.cbz', 'Chapter 3.cbz'])
  })

  it('keeps the parts of one chapter apart', async () => {
    const files = ['Chapter 12 Part 1.cbz', 'Chapter 12 Part 2.cbz', 'Chapter 13.cbz']
    const at = series(files)
    expect(await names(at.folder)).toEqual(files)
    expect((await watched(at.downloads)).sort()).toEqual(files)
  })
})
