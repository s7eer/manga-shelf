/** The folders of the library while the app is open: held only as long as somebody is in it, and missed when they are renamed or moved. */
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { restWatches, watchFolder } from '../src/main/folder-watch'
import { WatchedFolders } from '../src/main/watched-folders'

let dir: string
let count = 0
beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'manga-watched-')) })
afterEach(() => restWatches(false))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const nap = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))
async function until(check: () => boolean, patience = 5000): Promise<boolean> {
  for (const end = Date.now() + patience; Date.now() < end; await nap(20)) if (check()) return true
  return check()
}
/** "Drive\\Manga\\<works>", each with a chapter. */
function shelf(names: string[]): { manga: string; works: string[] } {
  const manga = join(dir, `drive-${++count}`, 'Manga')
  const works = names.map((name) => join(manga, name))
  for (const work of works) { mkdirSync(work, { recursive: true }); writeFileSync(join(work, 'Chapter 1.cbz'), 'x') }
  return { manga, works }
}
const rootsOf = (works: string[]): Map<string, string> => new Map(works.map((work) => [work.toLowerCase() + sep, work]))
function start(works: string[], everyMs = 60_000, readAfterMs?: number) {
  const told: string[] = [], gone: string[][] = [], away = new Set<string>()
  const folders = new WatchedFolders({ tell: (root, changed) => told.push(`${root.split(sep).pop()}: ${changed?.join()}`), gone: (roots) => { gone.push(roots.map((root) => root.split(sep).pop()!)); for (const root of roots) away.add(root) }, isAway: (root) => away.has(root), everyMs, readAfterMs })
  folders.track(rootsOf(works))
  return { folders, told, gone, away }
}
const refused = (from: string, to: string): string | null => { try { renameSync(from, to); renameSync(to, from); return null } catch (error) { return (error as NodeJS.ErrnoException).code ?? 'error' } }

describe('a chapter that is there already', () => {
  it('has not changed when somebody reads it, and has when it is written', async () => {
    const { works } = shelf(['Naruto']), file = join(works[0], 'Chapter 1.cbz')
    // Windows notes the time of reading once an hour at most, so the last time has to be longer ago.
    utimesSync(file, new Date(Date.now() - 86_400_000), new Date())
    await nap(400)
    const { folders, told } = start(works, 60_000, 200)
    await nap(300)
    readFileSync(file)
    await nap(2500)
    expect(told).toEqual([])
    writeFileSync(file, 'another one')
    expect(await until(() => told.length > 0)).toBe(true)
    expect(told).toEqual(['Naruto: Chapter 1.cbz'])
    folders.stop()
  })
})

describe('while the person is in another program', () => {
  it('nothing keeps Windows from renaming the folder around the works', async () => {
    const { manga, works } = shelf(['Naruto', 'Bleach'])
    const { folders } = start(works)
    await nap(300)
    // This is what somebody runs into who does it while the folders are held.
    expect(refused(manga, `${manga} old`)).toBe('EPERM')
    restWatches(true)
    expect(await until(() => refused(manga, `${manga} old`) === null)).toBe(true)
    folders.stop()
  })
  it('and once they are back it is watched as before', async () => {
    const { works } = shelf(['Naruto'])
    const { folders, told } = start(works)
    await nap(200)
    restWatches(true)
    writeFileSync(join(works[0], 'Chapter 2.cbz'), 'x')
    await nap(400)
    restWatches(false)
    await nap(300)
    writeFileSync(join(works[0], 'Chapter 3.cbz'), 'x')
    expect(await until(() => told.length > 0)).toBe(true)
    // What came meanwhile is found by the round that begins then (folder-round.ts).
    expect(told).toEqual(['Naruto: Chapter 3.cbz'])
    folders.stop()
  })
  it('whoever wants to know is told that watching goes on', async () => {
    const { works } = shelf(['Naruto'])
    let back = 0
    const watch = watchFolder(works[0], () => {}, () => {}, { onBack: () => { back++ } })
    await nap(100)
    expect(back).toBe(0)
    restWatches(true)
    restWatches(false)
    expect(await until(() => back === 1)).toBe(true)
    watch.close()
    restWatches(true)
    restWatches(false)
    await nap(150)
    expect(back).toBe(1)
  })
  it('a watch that begins while the others rest begins when they do', async () => {
    const { works } = shelf(['Naruto'])
    restWatches(true)
    const { folders, told } = start(works)
    await nap(200)
    expect(refused(join(works[0], '..'), `${join(works[0], '..')} x`)).toBeNull()
    restWatches(false)
    await nap(300)
    writeFileSync(join(works[0], 'Chapter 2.cbz'), 'x')
    expect(await until(() => told.length > 0)).toBe(true)
    folders.stop()
  })
})

describe('a folder that is renamed or moved', () => {
  it('is missed, though its watch goes along with it; all of them are told of together, and once', async () => {
    const { manga, works } = shelf(['Naruto', 'Bleach', 'Berserk'])
    const { folders, gone } = start(works)
    await nap(300)
    renameSync(works[0], `${works[0]} (new name)`)
    mkdirSync(join(manga, 'Elsewhere'))
    renameSync(works[1], join(manga, 'Elsewhere', 'Bleach'))
    await folders.check()
    await folders.check()
    expect(gone).toEqual([['Naruto', 'Bleach']])
    folders.stop()
  })
  it('is looked for by itself every so often, also while nothing is watched', async () => {
    const { works } = shelf(['Naruto'])
    const { folders, gone } = start(works, 100)
    await nap(150)
    restWatches(true)
    renameSync(works[0], `${works[0]} (new name)`)
    expect(await until(() => gone.length > 0)).toBe(true)
    folders.stop()
  })
  it('is watched again when it is tracked once more, after somebody has found it', async () => {
    const { works } = shelf(['Naruto'])
    const { folders, gone, told, away } = start(works)
    await nap(200)
    renameSync(works[0], `${works[0]} x`)
    await folders.check()
    folders.track(rootsOf(works))
    renameSync(`${works[0]} x`, works[0])
    away.clear()
    folders.track(rootsOf(works))
    await nap(200)
    writeFileSync(join(works[0], 'Chapter 2.cbz'), 'x')
    expect(await until(() => told.length > 0)).toBe(true)
    expect(gone).toHaveLength(1)
    folders.stop()
  })
  it('a work inside the folder of another one tells of itself', async () => {
    const { works } = shelf(['Naruto', join('Naruto', 'Gaiden')])
    const { folders, told } = start(works)
    await nap(300)
    writeFileSync(join(works[1], 'Chapter 2.cbz'), 'x')
    expect(await until(() => told.length > 0)).toBe(true)
    await nap(300)
    expect(told).toEqual(['Gaiden: Chapter 2.cbz'])
    folders.stop()
  })
})
