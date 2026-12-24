import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { FolderLookout, foldersAway } from '../src/main/folder-lookout'
import { watchFolder } from '../src/main/folder-watch'

const base = mkdtempSync(join(tmpdir(), 'manga-lookout-'))
afterAll(() => rmSync(base, { recursive: true, force: true }))
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
const nothing = () => {}

/** A few drives as the test says they are. */
const drives = (there: Set<string>, slowMs = 0) => {
  const asked: string[] = []
  return { asked, isFolder: async (path: string) => { asked.push(path); await wait(slowMs); return there.has(path) } }
}
const lookout = (there: Set<string>, slowMs = 0) => {
  const { asked, isFolder } = drives(there, slowMs)
  const found: string[][] = []
  const wanted = new Set<string>()
  const look = new FolderLookout({ wanted: (folder) => wanted.has(folder), found: (folders) => found.push(folders), everyMs: 10, isFolder })
  return { asked, found, wanted, look, lookFor: (...folders: string[]) => { folders.forEach((folder) => wanted.add(folder)); look.lookFor(folders) } }
}

describe('which folders are not there', () => {
  it('is asked once for everything on a drive or share that is gone', async () => {
    const { asked, isFolder } = drives(new Set(['E:\\', 'E:\\Manga\\One']))
    const away = await foldersAway(['X:\\a', 'X:\\b', 'E:\\Manga\\One', 'E:\\Manga\\Two', '\\\\nas\\manga\\c', '\\\\nas\\manga\\d'], 1000, isFolder)
    expect([...away].sort()).toEqual(['E:\\Manga\\Two', 'X:\\a', 'X:\\b', '\\\\nas\\manga\\c', '\\\\nas\\manga\\d'])
    expect(asked.sort()).toEqual(['E:\\', 'E:\\Manga\\One', 'E:\\Manga\\Two', 'X:\\', '\\\\nas\\manga\\'])
  })

  it('does not wait longer than asked, and a late answer changes nothing any more', async () => {
    const isFolder = async (path: string) => { if (path.startsWith('\\\\nas')) await wait(150); return true }
    const start = Date.now()
    const away = await foldersAway(['E:\\One', '\\\\nas\\manga\\Two'], 40, isFolder)
    expect(Date.now() - start).toBeLessThan(120)
    expect([...away]).toEqual(['\\\\nas\\manga\\Two'])
    await wait(150)
    expect([...away]).toEqual(['\\\\nas\\manga\\Two'])
  })

  it('knows real folders from files and from nothing', async () => {
    mkdirSync(join(base, 'real'))
    writeFileSync(join(base, 'file.cbz'), 'x')
    expect([...(await foldersAway([join(base, 'real'), join(base, 'file.cbz'), join(base, 'none')]))]).toEqual([join(base, 'file.cbz'), join(base, 'none')])
  })
})

describe('folders that are looked for', () => {
  it('are told of once, all together, when their drive is back', async () => {
    const there = new Set(['C:\\'])
    const { look, found, lookFor } = lookout(there)
    lookFor('X:\\Manga\\One', 'X:\\Manga\\Two', 'X:\\Manga\\Three')
    await wait(60)
    expect(found).toEqual([])
    expect(look.isAway('x:\\manga\\one')).toBe(true)
    for (const path of ['X:\\', 'X:\\Manga\\One', 'X:\\Manga\\Two']) there.add(path)
    await wait(60)
    expect(found).toEqual([['X:\\Manga\\One', 'X:\\Manga\\Two']])
    expect(look.isAway('X:\\Manga\\One')).toBe(false)
    expect(look.isAway('X:\\Manga\\Three')).toBe(true)
    look.stop()
  })

  it('are found at once when they were only slow to answer', async () => {
    const { look, found, lookFor } = lookout(new Set(['X:\\', 'X:\\Manga\\One']))
    lookFor('X:\\Manga\\One')
    await wait(8)
    expect(found).toEqual([['X:\\Manga\\One']])
    look.stop()
  })

  it('are never asked for again before the last answer has come', async () => {
    const { look, asked, lookFor } = lookout(new Set(), 80)
    lookFor('X:\\a')
    await wait(20)
    lookFor('X:\\b')
    lookFor('X:\\c')
    await wait(40)
    expect(asked).toEqual(['X:\\'])
    look.stop()
  })

  it('are not mixed up with one that went missing while the others were asked for', async () => {
    const there = new Set(['X:\\', 'X:\\a'])
    const { look, found, lookFor } = lookout(there, 20)
    lookFor('X:\\a')
    await wait(5)
    lookFor('X:\\b')
    await wait(150)
    expect(found).toEqual([['X:\\a']])
    expect(look.isAway('X:\\b')).toBe(true)
    look.stop()
  })

  it('are forgotten when their work was taken out of the library', async () => {
    const { look, asked, wanted, lookFor } = lookout(new Set())
    lookFor('X:\\a')
    await wait(30)
    wanted.clear()
    await wait(30)
    const before = asked.length
    await wait(50)
    expect(asked.length).toBe(before)
    expect(look.isAway('X:\\a')).toBe(false)
    look.stop()
  })
})

describe('watching a folder', () => {
  it('says once that a folder is not there, and nothing after it was closed', async () => {
    const gone = vi.fn()
    watchFolder(join(base, 'never'), nothing, gone)
    expect(gone).not.toHaveBeenCalled()
    await wait(60)
    expect(gone).toHaveBeenCalledTimes(1)
    const closed = vi.fn()
    watchFolder(join(base, 'never'), nothing, closed).close()
    await wait(60)
    expect(closed).not.toHaveBeenCalled()
  })

  it.skipIf(process.platform !== 'win32')('notices changes and a deleted folder without keeping the processor busy, and the lookout finds it again', async () => {
    const folder = join(base, 'Mine')
    mkdirSync(folder)
    const seen: string[] = []
    let own = { close: nothing }
    const start = () => { own = watchFolder(folder, () => seen.push('change'), () => { seen.push('gone'); look.lookFor([folder]) }) }
    const look: FolderLookout = new FolderLookout({ wanted: () => true, found: () => { seen.push('back'); start() }, everyMs: 30 })
    start()
    await wait(60)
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
    mkdirSync(join(base, 'aside'))
    writeFileSync(join(base, 'aside', 'ch1.cbz'), 'x')
    renameSync(join(base, 'aside'), folder)
    await wait(200)
    expect(seen.at(-1)).toBe('back')
    look.stop()
    own.close()
  })
})
