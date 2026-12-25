/** Pictures of sites on disk: whole ones only, the oldest out first, never more than a share of the free drive. */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { isWholePicture, pictureKind } from '../src/main/picture-kind'
import { PictureStore, type PictureStoreOptions } from '../src/main/picture-store'
import { jpeg } from './picture-bytes'

let directory: string
const make = (more: Partial<PictureStoreOptions> = {}): PictureStore => new PictureStore({ directory, freeBytes: async () => 100e9, ...more })
const files = (): string[] => readdirSync(directory)

beforeEach(() => { directory = mkdtempSync(join(tmpdir(), 'web-pictures-')) })
afterEach(() => { rmSync(directory, { recursive: true, force: true }) })

describe('pictures of sites on disk', () => {
  it('are there after a restart, under a name that tells nothing', async () => {
    const picture = jpeg(800, 1200, 5000)
    await make().write('https://a.test/../../1.jpg?x=<>', picture)
    expect(files()).toEqual([expect.stringMatching(/^[a-f0-9]{40}$/)])
    const kept = await make().read('https://a.test/../../1.jpg?x=<>')
    expect(kept?.contentType).toBe('image/jpeg')
    expect(new Uint8Array(kept!.bytes)).toEqual(picture)
    expect(await make().read('https://a.test/2.jpg')).toBeNull()
  })

  it('are never half ones or anything else', async () => {
    const store = make()
    await store.write('half', jpeg(800, 1200, 5000).subarray(0, 4000))
    await store.write('page', new TextEncoder().encode('<!doctype html><title>Slow down</title>'))
    await store.write('empty', new Uint8Array())
    expect(files()).toEqual([])
  })

  it('count as missing once they are damaged, and are taken away', async () => {
    const store = make()
    for (const [name, damage] of [['cut', (bytes: Buffer) => bytes.subarray(0, 3000)], ['zeros', (bytes: Buffer) => Buffer.alloc(bytes.length)], ['nothing', () => Buffer.alloc(0)]] as const) {
      await store.write(name, jpeg(800, 1200, 5000))
      const [file] = files()
      writeFileSync(join(directory, file), damage(readFileSync(join(directory, file))))
      expect(await store.read(name)).toBeNull()
      expect(files()).toEqual([])
    }
  })

  it('leave when there are too many, the one used longest ago first', async () => {
    let now = 1_000_000_000_000
    const store = make({ capBytes: 20_000, now: () => (now += 1000) })
    for (const name of ['1', '2', '3', '4']) await store.write(name, jpeg(800, 1200, 5000))
    await store.read('1')
    await store.write('5', jpeg(800, 1200, 5000))
    expect(await store.read('2')).toBeNull()
    expect(await store.read('1')).not.toBeNull()
    expect(await store.stats()).toEqual({ bytes: 20_000, count: 4, capBytes: 20_000 })
  })

  it('are put in the order of their last use after a restart', async () => {
    const store = make()
    await store.write('old', jpeg(800, 1200, 5000))
    const [old] = files()
    await store.write('new', jpeg(800, 1200, 5000))
    utimesSync(join(directory, old), 1, 1)
    const later = make({ capBytes: 10_000 })
    await later.write('newest', jpeg(800, 1200, 5000))
    expect(existsSync(join(directory, old))).toBe(false)
    expect((await later.stats()).count).toBe(2)
  })

  it('take no more than a tenth of the free drive', async () => {
    const store = make({ freeBytes: async () => 200_000 })
    for (let n = 0; n < 8; n++) await store.write(String(n), jpeg(800, 1200, 5000))
    const { bytes, capBytes } = await store.stats()
    expect(capBytes).toBeLessThan(24_000)
    expect(bytes).toBeLessThanOrEqual(capBytes)
  })

  it('are cleared on demand, together with what a stopped write left, and nothing else is touched', async () => {
    const name = 'a'.repeat(40)
    writeFileSync(join(directory, `${name}.1.part`), 'x')
    writeFileSync(join(directory, name), '')
    mkdirSync(join(directory, 'somebody'))
    writeFileSync(join(directory, 'somebody', 'notes.txt'), 'x')
    writeFileSync(join(directory, 'notes.txt'), 'x')
    const store = make()
    await store.write('1', jpeg(800, 1200, 5000))
    expect(await store.clear()).toMatchObject({ bytes: 0, count: 0 })
    expect(files()).toEqual(['notes.txt', 'somebody'])
    expect(readdirSync(join(directory, 'somebody'))).toEqual(['notes.txt'])
  })

  it('are kept when they end in a plain area, which a WebP writes as hundreds of zeros', async () => {
    const strip = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x98, 0x0f, 0, 0]), Buffer.from('WEBPVP8 '), Buffer.alloc(3000, 7), Buffer.alloc(984)])
    await make().write('strip', strip)
    expect((await make().read('strip'))?.bytes).toHaveLength(strip.length)
  })

  it('do without a folder that cannot be written', async () => {
    writeFileSync(join(directory, 'file'), 'x')
    const store = new PictureStore({ directory: join(directory, 'file', 'inside'), freeBytes: async () => null })
    await store.write('1', jpeg(800, 1200, 5000))
    expect(await store.read('1')).toBeNull()
    expect((await store.stats()).count).toBe(0)
  })
})

describe('what a picture is', () => {
  const bytes = (...parts: (string | number[])[]): Uint8Array => Uint8Array.from(parts.flatMap((part) => (typeof part === 'string' ? [...part].map((letter) => letter.charCodeAt(0)) : part)))
  const png = bytes([0x89], 'PNG\r\n', [0x1a, 0x0a], 'xxxxIHDR', new Array(40).fill(1), 'xxxxIEND', [0xae, 0x42, 0x60, 0x82])
  const webp = bytes('RIFF', [28, 0, 0, 0], 'WEBPVP8 ', new Array(20).fill(1))
  const gif = bytes('GIF89a', new Array(20).fill(1), [0x3b])
  const avif = bytes([0, 0, 0, 16], 'ftypavif', [0, 0, 0, 0], [0, 0, 0, 20], 'mdat', new Array(12).fill(1))

  it.each([['png', png], ['webp', webp], ['gif', gif], ['avif', avif], ['jpeg', jpeg(10, 10)]] as const)('%s is known by its beginning, and its end is noticed', (kind, file) => {
    expect(pictureKind(file)).toBe(kind)
    expect(isWholePicture(file, kind)).toBe(true)
    expect(isWholePicture(file.subarray(0, file.length - 8), kind)).toBe(false)
  })

  it('a few bytes after the end do no harm', () => {
    expect(isWholePicture(Uint8Array.from([...jpeg(10, 10), 0, 0, 10]), 'jpeg')).toBe(true)
    expect(isWholePicture(Uint8Array.from([...gif, 0, 0]), 'gif')).toBe(true)
  })

  it('anything else is none', () => {
    for (const text of ['<!doctype html>', '{"error":"x"}   ', 'short', '%PDF-1.7 some more']) expect(pictureKind(bytes(text))).toBeNull()
  })
})
