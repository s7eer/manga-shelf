import { appendFileSync, mkdirSync, mkdtempSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DownloadWatcher } from '../src/main/download-watch'
import { arrivedSinceRemoval, downloadNamesOf, REMOVED_WORK, removedNow, type DownloadChapter, type DownloadSeriesEvent } from '../src/shared/download-folders'
import type { Chapter, Series } from '../src/shared/types'

let dir: string
beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'manga-removed-')) })
afterAll(() => rmSync(dir, { recursive: true, force: true }))
const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))
const png = Buffer.from([137, 80, 78, 71, 1, 2, 3])

describe('what lay in a download folder at the start is told as such', () => {
  it('also when it is told by a later look, and never together with what came after', async () => {
    const root = join(dir, 'start')
    const chapter = (name: string): string => { const at = join(root, 'Old Work', name); mkdirSync(at, { recursive: true }); writeFileSync(join(at, '001.png'), png); return at }
    chapter('Chapter 1')
    chapter('Chapter 2')
    // This one was being written while the app started.
    const growing = join(root, 'Old Work', 'Chapter 3.cbz')
    writeFileSync(growing, 'x')
    const told: DownloadSeriesEvent[] = []
    const watcher = new DownloadWatcher({ getFolders: () => [{ path: root, layout: 'series' }], onSeries: (event) => told.push(event), debounceMs: 40, stableMs: 300, pollMs: 100 })
    watcher.start()
    await wait(120)
    appendFileSync(growing, 'more')
    await wait(60)
    chapter('Chapter 4')
    for (let i = 0; i < 40 && told.flatMap((event) => event.chapters).length < 4; i++) await wait(100)
    watcher.stop()
    const names = (initial: boolean): string[] => told.filter((event) => event.initial === initial).flatMap((event) => event.chapters.map((entry) => entry.name)).sort()
    expect(names(true)).toEqual(['Chapter 1', 'Chapter 2'])
    expect(names(false)).toEqual(['Chapter 3.cbz', 'Chapter 4'])
    expect(told.flatMap((event) => event.chapters).every((entry) => Math.abs(entry.arrivedAt! - Date.now()) < 60_000)).toBe(true)
  })
  it('a chapter counts from when it came here, also when its pictures are older', async () => {
    const root = join(dir, 'old pictures')
    mkdirSync(join(root, 'Work', 'Chapter 1'), { recursive: true })
    const picture = join(root, 'Work', 'Chapter 1', '001.png')
    writeFileSync(picture, png)
    // Some downloaders give a picture the date the site has for it.
    utimesSync(picture, new Date('2020-01-01'), new Date('2020-01-01'))
    const told: DownloadSeriesEvent[] = []
    const watcher = new DownloadWatcher({ getFolders: () => [{ path: root, layout: 'series' }], onSeries: (event) => told.push(event), debounceMs: 40, stableMs: 200, pollMs: 100 })
    watcher.start()
    for (let i = 0; i < 40 && !told.length; i++) await wait(100)
    watcher.stop()
    expect(Math.abs(told[0].chapters[0].arrivedAt! - Date.now())).toBeLessThan(60_000)
  })
})

describe('when a chapter came into the folder while the app is open', () => {
  it('is when it was written, or, for one that was moved here, when it was seen', async () => {
    const root = join(dir, 'open')
    const old = join(dir, 'elsewhere')
    mkdirSync(root)
    mkdirSync(old)
    writeFileSync(join(old, 'Chapter 2.cbz'), 'x')
    const told: DownloadSeriesEvent[] = []
    // Slow to look, as the app is with a folder inside the download folder.
    const watcher = new DownloadWatcher({ getFolders: () => [{ path: root, layout: 'series' }], onSeries: (event) => told.push(event), debounceMs: 300, stableMs: 200, pollMs: 600, justNowMs: 1500 })
    watcher.start()
    await wait(1700)
    mkdirSync(join(root, 'Work'))
    const before = Date.now()
    writeFileSync(join(root, 'Work', 'Chapter 1.cbz'), 'x')
    const written = Date.now()
    renameSync(join(old, 'Chapter 2.cbz'), join(root, 'Work', 'Chapter 2.cbz'))
    for (let i = 0; i < 60 && told.flatMap((event) => event.chapters).length < 2; i++) await wait(100)
    watcher.stop()
    const at = (name: string): number => told.flatMap((event) => event.chapters).find((entry) => entry.name === name)!.arrivedAt!
    expect(at('Chapter 1.cbz')).toBeGreaterThanOrEqual(before - 20)
    expect(at('Chapter 1.cbz')).toBeLessThanOrEqual(written + 20)
    // Its own dates are from before; it came here after the other one was written.
    expect(at('Chapter 2.cbz')).toBeGreaterThan(written)
  })
})

describe('the names a removed series has in the download folders', () => {
  const folders = [{ path: 'D:\\dl' }, { path: 'E:\\Phone' }]
  const series = (chapters: Partial<Chapter>[], extra: Partial<Series> = {}) => ({ chapters: chapters.map((chapter) => ({ key: '1', number: 1, label: '', file: 'x', variants: [], ...chapter })), ...extra })

  it('a series that was made from a download', () => {
    expect(downloadNamesOf(series([{}], { downloadSource: { folder: 'd:/dl/', layout: 'series', name: 'Silver Road' } }), folders)).toEqual(['Silver Road'])
    // Files that were chosen one by one lie in any folder.
    expect(downloadNamesOf(series([{}], { downloadSource: { folder: 'C:\\Manga', layout: 'flat', name: 'Silver Road' } }), folders)).toEqual([])
  })
  it('a folder of one\'s own, or a work of a site, that downloaded chapters have joined', () => {
    const joined = series([{}, { absolutePath: 'D:\\dl\\Choujin X\\Chapter 94' }, { absolutePath: 'E:\\Phone\\MangaDex (EN)\\Choujin-X\\Ch. 95' }])
    expect(downloadNamesOf(joined, folders)).toEqual(['Choujin X', 'Choujin-X'])
    // Also when they only became editions, and for files that lie side by side.
    expect(downloadNamesOf(series([{ variants: [{ name: 'copy', file: 'x', absolutePath: 'D:\\dl\\Choujin X\\Chapter 1' }, { name: 'upscaled', file: 'x', absolutePath: 'F:\\Upscaled\\Choujin X\\Chapter 1' }] }]), folders)).toEqual(['Choujin X'])
    expect(downloadNamesOf(series([{ absolutePath: 'D:\\dl\\Copper Gate - Ch 12.cbz' }]), folders)).toEqual(['Copper Gate'])
    expect(downloadNamesOf(series([{ absolutePath: 'D:\\dl2\\Choujin X\\Chapter 94' }]), folders)).toEqual([])
  })
})

describe('a work that was removed from the library', () => {
  const at = (name: string, arrivedAt?: number): DownloadChapter => ({ name, path: `D:\\dl\\Gone Road\\${name}`, kind: 'images', number: 1, key: name, label: name, ...(arrivedAt ? { arrivedAt } : {}) })
  const event = (initial: boolean, ...chapters: DownloadChapter[]): DownloadSeriesEvent => ({ folder: 'D:\\dl', layout: 'series', name: 'Gone Road', seriesPath: 'D:\\dl\\Gone Road', chapters, initial })
  const removed = { goneroad: removedNow(5000) }
  const names = (chapters: DownloadChapter[]): string[] => chapters.map((entry) => entry.name)

  it('stays out with everything that lay there when it was removed', () => {
    expect(arrivedSinceRemoval(event(true, at('1', 1000), at('2', 4000)), removed)).toEqual([])
    expect(names(arrivedSinceRemoval(event(true, at('1', 1000)), {}))).toEqual(['1'])
    expect(names(arrivedSinceRemoval(event(true, at('1', 1000)), { goneroad: 'some-series' }))).toEqual(['1'])
  })
  it('comes back with what was downloaded later, also while the app was closed', () => {
    expect(names(arrivedSinceRemoval(event(true, at('1', 1000), at('3', 9000)), removed))).toEqual(['3'])
    expect(names(arrivedSinceRemoval(event(false, at('3', 9000)), removed))).toEqual(['3'])
    // It was finished a moment before the removal, and is only told now.
    expect(names(arrivedSinceRemoval(event(false, at('2', 4999)), removed))).toEqual([])
  })
  it('without a time of its removal, or of a chapter, nothing that lay there comes back', () => {
    expect(arrivedSinceRemoval(event(true, at('1', 9000)), { goneroad: REMOVED_WORK })).toEqual([])
    expect(arrivedSinceRemoval(event(true, at('1')), removed)).toEqual([])
  })
})
