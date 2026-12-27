/** A backup is made and opened again: whole or not at all, without a single secret, and readable by older and newer versions. */
import { chmodSync, existsSync, promises as fsp, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { openBackup } from '../src/main/backup/open'
import { saveBackup, type SaveOptions } from '../src/main/backup/save'
import { openBackupFile } from '../src/main/backup/source'
import { ZipWriter } from '../src/main/backup/zip-writer'
import { backupName, isBackupName } from '../src/shared/backup'
import { presentError } from '../src/shared/errors'
import { emptyLibrary, type AppSettings, type Library, type Series } from '../src/shared/types'

const dirs: string[] = []
const fresh = (): string => { const dir = mkdtempSync(join(tmpdir(), 'manga-backup-save-')); dirs.push(dir); return dir }
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })

const picture = (seed: number, length = 3000): Buffer => { const bytes = Buffer.alloc(length, seed); bytes.set([0xff, 0xd8, 0xff, 0xe0]); return bytes }
const cover = (volume: number): string => `road_v${volume}_0123456789.jpg`
const work: Series = {
  id: 'road', title: 'طريق', rootPath: 'D:\\Manga\\Road', volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1,
  customCovers: { 1: cover(1), 2: cover(2), 3: cover(3) },
  chapters: [1, 2, 3].map((number) => ({ key: String(number), number, label: `Chapter ${number}`, file: `ch${number}.cbz`, kind: 'zip' as const, variants: [] }))
}
const LIBRARY: Library = { ...emptyLibrary(), series: [work], read: { road: ['1'] }, bookmarks: { road: [{ id: 'm', chapterKey: '1', page: 2, variant: null, createdAt: 1 }] }, followed: [{ sourceId: 'hazelwood', url: 'https://hazelwood.example/manga/c/', title: 'C', thumbnail: null, followedAt: 7 }] }
const LIBRARY_TEXT = JSON.stringify({ ...LIBRARY, generation: 4, savedAt: 9, seriesCount: 1, tomorrow: 'x' })
const SETTINGS: AppSettings = { gpuAcceleration: true, autoLookupOnline: true, autoUpdate: true, lightMode: 'on', anilistClientId: '77', anilistUserName: 'somebody', anilistUserId: 5, window: { x: 1, y: 1, width: 900, height: 700, maximized: false } }
const HASH = 'a'.repeat(40)
const SECRETS = ['c2VjcmV0LWtleQ==', 'c2VjcmV0LXRva2Vu', 'somebody']

/** A data folder as the app leaves it, with everything in it that is nobody's business. */
function dataFolder(): string {
  const dir = fresh()
  for (const folder of ['covers', 'thumbnails', 'web-pictures', 'translations/names', 'translations/novels']) mkdirSync(join(dir, folder), { recursive: true })
  const files: Record<string, string | Buffer> = {
    'library.json': LIBRARY_TEXT, 'library.json.bak': LIBRARY_TEXT, 'settings.json': JSON.stringify({ ...SETTINGS, comicVineKey: SECRETS[0], anilistToken: SECRETS[1] }),
    'sites.json': JSON.stringify({ version: 1, sites: [{ id: 'custom:one.com', name: 'One', baseUrl: 'https://one.com', language: 'ar', recipe: { render: [], works: 'manga/*', list: null, search: null }, password: 'c2VjcmV0LXRva2Vu' }], hidden: [] }),
    'reminders.json': JSON.stringify({ version: 1, works: [{ id: 5, title: 'Five', cover: null, since: 1, told: [] }] }), 'saved-chapters.json': JSON.stringify({ version: 1, chapters: [] }),
    'known-works.json': JSON.stringify({ made: '2026-12-25', works: 'AAAA', names: 'AAAA' }), 'calendar.json': '{}', 'anilist-sync.json': '{}', [`covers/${cover(1)}`]: picture(1), [`covers/${cover(2)}`]: picture(2), 'covers/nobody_v1_0123456789.jpg': picture(9), 'thumbnails/x.webp': 'x', 'web-pictures/x': 'x',
    [`translations/${HASH}.json`]: '{"version":1,"pageCount":1,"pages":{}}', [`translations/novels/${HASH}.json`]: '{"version":1,"count":1,"paragraphs":{}}', [`translations/names/${HASH}.json`]: '{"version":1,"work":"Road","names":[]}', 'translations/sample.json': '{}'
  }
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content)
  return dir
}
const save = (target: string, userData = dataFolder(), options: Partial<SaveOptions> = {}) =>
  saveBackup(target, { userData, library: LIBRARY_TEXT, settings: SETTINGS, choices: { 'manga-shelf.novel': '{"size":20}' }, translated: '{"version":1,"comics":[],"novels":[]}', version: '1.9.6' }, options)

describe('what is in it', () => {
  it('is everything a person would miss, and nothing else', async () => {
    const path = join(fresh(), 'mine.mangashelf')
    const { bytes, left } = await save(path)
    expect([bytes, left]).toEqual([statSync(path).size, 0])
    const { names } = await openBackupFile(path)
    expect([...names]).toEqual(['backup.json', 'library.json', 'settings.json', 'window.json', 'sites.json', 'reminders.json', 'saved-chapters.json', 'known-works.json', 'translations/places.json',
      `translations/names/${HASH}.json`, `translations/${HASH}.json`, `translations/novels/${HASH}.json`, `covers/${cover(1)}`, `covers/${cover(2)}`, 'again/library.json'])
    const opened = await openBackup(path)
    expect(opened.library.stored.library).toEqual(LIBRARY)
    expect(opened).toMatchObject({
      version: '1.9.6', newer: false, choices: { 'manga-shelf.novel': '{"size":20}' }, covers: [cover(1), cover(2)], missingCovers: 1, damaged: [],
      settings: { gpuAcceleration: true, lightMode: 'on', anilistClientId: '77' }, holds: { works: 1, chapters: 3, followed: 1, bookmarks: 1, covers: 2, sites: 1, reminders: 1 }
    })
    expect(Date.now() - opened.savedAt!).toBeLessThan(60_000)
  })

  it('takes the cover along while its book is away', async () => {
    const path = join(fresh(), 'mine.mangashelf')
    const series = [{ ...work, customCovers: {}, awayCovers: { 'v2-c1': cover(2) } }]
    const library = JSON.stringify({ ...LIBRARY, series })
    await saveBackup(path, { userData: dataFolder(), library, settings: SETTINGS, choices: {}, translated: null, version: '1.9.6' })
    expect((await openBackup(path)).covers).toEqual([cover(2)])
  })

  it('holds no sign-in, no key and no account, wherever they stood', async () => {
    const path = join(fresh(), 'mine.mangashelf')
    await save(path)
    const source = await openBackupFile(path)
    const everything = (await Promise.all([...source.names].map(async (name) => (await source.read(name, 1e8))!.toString('latin1')))).join('\n')
    for (const secret of SECRETS) expect(everything).not.toContain(secret)
    expect(Object.keys((await openBackup(path)).settings as object).sort()).toEqual(['anilistClientId', 'autoLookupOnline', 'autoUpdate', 'gpuAcceleration', 'lightMode'])
  })

  it('tells how far it has come, and says which covers it could not read', async () => {
    const steps: number[] = []
    let whole = 0
    const { left } = await save(join(fresh(), 'mine.mangashelf'), dataFolder(), { onProgress: ({ done, total }) => { steps.push(done); whole = total }, everyMs: 0, readFile: async (path) => { if (path.endsWith(cover(1))) throw Object.assign(new Error('locked'), { code: 'EBUSY' }); return readFileSync(path) } })
    expect(left).toBe(1)
    expect(steps).toEqual([...steps].sort((a, b) => a - b))
    expect(steps.at(-1)).toBe(whole)
  })

  it('is called by its day, with an ending of its own', () => {
    expect(backupName(new Date(2026, 0, 5, 23, 59))).toBe('Manga Shelf 2026-01-05.mangashelf')
    expect([isBackupName('D:\\X\\Manga Shelf.MANGASHELF'), isBackupName('a.zip')]).toEqual([true, false])
  })
})

describe('an older file of that name', () => {
  const failing = (options: Partial<SaveOptions>) => async (): Promise<string[]> => {
    const dir = fresh()
    const path = join(dir, 'mine.mangashelf')
    writeFileSync(path, 'the old one')
    const problem = await save(path, dataFolder(), options).then(() => 'nothing', (error: Error) => error.message)
    expect(readFileSync(path, 'utf8')).toBe('the old one')
    expect(readdirSync(dir)).toEqual(['mine.mangashelf'])
    return [problem]
  }
  const full = Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' })

  it('stays when there is no room for the new one, which is said before anything is written', async () => {
    let wrote = false
    const [problem] = await failing({ free: async () => 5_000, write: async (handle, bytes) => { wrote = true; await handle.write(bytes) } })()
    expect(problem).toMatch(/needs \d+ KB, and only 5 KB is free/)
    expect(wrote).toBe(false)
    // On its way to the window a message is looked through for known errors. A size is none, not even this one.
    expect(presentError(new Error(`Error invoking remote method 'backup:save': Error: ${problem.replace(/\d+ KB,/, '404 MB,')}`)).message).toMatch(/^The backup needs 404 MB/)
  })

  it('takes no cover that a power cut left hollow for one', async () => {
    const userData = dataFolder()
    writeFileSync(join(userData, 'covers', cover(1)), Buffer.alloc(3000))
    const path = join(fresh(), 'mine.mangashelf')
    expect((await save(path, userData)).left).toBe(1)
    expect((await openBackup(path)).covers).toEqual([cover(2)])
  })

  it('says what to do when Windows lets nothing be written there', async () => {
    const folder = fresh()
    const inTheWay = join(folder, '~mine.mangashelf.tmp')
    writeFileSync(inTheWay, 'closed')
    chmodSync(inTheWay, 0o444)
    await expect(save(join(folder, 'mine.mangashelf'))).rejects.toThrow('Windows does not allow writing there. Choose another folder.')
    chmodSync(inTheWay, 0o666)
    // The stick was pulled out while Windows was asking for the place.
    await expect(save(join(folder, 'gone', 'mine.mangashelf'))).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('stays when the drive is full before the end, when it is pulled out, and when somebody stops it', async () => {
    let written = 0
    expect((await failing({ write: async (handle, bytes) => { written += bytes.length; if (written > 4000) throw full; await handle.write(bytes) } })())[0]).toMatch(/ENOSPC/)
    const stop = new AbortController()
    expect((await failing({ signal: stop.signal, onProgress: () => stop.abort(), everyMs: 0 })())[0]).toMatch(/stopped/i)
  })

  it('stays when what was written is not what is on the drive', async () => {
    let written = 0
    const bend = async (handle: { write(bytes: Uint8Array): Promise<unknown> }, bytes: Uint8Array): Promise<void> => { const copy = Buffer.from(bytes); written += copy.length; if (written > 3000 && written < 9000 && copy.length > 100) copy[50] ^= 1; await handle.write(copy) }
    expect((await failing({ write: bend })())[0]).toMatch(/could not be read back/i)
  })

  it('is replaced on a drive that cannot be told to write at once, as some shares cannot: what is there is read back anyway', async () => {
    const dir = fresh()
    const probe = await fsp.open(join(dir, 'probe'), 'w')
    const kind = Object.getPrototypeOf(probe) as { sync(): Promise<void> }
    await probe.close()
    const cannot = vi.spyOn(kind, 'sync').mockRejectedValue(Object.assign(new Error('EPERM: operation not permitted, fsync'), { code: 'EPERM' }))
    try {
      const path = join(dir, 'mine.mangashelf')
      await save(path)
      expect(cannot).toHaveBeenCalled()
      expect((await openBackup(path)).holds.works).toBe(1)
    } finally {
      cannot.mockRestore()
    }
  })

  it('is replaced by the new one in one step', async () => {
    const dir = fresh()
    const path = join(dir, 'mine.mangashelf')
    writeFileSync(path, 'the old one')
    await save(path)
    expect((await openBackup(path)).holds.works).toBe(1)
    expect(readdirSync(dir)).toEqual(['mine.mangashelf'])
  })
})

describe('opened', () => {
  const zip = async (parts: Record<string, string | Buffer>): Promise<string> => {
    const path = join(fresh(), 'made.mangashelf')
    const pieces: Buffer[] = []
    const writer = new ZipWriter(async (bytes) => { pieces.push(Buffer.from(bytes)) })
    for (const [name, content] of Object.entries(parts)) await writer.add(name, Buffer.from(content as string))
    await writer.end()
    writeFileSync(path, Buffer.concat(pieces))
    return path
  }
  const about = (extra: object = {}): string => JSON.stringify({ app: 'Manga Shelf', format: 1, version: '1.9.6', savedAt: 123, ...extra })

  it('by a version that is older than the one that made it', async () => {
    const newer = await openBackup(await zip({ 'backup.json': about({ version: '1.12.0', mood: 'x' }), 'library.json': LIBRARY_TEXT, 'galleries.json': '{}' }), '1.9.6')
    expect(newer).toMatchObject({ newer: true, version: '1.12.0', holds: { works: 1 } })
    // What it does not understand of the library goes along.
    const whole: Record<string, unknown> = structuredClone({ ...newer.library.stored.library })
    newer.library.carried.putBack(whole)
    expect(whole.tomorrow).toBe('x')
    expect((await openBackup(await zip({ 'backup.json': about({ version: '1.9.10' }), 'library.json': LIBRARY_TEXT }), '1.9.9')).newer).toBe(true)
    expect((await openBackup(await zip({ 'backup.json': about({ version: '1.9.9' }), 'library.json': LIBRARY_TEXT }), '1.9.10')).newer).toBe(false)
  })

  it('only when this version knows its form', async () => {
    await expect(openBackup(await zip({ 'backup.json': about({ format: 2 }), 'library.json': LIBRARY_TEXT }))).rejects.toThrow(/newer Manga Shelf.*update/i)
    await expect(openBackup(await zip({ 'backup.json': about(), 'library.json': JSON.stringify({ version: 2, series: [] }) }))).rejects.toThrow(/newer Manga Shelf.*update/i)
  })

  it('with its second library when the first one is damaged', async () => {
    const path = join(fresh(), 'mine.mangashelf')
    await save(path)
    const bytes = readFileSync(path)
    const at = bytes.indexOf('library.json') + 60
    bytes[at] ^= 0xff
    bytes[at + 1] ^= 0xff
    writeFileSync(path, bytes)
    expect((await openBackup(path)).library.stored.library).toEqual(LIBRARY)
  })

  it('without what is damaged in it, and says so', async () => {
    const opened = await openBackup(await zip({ 'backup.json': about(), 'library.json': LIBRARY_TEXT, 'settings.json': '{"gpuAcc', 'sites.json': '[]', 'reminders.json': 'null', [`covers/${cover(1)}`]: picture(1), [`covers/${cover(2)}`]: 'no picture' }))
    expect(opened.damaged).toEqual(['settings'])
    expect(opened.settings).toBeNull()
    expect(opened.holds).toMatchObject({ sites: 0, reminders: 0, covers: 2 })
  })

  it('although its end is missing', async () => {
    const path = join(fresh(), 'mine.mangashelf')
    await save(path)
    truncateSync(path, statSync(path).size - 3900)
    const opened = await openBackup(path)
    expect(opened).toMatchObject({ cut: true, holds: { works: 1, covers: 1 }, missingCovers: 2 })
  })

  it('and nothing else is taken for one', async () => {
    const dir = fresh()
    const none = async (name: string, content: string | Buffer, why: RegExp): Promise<void> => { writeFileSync(join(dir, name), content); await expect(openBackup(join(dir, name)), name).rejects.toThrow(why) }
    await none('comic.zip', readFileSync(await zip({ '001.jpg': picture(1) })), /not a backup/i)
    await none('photo.mangashelf', picture(3), /not a backup/i)
    await none('settings.json', '{"gpuAcceleration":true}', /not a backup/i)
    await none('text.json', 'hello', /not a backup/i)
    await none('broken.mangashelf', readFileSync(await zip({ 'backup.json': about(), 'library.json': '{"version":1,"ser' })), /damaged/i)
    await expect(openBackup(join(dir, 'gone.mangashelf'))).rejects.toThrow(/ENOENT/)
  })

  it('from the data folder of a version that made none', async () => {
    const dir = dataFolder()
    for (const path of [join(dir, 'library.json'), dir]) {
      const opened = await openBackup(path)
      expect(opened).toMatchObject({ version: null, savedAt: 9, cut: false, covers: [cover(1), cover(2)], holds: { works: 1, sites: 1, reminders: 1 } })
      // The sign-ins in it belong to the Windows of that PC and are of no use here.
      expect(JSON.stringify(opened.settings)).not.toMatch(/comicVineKey|anilistToken/)
    }
    expect(existsSync(join(dir, 'library.json'))).toBe(true)
  })
})
