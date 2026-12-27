/** What a watch tells of a work's folder, and what came into it while the app was closed. */
import { mkdirSync, mkdtempSync, promises as fsp, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { changedPart, Changes, isOnlyRead } from '../src/main/folder-changes'
import { FolderRound, holdsOthers } from '../src/main/folder-round'
import { watchFolder } from '../src/main/folder-watch'
import { scanFolder } from '../src/main/scanner'
import type { Chapter, Series } from '../src/shared/types'

const base = mkdtempSync(join(tmpdir(), 'manga-shelf-changes-'))
afterAll(() => rmSync(base, { recursive: true, force: true }))
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
const put = (...path: string[]): void => { const file = join(base, ...path); mkdirSync(join(file, '..'), { recursive: true }); writeFileSync(file, 'x') }
/** The work as the library has it after a look at its folder. */
const work = async (name: string, more: Partial<Series> = {}): Promise<Series> => {
  const { rootPath, chapters } = await scanFolder(join(base, name), more.editions)
  return { id: name, title: name, rootPath, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, chapters: chapters as Chapter[], ...more }
}

describe('what an event says', () => {
  it('names the chapter it is about: of a page, the folder it lies in', () => {
    expect(changedPart('rename', 'Chapter 4.cbz')).toBe('Chapter 4.cbz')
    expect(changedPart('change', 'Volume 2\\Chapter 4.cbz')).toBe('Volume 2\\Chapter 4.cbz')
    expect(changedPart('rename', 'Chapter 4\\005.png')).toBe('Chapter 4')
    expect(changedPart('rename', 'Volume 2\\Chapter 4\\005.png')).toBe('Volume 2\\Chapter 4')
    // A whole folder that was moved here says nothing of what is in it.
    expect(changedPart('rename', 'Volume 2\\Chapter 10.5')).toBe('Volume 2\\Chapter 10.5')
    expect(changedPart('rename', 'Overlord v03.epub')).toBe('Overlord v03.epub')
  })
  it('more than could be told may be anything', () => {
    expect(changedPart('rename', null)).toBe('')
  })
  it('is passed over when it changes no chapter', () => {
    // A page is only read, or written on; a download is not ready; other programs keep their things here.
    expect(changedPart('change', 'Chapter 4\\005.png')).toBeNull()
    expect(changedPart('rename', 'Volume 2\\Chapter 4.cbz.part')).toBeNull()
    expect(changedPart('change', 'Thumbs.db')).toBeNull()
    // Somebody looked into the folder, or another program put its own file there.
    expect(changedPart('change', 'Volume 2\\Chapter 4')).toBeNull()
    expect(changedPart('rename', 'Volume 2\\Chapter 4\\Thumbs.db')).toBeNull()
    expect(changedPart('rename', 'Volume 2\\cache.json')).toBeNull()
    expect(changedPart('rename', '.sync\\index')).toBeNull()
    expect(changedPart('rename', '$RECYCLE.BIN\\S-1-5\\$R1.cbz')).toBeNull()
  })
})

describe('a file that was only read', () => {
  const MINUTE = 60_000, now = Date.parse('2026-12-26T07:00:00Z'), old = now - 30 * 24 * 60 * MINUTE
  it('is told by its times: it was written long before', () => {
    expect(isOnlyRead({ atimeMs: now, mtimeMs: old, ctimeMs: old })).toBe(true)
  })
  it('and not when it was written, or when another file with an old date was put in its place', () => {
    expect(isOnlyRead({ atimeMs: now, mtimeMs: now, ctimeMs: now })).toBe(false)
    expect(isOnlyRead({ atimeMs: old, mtimeMs: now, ctimeMs: now })).toBe(false)
    expect(isOnlyRead({ atimeMs: now, mtimeMs: old, ctimeMs: now })).toBe(false)
    // Written, and read by a virus scanner some seconds later.
    expect(isOnlyRead({ atimeMs: now, mtimeMs: now - 5000, ctimeMs: now - 5000 })).toBe(false)
  })
  it('nor on a drive that does not say when a file was changed', () => {
    expect(isOnlyRead({ atimeMs: now, mtimeMs: old, ctimeMs: -11_644_473_600_000 })).toBe(false)
  })
})

describe('gathering changes', () => {
  // Only timers are at work here: with a clock of its own the test does not depend on how busy the computer is.
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })
  const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)

  it('tells of all of them once it is quiet', async () => {
    const told: string[][] = []
    const changes = new Changes((parts) => told.push(parts), { quietMs: 40, mostMs: 1000 })
    for (const page of ['001', '002', '003']) { changes.add('rename', `Chapter 4\\${page}.png`); await pass(10) }
    changes.add('rename', 'Chapter 5.cbz')
    expect(told).toEqual([])
    await pass(120)
    expect(told).toEqual([['Chapter 4', 'Chapter 5.cbz']])
    changes.stop()
  })
  it('says of which of them nothing more is known than that they were touched', async () => {
    const told: string[][] = []
    const changes = new Changes((_parts, touched) => told.push(touched), { quietMs: 40, mostMs: 1000 })
    for (const [event, name] of [['change', 'Chapter 1.cbz'], ['change', 'Chapter 2.cbz'], ['rename', 'Chapter 2.cbz'], ['rename', 'Chapter 3.cbz'], ['change', 'Chapter 3.cbz'], ['change', null]] as const) changes.add(event, name)
    await pass(120)
    expect(told).toEqual([['Chapter 1.cbz']])
    changes.stop()
  })
  it('does not wait for the end of a long copy', async () => {
    const told: string[][] = []
    const changes = new Changes((parts) => told.push(parts), { quietMs: 60, mostMs: 150 })
    for (let page = 1; page <= 30; page++) { changes.add('rename', `Chapter ${Math.ceil(page / 10)}\\${page}.png`); await pass(15) }
    await pass(120)
    changes.stop()
    expect(told.length).toBeGreaterThan(1)
    expect(new Set(told.flat())).toEqual(new Set(['Chapter 1', 'Chapter 2', 'Chapter 3']))
  })
  it('gives a folder that takes long to look through more time between two looks', async () => {
    let told = 0
    const changes = new Changes(() => { told++ }, { quietMs: 20, mostMs: 40, lookTook: () => 30 })
    for (let count = 0; count < 5; count++) { changes.add('rename', 'Chapter 1.cbz'); await pass(20) }
    expect(told).toBe(0)
    await pass(400)
    expect(told).toBe(1)
    changes.stop()
  })
  it('is quiet when nothing of it matters, and after it was stopped', async () => {
    const told: string[][] = []
    const changes = new Changes((parts) => told.push(parts), { quietMs: 20, mostMs: 40 })
    changes.add('change', 'Chapter 4\\005.png')
    await pass(60)
    changes.add('rename', 'Chapter 5.cbz')
    changes.stop()
    await pass(60)
    expect(told).toEqual([])
  })
})

describe.skipIf(process.platform !== 'win32')('a watch that looks inside', () => {
  it('tells of a chapter that is put into a folder in the work, and of the work being gone', async () => {
    put('inside', 'Volume 2', 'Chapter 3.cbz')
    const told: string[][] = []
    let gone = 0
    const changes = new Changes((parts) => told.push(parts), { quietMs: 80, mostMs: 1000 })
    const watch = watchFolder(join(base, 'inside'), (event, name) => changes.add(event, name), () => { gone++ }, { inside: true })
    try {
      await wait(200)
      put('inside', 'Volume 2', 'Chapter 4.cbz')
      await wait(400)
      expect(told.flat()).toContain('Volume 2\\Chapter 4.cbz')
      // Not with rmSync: in Node 24 it leaves the name of a watched folder where it was.
      await fsp.rm(join(base, 'inside'), { recursive: true, force: true })
      await wait(400)
      expect(gone).toBe(1)
    } finally {
      watch.close()
      changes.stop()
    }
  })
})

describe('what a folder holds beside what the library knows', () => {
  it('is nothing while they are the same, however the work is laid out', async () => {
    for (const file of ['Chapter 1.cbz', 'Chapter 1.pdf', 'Volume 2\\Chapter 3.cbz', 'Volume 2\\Chapter 4\\001.png', 'Extra\\01.jpg', 'cover.jpg', 'notes.txt', 'Chapter 9.mobi']) put('same', ...file.split('\\'))
    expect(await holdsOthers(await work('same'))).toBe(false)
    // One chapter that is the folder itself; a colour edition in a folder of its own, named by the person.
    put('one shot', '001.png'); put('one shot', '002.png')
    expect(await holdsOthers(await work('one shot'))).toBe(false)
    put('coloured', 'ch1.cbz'); put('coloured', 'ch2.cbz'); put('coloured', 'mine', 'ch1.cbz'); put('coloured', 'mine', 'ch7.cbz')
    expect(await holdsOthers(await work('coloured', { editions: [{ name: 'Color', path: join(base, 'coloured', 'mine') }] }))).toBe(false)
  })
  it('sees what came at the top or into a folder inside, and what is gone', async () => {
    for (const n of [1, 2]) put('grows', `Chapter ${n}.cbz`)
    const before = await work('grows')
    put('grows', 'Chapter 3.cbz')
    expect(await holdsOthers(before)).toBe(true)
    const three = await work('grows')
    put('grows', 'Volume 2', 'Chapter 4', '001.png')
    expect(await holdsOthers(three)).toBe(true)
    const four = await work('grows')
    expect(await holdsOthers(four)).toBe(false)
    rmSync(join(base, 'grows', 'Chapter 1.cbz'))
    expect(await holdsOthers(four)).toBe(true)
  })
  it('does not take a file for gone that is only sorted differently now', async () => {
    put('sorted', 'Naruto 1.cbz'); put('sorted', 'Naruto 2.cbz'); put('sorted', 'Bleach', 'Bleach 1.cbz'); put('sorted', 'Bleach', 'Bleach 2.cbz')
    const own = await work('sorted')
    // An older version took the other work in its folder for a part of this one.
    const merged = { ...own, chapters: [...own.chapters, { key: 'x', number: 1, label: 'Bleach 1', file: 'Bleach\\Bleach 1.cbz', kind: 'zip' as const, variants: [] }] }
    expect(await holdsOthers(merged)).toBe(false)
  })
  it('compares the books of a novel, and passes over the notes beside them', async () => {
    put('novel', 'Overlord v01.epub'); put('novel', 'read me.txt')
    const chapter = (file: string, key: string): Chapter => ({ key, number: 1, label: key, file: `${file}#${key}`, kind: 'text', variants: [] })
    const novel: Series = { ...await work('same'), id: 'novel', rootPath: join(base, 'novel'), chapters: [chapter('Overlord v01.epub', 'v1-c1'), chapter('Overlord v01.epub', 'v1-c2')] }
    expect(await holdsOthers(novel)).toBe(false)
    // A comic beside them belongs to another work.
    put('novel', 'Chapter 1.cbz')
    expect(await holdsOthers(novel)).toBe(false)
    put('novel', 'Overlord v02.epub')
    expect(await holdsOthers(novel)).toBe(true)
  })
})

describe('the round after the start', () => {
  it('looks into one folder after the other and tells of those with news', async () => {
    for (const name of ['r1', 'r2', 'r3']) put(name, 'Chapter 1.cbz')
    const works = await Promise.all(['r1', 'r2', 'r3'].map((name) => work(name)))
    put('r2', 'Chapter 2.cbz')
    const told: string[] = []
    const round = new FolderRound({ worksIn: (root) => works.filter((entry) => entry.rootPath === root), tell: (root) => told.push(root), pauseMs: 5 })
    await round.go(works.map((entry) => entry.rootPath))
    expect(told).toEqual([join(base, 'r2')])
    // A work that is opened is looked at as well, but not again and again.
    renameSync(join(base, 'r3', 'Chapter 1.cbz'), join(base, 'r3', 'Chapter 1 (better).cbz'))
    await Promise.all([round.look(join(base, 'r3')), round.look(join(base, 'r3'))])
    expect(told).toEqual([join(base, 'r2'), join(base, 'r3')])
    // One that is no work of the library, or not there.
    await round.look(join(base, 'nothing'))
    rmSync(join(base, 'r1'), { recursive: true, force: true })
    await round.go([join(base, 'r1')])
    expect(told).toHaveLength(2)
  })
  it('ends when it is stopped', async () => {
    const works = await Promise.all(['r2', 'r3'].map((name) => work(name)))
    put('r2', 'Chapter 8.cbz'); put('r3', 'Chapter 8.cbz')
    const told: string[] = []
    const round: FolderRound = new FolderRound({ worksIn: (root) => works.filter((entry) => entry.rootPath === root), tell: (root) => { told.push(root); round.stop() }, pauseMs: 5 })
    await round.go(works.map((entry) => entry.rootPath))
    expect(told).toHaveLength(1)
  })
})
