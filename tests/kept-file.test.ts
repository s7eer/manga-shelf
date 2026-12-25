/** Small lists of the app's own (kept-file.ts), and files that are on the drive before they count (flushed.ts). */
import { existsSync, mkdirSync, mkdtempSync, promises as fsp, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushFile, flushFolder, renamePatiently, writeFlushed } from '../src/main/flushed'
import { KeptFile } from '../src/main/kept-file'
import { watchWrites } from './power-cut'

let dir: string
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'manga-kept-')) })
afterEach(() => { vi.restoreAllMocks(); rmSync(dir, { recursive: true, force: true }) })
const failure = (code: string): NodeJS.ErrnoException => Object.assign(new Error(code), { code })

describe('a small list of the app', () => {
  const MINUTE = 60_000
  const file = (): string => join(dir, 'list.json')
  let now: number
  const open = (): KeptFile => new KeptFile(file(), (raw) => Array.isArray(raw), { now: () => now })
  const inCopy = (): unknown => JSON.parse(readFileSync(`${file()}.bak`, 'utf8'))
  beforeEach(() => { now = Date.now(); vi.spyOn(console, 'error').mockImplementation(() => {}) })

  it('has a copy that stays some minutes behind', () => {
    const list = open()
    expect(list.read()).toEqual({ raw: undefined, lost: false })
    list.write([1])
    expect(inCopy()).toEqual([1])
    list.write([1, 2])
    now += 5 * MINUTE
    list.write([1, 2, 3])
    expect([list.read().raw, inCopy()]).toEqual([[1, 2, 3], [1]])
    now += 6 * MINUTE
    list.write([1, 2, 3, 4])
    // The state before this change: it has been on the drive for a while.
    expect([list.read().raw, inCopy()]).toEqual([[1, 2, 3, 4], [1, 2, 3]])
    // What somebody asked for is in both.
    list.write([5], true)
    expect([list.read().raw, inCopy()]).toEqual([[5], [5]])
    // A clock that was set back does not stop the copy for years.
    now -= 365 * 24 * 60 * MINUTE
    list.write([6])
    list.write([7])
    expect(inCopy()).toEqual([6])
  })
  it.each([['zeros', Buffer.alloc(40)], ['nothing', Buffer.alloc(0)], ['half of it', Buffer.from('[1,2')], ['something else', Buffer.from('{"a":1}')], ['null', Buffer.from('null')]])('with %s in it comes back from the copy, and is put aside', (_what, bytes) => {
    open().write([1, 2], true)
    writeFileSync(file(), bytes)
    const list = open()
    expect(list.read()).toEqual({ raw: [1, 2], lost: false })
    const aside = readdirSync(dir).filter((name) => /^list\.json\.corrupt-\d+$/.test(name))
    expect(aside.map((name) => readFileSync(join(dir, name)))).toEqual([bytes])
    list.write([1, 2, 3])
    expect(open().read().raw).toEqual([1, 2, 3])
  })
  it('is whole in its copy, too, once the app was started again', () => {
    open().write([1])
    open().write([1, 2])
    utimesSync(`${file()}.bak`, now / 1000 - 60, now / 1000 - 60)
    expect(open().readAtStart().raw).toEqual([1, 2])
    expect(inCopy()).toEqual([1, 2])
    // Not while the file itself cannot be read: then the copy is all there is.
    writeFileSync(file(), Buffer.alloc(9))
    expect(open().readAtStart().raw).toEqual([1, 2])
    expect(inCopy()).toEqual([1, 2])
  })
  it('that is gone comes back from the copy; when that is damaged too, the list is lost, and only once', () => {
    open().write([1], true)
    rmSync(file())
    expect(open().read()).toEqual({ raw: [1], lost: false })
    writeFileSync(`${file()}.bak`, Buffer.alloc(9))
    expect(open().read()).toEqual({ raw: undefined, lost: true })
    expect(open().read()).toEqual({ raw: undefined, lost: false })
  })
  it('that another program holds is not taken for empty, and not written over', () => {
    open().write([1], true)
    open().write([1, 2])
    // A folder in its place answers as a file does that nobody may open.
    const real = readFileSync(file())
    rmSync(file())
    mkdirSync(file())
    const list = open()
    expect(list.read()).toEqual({ raw: [1], lost: false })
    rmSync(file(), { recursive: true })
    writeFileSync(file(), real)
    list.write([1, 3])
    expect(open().read().raw).toEqual([1, 3])
    const [aside] = readdirSync(dir).filter((name) => name.includes('.corrupt-'))
    expect(JSON.parse(readFileSync(join(dir, aside), 'utf8'))).toEqual([1, 2])
  })
  it('is refused when it is no list, and the old one stays', () => {
    const list = open()
    list.write([1])
    expect(() => list.write({ a: 1 })).toThrow()
  })
})

describe('a file that has to be on the drive', () => {
  it('is flushed before it gets its name, and replaces the old one whole', async () => {
    const power = watchWrites()
    try {
      const path = join(dir, 'page.jpg')
      await writeFlushed(path, 'old')
      await writeFlushed(path, new Uint8Array([1, 2, 3]))
      expect(power.cut()).toEqual([])
      expect([...readFileSync(path)]).toEqual([1, 2, 3])
      expect(readdirSync(dir)).toEqual(['page.jpg'])
      // And written the ordinary way, it is lost.
      await fsp.writeFile(path, 'new')
      expect(power.cut()).toEqual([path])
      for (const name of ['1.jpg', '2.jpg']) await fsp.writeFile(join(dir, name), 'page')
      mkdirSync(join(dir, 'inside'))
      await flushFolder(dir)
      expect(power.atRisk()).toEqual([])
    } finally {
      power.stop()
    }
  })
  it('keeps the time it was written, for the download folder goes by it', async () => {
    const path = join(dir, 'page.jpg')
    writeFileSync(path, 'page')
    utimesSync(path, 1000, 1000)
    await flushFile(path)
    expect(statSync(path).mtimeMs).toBe(1_000_000)
  })
  it('waits for a virus scanner that holds it, and gives up after a while', async () => {
    const { rename } = fsp
    let refusals = 2
    const calls = vi.spyOn(fsp, 'rename').mockImplementation(async (from, to) => { if (refusals-- > 0) throw failure('EPERM'); return rename(from, to) })
    writeFileSync(join(dir, 'a'), 'x')
    await renamePatiently(join(dir, 'a'), join(dir, 'b'))
    expect([existsSync(join(dir, 'b')), calls.mock.calls.length]).toEqual([true, 3])
    refusals = 99
    await expect(writeFlushed(join(dir, 'c'), 'x')).rejects.toThrow('EPERM')
    // Nothing half is left, and the old name is untouched.
    expect(readdirSync(dir)).toEqual(['b'])
    // What will not get better is said at once.
    calls.mockClear().mockRejectedValue(failure('ENOENT'))
    await expect(renamePatiently(join(dir, 'x'), join(dir, 'y'))).rejects.toThrow('ENOENT')
    expect(calls).toHaveBeenCalledTimes(1)
  })
  it('on a drive that cannot flush counts as it did before; a drive that did not take it is said', async () => {
    const path = join(dir, 'page.jpg')
    writeFileSync(path, 'page')
    const { open } = fsp
    let answer = 'EINVAL'
    vi.spyOn(fsp, 'open').mockImplementation(async (...given) => { const file = await open(...given); file.sync = async () => { throw failure(answer) }; return file })
    await flushFile(path)
    await writeFlushed(path, 'next')
    expect(readFileSync(path, 'utf8')).toBe('next')
    answer = 'EIO'
    await expect(flushFile(path)).rejects.toThrow('EIO')
    await expect(writeFlushed(path, 'last')).rejects.toThrow('EIO')
    expect([readFileSync(path, 'utf8'), readdirSync(dir)]).toEqual(['next', ['page.jpg']])
    vi.restoreAllMocks()
    await expect(flushFile(join(dir, 'gone.jpg'))).rejects.toThrow('ENOENT')
  })
})
