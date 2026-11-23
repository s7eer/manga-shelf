import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_ENHANCE_CACHE_BYTES, ENHANCE_FILE, EnhanceCache, LruIndex, enhanceCacheName, type EnhanceKeyInput } from '../src/main/enhance-cache'

const key = (extra: Partial<EnhanceKeyInput> = {}): EnhanceKeyInput => ({
  sourcePath: 'F:\\Manga\\Series\\ch01.pdf',
  size: 1000,
  mtimeMs: 1_700_000_000_000,
  page: 3,
  model: 'realesr-animevideov3',
  scale: 2,
  ...extra
})

describe('enhance cache keys', () => {
  it('names a page with 40 hex characters and a .jpg extension', () => {
    const name = enhanceCacheName(key())
    expect(name).toMatch(ENHANCE_FILE)
    expect(name).toBe(enhanceCacheName(key()))
  })

  it('changes with the page, the file version, the model and the scale', () => {
    const base = enhanceCacheName(key())
    const variants = [
      key({ page: 4 }),
      key({ size: 1001 }),
      key({ mtimeMs: 1_700_000_000_999 }),
      key({ sourcePath: 'F:\\Manga\\Series\\ch02.pdf' }),
      key({ model: 'realesrgan-x4plus-anime' }),
      key({ scale: 4 })
    ].map(enhanceCacheName)
    expect(new Set([base, ...variants]).size).toBe(variants.length + 1)
  })

  it('ignores the case of Windows paths', () => {
    expect(enhanceCacheName(key({ sourcePath: 'f:\\manga\\SERIES\\CH01.pdf' }))).toBe(enhanceCacheName(key()))
  })

  it('accepts only cache names in the protocol pattern', () => {
    expect(ENHANCE_FILE.test('../settings.json')).toBe(false)
    expect(ENHANCE_FILE.test(`${'a'.repeat(40)}.jpg/..`)).toBe(false)
    expect(ENHANCE_FILE.test(`${'A'.repeat(40)}.jpg`)).toBe(false)
    expect(ENHANCE_FILE.test(`${'0'.repeat(40)}.jpg`)).toBe(true)
  })
})

describe('size-capped LRU index', () => {
  it('evicts the least recently used entries once the cap is passed', () => {
    const index = new LruIndex(300)
    expect(index.add('a', 100, 1)).toEqual([])
    expect(index.add('b', 100, 2)).toEqual([])
    expect(index.add('c', 100, 3)).toEqual([])
    index.touch('a', 4) // a is now the most recent
    expect(index.add('d', 100, 5)).toEqual(['b'])
    expect(index.names().sort()).toEqual(['a', 'c', 'd'])
    expect(index.bytes).toBe(300)
  })

  it('evicts several old entries for one large page and never the page just added', () => {
    const index = new LruIndex(250)
    index.add('a', 100, 1)
    index.add('b', 100, 2)
    expect(index.add('big', 240, 3)).toEqual(['a', 'b'])
    expect(index.add('huge', 400, 4)).toEqual(['big'])
    expect(index.names()).toEqual(['huge'])
    expect(index.bytes).toBe(400)
  })

  it('keeps protected pages (on screen) even when that means staying over the cap', () => {
    const index = new LruIndex(200)
    index.add('visible', 100, 1)
    index.add('old', 100, 2)
    expect(index.add('new', 100, 3, new Set(['visible']))).toEqual(['old'])
    expect(index.has('visible')).toBe(true)
  })

  it('replacing an entry updates the total instead of counting it twice', () => {
    const index = new LruIndex(1000)
    index.add('a', 100, 1)
    index.add('a', 150, 2)
    expect(index.bytes).toBe(150)
    expect(index.count).toBe(1)
    expect(index.remove('a')).toBe(true)
    expect(index.bytes).toBe(0)
    expect(index.touch('a', 3)).toBe(false)
  })

  it('defaults to about 1.5 GB', () => {
    expect(DEFAULT_ENHANCE_CACHE_BYTES).toBe(1536 * 1024 * 1024)
  })
})

describe('enhance cache on disk', () => {
  let root: string
  let directory: string
  let clock: number
  const name = (char: string) => `${char.repeat(40)}.jpg`

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'manga-shelf-enhance-cache-'))
    directory = join(root, 'enhance-cache')
    clock = 1_000_000
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  const makeCache = (capBytes = 1000) => new EnhanceCache({ directory, capBytes, now: () => clock })
  const temp = (bytes: number) => {
    const path = join(root, `temp-${Math.random().toString(36).slice(2)}.jpg`)
    writeFileSync(path, Buffer.alloc(bytes, 7))
    return path
  }

  it('stores, finds and clears pages', async () => {
    const cache = makeCache()
    expect(await cache.lookup(name('a'))).toBeNull()
    const stored = await cache.put(name('a'), temp(100))
    expect(stored).toBe(join(directory, name('a')))
    expect(await cache.lookup(name('a'))).toBe(stored)
    expect(cache.stats()).toEqual({ bytes: 100, count: 1, capBytes: 1000 })
    expect(await cache.clear()).toEqual({ bytes: 0, count: 0, capBytes: 1000 })
    expect(existsSync(stored)).toBe(false)
    expect(await cache.lookup(name('a'))).toBeNull()
  })

  it('deletes the least recently used files when the cap is reached', async () => {
    const cache = makeCache(250)
    await cache.put(name('a'), temp(100))
    clock += 1000
    await cache.put(name('b'), temp(100))
    clock += 1000
    await cache.lookup(name('a'))
    clock += 1000
    await cache.put(name('c'), temp(100))
    expect(readdirSync(directory).sort()).toEqual([name('a'), name('c')])
    expect(cache.stats().bytes).toBe(200)
  })

  it('rebuilds the LRU from the folder, removes partial files and enforces the cap at start', async () => {
    mkdirSync(join(directory, '.work', 'enhance-old'), { recursive: true })
    writeFileSync(join(directory, '.work', 'enhance-old', 'p1.png'), 'x')
    writeFileSync(join(directory, 'stray.partial.jpg'), 'x')
    writeFileSync(join(directory, name('e')), '')
    for (const [char, age] of [['a', 3], ['b', 1], ['c', 2]] as const) {
      const path = join(directory, name(char))
      writeFileSync(path, Buffer.alloc(100))
      utimesSync(path, 1_000_000 + age, 1_000_000 + age)
    }
    const cache = makeCache(250)
    await cache.init()
    // b was used longest ago; the empty file, the stray partial and old work folders are gone.
    expect(readdirSync(directory).sort()).toEqual([name('a'), name('c')])
    expect(cache.stats()).toEqual({ bytes: 200, count: 2, capBytes: 250 })
  })

  it('refuses names that are not cache file names', async () => {
    const cache = makeCache()
    await expect(cache.put('../escape.jpg', temp(10))).rejects.toThrow(/Invalid/)
    expect(existsSync(join(root, 'escape.jpg'))).toBe(false)
  })

  it('forgets a page whose file was removed behind its back', async () => {
    const cache = makeCache()
    const stored = await cache.put(name('a'), temp(50))
    rmSync(stored)
    expect(await cache.lookup(name('a'))).toBeNull()
    expect(cache.stats().count).toBe(0)
  })
})
