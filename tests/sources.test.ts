import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { imageSize } from '../src/shared/image-size'
import { isPageName, parseChapterEntries, parseChapterFiles, variantLabel } from '../src/shared/scan-rules'
import { openArchive, openEntryStream, readEntry, readEntryHead, readZipDirectory, ZipError } from '../src/main/zip'
import { listPages } from '../src/main/pages'
import { scanFolder } from '../src/main/scanner'
import { AutoImporter } from '../src/main/auto-import'
import { decodePath, parseRange } from '../src/main/safe-path'
import type { ScanResult } from '../src/shared/types'
import { makePng, makeZip } from './fixtures'

let dir: string
beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'manga-sources-')) })
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const box = (type: string, body: Buffer): Buffer => {
  const header = Buffer.alloc(8)
  header.writeUInt32BE(8 + body.length)
  header.write(type, 4, 'ascii')
  return Buffer.concat([header, body])
}
const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b }

function jpeg(width: number, height: number, orientation?: number): Buffer {
  const parts: Buffer[] = [Buffer.from([0xff, 0xd8])]
  if (orientation) {
    const tiff = Buffer.from([0x4d, 0x4d, 0x00, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0])
    const length = 2 + 6 + tiff.length
    parts.push(Buffer.from([0xff, 0xe1, length >> 8, length & 0xff]), Buffer.from('Exif\0\0', 'binary'), tiff)
  }
  // A quantisation table before the frame header, like real files.
  parts.push(Buffer.from([0xff, 0xdb, 0x00, 0x04, 0x00, 0x00]))
  parts.push(Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]))
  parts.push(Buffer.from([0xff, 0xda, 0x00, 0x02]))
  return Buffer.concat(parts)
}

describe('image header sizes', () => {
  it('reads PNG and GIF', () => {
    expect(imageSize(makePng(640, 960))).toEqual({ width: 640, height: 960, type: 'png' })
    const gif = Buffer.alloc(13)
    gif.write('GIF89a', 0, 'ascii')
    gif.writeUInt16LE(321, 6)
    gif.writeUInt16LE(123, 8)
    expect(imageSize(gif)).toEqual({ width: 321, height: 123, type: 'gif' })
    const bmp = Buffer.alloc(54); bmp.write('BM'); bmp.writeUInt32LE(40, 14); bmp.writeInt32LE(300, 18); bmp.writeInt32LE(-450, 22)
    expect(imageSize(bmp)).toEqual({ width: 300, height: 450, type: 'bmp' })
  })

  it('reads JPEG frame headers and honours EXIF rotation', () => {
    expect(imageSize(jpeg(1200, 1800))).toEqual({ width: 1200, height: 1800, type: 'jpeg' })
    expect(imageSize(jpeg(1200, 1800, 1))).toEqual({ width: 1200, height: 1800, type: 'jpeg' })
    expect(imageSize(jpeg(1200, 1800, 6))).toEqual({ width: 1800, height: 1200, type: 'jpeg' })
  })

  it('reads the three WebP flavours', () => {
    const riff = (chunk: string, body: Buffer) => {
      const head = Buffer.alloc(20)
      head.write('RIFF', 0, 'ascii')
      head.writeUInt32LE(12 + body.length, 4)
      head.write('WEBP', 8, 'ascii')
      head.write(chunk, 12, 'ascii')
      head.writeUInt32LE(body.length, 16)
      return Buffer.concat([head, body, Buffer.alloc(16)])
    }
    const lossy = Buffer.alloc(10)
    lossy.set([0x9d, 0x01, 0x2a], 3)
    lossy.writeUInt16LE(800, 6)
    lossy.writeUInt16LE(1200, 8)
    expect(imageSize(riff('VP8 ', lossy))).toEqual({ width: 800, height: 1200, type: 'webp' })
    const lossless = Buffer.alloc(5)
    lossless[0] = 0x2f
    lossless.writeUInt32LE((1500 - 1) | ((2000 - 1) << 14), 1)
    expect(imageSize(riff('VP8L', lossless))).toEqual({ width: 1500, height: 2000, type: 'webp' })
    const extended = Buffer.alloc(10)
    extended.writeUIntLE(4000 - 1, 4, 3)
    extended.writeUIntLE(3000 - 1, 7, 3)
    expect(imageSize(riff('VP8X', extended))).toEqual({ width: 4000, height: 3000, type: 'webp' })
  })

  it('reads AVIF ispe boxes', () => {
    const ftyp = box('ftyp', Buffer.concat([Buffer.from('avif'), u32(0), Buffer.from('mif1')]))
    const ispe = (w: number, h: number) => box('ispe', Buffer.concat([u32(0), u32(w), u32(h)]))
    const meta = box('meta', Buffer.concat([u32(0), box('hdlr', Buffer.alloc(20)), box('iprp', box('ipco', Buffer.concat([ispe(160, 240), ispe(1600, 2400)])))]))
    expect(imageSize(Buffer.concat([ftyp, meta]))).toEqual({ width: 1600, height: 2400, type: 'avif' })
  })

  it('returns null for garbage and truncated headers', () => {
    expect(imageSize(Buffer.from('hello world, not an image'))).toBeNull()
    expect(imageSize(Buffer.alloc(0))).toBeNull()
    expect(imageSize(makePng(10, 10).subarray(0, 12))).toBeNull()
    expect(imageSize(jpeg(100, 100).subarray(0, 8))).toBeNull()
  })
})

describe('ZIP reader', () => {
  const page1 = makePng(60, 90)
  const page2 = makePng(180, 90, [20, 90, 200])

  it('lists entries and reads stored and deflated data exactly', async () => {
    const path = join(dir, 'basic.cbz')
    writeFileSync(path, makeZip([
      { name: 'folder/', data: Buffer.alloc(0) },
      { name: 'folder/صفحة 1.png', data: page1 },
      { name: 'folder/p2.png', data: page2, deflate: true },
      { name: 'readme.txt', data: Buffer.from('hello '.repeat(200)), deflate: true }
    ]))
    const entries = await readZipDirectory(path)
    expect(entries.map((e) => e.name)).toEqual(['folder/صفحة 1.png', 'folder/p2.png', 'readme.txt'])
    expect((await readEntry(path, entries[0])).equals(page1)).toBe(true)
    expect((await readEntry(path, entries[1])).equals(page2)).toBe(true)
    expect((await readEntry(path, entries[2])).toString()).toBe('hello '.repeat(200))

    // Head reads (for image sizes) work on both methods.
    const { handle, size } = await openArchive(path)
    try {
      expect(imageSize(await readEntryHead(handle, size, entries[0], 64))).toMatchObject({ width: 60, height: 90 })
      expect(imageSize(await readEntryHead(handle, size, entries[1], 64))).toMatchObject({ width: 180, height: 90 })
    } finally {
      await handle.close()
    }

    // Byte ranges of a stored entry.
    const chunks: Buffer[] = []
    for await (const chunk of await openEntryStream(path, entries[0], { start: 1, end: 3 })) chunks.push(chunk as Buffer)
    expect(Buffer.concat(chunks).toString('latin1')).toBe('PNG')
  })

  it('reads ZIP64 end records', async () => {
    const path = join(dir, 'zip64.zip')
    writeFileSync(path, makeZip([{ name: 'a.png', data: page1 }, { name: 'b.png', data: page2, deflate: true }], { zip64: true }))
    const entries = await readZipDirectory(path)
    expect(entries.map((e) => e.name)).toEqual(['a.png', 'b.png'])
    expect((await readEntry(path, entries[1])).equals(page2)).toBe(true)
  })

  it('rejects damaged archives with a friendly ZipError', async () => {
    const random = join(dir, 'random.cbz')
    writeFileSync(random, Buffer.from('this is not a zip archive at all, just some text '.repeat(40)))
    await expect(readZipDirectory(random)).rejects.toBeInstanceOf(ZipError)
    const empty = join(dir, 'empty.cbz')
    writeFileSync(empty, Buffer.alloc(0))
    await expect(readZipDirectory(empty)).rejects.toBeInstanceOf(ZipError)
    const good = makeZip([{ name: 'a.png', data: page1 }, { name: 'b.png', data: page2 }])
    const cut = join(dir, 'cut.cbz')
    writeFileSync(cut, Buffer.concat([good.subarray(0, 100), good.subarray(good.length - 22)]))
    await expect(readZipDirectory(cut)).rejects.toBeInstanceOf(ZipError)
  })
})

describe('page lists', () => {
  it('lists archive pages in natural order, skipping non-images and macOS files', async () => {
    const path = join(dir, 'ch1.cbz')
    writeFileSync(path, makeZip([
      { name: 'p10.png', data: makePng(60, 90) },
      { name: 'p2.png', data: makePng(200, 90), deflate: true },
      { name: 'p1.png', data: makePng(60, 90) },
      { name: '__MACOSX/._p1.png', data: Buffer.from('junk') },
      { name: '.hidden.png', data: Buffer.from('junk') },
      { name: 'Thumbs.db', data: Buffer.from('junk') },
      { name: 'info.xml', data: Buffer.from('<x/>') }
    ]))
    const { pages } = await listPages('zip', path)
    expect(pages.map((p) => [p.width, p.height])).toEqual([[60, 90], [200, 90], [60, 90]])
    expect(pages[1].url).toBe(`manga://zip/${encodeURIComponent(path)}/1`)
  })

  it('lists image folders and explains problems in plain words', async () => {
    const folder = join(dir, 'Chapter 2')
    mkdirSync(folder)
    writeFileSync(join(folder, '10.png'), makePng(50, 70))
    writeFileSync(join(folder, '9.png'), makePng(140, 70))
    writeFileSync(join(folder, 'broken.jpg'), Buffer.from('not really a jpeg'))
    writeFileSync(join(folder, 'notes.txt'), 'x')
    const { pages } = await listPages('images', folder)
    expect(pages.map((p) => decodeURIComponent(p.url).split(/[\\/]/).pop())).toEqual(['9.png', '10.png', 'broken.jpg'])
    expect(pages[0]).toMatchObject({ width: 140, height: 70 })
    expect(pages[2].width).toBeUndefined()

    const corrupt = join(dir, 'corrupt.cbz')
    writeFileSync(corrupt, Buffer.from('garbage'.repeat(100)))
    await expect(listPages('zip', corrupt)).rejects.toThrow(/damaged/)
    await expect(listPages('zip', join(dir, 'missing.cbz'))).rejects.toThrow(/can no longer be found/)
    const noImages = join(dir, 'text.zip')
    writeFileSync(noImages, makeZip([{ name: 'a.txt', data: Buffer.from('a') }]))
    await expect(listPages('zip', noImages)).rejects.toThrow(/no pages/)
  })
})

describe('scanner rules for archives and folders', () => {
  it('uses the same naming rules for archives, folders and PDFs', () => {
    const chapters = parseChapterEntries([
      { name: 'ch2.cbz', kind: 'zip' },
      { name: 'ch1.pdf', kind: 'pdf' },
      { name: 'Chapter 3', kind: 'images' },
      { name: 'Vol.03 Ch.025', kind: 'images' },
      { name: 'ch37-color.cbz', kind: 'zip' },
      { name: 'ch37.zip', kind: 'zip' },
      { name: 'c012.cbz', kind: 'zip' }
    ])
    expect(chapters.map((c) => [c.key, c.file, c.kind])).toEqual([
      ['1', 'ch1.pdf', undefined],
      ['2', 'ch2.cbz', 'zip'],
      ['3', 'Chapter 3', 'images'],
      ['12', 'c012.cbz', 'zip'],
      ['25', 'Vol.03 Ch.025', 'images'],
      ['37', 'ch37.zip', 'zip']
    ])
    expect(chapters.find((c) => c.key === '3')!.label).toBe('Chapter 3')
    expect(chapters.find((c) => c.key === '37')!.variants).toEqual([{ name: 'color', file: 'ch37-color.cbz', kind: 'zip' }])
  })

  it('keeps a PDF as the main file and adds another format as an edition', () => {
    const [chapter] = parseChapterEntries([{ name: 'ch5.cbz', kind: 'zip' }, { name: 'ch5.pdf', kind: 'pdf' }, { name: 'ch5', kind: 'images' }])
    expect(chapter.file).toBe('ch5.pdf')
    expect(chapter.variants).toEqual([{ name: 'cbz', file: 'ch5.cbz', kind: 'zip' }, { name: 'folder', file: 'ch5', kind: 'images' }])
    expect(variantLabel('cbz')).toBe('CBZ')
  })

  it('reads PDF names like all others and gives them no kind', () => {
    const chapters = parseChapterFiles(['Vol 1 Chapter 5.pdf', 'ch2.pdf', 'ch2-color.pdf', 'ch2b.pdf'])
    expect(chapters.map((c) => [c.key, c.label])).toEqual([['2', 'Chapter 2'], ['ch2b', 'Chapter 2B'], ['5', 'Chapter 5']])
    expect(chapters.every((c) => !('kind' in c))).toBe(true)
    expect(chapters[0].variants).toEqual([{ name: 'color', file: 'ch2-color.pdf' }])
  })

  it('recognises page names', () => {
    expect(isPageName('001.JPG')).toBe(true)
    expect(isPageName('sub/002.avif')).toBe(true)
    expect(isPageName('__MACOSX/sub/._002.jpg')).toBe(false)
    expect(isPageName('Thumbs.db')).toBe(false)
    expect(isPageName('page.jfif')).toBe(true)
    expect(isPageName('page.bmp')).toBe(true)
    expect(isPageName('page.tif')).toBe(false)
  })

  it('scans a series folder with archives, image folders and an Arabic name (read-only)', async () => {
    const root = join(dir, 'مانغا تجريبية')
    mkdirSync(root)
    writeFileSync(join(root, 'ch1.cbz'), makeZip([{ name: '1.png', data: makePng(20, 30) }]))
    writeFileSync(join(root, 'ch3.zip'), Buffer.from('corrupt'))
    writeFileSync(join(root, 'cover.jpg'), makePng(20, 30))
    mkdirSync(join(root, 'الفصل 2'))
    writeFileSync(join(root, 'الفصل 2', '1.png'), makePng(20, 30))
    mkdirSync(join(root, 'empty folder'))
    mkdirSync(join(root, '__MACOSX'))
    writeFileSync(join(root, '__MACOSX', '1.png'), makePng(20, 30))
    const before = readdirSync(root).map((name) => `${name}:${statSync(join(root, name)).mtimeMs}`)
    const scan = await scanFolder(root)
    expect(scan.folderName).toBe('مانغا تجريبية')
    expect(scan.chapters.map((c) => [c.key, c.file, c.kind])).toEqual([
      ['1', 'ch1.cbz', 'zip'],
      ['2', 'الفصل 2', 'images'],
      ['3', 'ch3.zip', 'zip']
    ])
    expect(readdirSync(root).map((name) => `${name}:${statSync(join(root, name)).mtimeMs}`)).toEqual(before)
  })
})

describe('auto-import', () => {
  it('reports new series folders once, skips empty and known ones, and forgets removed ones', async () => {
    const inbox = join(dir, 'inbox')
    mkdirSync(join(inbox, 'Series A'), { recursive: true })
    writeFileSync(join(inbox, 'Series A', 'ch1.cbz'), makeZip([{ name: '1.png', data: makePng(20, 30) }]))
    mkdirSync(join(inbox, 'Still copying'))
    mkdirSync(join(inbox, 'In library'))
    writeFileSync(join(inbox, 'In library', 'ch1.pdf'), 'x')
    let known: string[] = ['gone away']
    const imported: ScanResult[] = []
    const importer = new AutoImporter({
      isInLibrary: (path) => path.endsWith('In library'),
      scan: scanFolder,
      known: () => known,
      saveKnown: (names) => { known = names },
      onImport: (scan) => imported.push(scan),
      pollMs: 3_600_000
    })
    importer.start(inbox)
    await importer.sweep()
    expect(imported.map((s) => s.folderName)).toEqual(['Series A'])
    expect(known.sort()).toEqual(['in library', 'series a'])
    writeFileSync(join(inbox, 'Still copying', 'ch1.pdf'), 'x')
    await importer.sweep()
    await importer.sweep()
    expect(imported.map((s) => s.folderName)).toEqual(['Series A', 'Still copying'])
    importer.stop()
  })
})

describe('manga:// path safety', () => {
  it('accepts absolute paths only and parses ranges', () => {
    expect(decodePath(encodeURIComponent('C:\\Manga\\One\\ch1.cbz'))).toBe('C:\\Manga\\One\\ch1.cbz')
    expect(decodePath(encodeURIComponent('C:\\Manga\\One\\..\\..\\Windows\\win.ini'))).toBe('C:\\Windows\\win.ini')
    expect(decodePath(encodeURIComponent('relative\\ch1.cbz'))).toBeNull()
    expect(decodePath(encodeURIComponent('\\\\?\\C:\\x.png'))).toBeNull()
    expect(decodePath(encodeURIComponent('C:\\a\0b.png'))).toBeNull()
    expect(decodePath('%E0%A4%A')).toBeNull()
    expect(parseRange('bytes=0-9', 100)).toEqual({ start: 0, end: 9 })
    expect(parseRange('bytes=-10', 100)).toEqual({ start: 90, end: 99 })
    expect(parseRange('bytes=100-', 100)).toBeNull()
  })
})
