/** The file a backup is: written whole, readable by every program that knows ZIP, and worth something when it is damaged or was cut off. */
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { openBackupFile, openDataFolder } from '../src/main/backup/source'
import { ZipWriter } from '../src/main/backup/zip-writer'
import { readEntry, readZipDirectory } from '../src/main/zip'

const dirs: string[] = []
const fresh = (): string => { const dir = mkdtempSync(join(tmpdir(), 'manga-backup-')); dirs.push(dir); return dir }
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })

const MOST = 1024 * 1024
/** Bytes that do not pack, the same for the same number. */
const noise = (seed: number, length: number): Buffer => {
  const bytes = Buffer.alloc(length)
  let state = seed * 2654435761 + 1
  for (let at = 0; at < length; at++) { state = (state * 1103515245 + 12345) & 0x7fffffff; bytes[at] = state >> 16 }
  return bytes
}

async function zipped(parts: [name: string, bytes: Buffer, pack?: boolean][], from = 0): Promise<Buffer> {
  const pieces: Buffer[] = []
  const zip = new ZipWriter(async (bytes) => { pieces.push(Buffer.from(bytes)) }, { when: new Date(2026, 11, 24, 18, 47, 30), at: from })
  for (const [name, bytes, pack] of parts) await zip.add(name, bytes, { pack })
  await zip.end()
  return Buffer.concat(pieces)
}
const PARTS: [string, Buffer, boolean?][] = [
  ['library.json', Buffer.from(JSON.stringify({ title: 'كتاب', filler: 'x'.repeat(4000) })), true],
  ['covers/a_v1_0123456789.jpg', noise(1, 5000)],
  ['covers/empty.jpg', Buffer.alloc(0)],
  ['again/library.json', Buffer.from('{"title":"كتاب"}'), true]
]

describe('the file', () => {
  it('is read back as it was written, by the reader for comics too', async () => {
    const path = join(fresh(), 'one.mangashelf')
    writeFileSync(path, await zipped(PARTS))
    const entries = await readZipDirectory(path)
    expect(entries.map(({ name, method }) => [name, method])).toEqual([['library.json', 8], ['covers/a_v1_0123456789.jpg', 0], ['covers/empty.jpg', 0], ['again/library.json', 8]])
    for (const [index, [, bytes]] of PARTS.entries()) expect((await readEntry(path, entries[index])).equals(bytes)).toBe(true)
    const source = await openBackupFile(path)
    expect(source.cut).toBe(false)
    expect([...source.names]).toEqual(PARTS.map(([name]) => name))
    for (const [name, bytes] of PARTS) expect((await source.read(name, MOST))?.equals(bytes)).toBe(true)
    expect(source.size('covers/a_v1_0123456789.jpg')).toBe(5000)
    expect(await source.read('nothing.json', MOST)).toBeNull()
  })

  it.runIf(process.platform === 'win32')('is a ZIP to Windows, with names and days', async () => {
    const dir = fresh()
    writeFileSync(join(dir, 'one.zip'), await zipped(PARTS))
    mkdirSync(join(dir, 'out'))
    const { status } = spawnSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', join(dir, 'one.zip'), '-C', join(dir, 'out')], { windowsHide: true })
    expect(status).toBe(0)
    expect(JSON.parse(readFileSync(join(dir, 'out', 'library.json'), 'utf8')).title).toBe('كتاب')
    expect(readFileSync(join(dir, 'out', 'covers', 'a_v1_0123456789.jpg')).equals(noise(1, 5000))).toBe(true)
  })

  it('says where its parts lie beyond four gigabytes', async () => {
    // Written as if five gigabytes stood in front of it: the places have to be told in the long form.
    const far = 5 * 1024 ** 3
    const bytes = await zipped(PARTS, far)
    const end = bytes.length - 22
    expect(bytes.readUInt32LE(end)).toBe(0x06054b50)
    expect(bytes.readUInt32LE(end + 16)).toBe(0xffffffff)
    expect(bytes.readUInt32LE(end - 20)).toBe(0x07064b50)
    const record = Number(bytes.readBigUInt64LE(end - 12)) - far
    expect(bytes.readUInt32LE(record)).toBe(0x06064b50)
    expect(Number(bytes.readBigUInt64LE(record + 32))).toBe(PARTS.length)
    const directory = Number(bytes.readBigUInt64LE(record + 48)) - far
    expect(bytes.readUInt32LE(directory)).toBe(0x02014b50)
    // The first part: its place is in the extra field, all of it.
    const extra = directory + 46 + bytes.readUInt16LE(directory + 28)
    expect([bytes.readUInt32LE(directory + 42), bytes.readUInt16LE(extra), Number(bytes.readBigUInt64LE(extra + 4))]).toEqual([0xffffffff, 1, far])
  })
})

describe('a file that is not whole', () => {
  it('gives what stands before the place where it was cut off, and never anything wrong', async () => {
    const dir = fresh()
    const whole = await zipped(PARTS)
    const ends: number[] = []
    for (let length = 0; length < whole.length; length += 97) {
      const path = join(dir, `cut-${length}.mangashelf`)
      writeFileSync(path, whole.subarray(0, length))
      const source = await openBackupFile(path).catch(() => null)
      if (!source) { ends.push(length); continue }
      expect(source.cut).toBe(true)
      for (const [name, bytes] of PARTS) { const read = await source.read(name, MOST); expect(read === null || read.equals(bytes)).toBe(true) }
      expect((await source.read('library.json', MOST))?.equals(PARTS[0][1])).toBe(true)
    }
    // Only without its first part there is nothing to open.
    expect(Math.max(...ends)).toBeLessThan(200)
  })

  it('leaves out what is damaged, wherever the damage is', async () => {
    const dir = fresh()
    const whole = await zipped(PARTS)
    for (let at = 0; at < whole.length; at += 41) {
      const bytes = Buffer.from(whole)
      bytes[at] ^= 0x5a
      const path = join(dir, 'bent.mangashelf')
      writeFileSync(path, bytes)
      const source = await openBackupFile(path).catch(() => null)
      for (const [name, right] of PARTS) { const read = await source?.read(name, MOST); expect(!read || read.equals(right)).toBe(true) }
    }
  })

  it('takes no part that is larger than it may be, whatever the file says of itself', async () => {
    const path = join(fresh(), 'large.mangashelf')
    writeFileSync(path, await zipped([['settings.json', Buffer.alloc(MOST + 1, 32), true]]))
    expect(await (await openBackupFile(path)).read('settings.json', MOST)).toBeNull()
  })

  it('is told from something else', async () => {
    const dir = fresh()
    for (const [name, bytes] of [['empty', Buffer.alloc(0)], ['text', Buffer.from('hello')], ['noise', noise(7, 4000)]] as const) {
      writeFileSync(join(dir, name), bytes)
      await expect(openBackupFile(join(dir, name)), name).rejects.toThrow(/not a backup/i)
    }
    await expect(openBackupFile(join(dir, 'nowhere'))).rejects.toThrow(/ENOENT/)
  })

  it('is found again when somebody has packed it anew inside a folder', async () => {
    const path = join(fresh(), 'again.zip')
    writeFileSync(path, await zipped([['My things/backup.json', Buffer.from('{}')], ['My things/library.json', Buffer.from('{"a":1}')], ['My things/covers/x.jpg', noise(2, 30)]]))
    const source = await openBackupFile(path)
    expect([...source.names]).toEqual(['backup.json', 'library.json', 'covers/x.jpg'])
    expect((await source.read('covers/x.jpg', MOST))?.length).toBe(30)
  })
})

describe('the data folder of a version that made no backups', () => {
  it('is read like one, from its library file', async () => {
    const dir = fresh()
    for (const folder of ['covers', 'translations/names', 'translations/novels', 'thumbnails']) mkdirSync(join(dir, folder), { recursive: true })
    const files = { 'library.json': '{"version":1}', 'sites.json': '{}', 'known-works.json': '{}', 'covers/a.jpg': 'a', [`translations/names/${'a'.repeat(40)}.json`]: '{}', [`translations/${'b'.repeat(40)}.json`]: '{}', 'thumbnails/t.webp': 't', 'Preferences': '{}' }
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text)
    const source = await openDataFolder(join(dir, 'library.json'))
    expect([...source.names].filter((name) => !name.startsWith('translations/'))).toEqual(['library.json', 'sites.json', 'known-works.json', 'covers/a.jpg'])
    expect(source.names.has(`translations/names/${'a'.repeat(40)}.json`)).toBe(true)
    expect([...source.names].some((name) => /thumb|Preferences/.test(name))).toBe(false)
    expect((await source.read('covers/a.jpg', MOST))?.toString()).toBe('a')
    expect(await source.read('../library.json', MOST)).toBeNull()
    // One of the copies beside it stands for the library.
    writeFileSync(join(dir, 'library.json.bak'), '{"version":1,"old":true}')
    expect((await (await openDataFolder(join(dir, 'library.json.bak'))).read('library.json', MOST))?.toString()).toContain('old')
  })
})
