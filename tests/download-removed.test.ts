import { appendFileSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DownloadWatcher } from '../src/main/download-watch'
import { arrivedSinceRemoval, REMOVED_WORK, removedNow, type DownloadChapter, type DownloadSeriesEvent } from '../src/shared/download-folders'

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
    // While the app is open, everything that is told has just arrived.
    expect(names(arrivedSinceRemoval(event(false, at('1', 1000)), removed))).toEqual(['1'])
  })
  it('without a time of its removal, or of a chapter, nothing that lay there comes back', () => {
    expect(arrivedSinceRemoval(event(true, at('1', 9000)), { goneroad: REMOVED_WORK })).toEqual([])
    expect(arrivedSinceRemoval(event(true, at('1')), removed)).toEqual([])
  })
})
