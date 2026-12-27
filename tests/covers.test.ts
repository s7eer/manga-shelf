import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CoverStore, volumeFromFileName } from '../src/main/covers'
import { makePng } from './fixtures'

describe('cover file names', () => {
  it('reads the volume number', () => {
    expect(volumeFromFileName('vol01.jpg')).toBe(1)
    expect(volumeFromFileName('Volume 4.png')).toBe(4)
    expect(volumeFromFileName('Tokyo Ghoul re v12.webp')).toBe(12)
    expect(volumeFromFileName('tokyo-ghoul-re-vol-16.jpeg')).toBe(16)
    expect(volumeFromFileName('7.jpg')).toBe(7)
    expect(volumeFromFileName('cover.jpg')).toBeNull()
  })
})

describe('a picture that is chosen as a cover', () => {
  let dir: string
  beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'manga-cover-')) })
  afterAll(() => rmSync(dir, { recursive: true, force: true }))
  /** The kind of box HEIC and AVIF come in: what is in it, and the picture. */
  const box = (brand: string, others: string[] = []): Buffer => Buffer.concat([`ftyp${brand}\0\0\0\0${others.join('')}`, `mdat${'7'.repeat(3000)}`].flatMap((text) => {
    const size = Buffer.alloc(4)
    size.writeUInt32BE(4 + text.length)
    return [size, Buffer.from(text, 'latin1')]
  }))
  const choose = async (name: string, bytes: Buffer): Promise<string> => { const path = join(dir, name); writeFileSync(path, bytes); return new CoverStore(join(dir, 'covers')).importImage('one-1', 1, path) }

  it('is kept when it can be drawn, and named by what it is', async () => {
    expect(await choose('mine.png', makePng(30, 45))).toMatch(/^one-1_v1_[a-f0-9]{10}\.png$/)
    expect(await choose('called otherwise.jpg', makePng(30, 45))).toMatch(/\.png$/)
    expect(await choose('new kind.avif', box('avif'))).toMatch(/\.avif$/)
    expect(await choose('new kind too.avif', box('mif1', ['avif', 'miaf']))).toMatch(/\.avif$/)
  })
  it('is refused in words when it cannot, and nothing is kept of it', async () => {
    const before = readdirSync(join(dir, 'covers')).length
    // An iPhone photo that was sent as a JPG, a page of a site that was saved as one, and one that was cut off on its way.
    for (const photo of [box('heic', ['mif1', 'heic']), box('mif1', ['heic']), box('msf1', ['hevc'])]) await expect(choose('IMG_1234.jpg', photo)).rejects.toThrow(/HEIC.*Save it as a JPG/)
    await expect(choose('cover.jpg', Buffer.from('<html>403 Forbidden</html>'.repeat(20)))).rejects.toThrow('This file is not a picture that Manga Shelf can show. Choose a JPG, PNG, WebP, GIF or AVIF image.')
    await expect(choose('half.png', makePng(300, 450).subarray(0, 400))).rejects.toThrow('This picture is incomplete')
    expect(readdirSync(join(dir, 'covers'))).toHaveLength(before)
  })
})
