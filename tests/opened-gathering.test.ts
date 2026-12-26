import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LookedAt } from '../src/main/opened/look-at-files'
import { OpenedFiles } from '../src/main/opened/opened-files'
import { OpenedPlaces } from '../src/main/opened/opened-places'

let dir: string
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'manga-given-')); vi.useFakeTimers({ now: 1_000_000 }) })
afterEach(() => { vi.useRealTimers(); rmSync(dir, { recursive: true, force: true }) })

/** Every file is a work of its own, called like it. */
const found = (paths: string[]): LookedAt => ({
  shelves: [], translations: [], problems: [], known: [],
  works: paths.map((path) => ({ given: [path], around: 'own', scan: { rootPath: 'D:\\Manga', folderName: path, suggestedVolumeMap: null, loose: true, chapters: [{ key: '1', number: 1, label: 'Chapter 1', file: path, absolutePath: path, kind: 'zip', variants: [] }] } }))
})
function program(files: string[] = [], look: (paths: string[]) => Promise<LookedAt> = async (paths) => found(paths)) {
  const tell = vi.fn()
  const opened = new OpenedFiles({ given: { files, startedAt: 1_000_000 }, places: new OpenedPlaces(dir), look, tell })
  const take = async () => { const taking = opened.take(); await vi.advanceTimersByTimeAsync(1000); const all = await taking; return all && { id: all.id, works: all.works.map(({ given }) => given[0]), problems: all.problems } }
  return { opened, tell, take }
}

describe('what several starts of the program were given', () => {
  it('is one opening when Windows made them for one press, whenever they get through', async () => {
    const { opened, tell, take } = program()
    expect(await take()).toBeNull()
    opened.give({ files: ['D:\\a.cbz'], startedAt: 2_000_000 })
    expect(tell).toHaveBeenCalledTimes(1)
    expect(await take()).toMatchObject({ works: ['D:\\a.cbz'] })
    // Started with the first, and seconds later there.
    opened.give({ files: ['D:\\b.cbz'], startedAt: 2_000_400 })
    opened.give({ files: ['D:\\c.cbz'], startedAt: 2_000_900 })
    const all = await take()
    expect(all).toMatchObject({ id: 1, works: ['D:\\a.cbz', 'D:\\b.cbz', 'D:\\c.cbz'] })
    expect(await take()).toBeNull()
    // Pressed twice.
    opened.give({ files: ['D:\\A.cbz'], startedAt: 2_001_000 })
    expect(await take()).toBeNull()
    opened.give({ files: ['D:\\a.cbz'], startedAt: 2_009_000 })
    expect(await take()).toMatchObject({ id: 2, works: ['D:\\a.cbz'] })
  })

  it('a start without files gives nothing, and neither does nonsense', async () => {
    const { opened, tell, take } = program()
    for (const nothing of [undefined, null, {}, { files: [] }, { files: [3, ''] }, 'x']) opened.give(nothing)
    expect(tell).not.toHaveBeenCalled()
    expect(await take()).toBeNull()
  })

  it('the file opened now does not wait for one on a drive that does not answer', async () => {
    const { opened, take } = program(['Z:\\far.cbz'], async (paths) => (paths[0].startsWith('Z') ? new Promise(() => {}) : found(paths)))
    const first = take()
    await vi.advanceTimersByTimeAsync(500)
    opened.give({ files: ['D:\\near.cbz'], startedAt: 5_000_000 })
    await vi.advanceTimersByTimeAsync(1000)
    expect(await first).toMatchObject({ id: 2, works: ['D:\\near.cbz'] })
  })

  it('says so when nothing comes of it', async () => {
    const { opened } = program(['Z:\\far.cbz'], () => new Promise(() => {}))
    const taking = opened.take()
    await vi.advanceTimersByTimeAsync(61_000)
    expect(await taking).toMatchObject({ works: [], problems: [{ name: 'far.cbz', message: 'It is taking too long to respond. Check that its drive is connected and try again.' }] })
    const broken = program(['D:\\a.cbz'], async () => { throw new Error('x') })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await broken.take())?.problems).toMatchObject([{ name: 'a.cbz' }])
  })

  it('may be read by the window, and nothing beside it', async () => {
    const { opened, take } = program(['D:\\Manga\\a.cbz'])
    expect(opened.allows('D:\\Manga\\a.cbz')).toBe(false)
    await take()
    expect(opened.allows('d:/manga/A.CBZ')).toBe(true)
    for (const other of ['D:\\Manga\\b.cbz', 'D:\\Manga', 'D:\\Manga\\a.cbz.exe']) expect(opened.allows(other)).toBe(false)
  })

  it('a picture on a drive opens the pictures beside it, and not the drive', async () => {
    const { opened, take } = program(['D:\\a.png'], async () => ({
      ...found([]),
      works: [{ given: ['D:\\'], around: 'everything', page: 1, scan: { rootPath: 'D:\\', folderName: 'D:\\', suggestedVolumeMap: null, chapters: [{ key: 'D', number: Number.NaN, label: 'D', file: '', kind: 'images', absolutePath: 'D:\\', variants: [] }] } }]
    }))
    await take()
    expect(['D:\\', 'D:\\b.png', 'D:\\Private\\c.png', 'E:\\b.png'].map((path) => opened.allows(path))).toEqual([true, true, false, false])
  })
})
