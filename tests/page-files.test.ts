/** The file behind a page: whether all of it is there, and whether another one lies there by now. */
import { mkdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { END_BYTES, KIND_BYTES, TORN_BYTES, endsWell, isWholePicture } from '../src/shared/picture-kind'
import { jpeg } from './picture-bytes'

vi.mock('electron', () => ({ protocol: {} }))
const { serveFile } = await import('../src/main/protocol')

interface FileAsRead { address: string; stamp: string | null }
// By a name the type checker does not follow: the window's code is checked with the window's own settings.
const pictures = '../src/renderer/src/pdf/pictures'
const { endsTooSoon, hasChanged, readFile, whenChanged } = await import(pictures) as {
  endsTooSoon(address: string): Promise<(FileAsRead & { kind: string }) | null>
  hasChanged(file: FileAsRead): Promise<boolean>
  readFile(address: string): Promise<FileAsRead & { file: Blob | null }>
  whenChanged(file: FileAsRead, changed: () => void): () => void
}

const bytes = (...parts: (string | number[])[]): Uint8Array => Uint8Array.from(parts.flatMap((part) => (typeof part === 'string' ? [...part].map((letter) => letter.charCodeAt(0)) : part)))
const long = new Array<number>(9000).fill(7)
const length = (value: number): number[] => [value & 255, (value >> 8) & 255, (value >> 16) & 255, value >>> 24]
const WHOLE: Record<string, Uint8Array> = {
  jpeg: jpeg(700, 1000, 9000),
  png: bytes([0x89], 'PNG\r\n', [0x1a, 0x0a], long, 'IEND', [0xae, 0x42, 0x60, 0x82]),
  webp: bytes('RIFF', length(4 + 8 + long.length), 'WEBPVP8 ', [0, 0, 0, 0], long),
  gif: bytes('GIF89a', long, [0x3b])
}
const ends = (file: Uint8Array): boolean => endsWell(file.subarray(0, KIND_BYTES), file.subarray(-END_BYTES), file.length)

describe('by its two ends a file tells', () => {
  it.each(Object.keys(WHOLE))('that a %s is all there', (kind) => { expect(ends(WHOLE[kind])).toBe(true) })
  it.each(Object.keys(WHOLE))('that the end of a %s is missing', (kind) => {
    // The last twelve bytes of a PNG are only its closing words.
    for (const missing of [kind === 'png' ? 12 : 2, 300, 5000]) expect(ends(WHOLE[kind].subarray(0, WHOLE[kind].length - missing))).toBe(false)
  })
  it.each(Object.keys(WHOLE))('that a %s is still being copied: it has its length already, and zeros at the end', (kind) => {
    const file = WHOLE[kind].slice()
    file.fill(0, file.length >> 1)
    expect(ends(file)).toBe(false)
  })
  it('that a webp is all there although it ends in zeros: a plain area is written as some hundred of them', () => {
    const plain = WHOLE.webp.slice()
    plain.fill(0, plain.length - 700)
    expect(ends(plain)).toBe(true)
    // Read as a whole, and by its two ends, it is the same picture. So is one that was torn.
    expect(isWholePicture(plain, 'webp')).toBe(true)
    const torn = WHOLE.webp.slice()
    torn.fill(0, torn.length - TORN_BYTES)
    expect([ends(torn), isWholePicture(torn, 'webp')]).toEqual([false, false])
  })
  it('nothing about what is no picture, or one that has no end of its own', () => {
    expect(ends(bytes('<!doctype html>', long))).toBe(true)
    expect(ends(bytes([0, 0, 0, 16], 'ftypavif', long))).toBe(true)
  })
})

describe('the window and the file', () => {
  const folder = resolve(import.meta.dirname, '../.tmp/test-page-files')
  const path = join(folder, '003.jpg')
  const half = WHOLE.jpeg.subarray(0, 4000)
  /** What the window asks the app for: here straight from the function that serves it. */
  const serve = vi.fn((address: string, init?: RequestInit) => serveFile(new Request('http://manga/' + encodeURIComponent(address), init), path))
  beforeEach(() => {
    mkdirSync(folder, { recursive: true })
    serve.mockClear()
    vi.stubGlobal('fetch', serve)
    vi.stubGlobal('window', globalThis)
  })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
  afterAll(() => rmSync(folder, { recursive: true, force: true }))

  it('a file that was written further is another one, and so is one of the same length', async () => {
    writeFileSync(path, half)
    const read = await readFile('a')
    expect(read.file?.size).toBe(half.length)
    expect(await hasChanged(read)).toBe(false)
    writeFileSync(path, WHOLE.jpeg)
    expect(await hasChanged(read)).toBe(true)
    // Explorer gives a file its full length first, and the date of the original last.
    const again = await readFile('a')
    utimesSync(path, new Date(1000), new Date(1000))
    expect(await hasChanged(again)).toBe(true)
  })

  it('a file that was away is another one when it is back', async () => {
    rmSync(path, { force: true })
    const read = await readFile('a')
    expect(read).toEqual({ address: 'a', file: null, stamp: null })
    expect(await hasChanged(read)).toBe(false)
    writeFileSync(path, WHOLE.jpeg)
    expect(await hasChanged(read)).toBe(true)
  })

  it('a photo of a phone is all there, with a film behind it', async () => {
    const film = new Uint8Array(3 * END_BYTES).fill(7)
    const photo = (file: Uint8Array): Uint8Array => Uint8Array.from([...file, ...film])
    writeFileSync(path, photo(WHOLE.jpeg))
    expect(await endsTooSoon('a')).toBeNull()
    writeFileSync(path, photo(half))
    expect(await endsTooSoon('a')).toMatchObject({ kind: 'jpeg' })
    // A page that lies packed in an archive comes whole at once.
    serve.mockImplementationOnce(async () => new Response(photo(WHOLE.jpeg) as Uint8Array<ArrayBuffer>))
    expect(await endsTooSoon('a')).toBeNull()
  })

  it('only the two ends are read to see whether a picture is all there', async () => {
    writeFileSync(path, WHOLE.jpeg)
    expect(await endsTooSoon('a')).toBeNull()
    expect(serve.mock.calls.map(([, init]) => (init?.headers as Record<string, string>).Range)).toEqual(['bytes=0-11', `bytes=${9000 - END_BYTES}-8999`])
    writeFileSync(path, half)
    expect(await endsTooSoon('a')).toMatchObject({ address: 'a', kind: 'jpeg' })
    // A page that lies packed in an archive comes whole, whatever part of it was asked for.
    serve.mockImplementation(async () => new Response(half as Uint8Array<ArrayBuffer>))
    expect(await endsTooSoon('a')).toMatchObject({ kind: 'jpeg' })
    serve.mockImplementation(async () => new Response('gone', { status: 404 }))
    expect(await endsTooSoon('a')).toBeNull()
  })

  it('is looked at soon, then ever more seldom, and no more once another file was found or the page is gone', async () => {
    vi.useFakeTimers()
    let stamp = '1'
    const asked = vi.fn(async () => new Response(null, { headers: { 'X-File-Stamp': stamp } }))
    vi.stubGlobal('fetch', asked)
    const changed = vi.fn()
    const looks = async (ms: number): Promise<number> => { await vi.advanceTimersByTimeAsync(ms); return asked.mock.calls.length }
    whenChanged({ address: 'a', stamp: '1' }, changed)
    expect(await looks(1400)).toBe(0)
    expect(await looks(200)).toBe(1)
    expect(await looks(3000)).toBe(2)
    expect(await looks(60_000)).toBeLessThan(7)
    expect(changed).not.toHaveBeenCalled()
    stamp = '2'
    await looks(30_000)
    expect(changed).toHaveBeenCalledTimes(1)
    const before = asked.mock.calls.length
    expect(await looks(120_000)).toBe(before)
    whenChanged({ address: 'a', stamp: '1' }, changed)()
    expect(await looks(120_000)).toBe(before)
    expect(changed).toHaveBeenCalledTimes(1)
  })
})
