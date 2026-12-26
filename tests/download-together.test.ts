import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { DownloadWatcher } from '../src/main/download-watch'

let dir: string
beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'manga-together-')) })
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))
/** A series in a download folder, and what the watcher tells about it: the names in each message. */
function watched(name: string): { put: (file: string) => string; told: string[][]; stop: () => void } {
  const root = join(dir, name)
  mkdirSync(join(root, 'Series'), { recursive: true })
  const told: string[][] = []
  const watcher = new DownloadWatcher({ getFolders: () => [{ path: root, layout: 'series' }], onSeries: (event) => { told.push(event.chapters.map((chapter) => chapter.name)) }, debounceMs: 40, stableMs: 400, pollMs: 110 })
  watcher.start()
  return { told, stop: () => watcher.stop(), put: (file) => { const path = join(root, 'Series', file); writeFileSync(path, 'x'); return path } }
}

it('chapters that arrive together are told together, whenever the watcher happens to look', async () => {
  // Twelve folders, each at another moment between two looks. Before, one pair in four was told in two parts.
  const told = await Promise.all(Array.from({ length: 12 }, async (_, index) => {
    const folder = watched(`pair ${index}`)
    await wait(150 + index * 9)
    folder.put('Ch. 10.cbz')
    await wait(35)
    folder.put('Ch. 11.cbz')
    await wait(1500)
    folder.stop()
    return folder.told
  }))
  expect(told).toEqual(Array(12).fill([['Ch. 10.cbz', 'Ch. 11.cbz']]))
})

it('a finished chapter does not wait for long when another one is still coming in', async () => {
  const folder = watched('slow')
  await wait(150)
  folder.put('Ch. 1.cbz')
  const growing = folder.put('Ch. 2.cbz')
  for (let i = 0; i < 24; i++) { await wait(60); appendFileSync(growing, 'more') }
  expect(folder.told).toEqual([['Ch. 1.cbz']])
  await vi.waitFor(() => expect(folder.told).toEqual([['Ch. 1.cbz'], ['Ch. 2.cbz']]), 15_000)
  folder.stop()
})
