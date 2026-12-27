/** From one PC to another: the backup of the one is brought back on the other, with real files and the real parts of the app. */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BringBack, signInsOf, type Stores } from '../src/main/backup/bring-back'
import type { Disk } from '../src/main/backup/find-places'
import { realDisk } from '../src/main/backup/find-places'
import { saveBackup } from '../src/main/backup/save'
import { ReminderStore } from '../src/main/calendar/reminder-store'
import { CoverStore } from '../src/main/covers'
import { tableIn } from '../src/main/feed/known-works'
import { LibraryStore, prepareLibraryForSave } from '../src/main/library-store'
import { SavedChapters } from '../src/main/saved-chapters'
import { SettingsStore } from '../src/main/settings-store'
import { SiteStore } from '../src/main/site-store'
import { stampOf, TranslationPlaces } from '../src/main/translation-places'
import { comicFileName, Translator } from '../src/main/translate'
import type { Engine } from '../src/main/translate-engine'
import { WorkNames } from '../src/main/work-names'
import { chapterSourceUrl } from '../src/shared/source-url'
import { DEFAULT_TRANSLATE_PREFS, defaultTranslatePrefs } from '../src/shared/translate-prefs'
import { emptyLibrary, type Chapter, type Library, type Series } from '../src/shared/types'
import { packed } from './known-table'

const dirs: string[] = []
const fresh = (): string => { const dir = mkdtempSync(join(tmpdir(), 'manga-bring-')); dirs.push(dir); return dir }
beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })
afterEach(() => { vi.restoreAllMocks(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })

const picture = (seed: number, length = 2000): Buffer => { const bytes = Buffer.alloc(length, seed); bytes.set([0xff, 0xd8, 0xff, 0xe0]); return bytes }
/** Only what lies in this folder exists; the drive of the machine that runs the tests is not looked through. */
const only = (root: string): Disk => ({ drives: async () => [], list: (path) => (path.toLowerCase().startsWith(root.toLowerCase()) ? realDisk.list(path) : Promise.resolve(null)) })

interface Pc extends Stores { root: string; siteStore: SiteStore }
function pc(root = fresh(), extra: Partial<Stores> = {}): Pc {
  const userData = join(root, 'data')
  mkdirSync(userData, { recursive: true })
  const library = new LibraryStore(userData)
  library.loadForWindow()
  const settings = new SettingsStore(userData)
  settings.load()
  const siteStore = new SiteStore(join(userData, 'sites.json'))
  return {
    root, userData, version: '1.9.6', library, settings, covers: new CoverStore(join(userData, 'covers')), siteStore, sites: { bringIn: (raw) => void siteStore.bringIn(raw) },
    reminders: new ReminderStore(userData), names: new WorkNames(join(userData, 'translations', 'names')), translated: new TranslationPlaces(join(userData, 'translations')), saved: new SavedChapters(userData), home: join(root, 'home'), disk: only(root), ...extra
  }
}
const chapters = (count: number, extra: (number: number) => Partial<Chapter> = () => ({})): Chapter[] =>
  Array.from({ length: count }, (_, index) => ({ key: String(index + 1), number: index + 1, label: `Chapter ${index + 1}`, file: `ch${index + 1}.cbz`, kind: 'zip' as const, variants: [], ...extra(index + 1) }))
const onDisk = (folder: string, count: number): void => { mkdirSync(folder, { recursive: true }); for (let number = 1; number <= count; number++) writeFileSync(join(folder, `ch${number}.cbz`), 'x') }

/** A PC that has been used for years. */
async function oldPc(): Promise<Pc> {
  const own = pc()
  const manga = join(own.root, 'Old drive', 'Manga')
  for (const name of ['Berserk', 'Naruto']) onDisk(join(manga, name), 5)
  const web = 'https://hazelwood.example/manga/x/'
  const [one, two, orphan] = await Promise.all([1, 2, 3].map((seed) => own.covers.importBytes('berserk', seed, picture(seed))))
  const work = (id: string, title: string, rootPath: string, extra: Partial<Series>): Series => ({ id, title, rootPath, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, chapters: chapters(5, (number) => (number === 2 ? { pageCount: 9 } : {})), ...extra })
  const library: Library = {
    ...emptyLibrary(),
    series: [
      work('berserk', 'Berserk', join(manga, 'Berserk'), { customCovers: { 1: one, 2: two }, downloadSource: { folder: manga, layout: 'series', name: 'Berserk' } }),
      work('naruto', 'Naruto', join(manga, 'Naruto'), { chapters: chapters(5, (number) => ({ absolutePath: join(manga, 'Naruto', `ch${number}.cbz`) })) }),
      work('x', 'X', web, { web: { sourceId: 'hazelwood', url: web, thumbnail: null, shelved: true, checkedAt: 1 }, chapters: chapters(8, (number) => ({ file: `${web}${number}/`, kind: undefined })) })
    ],
    progress: { berserk: { chapterKey: '4', page: 7, variant: null, updatedAt: 50 }, x: { chapterKey: '6', page: 2, variant: null, updatedAt: 60 } }, read: { berserk: ['1', '2', '3'] },
    bookmarks: { berserk: [{ id: 'm', chapterKey: '2', page: 9, variant: null, createdAt: 5 }] }, readerPrefs: { mode: 'single', fit: 'width', zoom: 1.2 },
    followed: [{ sourceId: 'hazelwood', url: 'https://hazelwood.example/manga/y/', title: 'Y', thumbnail: null, followedAt: 5 }]
  }
  await own.library.save(prepareLibraryForSave(library))
  await own.covers.letGo(orphan)
  own.settings.setLightMode('on')
  own.settings.addDownloadFolder({ path: manga, layout: 'series' })
  own.settings.setAutoImportFolder(manga)
  own.settings.setWeeklyBackupFolder(join(own.root, 'Old drive', 'Copies'))
  own.settings.setAniListTokenBlob('c2VjcmV0LXRva2Vu')
  own.siteStore.save({ sites: [{ id: 'custom:one.com', name: 'One', baseUrl: 'https://one.com', language: 'ar', recipe: { render: [], works: 'manga/*', list: null, search: null } }] })
  own.reminders.set({ id: 5, title: 'Five', cover: null }, true)
  await own.names.set('Berserk', 'Guts', 'غاتس')
  own.saved.add({ sourceId: 'hazelwood', workUrl: web, chapterUrl: `${web}3/`, folder: join(manga, 'X', 'Chapter 3') })
  writeFileSync(join(own.userData, 'known-works.json'), JSON.stringify({ made: '2026-12-25', ...packed() }))
  mkdirSync(join(own.userData, 'translations', 'novels'), { recursive: true })
  // A chapter that 1.9.5 translated: nothing says yet whose this file is.
  const translated = join(manga, 'Berserk', 'ch2.cbz')
  writeFileSync(join(own.userData, 'translations', comicFileName({ language: 'ar', sourceUrl: chapterSourceUrl('', '', 'zip', translated), pageCount: 9 }, await stampOf(translated))), JSON.stringify({ version: 1, pageCount: 9, pages: { 1: [{ box: [0, 0, 1, 1], text: 'سيف' }] } }))
  return own
}
async function backupOf(own: Pc, name = 'mine.mangashelf'): Promise<string> {
  const path = join(own.root, name)
  await saveBackup(path, { userData: own.userData, library: own.library.textForBackup(), settings: own.settings.get(), choices: { 'manga-shelf.novel': '{"size":20}' }, translated: await own.translated.forBackup(own.library.load().library), version: '1.9.6', signIns: signInsOf(own.settings) })
  return path
}
const stateOf = async ({ library, settings, siteStore, reminders, names, covers }: Pc) =>
  ({ library: library.load().library, settings: settings.get(), sites: siteStore.get(), reminders: reminders.list(), names: await names.of('Berserk'), covers: readdirSync(covers.directory).sort() })

describe('a new PC', () => {
  it('is as the old one was, and finds the manga where it lies now', async () => {
    const old = await oldPc()
    const path = await backupOf(old)
    const next = pc()
    // The drive was copied into another folder, and one work was left behind.
    const manga = join(next.root, 'Comics', 'Manga')
    onDisk(join(manga, 'Berserk'), 5)
    const back = await BringBack.open(path, next)
    expect(back.summary()).toMatchObject({ version: '1.9.6', isFresh: true, cut: false, holds: { works: 3, chapters: 18, followed: 1, covers: 2, sites: 1, reminders: 1 } })
    const oldManga = join(old.root, 'Old drive', 'Manga')
    expect(await back.look()).toEqual({ known: 0, folders: [{ path: oldManga, works: ['Berserk', 'Naruto'], here: null }] })
    const places = await back.look(join(next.root, 'Comics'))
    expect(places.folders).toEqual([{ path: join(oldManga, 'Berserk'), works: ['Berserk'], here: join(manga, 'Berserk') }, { path: join(oldManga, 'Naruto'), works: ['Naruto'], here: null }])
    // Until now nothing has happened.
    expect(readdirSync(next.userData).filter((name) => name !== 'covers')).toEqual([])

    const steps: number[] = []
    const { choices, notice } = await back.bring(({ done }) => steps.push(done))
    expect(choices).toEqual({ 'manga-shelf.novel': '{"size":20}' })
    expect(steps.slice(0, 2)).toEqual([2000, 4000])
    const [before, now] = [await stateOf(old), await stateOf(next)]
    const [berserk, naruto, x] = now.library.series
    expect(berserk).toEqual({ ...before.library.series[0], rootPath: join(manga, 'Berserk'), downloadSource: { folder: manga, layout: 'series', name: 'Berserk' } })
    expect([naruto, x]).toEqual(before.library.series.slice(1))
    expect({ ...now.library, series: [] }).toEqual({ ...before.library, series: [] })
    expect(now.covers).toEqual(Object.values(berserk.customCovers!).sort())
    expect([now.sites, now.reminders, now.names]).toEqual([before.sites, before.reminders, before.names])
    expect(now.settings).toMatchObject({ lightMode: 'on', downloadFolders: [{ path: manga, layout: 'series' }] })
    expect(now.settings.weeklyBackupFolder).toBeUndefined()
    // The translated chapter lies elsewhere, was copied today, and has its Arabic all the same.
    const engine = {} as Engine
    const translator = new Translator({
      directory: join(next.userData, 'translations'), engines: { claude: engine, chatgpt: engine }, choice: { get: () => null, set: () => {} }, prefs: { get: () => DEFAULT_TRANSLATE_PREFS, set: () => {} },
      fileStamp: (url) => stampOf(decodeURIComponent(url.slice(12))), places: next.translated.forComics((url) => decodeURIComponent(url.slice(12)))
    })
    expect((await translator.load({ language: 'ar', sourceUrl: chapterSourceUrl('', '', 'zip', join(manga, 'Berserk', 'ch2.cbz')), pageCount: 9 }))?.pages[1][0].text).toBe('سيف')
    expect(notice).toBe('Your library is back: 3 series. Sign in to AniList again in Settings, Accounts. Choose the folder of your weekly backup again in Settings, Library.')
    // And again at the next start.
    expect(new LibraryStore(next.userData).load().library).toEqual(now.library)
    expect((await tableIn(next.userData))?.find('One Piece')?.work.aniList).toBe(30013)
  })

  it('brings back both languages side by side: names, translations, places and preferences', async () => {
    const old = await oldPc()
    await old.names.set('Berserk', 'Guts', 'Guts', 'en')
    old.settings.setTranslatePrefs({ ...DEFAULT_TRANSLATE_PREFS, notes: 'عربي' })
    const englishPrefs = { ...defaultTranslatePrefs('en'), style: 'action' as const, notes: 'Keep names.', font: 'plex' as const }
    old.settings.setTranslatePrefs(englishPrefs)
    const manga = join(old.root, 'Old drive', 'Manga')
    const translated = join(manga, 'Berserk', 'ch2.cbz')
    const sourceUrl = chapterSourceUrl('', '', 'zip', translated)
    const stamp = await stampOf(translated)
    writeFileSync(join(old.userData, 'translations', comicFileName({ language: 'en', sourceUrl, pageCount: 9 }, stamp)), JSON.stringify({ version: 1, pageCount: 9, pages: { 1: [{ box: [0, 0, 1, 1], text: 'Sword' }] } }))
    const siteUrl = 'https://hazelwood.example/manga/x/1/'
    writeFileSync(join(old.userData, 'translations', comicFileName({ language: 'en', sourceUrl: siteUrl, pageCount: 8 }, '')), JSON.stringify({ version: 1, pageCount: 8, pages: { 1: [{ box: [0, 0, 1, 1], text: 'Site' }] } }))
    await old.translated.notePages({ [siteUrl]: 8 }, 'en')
    const path = await backupOf(old)
    const next = pc()
    await (await BringBack.open(path, next)).bring()
    expect(await next.names.of('Berserk')).toEqual([{ name: 'Guts', written: 'غاتس' }])
    expect(await next.names.of('Berserk', 'en')).toEqual([{ name: 'Guts', written: 'Guts' }])
    expect(next.settings.translatePrefs('ar')).toMatchObject({ language: 'ar', notes: 'عربي' })
    expect(next.settings.translatePrefs('en')).toEqual(englishPrefs)
    expect(next.settings.translatePrefs()).toEqual(englishPrefs)
    expect(await next.translated.pagesOf(siteUrl)).toBeUndefined()
    expect(await next.translated.pagesOf(siteUrl, 'en')).toBe(8)
    const files = readdirSync(join(next.userData, 'translations'))
    expect(files).toEqual(expect.arrayContaining([
      comicFileName({ language: 'ar', sourceUrl, pageCount: 9 }, stamp),
      comicFileName({ language: 'en', sourceUrl, pageCount: 9 }, stamp),
      comicFileName({ language: 'en', sourceUrl: siteUrl, pageCount: 8 }, '')
    ]))
    const englishNames = readdirSync(join(next.userData, 'translations', 'names', 'en')).filter((name) => /^[a-f0-9]{40}\.json$/.test(name))
    expect(englishNames).toHaveLength(1)
    expect(readFileSync(join(next.userData, 'translations', 'names', 'en', englishNames[0]), 'utf8')).toContain('"english":"Guts"')
  })

  it('takes the drive as it was, when it is simply plugged in', async () => {
    const old = await oldPc()
    const downloaded = join(old.root, 'Old drive', 'Manga', 'X', 'Chapter 3')
    mkdirSync(downloaded, { recursive: true })
    mkdirSync(join(old.root, 'Old drive', 'Copies'))
    const path = await backupOf(old)
    const next = pc(fresh(), { disk: only(old.root) })
    const back = await BringBack.open(path, next)
    expect(await back.look()).toEqual({ folders: [], known: 0 })
    const { notice } = await back.bring()
    expect((await stateOf(next)).library).toEqual((await stateOf(old)).library)
    expect(next.saved.get('https://hazelwood.example/manga/x/3/')?.folder).toBe(downloaded)
    expect(next.settings.get().weeklyBackupFolder).toBe(join(old.root, 'Old drive', 'Copies'))
    expect(notice).not.toContain('weekly')
  })

  it('finds its folders with the same file later, when it was brought back before the manga was copied', async () => {
    const old = await oldPc()
    const path = await backupOf(old)
    const next = pc()
    await (await BringBack.open(path, next)).bring()
    next.library.loadForWindow()
    const manga = join(next.root, 'Comics', 'Manga')
    for (const name of ['Berserk', 'Naruto']) onDisk(join(manga, name), 5)
    const again = await BringBack.open(path, next)
    const oldManga = join(old.root, 'Old drive', 'Manga')
    expect(await again.look()).toEqual({ known: 3, folders: [{ path: oldManga, works: ['Berserk', 'Naruto'], here: null }] })
    expect((await again.look(join(next.root, 'Comics'))).folders).toEqual([{ path: oldManga, works: ['Berserk', 'Naruto'], here: manga }])
    const { notice } = await again.bring()
    expect(notice).toContain('2 series have their folder again')
    const [berserk, naruto, x] = (await stateOf(next)).library.series
    expect([berserk.rootPath, berserk.downloadSource?.folder, naruto.chapters[4].absolutePath]).toEqual([join(manga, 'Berserk'), manga, join(manga, 'Naruto', 'ch5.cbz')])
    expect(x).toEqual((await stateOf(old)).library.series[2])
    // The first time these were kept, for a drive that may come back.
    expect(next.settings.get()).toMatchObject({ downloadFolders: [{ path: manga, layout: 'series' }], autoImportFolder: manga })
    // And a work that has its folder is left where it is, whatever the file says.
    next.library.loadForWindow()
    onDisk(join(next.root, 'Elsewhere', 'Berserk'), 5)
    expect(await (await BringBack.open(path, next)).look(join(next.root, 'Elsewhere'))).toEqual({ known: 3, folders: [] })
  })

  it('takes what only a later version understands, also when all works are here already', async () => {
    const old = await oldPc()
    const next = pc()
    await (await BringBack.open(await backupOf(old), next)).bring()
    next.library.loadForWindow()
    const file = join(old.userData, 'library.json')
    const text = JSON.parse(readFileSync(file, 'utf8'))
    text.series[0].mood = 'dark'
    writeFileSync(file, JSON.stringify(text))
    const later = await backupOf(pc(old.root), 'later.mangashelf')
    const { notice } = await (await BringBack.open(later, next)).bring()
    expect(notice).toMatch(/^All series in that backup were here already\./)
    const saved = (): string => readFileSync(join(next.userData, 'library.json'), 'utf8')
    expect(JSON.parse(saved()).series[0].mood).toBe('dark')
    // Once it is here, nothing is written any more.
    next.library.loadForWindow()
    const once = saved()
    await (await BringBack.open(later, next)).bring()
    expect(saved()).toBe(once)
  })

  it('gets all of it a second time without a change', async () => {
    const old = await oldPc()
    const path = await backupOf(old)
    const next = pc()
    await (await BringBack.open(path, next)).bring()
    next.library.loadForWindow()
    const once = await stateOf(next)
    const files = readdirSync(next.userData).sort()
    const { notice } = await (await BringBack.open(path, next)).bring()
    expect(notice).toMatch(/^All series in that backup were here already\./)
    expect(await stateOf(next)).toEqual(once)
    expect(readdirSync(next.userData).filter((name) => name.startsWith('library.replaced'))).toEqual([])
    expect(files.length).toBeGreaterThan(3)
  })
})

describe('an app that is used', () => {
  it('keeps all it has and gets what it lacks', async () => {
    const old = await oldPc()
    const path = await backupOf(old)
    const next = pc()
    const manga = join(next.root, 'Manga')
    for (const name of ['Berserk', 'Naruto', 'Own']) onDisk(join(manga, name), 6)
    const mine = await next.covers.importBytes('new', 1, picture(77))
    const own = (id: string, title: string, extra: Partial<Series> = {}): Series => ({ id, title, rootPath: join(manga, title), volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 9, chapters: chapters(6), ...extra })
    await next.library.save({ ...emptyLibrary(), series: [own('new', 'Berserk', { customCovers: { 1: mine } }), own('own', 'Own')], progress: { new: { chapterKey: '1', page: 3, variant: null, updatedAt: 90 }, own: { chapterKey: '5', page: 1, variant: null, updatedAt: 1 } }, read: { own: ['1'] } })
    next.settings.setLightMode('off')
    writeFileSync(join(next.userData, 'known-works.json'), JSON.stringify(packed([['The Quiet Lamp', 'manga', 'safe', 9, 5000, 7]])))
    const back = await BringBack.open(path, next)
    expect(back.summary().isFresh).toBe(false)
    // Berserk lies here, and beside it Naruto: nobody has to be asked.
    expect(await back.look()).toEqual({ known: 1, folders: [{ path: join(old.root, 'Old drive', 'Manga', 'Naruto'), works: ['Naruto'], here: join(manga, 'Naruto') }] })
    const { notice } = await back.bring()
    const { library, settings, covers } = await stateOf(next)
    expect(library.series.map(({ id }) => id)).toEqual(['new', 'own', 'naruto', 'x'])
    expect(library.progress).toMatchObject({ new: { chapterKey: '4', page: 7, updatedAt: 90 }, own: { chapterKey: '5' }, x: { chapterKey: '6' } })
    expect(library.series[0].customCovers!['1']).toBe(mine)
    expect(covers).toHaveLength(2)
    expect(settings.lightMode).toBe('off')
    // Whoever has a table of works keeps their own.
    expect((await tableIn(next.userData))?.find('One Piece')).toBeNull()
    expect(notice).toMatch(/^Restored: 2 series were added and 1 series has more progress than before\. What you had before is kept in Settings, Library, under “Go back to an older copy”\./)
    const [copy] = next.library.listCopies().filter(({ why }) => why === 'replaced')
    expect(next.library.goBackTo(copy.id).series).toHaveLength(2)
  })
})

describe('when something goes wrong', () => {
  const stateOnDisk = (own: Pc): string => JSON.stringify(readdirSync(own.userData, { recursive: true, encoding: 'utf8' }).filter((name) => statSync(join(own.userData, name)).isFile()).sort().map((name) => [name, readFileSync(join(own.userData, name), 'latin1')]))

  it('nothing is changed when the covers have no room, before or in the middle', async () => {
    const path = await backupOf(await oldPc())
    const small = pc(fresh(), { free: async () => 1000 })
    const before = stateOnDisk(small)
    await expect((await BringBack.open(path, small)).bring()).rejects.toThrow(/^Manga Shelf needs 20 MB free on Drive [A-Z]: to restore this backup, but only 1 KB is free there\./)
    expect(stateOnDisk(small)).toBe(before)

    const full = pc()
    let covers = 0
    vi.spyOn(full.covers, 'bringIn').mockImplementationOnce((name, bytes) => { covers++; writeFileSync(join(full.covers.directory, name), bytes); return Promise.resolve(true) })
      .mockImplementationOnce(() => Promise.reject(Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' })))
    const was = stateOnDisk(full)
    await expect((await BringBack.open(path, full)).bring()).rejects.toThrow(/ENOSPC/)
    expect(covers).toBe(1)
    expect(stateOnDisk(full)).toBe(was)
  })

  it('what takes long is there before the library: an app that was closed in between shows that it was not brought back', async () => {
    const old = await oldPc()
    const path = await backupOf(old)
    const next = pc()
    let texts: string[] = []
    const bringIn = next.library.bringIn.bind(next.library)
    vi.spyOn(next.library, 'bringIn').mockImplementationOnce((...given) => { texts = readdirSync(join(next.userData, 'translations'), { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.json')); return bringIn(...given) })
    const steps: { done: number; total: number }[] = []
    await (await BringBack.open(path, next)).bring((progress) => steps.push(progress))
    // The translated chapter, whose it is, and the names book.
    expect(texts).toHaveLength(3)
    // It is counted with the covers, so "100%" is the end.
    expect(steps[0].total).toBeGreaterThan(4000)
    expect(steps.map(({ done }) => done)).toEqual([...steps].map(({ done }) => done).sort((a, b) => a - b))
    expect(steps.at(-1)!.done).toBe(steps[0].total)
  })

  it('nothing is waited for once the library is written: a share that is switched off takes twenty seconds to say so', async () => {
    const old = await oldPc()
    const path = await backupOf(old)
    let isWritten = false
    const asked: string[] = []
    const slow: Disk = { drives: async () => [], list: (folder) => { if (isWritten) asked.push(folder); return folder.includes('Copies') ? new Promise(() => {}) : only(old.root).list(folder) } }
    const next = pc(fresh(), { disk: slow })
    const bringIn = next.library.bringIn.bind(next.library)
    vi.spyOn(next.library, 'bringIn').mockImplementationOnce((...given) => { isWritten = true; return bringIn(...given) })
    const back = await BringBack.open(path, next)
    await back.look()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const run = back.bring()
    await vi.waitFor(async () => { await vi.advanceTimersByTimeAsync(1000); expect(isWritten).toBe(true) }, { timeout: 4000, interval: 10 })
    vi.useRealTimers()
    const { notice } = await run
    expect(asked).toEqual([])
    expect((await stateOf(next)).settings).toMatchObject({ lightMode: 'on', downloadFolders: [{}] })
    // The folder on that share has to be chosen again.
    expect(notice).toContain('Choose the folder of your weekly backup again')
  })

  it('nor when the library cannot be written', async () => {
    const path = await backupOf(await oldPc())
    const next = pc()
    vi.spyOn(next.library, 'bringIn').mockImplementationOnce(() => { throw Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' }) })
    await expect((await BringBack.open(path, next)).bring()).rejects.toThrow(/EPERM/)
    // Translations nobody sees without their work: the next try finds them here.
    const left = (JSON.parse(stateOnDisk(next)) as [name: string][]).map(([name]) => name).filter((name) => !name.startsWith('translations'))
    expect(left).toEqual([])
  })

  it('a damaged cover is left out and counted, the rest comes back', async () => {
    const old = await oldPc()
    const path = await backupOf(old)
    const bytes = readFileSync(path)
    bytes[bytes.indexOf(picture(2).subarray(4, 300)) + 100] ^= 1
    writeFileSync(path, bytes)
    const next = pc()
    const { notice } = await (await BringBack.open(path, next)).bring()
    expect(notice).toContain('1 cover was missing or damaged in the file.')
    expect(readdirSync(next.covers.directory)).toHaveLength(1)
    expect((await stateOf(next)).library.series).toHaveLength(3)
  })

  it('mends what a power cut left hollow: a cover and a translation of the right size with nothing in them', async () => {
    const old = await oldPc()
    const path = await backupOf(old)
    const folder = join(old.userData, 'translations')
    const translated = join(folder, readdirSync(folder).find((name) => /^[a-f0-9]{40}\.json$/.test(name))!)
    const cover = join(old.covers.directory, Object.values(old.library.load().library.series[0].customCovers!)[0])
    const whole = [cover, translated].map((file) => readFileSync(file))
    for (const [index, file] of [cover, translated].entries()) writeFileSync(file, Buffer.alloc(whole[index].length))
    const { notice } = await (await BringBack.open(path, old)).bring()
    expect([cover, translated].map((file) => readFileSync(file).toString('utf8'))).toEqual([whole[0].toString('utf8'), JSON.stringify(JSON.parse(whole[1].toString('utf8')))])
    expect(notice).toMatch(/^All series in that backup were here already\./)
  })

  it('and so does what is left of a file that was cut off', async () => {
    const old = await oldPc()
    const path = await backupOf(old)
    truncateSync(path, readFileSync(path).indexOf(picture(2).subarray(4, 300)) + 50)
    const next = pc()
    const back = await BringBack.open(path, next)
    expect(back.summary()).toMatchObject({ cut: true, missingCovers: 1, holds: { works: 3, covers: 1 } })
    expect((await back.bring()).notice).toContain('1 cover was missing or damaged in the file.')
    expect((await stateOf(next)).library.series).toHaveLength(3)
  })

  it('a part that cannot be taken over is named', async () => {
    const path = await backupOf(await oldPc())
    const next = pc(fresh(), { sites: { bringIn: () => { throw new Error('no') } } })
    expect((await (await BringBack.open(path, next)).bring()).notice).toContain('Not restored, because the file is damaged there or the disk refused it: sites.')
    expect((await stateOf(next)).library.series).toHaveLength(3)
  })
})

describe('a file from a stranger', () => {
  it('names no computer on the internet: Windows would introduce itself there as soon as the app looks for a folder', async () => {
    const far = '\\\\evil.example.com\\share'
    const one = (id: string, rootPath: string, extra: Partial<Series> = {}): Series => ({ id, title: id, rootPath, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, chapters: chapters(2), ...extra })
    const theirs = pc()
    await theirs.library.save({ ...emptyLibrary(), series: [
      one('a', `${far}\\A`), one('b', '\\\\?\\UNC\\evil.example.com\\share\\B'), one('c', '//203.0.113.7/share/C'), one('d', '\\\\?\\GLOBALROOT\\Device\\Mup\\evil.example.com\\share\\D'), one('number', '\\\\3405803783\\share\\N'),
      one('nas', '\\\\nas\\manga\\D'), one('long', '\\\\?\\D:\\Manga\\Long'),
      one('e', 'Q:\\E', { chapters: chapters(2, (number) => ({ absolutePath: `${far}\\E\\${number}.cbz`, variants: [{ name: 'Color', file: 'x', kind: 'images', absolutePath: `${far}\\Color` }] })), editions: [{ name: 'Color', path: `${far}\\Color` }], downloadSource: { folder: far, layout: 'series', name: 'E' } })
    ] })
    theirs.settings.addDownloadFolder({ path: `${far}\\Downloads`, layout: 'series' })
    theirs.settings.setWeeklyBackupFolder(`${far}\\Copies`)
    const next = pc()
    const back = await BringBack.open(await backupOf(theirs), next)
    // It still says where that was.
    expect(JSON.stringify(await back.look())).toContain('evil.example.com')
    await back.bring()
    const { library, settings } = await stateOf(next)
    const paths = [...JSON.stringify([library, settings]).matchAll(/"((?:\\\\|\/){2}[^"]*)"/g)].map(([, path]) => path.replaceAll('\\\\', '\\'))
    expect(paths).toEqual(['\\\\nas\\manga\\D', '\\\\?\\D:\\Manga\\Long'])
  })
})

describe('the data folder of 1.9.5', () => {
  it('is brought back like a backup', async () => {
    const old = await oldPc()
    // What is left of the old PC: its folder, on some other drive.
    const rescued = join(fresh(), 'Manga Shelf')
    mkdirSync(dirname(rescued), { recursive: true })
    renameSync(old.userData, rescued)
    const next = pc(fresh(), { disk: only(old.root) })
    const back = await BringBack.open(join(rescued, 'library.json'), next)
    expect(back.summary()).toMatchObject({ version: null, holds: { works: 3, covers: 2, sites: 1, reminders: 1 } })
    const { notice } = await back.bring()
    expect(notice).toContain('Sign in to AniList again')
    expect(await stateOf(next)).toMatchObject({ library: { series: [{ id: 'berserk' }, { id: 'naruto' }, { id: 'x' }] }, reminders: [{ id: 5 }], names: [{ name: 'Guts', written: 'غاتس' }] })
    expect(readdirSync(next.covers.directory)).toHaveLength(2)
  })
})
