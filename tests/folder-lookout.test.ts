import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { FolderLookout } from '../src/main/folder-lookout'
import { watchFolder, type FolderWatch } from '../src/main/folder-watch'

const base = mkdtempSync(join(tmpdir(), 'manga-lookout-'))
afterAll(() => rmSync(base, { recursive: true, force: true }))
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

/** A few drives as the test says they are. */
const lookout = (folders: string[], there: Set<string>, slow = 0) => {
  const told: string[] = []
  const asked: string[] = []
  let running = 0
  let most = 0
  const unwatched = [...folders]
  const look = new FolderLookout({
    unwatched: () => unwatched, changed: (list) => told.push(...list), everyMs: 10,
    isFolder: async (path) => { asked.push(path); most = Math.max(most, ++running); await wait(slow); running--; return there.has(path) }
  })
  return { look, told, asked, unwatched, most: () => most }
}

describe('folders that are not there', () => {
  it('are told once when they come back, and when they go again', async () => {
    const there = new Set(['C:\\'])
    const { look, told } = lookout(['X:\\Manga\\One'], there)
    look.watch()
    await wait(60)
    expect(told).toEqual([])
    there.add('X:\\').add('X:\\Manga\\One')
    await wait(60)
    expect(told).toEqual(['X:\\Manga\\One'])
    there.delete('X:\\')
    await wait(60)
    expect(told).toHaveLength(2)
    look.stop()
  })

  it('are all told of when their drive is back, though each is watched again from then on', async () => {
    const there = new Set(['X:\\', 'X:\\a', 'X:\\b', 'X:\\c'])
    let unwatched = ['X:\\a', 'X:\\b', 'X:\\c']
    const told: string[] = []
    const look = new FolderLookout({ unwatched: () => unwatched, changed: (list) => { unwatched = []; told.push(...list) }, everyMs: 5, isFolder: async (path) => there.has(path) })
    look.watch()
    await wait(40)
    expect(told).toEqual(['X:\\a', 'X:\\b', 'X:\\c'])
    look.stop()
  })

  it('are asked for one at a time, and a missing drive is asked only once for all of them', async () => {
    const { look, asked, most } = lookout(['X:\\a', 'X:\\b', '\\\\nas\\manga\\c', '\\\\nas\\manga\\d'], new Set(), 15)
    look.watch()
    look.watch()
    await wait(35)
    look.stop()
    expect(asked.slice(0, 2)).toEqual(['X:\\', '\\\\nas\\manga\\'])
    expect(asked.every((path) => ['X:\\', '\\\\nas\\manga\\'].includes(path))).toBe(true)
    expect(most()).toBe(1)
  })

  it('are no longer looked for when nothing is missing', async () => {
    const { look, asked, unwatched } = lookout(['X:\\a'], new Set())
    look.watch()
    await wait(30)
    unwatched.length = 0
    await wait(30)
    const before = asked.length
    await wait(50)
    expect(asked.length).toBe(before)
    look.stop()
  })
})

describe.skipIf(process.platform !== 'win32')('a folder on disk', () => {
  it('is watched, noticed when it is deleted without keeping the processor busy, and found when it is back', async () => {
    const folder = join(base, 'Mine')
    mkdirSync(folder)
    const seen: string[] = []
    const own: { watch: FolderWatch | null } = { watch: null }
    const start = () => { own.watch = watchFolder(folder, () => seen.push('change'), () => { own.watch = null; seen.push('gone'); look.watch() }) }
    const look: FolderLookout = new FolderLookout({ unwatched: () => (own.watch ? [] : [folder]), changed: () => { seen.push('back'); start() }, everyMs: 30 })
    start()
    writeFileSync(join(folder, 'ch1.cbz'), 'x')
    await wait(150)
    expect(seen).toContain('change')
    rmSync(folder, { recursive: true, force: true })
    await wait(300)
    expect(seen.filter((entry) => entry === 'gone')).toHaveLength(1)
    const from = process.cpuUsage()
    await wait(700)
    const used = process.cpuUsage(from)
    expect((used.user + used.system) / 1000 / 700).toBeLessThan(0.4)
    mkdirSync(join(base, 'away'))
    writeFileSync(join(base, 'away', 'ch1.cbz'), 'x')
    renameSync(join(base, 'away'), folder)
    await wait(200)
    expect(seen.at(-1)).toBe('back')
    look.stop()
    own.watch?.close()
  })
})
