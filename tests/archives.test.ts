import { existsSync, mkdirSync, mkdtempSync, promises as fsp, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { kindOfArchive, readArchive, setUnpackFolder } from '../src/main/archive'
import { canOpenRar, tarToZip } from '../src/main/archives/system-tar'
import { UnpackedChapters } from '../src/main/archives/unpacked'
import { archivePages, listPages, pageAlone } from '../src/main/pages'
import { scanFolder } from '../src/main/scanner'
import { readEntry } from '../src/main/zip'
import { make7z, makePlain7z, makeRar4, makeRar5, makeTar, type ArchiveFile } from './fixtures/archives'
import { makePng, makeZip } from './fixtures'

const windows = process.platform === 'win32'
let dir: string
let unpacked: string
let count = 0
beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'manga-archives-')) })
beforeEach(() => { unpacked = join(dir, `unpacked-${++count}`); setUnpackFolder(unpacked) })
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const put = (name: string, bytes: Buffer): string => { const path = join(dir, name); writeFileSync(path, bytes); return path }
/** Page n is n * 10 wide, so that a page in the wrong place is noticed. */
const page = (n: number): Buffer => makePng(n * 10, 60)
const files = (names: string[], extra: Partial<ArchiveFile> = {}): ArchiveFile[] => names.map((name, index) => ({ name, data: page(index + 1), ...extra }))
const NAMES = ['صفحة ١.png', 'صفحة ٢.png', 'صفحة ١٠.png']
const widths = async (path: string): Promise<(number | undefined)[]> => (await listPages('zip', path)).pages.map((entry) => entry.width)
const kept = (): string[] => (existsSync(unpacked) ? readdirSync(unpacked) : [])

describe('what an archive is', () => {
  it('is said by its first bytes, not by its name', async () => {
    const zip = makeZip([{ name: '1.png', data: page(1) }, { name: '2.png', data: page(2), deflate: true }])
    expect(await widths(put('zip inside.cbr', zip))).toEqual([10, 20])
    expect(await widths(put('rar inside.cbz', makeRar5(files(['1.png', '2.png']))))).toEqual([10, 20])
    expect(await widths(put('tar inside.cb7', makeTar(files(['1.png', '2.png']))))).toEqual([10, 20])
    expect(kindOfArchive(readFileSync(join(dir, 'rar inside.cbz')).subarray(0, 512))).toBe('rar')
  })

  it('says what is wrong when it is something else', async () => {
    await expect(listPages('zip', put('book.cbr', Buffer.from('%PDF-1.7 and so on'.repeat(50))))).rejects.toThrow(/is a PDF .* ends in \.pdf/)
    await expect(listPages('zip', put('error.cbz', Buffer.from(`<!DOCTYPE html><html><body>429</body></html>${' '.repeat(600)}`)))).rejects.toThrow(/web page, not a comic/)
    await expect(listPages('zip', put('noise.cbr', Buffer.from('nothing at all '.repeat(100))))).rejects.toThrow(/damaged/)
    await expect(listPages('zip', join(dir, 'notes.txt'))).rejects.toThrow()
  })
})

describe('RAR (CBR)', () => {
  for (const [version, make] of [['4', makeRar4], ['5', makeRar5]] as const) {
    it(`RAR ${version}: stored pages are read from the archive itself`, async () => {
      const path = put(`stored${version}.cbr`, make([...files(NAMES), { name: 'info.txt', data: Buffer.from('hello') }]))
      expect(await widths(path)).toEqual([10, 20, 30])
      const [, second] = await archivePages(path)
      expect((await readEntry(path, second)).equals(page(2))).toBe(true)
      expect(kept()).toEqual([])
    })

    it.skipIf(!windows)(`RAR ${version}: packed pages with Arabic names come out whole, in order, and only once`, async () => {
      const path = put(`packed${version}.cbr`, make([
        { name: 'credits.txt', data: Buffer.from('x'.repeat(5000)), packed: true },
        ...files(['الفصل ١/صفحة ٢.png', 'الفصل ١/صفحة ١.png', 'الفصل ١/日本語.png'], { packed: true })
      ]))
      // Counting pages for the shelf unpacks nothing.
      const quick = await listPages('zip', path, true)
      expect([quick.pages.length, quick.packed, kept().length]).toEqual([3, true, 0])
      // By name the first page is the second file.
      expect(await widths(path)).toEqual([20, 10, 30])
      const pages = await archivePages(path)
      expect((await readEntry(path, pages[0])).equals(page(2))).toBe(true)
      expect(kept()).toHaveLength(1)
      expect(kept()[0]).toMatch(/^[a-f0-9]{40}\.bin$/)
      const before = statSync(join(unpacked, kept()[0])).ino
      expect((await readArchive(path)).entries).toHaveLength(3)
      expect(statSync(join(unpacked, kept()[0])).ino).toBe(before)
      // The shelf's quiet question gets the sizes now that they are known.
      expect((await listPages('zip', path, true)).packed).toBeUndefined()
    })
  }

  it.skipIf(!windows)('opens one packed block of RAR 5, and says why it cannot open one of RAR 4', async () => {
    const block = files(['1.png', '2.png', '3.png'], { packed: true }).map((file, index) => ({ ...file, solid: index > 0 }))
    expect(await widths(put('block5.cbr', makeRar5([{ name: 'a.txt', data: Buffer.from('first'), packed: true }, ...block.map((file) => ({ ...file, solid: true }))], { solid: true })))).toEqual([10, 20, 30])
    await expect(listPages('zip', put('block4.cbr', makeRar4(block, { solid: true })))).rejects.toThrow(/one block, which Windows cannot open. Save it as CBZ/)
  })

  it('refuses locked archives and single parts of a set, before anything is unpacked', async () => {
    await expect(listPages('zip', put('locked5.cbr', makeRar5(files(['1.png'], { encrypted: true, packed: true }))))).rejects.toThrow(/locked with a password/)
    await expect(listPages('zip', put('locked4.cbr', makeRar4(files(['1.png'], { encrypted: true }))))).rejects.toThrow(/locked with a password/)
    await expect(listPages('zip', put('set.part1.cbr', makeRar5(files(['1.png'], { packed: true }), { volume: true })))).rejects.toThrow(/one part of an archive/)
    expect(kept()).toEqual([])
  })

  it.skipIf(!windows)('shows the pages before the damage and keeps the place of the lost ones', async () => {
    const whole = makeRar5(files(['1.png', '2.png', '3.png'], { packed: true }))
    const path = put('cut.cbr', whole.subarray(0, whole.length - 40))
    const { pages } = await listPages('zip', path)
    expect(pages.map((entry) => entry.width)).toEqual([10, 20, undefined])
    expect((await readEntry(path, (await archivePages(path))[2])).length).toBe(0)
  })

  it.skipIf(!windows)('stops a file that unpacks to more than it says', async () => {
    const bomb = makeRar5([{ name: '1.png', data: Buffer.alloc(12 * 1024 * 1024, 65), packed: true, size: 12 * 1024 * 1024 }])
    const source = put('bomb.rar', bomb)
    expect(await tarToZip(source, join(dir, 'bomb.zip'), { bytes: 1024 * 1024, ms: 20_000 })).toMatch(/too-large|done/)
    expect(await tarToZip(source, join(dir, 'late.zip'), { bytes: 1e9, ms: 1 })).toBe('too-slow')
    expect(await tarToZip(source, join(dir, 'none.zip'), { bytes: 1e9, ms: 1000 }, 'C:\\Windows\\System32\\no-such-program.exe')).toBe('missing')
  })

  it.skipIf(!windows)('knows whether this Windows can open RAR at all', async () => {
    expect(await canOpenRar()).toBe(true)
  })
})

describe('7z (CB7) and tar (CBT)', () => {
  const folder = (): string => {
    const at = join(dir, `pages-${count}`)
    mkdirSync(at, { recursive: true })
    for (const n of [1, 2, 10]) writeFileSync(join(at, `${n}.png`), page(n === 10 ? 3 : n))
    writeFileSync(join(at, 'zz notes.txt'), 'not a page '.repeat(200))
    return at
  }

  for (const method of ['store', 'deflate', 'lzma1', 'lzma2'] as const) {
    it.skipIf(!windows)(`7z, ${method}: every page is right`, async (context) => {
      const path = join(dir, `${method}.cb7`)
      if (!make7z(folder(), path, method)) return context.skip()
      expect((await listPages('zip', path, true)).pages).toHaveLength(3)
      expect(await widths(path)).toEqual([10, 20, 30])
      const pages = await archivePages(path)
      for (const [index, entry] of pages.entries()) expect((await readEntry(path, entry)).equals(page(index + 1))).toBe(true)
      expect(kept()).toHaveLength(method === 'store' ? 0 : 1)
    })
  }

  it('7z: names of any alphabet, and it needs no program', async () => {
    const path = put('arabic.cb7', makePlain7z([...files(['الفصل ١/صفحة ٢.png', 'الفصل ١/صفحة ١.png', 'الفصل ١/日本語.png']), { name: 'info.txt', data: Buffer.from('hello') }]))
    expect(await widths(path)).toEqual([20, 10, 30])
    expect((await readEntry(path, (await archivePages(path))[2])).equals(page(3))).toBe(true)
    expect(kept()).toHaveLength(1)
  })

  it.skipIf(!windows)('7z: a method nobody here can read is said in words', async (context) => {
    const path = join(dir, 'bzip2.cb7')
    if (!make7z(folder(), path, 'bzip2')) return context.skip()
    await expect(listPages('zip', path)).rejects.toThrow(/packed in a way .* Save it as CBZ/)
  })

  it.skipIf(!windows)('7z: a damaged block still shows what came before', async (context) => {
    const at = join(dir, 'noisy')
    mkdirSync(at, { recursive: true })
    // Noise does not pack, so the damage lies in the second page.
    for (let n = 1; n <= 3; n++) writeFileSync(join(at, `${n}.png`), Buffer.concat([page(n), Buffer.from(Array.from({ length: 60_000 }, (_, i) => (i * 7919 * n + (i * i) % 251) & 255))]))
    const path = join(dir, 'damaged.cb7')
    if (!make7z(at, path, 'lzma1')) return context.skip()
    const bytes = readFileSync(path)
    bytes.fill(0, Math.round(bytes.length * 0.6), Math.round(bytes.length * 0.6) + 3000)
    writeFileSync(path, bytes)
    const { pages } = await listPages('zip', path)
    expect(pages[0].width).toBe(10)
    expect(pages).toHaveLength(3)
  })

  it('tar: pages are read from the archive itself, with long and Arabic names', async () => {
    const long = `${'مجلد طويل جدا '.repeat(12)}/2.png`
    const path = put('chapter.cbt', makeTar([{ name: '1.png', data: page(1) }, { name: long, data: page(2) }, { name: 'info.xml', data: Buffer.from('<x/>') }]))
    expect((await widths(path)).sort()).toEqual([10, 20])
    expect(kept()).toEqual([])
  })
})

describe('an archive of archives', () => {
  it('says that it has to be unpacked first, and not only that it has no pages', async () => {
    const chapter = makeZip([{ name: '1.png', data: makePng(3, 4) }])
    const nested = join(dir, 'Series.zip')
    writeFileSync(nested, makeZip([{ name: 'Chapter 1.cbz', data: chapter }, { name: 'Chapter 2.cbz', data: chapter }, { name: 'read me.txt', data: Buffer.from('hi') }]))
    await expect(listPages('zip', nested)).rejects.toThrow('This archive holds 2 other files with pages, and none itself. Unpack it into a folder, then add that folder.')
    const words = join(dir, 'Words.zip')
    writeFileSync(words, makeZip([{ name: 'read me.txt', data: Buffer.from('hi') }]))
    await expect(listPages('zip', words)).rejects.toThrow('This archive has no pages')
  })
  it('counts pages with the endings browsers and old programs give them', async () => {
    const mixed = join(dir, 'Mixed.cbz')
    writeFileSync(mixed, makeZip(['1.png', '2.jfif', '3.jpe'].map((name) => ({ name, data: makePng(3, 4) }))))
    expect((await listPages('zip', mixed)).pages).toHaveLength(3)
  })
})

describe('a cover from a packed archive', () => {
  /** The page alone, and nothing left in the folder of unpacked chapters. */
  const cover = async (path: string, index = 0): Promise<Buffer | undefined> => {
    const bytes = (await pageAlone(path, index))?.bytes
    expect(kept()).toEqual([])
    return bytes
  }

  it.skipIf(!windows)('RAR: is one page, and the rest stays packed', async () => {
    // By name the first page is the second file.
    const names = ['ج/صفحة ٢.png', 'ج/صفحة ١.png', 'ج/صفحة ٣.png']
    for (const make of [makeRar4, makeRar5]) {
      const path = put(`cover-${make.name}.cbr`, make(files(names, { packed: true })))
      expect((await cover(path))?.equals(page(2))).toBe(true)
      expect((await cover(path, 2))?.equals(page(3))).toBe(true)
      expect(await cover(path, 3)).toBeUndefined()
    }
    // Packed as one block: the files before it are needed, those behind it are not.
    const block = files(['1.png', '2.png', '3.png'], { packed: true, solid: true })
    expect((await cover(put('cover-block.cbr', makeRar5([{ name: 'a.txt', data: Buffer.from('first'), packed: true }, ...block], { solid: true })), 1))?.equals(page(2))).toBe(true)
  })

  for (const method of ['deflate', 'lzma1', 'lzma2'] as const) {
    it.skipIf(!windows)(`7z, ${method}: is one page, and the rest stays packed`, async (context) => {
      const at = join(dir, `cover-${method}`)
      mkdirSync(at, { recursive: true })
      // Large enough that a page ends in the middle of a packed piece.
      const large = (n: number): Buffer => Buffer.concat([page(n), Buffer.from(Array.from({ length: 300_000 }, (_, i) => (i * 7919 * n + (i * i) % 251) & 255))])
      for (const n of [1, 2, 3]) writeFileSync(join(at, `${n}.png`), large(n))
      const path = join(dir, `cover-${method}.cb7`)
      if (!make7z(at, path, method)) return context.skip()
      for (const n of [1, 2, 3]) expect((await cover(path, n - 1))?.equals(large(n))).toBe(true)
    })
  }

  it('7z: comes from our own reader too, and from what is unpacked already', async () => {
    const path = put('cover-own.cb7', makePlain7z(files(['ص ٢.png', 'ص ١.png'])))
    expect((await cover(path))?.equals(page(2))).toBe(true)
    await listPages('zip', path)
    expect((await pageAlone(path, 1))?.bytes.equals(page(1))).toBe(true)
    expect(kept()).toHaveLength(1)
  })

  it('is refused like the whole archive when it is locked', async () => {
    await expect(pageAlone(put('cover-locked.cbr', makeRar5(files(['1.png'], { encrypted: true, packed: true }))), 0)).rejects.toThrow(/locked with a password/)
  })
})

describe('archives of a stranger', () => {
  it.skipIf(!windows)('never write outside of the app\'s own folder, nor into the manga folder', async () => {
    const series = join(dir, 'Series')
    mkdirSync(series, { recursive: true })
    const evil = ['../../evil-up.png', '..\\evil-back.png', 'C:\\Users\\Public\\evil.png', '/evil-root.png', 'CON.png', 'x.png:hidden.png', 'fine.png']
    for (const [name, make] of [['ch1.cbr', makeRar5], ['ch2.cbr', makeRar4]] as const) writeFileSync(join(series, name), make(files(evil, { packed: true })))
    const before = readdirSync(series).map((name) => `${name}:${statSync(join(series, name)).mtimeMs}`)
    for (const name of ['ch1.cbr', 'ch2.cbr']) expect((await listPages('zip', join(series, name))).pages).toHaveLength(evil.length - 2) // ".." reads as a hidden folder
    expect(readdirSync(series).map((name) => `${name}:${statSync(join(series, name)).mtimeMs}`)).toEqual(before)
    expect(readdirSync(dir).filter((name) => name.includes('evil'))).toEqual([])
    expect([existsSync('C:\\Users\\Public\\evil.png'), existsSync(join(tmpdir(), 'evil-up.png')), existsSync(join(unpacked, '..', 'evil-back.png'))]).toEqual([false, false, false])
    expect(kept().every((name) => /^[a-f0-9]{40}\.bin$/.test(name))).toBe(true)
  })

  it('are refused when they are absurdly large', async () => {
    const huge = makeRar5(files(['1.png', '2.png'], { packed: true, size: 3 * 1024 ** 3 }))
    await expect(listPages('zip', put('huge.cbr', huge))).rejects.toThrow(/too large for one chapter/)
  })

  it('do not break on random bytes behind a true beginning', async () => {
    const good = [makeRar5(files(['1.png', '2.png'])), makeRar4(files(['1.png', '2.png'])), makeTar(files(['1.png', '2.png']))]
    let seed = 7
    const random = (): number => (seed = (seed * 1103515245 + 12345) & 0x7fffffff)
    for (let round = 0; round < 60; round++) {
      const bytes = Buffer.from(good[round % 3])
      for (let hit = 0; hit < 6; hit++) bytes[8 + (random() % (bytes.length - 8))] = random() & 255
      const path = put('broken.cbr', bytes)
      await readArchive(path).then((read) => Promise.all(read.entries.map((entry) => readEntry(path, entry).catch(() => null))), (error) => expect(String(error)).not.toMatch(/undefined|not a function|RangeError/))
    }
  })
})

describe('the folder of unpacked chapters', () => {
  it('keeps the ones read last, up to its limit, and clears what a killed run left', async () => {
    const at = join(dir, 'kept')
    mkdirSync(at)
    writeFileSync(join(at, 'half.bin.part'), 'x')
    writeFileSync(join(at, 'foreign.txt'), 'x')
    const chapters = new UnpackedChapters(at, 2500)
    const whole = async (): Promise<boolean> => true
    const make = (letter: string) => async (target: string) => writeFileSync(target, letter.repeat(1000))
    const tick = () => new Promise((done) => setTimeout(done, 5))
    const a = await chapters.get('a.cbr', '1', 1000, make('a'), whole)
    await tick()
    await chapters.get('b.cbr', '1', 1000, make('b'), whole)
    await tick()
    expect(await chapters.inUse(a)).toBe(true)
    await tick()
    await chapters.get('c.cbr', '1', 1000, make('c'), whole)
    expect([!!await chapters.find('a.cbr', '1', whole), !!await chapters.find('b.cbr', '1', whole), !!await chapters.find('c.cbr', '1', whole)]).toEqual([true, false, true])
    expect(readdirSync(at)).toHaveLength(2)
    // Another version of the same file is another chapter; and two at once are one piece of work.
    let made = 0
    const twice = await Promise.all([1, 2].map(() => chapters.get('a.cbr', '2', 1000, async (target) => { made++; await new Promise((done) => setTimeout(done, 30)); writeFileSync(target, 'z') }, whole)))
    expect([made, twice[0] === twice[1]]).toEqual([1, true])
    // A start later the folder is as it was.
    const next = new UnpackedChapters(at, 2500)
    expect(await next.find('a.cbr', '2', whole)).toBe(twice[0])
  })

  it('waits for a virus scanner that looks at the new file', async () => {
    const { rename } = fsp
    let refusals = 2
    const held = vi.spyOn(fsp, 'rename').mockImplementation(async (from, to) => { if (refusals-- > 0) throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); return rename(from, to) })
    try {
      const path = await new UnpackedChapters(unpacked).get('a.cbr', '1', 10, async (target) => writeFileSync(target, 'pages'), async () => true)
      expect(readFileSync(path, 'utf8')).toBe('pages')
    } finally {
      held.mockRestore()
    }
  })

  it('makes a chapter again when its unpacked file was deleted', async () => {
    if (!windows) return
    const path = put('again.cbr', makeRar5(files(['1.png', '2.png'], { packed: true })))
    await archivePages(path)
    rmSync(join(unpacked, kept()[0]))
    const pages = await archivePages(path)
    expect((await readEntry(path, pages[1])).equals(page(2))).toBe(true)
  })

  describe('after a power cut, which leaves files of the right size with zeros in them', () => {
    const long = (n: number): Buffer => Buffer.concat([page(n), Buffer.alloc(9000, n)])
    const three = [1, 2, 3].map((n) => ({ name: `${n}.png`, data: long(n), packed: true }))
    const kinds: [string, () => string][] = [['RAR', () => put('cut.cbr', makeRar5(three))], ['7z', () => put('cut.cb7', makePlain7z(three))]]
    /** The app is started anew, and the chapter opened: are its pages those of the archive? */
    const opens = async (path: string): Promise<boolean[]> => {
      setUnpackFolder(unpacked)
      const { entries } = await readArchive(path)
      return Promise.all(entries.map(async (entry) => (await readEntry(path, entry)).equals(long(Number(entry.name[0])))))
    }
    for (const [kind, make] of kinds) {
      it.skipIf(!windows && kind === 'RAR').each([['in all of it', () => [0, 1e9]], ['from the middle on', (size: number) => [size / 2, size]], ['in its last 4 KB', (size: number) => [size - 4096, size]], ['in one page alone', (size: number) => [size * 0.4, size * 0.7]]] as const)(`${kind}: it is made again with zeros %s`, async (_where, part) => {
        const path = make()
        expect(await opens(path)).toEqual([true, true, true])
        const file = join(unpacked, kept()[0])
        const whole = readFileSync(file)
        writeFileSync(file, Buffer.from(whole).fill(0, ...part(whole.length).map((at) => Math.min(whole.length, Math.floor(at)))))
        // The shelf counts the pages of a chapter without unpacking it, and must not trust the file either.
        setUnpackFolder(unpacked)
        expect((await readArchive(path, false)).packed).toBe(true)
        expect(await opens(path)).toEqual([true, true, true])
        expect(readFileSync(join(unpacked, kept()[0])).equals(whole)).toBe(true)
      })
    }

    it('a last page that ends in a plain area, which a WebP writes as hundreds of zeros, is no damage', async () => {
      const path = put('plain.cb7', makePlain7z([...three.slice(0, 2), { name: '3.webp', data: Buffer.concat([long(3), Buffer.alloc(900)]) }]))
      await readArchive(path)
      setUnpackFolder(unpacked)
      expect((await readArchive(path, false)).packed).toBe(false)
    })

    it('whoever looks at the damaged file for longer does not take the new one away', async () => {
      await new UnpackedChapters(unpacked).get('a.cbr', '1', 10, async (target) => writeFileSync(target, 'old'), async () => true)
      const chapters = new UnpackedChapters(unpacked)
      const slowLook = () => { let say: ((whole: boolean) => void) | undefined; const found = chapters.find('a.cbr', '1', () => new Promise((done) => { say = done })); return { found, say: () => say!(false), hasBegun: () => !!say } }
      const looks = [slowLook(), slowLook()]
      await vi.waitFor(() => expect(looks.every((look) => look.hasBegun())).toBe(true), 10_000)
      let finish: (() => void) | undefined
      const making = chapters.get('a.cbr', '1', 10, async (target) => { await new Promise<void>((done) => { finish = done }); writeFileSync(target, 'new') }, async () => false)
      await vi.waitFor(() => expect(finish).toBeDefined(), 10_000)
      looks[0].say()
      expect(await looks[0].found).toBeNull()
      finish!()
      const path = await making
      looks[1].say()
      expect([await looks[1].found, readFileSync(path, 'utf8')]).toEqual([path, 'new'])
    })

    it('it is looked at once in a run, and one with a page of nothing is not made over and over', async () => {
      const chapters = (): UnpackedChapters => new UnpackedChapters(unpacked)
      let made = 0
      let looked = 0
      const get = (at: UnpackedChapters, isWhole: boolean) => at.get('a.cbr', '1', 10, async (target) => { made++; writeFileSync(target, 'pages') }, async () => { looked++; return isWhole })
      const first = chapters()
      for (let turn = 0; turn < 3; turn++) await get(first, false)
      expect([made, looked]).toEqual([1, 0])
      const second = chapters()
      for (let turn = 0; turn < 3; turn++) await get(second, true)
      expect([made, looked]).toEqual([1, 1])
      const third = chapters()
      // Two readers of one archive at the same time.
      await Promise.all([get(third, false), get(third, false)])
      await get(third, false)
      expect([made, kept()]).toEqual([2, [expect.stringMatching(/^[a-f0-9]{40}\.bin$/)]])
    })
  })
})

it('a folder with every kind of archive is one series', async () => {
  const series = join(dir, 'Mixed')
  mkdirSync(series)
  for (const name of ['Chapter 1.cbz', 'Chapter 2.cbr', 'Chapter 3.cb7', 'Chapter 4.cbt', 'Chapter 5.rar', 'Chapter 6.7z', 'Chapter 7.tar', 'Chapter 8.zip', 'Chapter 9.pdf', 'Chapter 10.mobi']) writeFileSync(join(series, name), 'x')
  const scan = await scanFolder(series)
  expect(scan.chapters.map((chapter) => [chapter.key, chapter.kind ?? 'pdf'])).toEqual([['1', 'zip'], ['2', 'zip'], ['3', 'zip'], ['4', 'zip'], ['5', 'zip'], ['6', 'zip'], ['7', 'zip'], ['8', 'zip'], ['9', 'pdf']])
  expect(scan.skipped).toEqual(['Chapter 10.mobi'])
})
