import { mkdirSync, mkdtempSync, promises as fsp, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { AutoImporter } from '../src/main/auto-import'
import { DownloadWatcher } from '../src/main/download-watch'
import { scanFolder } from '../src/main/scanner'

/**
 * Windows keeps telling a watcher that its folder is gone, about 280 000 times a second. The app answered each
 * time by starting its short wait anew: the wait never ended, nothing was read again, and one processor core was
 * busy until the app was closed (98 % measured in the main process).
 */
const base = mkdtempSync(join(tmpdir(), 'manga-shelf-deleted-'))
afterAll(() => rmSync(base, { recursive: true, force: true }))
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
/** As Windows does it. rmSync in Node 24 leaves the name of a watched folder where it was. */
const remove = (folder: string) => fsp.rm(folder, { recursive: true, force: true })
/** What has to come, comes late on a busy computer. */
const soon = (check: () => void) => vi.waitFor(check, 15_000)
const chapter = (root: string, series: string, n: number): void => { const folder = join(root, series, `Chapter ${n}`); mkdirSync(folder, { recursive: true }); writeFileSync(join(folder, '001.jpg'), 'x') }
const busy = async (ms: number): Promise<number> => { const from = process.cpuUsage(); await wait(ms); const used = process.cpuUsage(from); return (used.user + used.system) / 1000 / ms }

describe.skipIf(process.platform !== 'win32')('a watched folder that is deleted', () => {
  it('is noticed, costs nothing, and is read again when it comes back', async () => {
    const root = join(base, 'downloads'); const seen: string[] = []; const states: boolean[] = []
    chapter(root, 'Copper Road', 1)
    const watcher = new DownloadWatcher({ getFolders: () => [{ path: root, layout: 'series' }], onSeries: (event) => seen.push(...event.chapters.map((item) => item.name)), onFolders: ([status]) => states.push(status.exists), debounceMs: 50, stableMs: 200, pollMs: 150 })
    try {
      watcher.start()
      await soon(() => expect(seen).toEqual(['Chapter 1']))
      await remove(root)
      const load = await busy(1500)
      await soon(() => expect(states.at(-1)).toBe(false))
      expect(load).toBeLessThan(0.3)
      chapter(root, 'Copper Road', 2)
      await soon(() => expect(seen).toEqual(['Chapter 1', 'Chapter 2']))
    } finally { watcher.stop() }
  })

  it('does not stop the auto-import folder', async () => {
    const root = join(base, 'auto'); const seen: string[] = []; let known: string[] = []
    chapter(root, 'One', 1)
    const importer = new AutoImporter({ isInLibrary: () => false, scan: scanFolder, known: () => known, saveKnown: (names) => { known = names }, onImport: (scan) => seen.push(scan.folderName), debounceMs: 50, pollMs: 150 })
    try {
      importer.start(root)
      await soon(() => expect(seen).toEqual(['One']))
      await remove(root); await wait(700)
      chapter(root, 'Two', 1)
      await soon(() => expect(seen).toEqual(['One', 'Two']))
    } finally { importer.stop() }
  })

  it('and what holds nothing to read there is not looked through at every turn, only once something came into it', async () => {
    const root = join(base, 'anything'); const seen: string[] = []; const looks: string[] = []; let known: string[] = []
    mkdirSync(join(root, 'Programs', 'Setup'), { recursive: true })
    const scan = async (path: string) => { looks.push(path.split('\\').pop()!); return scanFolder(path) }
    const importer = new AutoImporter({ isInLibrary: () => false, scan, known: () => known, saveKnown: (names) => { known = names }, onImport: (found) => seen.push(found.folderName), debounceMs: 50, pollMs: 100 })
    try {
      importer.start(root); await wait(900)
      expect(looks).toEqual(['Programs'])
      chapter(root, 'Programs', 1); await wait(900)
      expect(seen).toEqual(['Programs'])
    } finally { importer.stop() }
  })
})
