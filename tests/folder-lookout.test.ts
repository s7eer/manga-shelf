import { mkdirSync, mkdtempSync, promises as fsp, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { FolderLookout } from '../src/main/folder-lookout'
import { watchFolder } from '../src/main/folder-watch'

const base = mkdtempSync(join(tmpdir(), 'manga-lookout-'))
afterAll(() => rmSync(base, { recursive: true, force: true }))
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
const nothing = () => {}
/** What has to come, comes late on a busy computer. */
const patient = { timeout: 15_000, interval: 10 }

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
    const look = new FolderLookout({ wanted: () => true, found: nothing, isFolder })
    const away = await look.missing(['X:\\a', 'X:\\b', 'E:\\Manga\\One', 'E:\\Manga\\Two', '\\\\nas\\manga\\c', '\\\\nas\\manga\\d'], 1000)
    expect([...away].sort()).toEqual(['E:\\Manga\\Two', 'X:\\a', 'X:\\b', '\\\\nas\\manga\\c', '\\\\nas\\manga\\d'])
    expect(asked.sort()).toEqual(['E:\\', 'E:\\Manga\\One', 'E:\\Manga\\Two', 'X:\\', '\\\\nas\\manga\\'])
    look.stop()
  })

  it('does not wait longer than asked; what was only slow is told later, and nobody is told of the rest', async () => {
    let answer = nothing
    const answered = new Promise<void>((done) => { answer = done })
    const isFolder = async (path: string) => { if (path.startsWith('\\\\nas')) await answered; return true }
    const found: string[][] = []
    const look = new FolderLookout({ wanted: () => true, found: (folders) => found.push(folders), isFolder })
    // It comes back although the share has not answered.
    const away = await look.missing(['E:\\One', '\\\\nas\\manga\\Two'], 40)
    expect([...away]).toEqual(['\\\\nas\\manga\\Two'])
    expect(found).toEqual([])
    answer()
    await vi.waitFor(() => expect(found).toEqual([['\\\\nas\\manga\\Two']]), patient)
    look.stop()
  })

  it('knows real folders from files and from nothing, and nothing at all', async () => {
    mkdirSync(join(base, 'real'))
    writeFileSync(join(base, 'file.cbz'), 'x')
    const look = new FolderLookout({ wanted: () => true, found: nothing })
    expect([...(await look.missing([join(base, 'real'), join(base, 'file.cbz'), join(base, 'none')], 1000))]).toEqual([join(base, 'file.cbz'), join(base, 'none')])
    expect([...(await look.missing([], 60_000))]).toEqual([])
    look.stop()
  })

  /** Computers that are switched off: `slowMs` until Windows says so. */
  const network = (there: string[], slowMs: number) => {
    const asked: string[] = []
    let open = 0
    let most = 0
    const isFolder = async (path: string) => {
      asked.push(path)
      most = Math.max(most, ++open)
      if (path.startsWith('\\\\') && !there.some((share) => path.startsWith(share))) { await wait(slowMs); open--; return false }
      await wait(1)
      open--
      return true
    }
    return { asked, isFolder, most: () => most }
  }
  const shares = [1, 2, 3, 4].map((number) => `\\\\off${number}\\manga\\Work`)

  it('never takes all the threads that read the pages, however many computers are switched off', async () => {
    const { asked, isFolder, most } = network([], 300)
    const look = new FolderLookout({ wanted: () => true, found: nothing, isFolder, everyMs: 2500 })
    const away = await look.missing([...shares, 'E:\\One'], 150)
    expect([...away]).toEqual(shares)
    // The window loads its library once more: what has not answered is not asked again.
    await look.missing([...shares, 'E:\\One'], 150)
    await wait(1000)
    expect(most()).toBeLessThanOrEqual(3)
    expect(asked.filter((path) => path.startsWith('\\\\')).length).toBeLessThanOrEqual(8)
    for (const number of [1, 2]) expect(asked.slice(0, 5).filter((path) => path.includes(`off${number}`))).toHaveLength(1)
    look.stop()
  })

  it('knows drives with a letter, and a share that is there, before the others have answered', async () => {
    const { isFolder } = network(['\\\\nas'], 1500)
    const look = new FolderLookout({ wanted: () => true, found: nothing, isFolder })
    expect([...(await look.missing([shares[0], '\\\\nas\\manga\\One', 'E:\\One', 'Z:\\Two'], 800))]).toEqual([shares[0]])
    look.stop()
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
    await vi.waitFor(() => expect(found).toEqual([['X:\\Manga\\One', 'X:\\Manga\\Two']]), patient)
    await wait(60)
    expect(found).toHaveLength(1)
    expect(look.isAway('X:\\Manga\\One')).toBe(false)
    expect(look.isAway('X:\\Manga\\Three')).toBe(true)
    look.stop()
  })

  it('are found at once when they were only slow to answer', async () => {
    const { look, asked, found, lookFor } = lookout(new Set(['X:\\', 'X:\\Manga\\One']))
    lookFor('X:\\Manga\\One')
    // That it was asked once is what says "at once".
    await vi.waitFor(() => expect(found).toEqual([['X:\\Manga\\One']]), patient)
    expect(asked).toEqual(['X:\\', 'X:\\Manga\\One'])
    look.stop()
  })

  it('are never asked for again before the last answer has come', async () => {
    const { look, asked, lookFor } = lookout(new Set(), 1000)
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
    await vi.waitFor(() => { expect(found).toEqual([['X:\\a']]); expect(look.isAway('X:\\b')).toBe(true) }, patient)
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
    // On a busy PC a short timer comes late.
    await vi.waitFor(() => expect(gone).toHaveBeenCalled(), 3000)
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
    // Once more until it is seen: nobody says when a watch has begun.
    await vi.waitFor(() => { writeFileSync(join(folder, 'ch1.cbz'), 'x'); expect(seen).toContain('change') }, { ...patient, interval: 100 })
    // Not with rmSync: in Node 24 it leaves the name of a watched folder where it was.
    await fsp.rm(folder, { recursive: true, force: true })
    await vi.waitFor(() => expect(seen).toContain('gone'), patient)
    await wait(300)
    expect(seen.filter((entry) => entry === 'gone')).toHaveLength(1)
    const from = process.cpuUsage()
    await wait(700)
    const used = process.cpuUsage(from)
    expect((used.user + used.system) / 1000 / 700).toBeLessThan(0.4)
    mkdirSync(join(base, 'aside'))
    writeFileSync(join(base, 'aside', 'ch1.cbz'), 'x')
    renameSync(join(base, 'aside'), folder)
    await vi.waitFor(() => expect(seen.at(-1)).toBe('back'), patient)
    look.stop()
    own.close()
  })
})
