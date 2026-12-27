/** What each part of the app does with its piece of a backup: take what is not here, keep what is, and what only a later version understands. */
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { joinLibraries } from '../src/main/backup/join-library'
import { joinSettings } from '../src/main/backup/join-settings'
import { DEFAULT_TRANSLATE_PREFS, withoutLanguage } from '../src/shared/translate-prefs'
import { ReminderStore } from '../src/main/calendar/reminder-store'
import { CoverStore } from '../src/main/covers'
import { LibraryStore, NewerLibraryError, prepareLibraryForSave, readLibrary } from '../src/main/library-store'
import { SavedChapters } from '../src/main/saved-chapters'
import { SettingsStore } from '../src/main/settings-store'
import { SiteStore, type StoredSite } from '../src/main/site-store'
import { WorkNames } from '../src/main/work-names'
import { removedNow } from '../src/shared/download-folders'
import { emptyLibrary, type AppSettings, type Library, type Progress, type Series } from '../src/shared/types'

const dirs: string[] = []
const fresh = (): string => { const dir = mkdtempSync(join(tmpdir(), 'manga-backup-stores-')); dirs.push(dir); return dir }
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })

const saved = (dir: string, name: string) => JSON.parse(readFileSync(join(dir, name), 'utf8'))
const work = (id: string, extra: Partial<Series> = {}): Series => ({
  id, title: `Work ${id}`, rootPath: `D:\\Manga\\${id}`, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1,
  chapters: [1, 2, 3].map((number) => ({ key: String(number), number, label: `Chapter ${number}`, file: `ch${number}.cbz`, kind: 'zip' as const, variants: [] })), ...extra
})
const library = (series: Series[], extra: Partial<Library> = {}): Library => ({ ...emptyLibrary(), series, ...extra })
const onDisk = (value: Library, extra: object = {}): string => JSON.stringify({ ...value, generation: 7, savedAt: 1000, seriesCount: value.series.length, ...extra })
/** The usual choices as the settings keep them. */
const USUAL = withoutLanguage(DEFAULT_TRANSLATE_PREFS)

describe('the library', () => {
  const backup = onDisk(library([{ ...work('b'), mood: 'dark' } as Series], { read: { b: ['1'] } }), { shelves: ['Favourites'] })
  const bring = (store: LibraryStore, text = backup): Library => { const theirs = readLibrary(text); return store.bringIn(theirs, (own) => joinLibraries(own, theirs.stored.library).library) }

  it('is put in place in one step, and what was there before is kept', async () => {
    const dir = fresh()
    writeFileSync(join(dir, 'library.json'), onDisk(library([work('a')], { progress: { a: { chapterKey: '2', page: 3, variant: null, updatedAt: 5 } } }), { mine: 'kept' }))
    const store = new LibraryStore(dir)
    const before = store.loadForWindow().library
    expect(bring(store).series.map(({ id }) => id)).toEqual(['a', 'b'])
    const now = saved(dir, 'library.json')
    expect([now.version, now.seriesCount, now.mine, now.shelves, now.series[1].mood]).toEqual([1, 2, 'kept', ['Favourites'], 'dark'])
    expect(now.generation).toBeGreaterThan(7)
    const [copy] = store.listCopies().filter(({ why }) => why === 'replaced')
    expect(copy.works).toBe(1)
    // The window still holds the library from before: it may not write that over this one.
    await expect(store.save(before)).rejects.toThrow()
    const loaded = store.loadForWindow().library
    expect(loaded.series).toHaveLength(2)
    await store.save(prepareLibraryForSave(loaded))
    expect(saved(dir, 'library.json')).toMatchObject({ mine: 'kept', shelves: ['Favourites'], series: [{}, { mood: 'dark' }] })
    // And back again.
    expect(store.goBackTo(copy.id).series.map(({ id }) => id)).toEqual(['a'])
  })

  describe('what a later version wrote', () => {
    const chapter = (key: string, number: number, extra: object = {}) => ({ key, number, label: `Chapter ${number}`, file: `ch${number}.cbz`, kind: 'zip' as const, variants: [], ...extra })
    const both = (mine: Library, theirs: object) => {
      const dir = fresh()
      writeFileSync(join(dir, 'library.json'), onDisk(mine))
      const store = new LibraryStore(dir)
      store.loadForWindow()
      bring(store, JSON.stringify({ ...emptyLibrary(), generation: 1, ...theirs }))
      return { dir, store, now: saved(dir, 'library.json') }
    }
    const alpha = (id: string, extra: object = {}): Series => ({ ...work(id), rootPath: 'D:\Manga\Alpha', ...extra })

    it('of a work that has another id here follows it, and so does what it wrote of its chapters', async () => {
      const theirs = alpha('A', { mood: 'dark', view: { mode: 'hologram' }, chapters: [chapter('1', 1, { tone: 'warm', variants: [{ name: 'big', file: 'big1.cbz', absolutePath: 'D:\Up\big1.cbz', glow: 2 }] }), chapter('2', 2)] })
      const { dir, store, now } = both(library([alpha('fresh')]), {
        series: [theirs], progress: { A: { chapterKey: '2', page: 3, variant: null, updatedAt: 5, mark: 'star' } }, bookmarks: { A: [{ id: 'b', chapterKey: '1', page: 2, variant: null, createdAt: 1, note: 'rain' }] }
      })
      const all = { series: [{ id: 'fresh', mood: 'dark', chapters: [{ tone: 'warm', variants: [{ glow: 2 }] }, {}, {}] }], progress: { fresh: { page: 3, mark: 'star' } }, bookmarks: { fresh: [{ note: 'rain' }] } }
      expect(now).toMatchObject(all)
      expect([Object.keys(now.progress), Object.keys(now.bookmarks)]).toEqual([['fresh'], ['fresh']])
      // Also after the window has saved it.
      await store.save(prepareLibraryForSave(store.loadForWindow().library))
      expect(saved(dir, 'library.json')).toMatchObject(all)
    })
    it('goes by the keys the chapters have here, and to no other chapter', () => {
      // Their 1 and 2 are "one" and "two" here. The key 1 belongs to another chapter here, and that one was never theirs.
      const mine = alpha('fresh', { chapters: [chapter('one', 1), chapter('two', 2), chapter('1', 9)] })
      const { now } = both(library([mine]), {
        series: [alpha('A', { chapters: [chapter('1', 1, { tone: 'warm' }), chapter('2', 2, { tone: 'cold' })] })],
        progress: { A: { chapterKey: '2', page: 3, variant: null, updatedAt: 5, mark: 'star', other: { chapterKey: '1', page: 2, variant: null } } },
        bookmarks: { A: [{ id: 'b', chapterKey: '1', page: 2, variant: null, createdAt: 1, note: 'rain' }, { id: 'odd', chapterKey: '2', where: 'here' }] }
      })
      expect(now.series[0].chapters.map(({ key, tone }: { key: string; tone?: string }) => [key, tone])).toEqual([['one', 'warm'], ['two', 'cold'], ['1', undefined]])
      expect(now.progress.fresh).toMatchObject({ chapterKey: 'two', mark: 'star', other: { chapterKey: 'one' } })
      expect(now.bookmarks.fresh).toEqual([expect.objectContaining({ id: 'b', chapterKey: 'one', note: 'rain' }), { id: 'odd', chapterKey: 'two', where: 'here' }])
    })
    it('never takes the place of what is here', () => {
      const place = { chapterKey: '3', page: 9, variant: null, updatedAt: 50 }
      const { now } = both(library([alpha('fresh', { mood: 'bright' })], { progress: { fresh: place } }), {
        series: [alpha('A', { mood: 'dark', weight: 3 })], progress: { A: { chapterKey: '2', page: 3, variant: null, updatedAt: 5, mark: 'star' } }
      })
      expect(now.series[0]).toMatchObject({ mood: 'bright', weight: 3 })
      expect(now.progress).toEqual({ fresh: place })
    })
    it('follows a work that is added under another id, and leaves the one alone that has its old id here', () => {
      const other = work('A', { web: undefined })
      const theirs = { ...work('A'), title: 'Else', rootPath: 'https://one.test/w/', mood: 'dark', web: { sourceId: 'paper-moon', url: 'https://one.test/w/', thumbnail: null, shelved: true, checkedAt: 1 } }
      const { now } = both(library([other]), { series: [theirs], progress: { A: { chapterKey: '2', page: 3, variant: null, updatedAt: 5, mark: 'star' } }, bookmarks: { A: [{ id: 'b', chapterKey: '1', page: 2, variant: null, createdAt: 1, note: 'rain' }] } })
      expect(now.series.map(({ id, mood }: { id: string; mood?: string }) => [id, mood])).toEqual([['A', undefined], ['A-2', 'dark']])
      expect([now.progress, now.bookmarks]).toMatchObject([{ 'A-2': { mark: 'star' } }, { 'A-2': [{ note: 'rain' }] }])
      expect(now.progress.A).toBeUndefined()
    })
    it('keeps marks of the place that won over an older place here', () => {
      const { now } = both(library([alpha('fresh')], { progress: { fresh: { chapterKey: '1', page: 1, variant: null, updatedAt: 50 } } }), {
        series: [alpha('A')], progress: { A: { chapterKey: '2', page: 3, variant: null, updatedAt: 5, mark: 'star' } }
      })
      expect(now.progress.fresh).toMatchObject({ chapterKey: '2', mark: 'star', updatedAt: 50 })
      // And the place of this library that is further along keeps what was written of it there.
      const own = both(library([alpha('fresh')], { progress: { fresh: { chapterKey: '2', page: 3, variant: null, updatedAt: 50, mark: 'mine' } as Progress } }), {
        series: [alpha('A')], progress: { A: { chapterKey: '1', page: 1, variant: null, updatedAt: 100 } }
      })
      expect(own.now.progress.fresh).toMatchObject({ chapterKey: '2', mark: 'mine', updatedAt: 100 })
    })
    it('and could not be read here stands in the work as it did there, and only once', () => {
      const odd = { key: '2.5', shape: 'round' }
      const theirs = { series: [alpha('A', { chapters: [chapter('1', 1), odd, chapter('2', 2)] })] }
      const { store, dir, now } = both(library([alpha('fresh')]), theirs)
      expect(now.series[0].chapters.map(({ key }: { key: string }) => key)).toEqual(['1', '2.5', '2', '3'])
      bring(store, JSON.stringify({ ...emptyLibrary(), generation: 1, ...theirs }))
      expect(saved(dir, 'library.json').series[0].chapters).toEqual(now.series[0].chapters)
    })
  })

  it('comes into an app that has none, and leaves no copy of nothing', () => {
    const dir = fresh()
    const store = new LibraryStore(dir)
    store.loadForWindow()
    expect(bring(store).series).toHaveLength(1)
    expect(readdirSync(dir).filter((name) => name.startsWith('library.replaced'))).toEqual([])
    expect(new LibraryStore(dir).load().library.read.b).toEqual(['1'])
  })

  it('takes the place of one that nobody can read, which stays beside it', () => {
    const dir = fresh()
    writeFileSync(join(dir, 'library.json'), '{"version":1,"series":[{"id"')
    const store = new LibraryStore(dir)
    expect(store.loadForWindow().recovery).toBeDefined()
    expect(bring(store).series).toHaveLength(1)
    expect(readdirSync(dir).some((name) => name.includes('.corrupt-') && readFileSync(join(dir, name), 'utf8').startsWith('{"version":1,"series":[{"id"'))).toBe(true)
    expect(store.loadForWindow().recovery).toBeUndefined()
  })

  it('never takes the place of one that a newer version has saved', () => {
    const dir = fresh()
    const text = JSON.stringify({ ...library([work('a')]), version: 2 })
    writeFileSync(join(dir, 'library.json'), text)
    const store = new LibraryStore(dir)
    store.loadForWindow()
    expect(() => bring(store)).toThrow(NewerLibraryError)
    expect(readFileSync(join(dir, 'library.json'), 'utf8')).toBe(text)
  })

  it('is as it was when something goes wrong', () => {
    const dir = fresh()
    const text = onDisk(library([work('a')]))
    writeFileSync(join(dir, 'library.json'), text)
    const theirs = readLibrary(backup)
    const store = new LibraryStore(dir)
    store.loadForWindow()
    expect(() => store.bringIn(theirs, () => { throw new Error('no') })).toThrow('no')
    const full = new LibraryStore(dir, { writeOptions: { io: { write: () => { throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' }) } } } })
    full.loadForWindow()
    expect(() => bring(full)).toThrow(/ENOSPC/)
    expect(readFileSync(join(dir, 'library.json'), 'utf8')).toBe(text)
    // The window goes on with what it has.
    return full.save(library([work('a')])).catch(() => undefined).then(() => store.save(library([work('a'), work('c')]))).then(() => expect(saved(dir, 'library.json').series).toHaveLength(2))
  })
})

describe('the settings', () => {
  const defaults = new SettingsStore(fresh()).load()
  const chosen: AppSettings = {
    gpuAcceleration: true, autoLookupOnline: false, autoUpdate: true, window: { x: 1, y: 2, width: 900, height: 700, maximized: false },
    autoImportFolder: 'E:\\New', autoImportKnown: ['one'], downloadFolders: [{ path: 'E:\\Mangas', layout: 'series' }, { path: 'Q:\\Gone', layout: 'flat' }], webDownloadFolder: 'E:\\Web', webDownloadDrive: 4711, keepAhead: 0,
    downloadMappings: { berserk: 'old-id', lost: 'nobody', naruto: removedNow(5) }, upscaleOutputFolder: 'Q:\\Up', upscaleModel: 'x4plus-anime', translator: 'claude', lightMode: 'on', animeStops: false, upscaleFor: 1440,
    anilistClientId: '123', anilistUserName: 'somebody', anilistUserId: 7, weeklyBackupFolder: 'E:\\Copies'
  }
  const here = new Map<string, string | null>([['E:\\New', 'D:\\New'], ['E:\\Mangas', 'D:\\Mangas'], ['E:\\Web', 'D:\\Web'], ['E:\\Copies', 'D:\\Copies']])
  const ids = new Map([['old-id', 'new-id']])

  it('all come back into an app where nobody chose anything, with the folders as they are called here', () => {
    const now = joinSettings(defaults, chosen, { ids, here, isFresh: true, names: [] })
    expect(now).toEqual({
      gpuAcceleration: true, autoLookupOnline: false, autoUpdate: true, autoImportFolder: 'D:\\New', autoImportKnown: ['one'],
      // One that is not here is not forgotten: it may lie on a drive that comes back. The drive of the folder for downloads is looked at again.
      downloadFolders: [{ path: 'D:\\Mangas', layout: 'series' }, { path: 'Q:\\Gone', layout: 'flat' }], webDownloadFolder: 'D:\\Web', keepAhead: 0,
      downloadMappings: { berserk: 'new-id', naruto: removedNow(5) }, upscaleModel: 'x4plus-anime', translator: 'claude', lightMode: 'on', animeStops: false, upscaleFor: 1440, anilistClientId: '123', weeklyBackupFolder: 'D:\\Copies'
    })
  })

  it('never change what was chosen here', () => {
    const own: AppSettings = { ...defaults, autoUpdate: false, translator: 'chatgpt', lightMode: 'off', webDownloadFolder: 'C:\\Mine', downloadFolders: [{ path: 'c:\\mine', layout: 'series' }], downloadMappings: { berserk: 'mine' }, autoImportFolder: 'C:\\Auto', autoImportKnown: ['two'], weeklyBackupFolder: 'C:\\Keep', window: chosen.window }
    const now = joinSettings(own, { ...chosen, autoUpdate: true }, { ids, here, isFresh: false, names: [] })
    expect(now).toMatchObject({ autoUpdate: false, translator: 'chatgpt', lightMode: 'off', webDownloadFolder: 'C:\\Mine', downloadMappings: { berserk: 'mine' }, autoImportFolder: 'C:\\Auto', autoImportKnown: ['two'], weeklyBackupFolder: 'C:\\Keep', window: chosen.window })
    // What is only there is added, as far as it can be found.
    expect(now.downloadFolders).toEqual([{ path: 'c:\\mine', layout: 'series' }, { path: 'D:\\Mangas', layout: 'series' }])
    expect([now.gpuAcceleration, now.upscaleFor, now.upscaleOutputFolder, now.anilistUserName]).toEqual([true, 1440, undefined, undefined])
  })

  it('leave a folder that is here, also when the backup means another one by that name', () => {
    const own: AppSettings = { ...defaults, downloadFolders: [{ path: 'E:\\Mangas', layout: 'series' }], autoImportFolder: 'E:\\New' }
    const both = [{ path: 'E:\\Mangas', layout: 'series' }, { path: 'D:\\Mangas', layout: 'series' }]
    expect(joinSettings(own, chosen, { ids, here, isFresh: false, names: [] })).toMatchObject({ downloadFolders: both, autoImportFolder: 'E:\\New' })
    expect(joinSettings(own, chosen, { ids, here, away: new Set(['E:\\Mangas', 'E:\\New']), isFresh: false, names: [] })).toMatchObject({ downloadFolders: both.slice(1), autoImportFolder: 'D:\\New' })
  })

  it('that are several in one are put together one by one: whoever only chose a font here has their own wishes for translations back', () => {
    const wishes = { ...chosen, translate: { style: 'saudi' as const, notes: 'خفف الشتائم', font: 'plex' as const, size: 'large' as const } }
    const translate = (own: AppSettings['translate']) => joinSettings({ ...defaults, ...(own ? { translate: own } : {}) }, wishes, { ids, here, isFresh: true, names: [] }).translate
    expect(translate({ ...USUAL, font: 'vazirmatn' })).toEqual({ style: 'saudi', notes: 'خفف الشتائم', font: 'vazirmatn', size: 'large' })
    expect(translate({ ...USUAL, notes: 'Keep honorifics.' })?.notes).toBe('Keep honorifics.')
    expect(translate(undefined)).toEqual(wishes.translate)
    expect(joinSettings({ ...defaults, translate: { ...USUAL, size: 'small' } }, defaults, { ids, here, isFresh: false, names: [] }).translate).toEqual({ ...USUAL, size: 'small' })
  })
  it('let a work that was removed here take its downloads again once it is brought back', () => {
    const own: AppSettings = { ...defaults, downloadMappings: { workb: removedNow(9), other: removedNow(9) } }
    expect(joinSettings(own, defaults, { ids, here, isFresh: false, names: [['Work B', 'b']] }).downloadMappings).toEqual({ workb: 'b', other: removedNow(9) })
  })

  it('are kept with the sign-ins that are here, and with what a later version chose', () => {
    const dir = fresh()
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ gpuAcceleration: false, comicVineKey: 'QUJDREVGR0g=', anilistToken: 'QUJDREVGR0hJSg==', tomorrow: { own: 1 } }))
    const store = new SettingsStore(dir)
    store.load()
    const raw = { gpuAcceleration: true, lightMode: 'on', evening: 'late', comicVineKey: 'U1RPTEVOU1RPTEVO', anilistToken: 'U1RPTEVOU1RPTEVO' }
    store.bringIn(raw, (own, theirs) => joinSettings(own, theirs, { ids: new Map(), here: new Map(), isFresh: true, names: [] }))
    expect(saved(dir, 'settings.json')).toEqual({ gpuAcceleration: true, autoLookupOnline: true, autoUpdate: true, lightMode: 'on', tomorrow: { own: 1 }, evening: 'late', comicVineKey: 'QUJDREVGR0g=', anilistToken: 'QUJDREVGR0hJSg==' })
    expect(store.get()).toMatchObject({ gpuAcceleration: true, lightMode: 'on' })
    store.setAutoUpdate(false)
    expect(saved(dir, 'settings.json')).toMatchObject({ tomorrow: { own: 1 }, evening: 'late', autoUpdate: false, comicVineKey: 'QUJDREVGR0g=' })
  })
})

describe('own sites', () => {
  const site = (id: string, name = id) => ({ id: `custom:${id}`, name, baseUrl: `https://${id}`, language: 'ar', recipe: { render: [], works: 'manga/*', list: null, search: null } })
  const store = (sites?: object[]): { dir: string; store: SiteStore } => {
    const dir = fresh()
    if (sites) writeFileSync(join(dir, 'sites.json'), JSON.stringify({ version: 1, sites }))
    return { dir, store: new SiteStore(join(dir, 'sites.json')) }
  }

  it('are added, and one that is here stays as it is here', () => {
    const { dir, store: own } = store([site('one.com', 'Mine')])
    const added = own.bringIn({ version: 1, sites: [site('one.com', 'Theirs'), { ...site('two.com'), colour: 'red' }, { id: 'custom:bad' }], hidden: ['custom:three.com'] })
    expect(added.map(({ id }) => id)).toEqual(['custom:two.com'])
    expect(own.get()).toMatchObject({ sites: [{ name: 'Mine' }, { name: 'two.com' }] })
    // What only a later version understands goes along, here and with every later change.
    own.save(own.get())
    expect(saved(dir, 'sites.json').sites).toMatchObject([{ name: 'Mine' }, { name: 'two.com', colour: 'red' }, { id: 'custom:bad' }])
  })

  it('that were removed there are only offered again, and one that was removed here stays away unless it is there', () => {
    const { store: own } = store([site('one.com')])
    own.save({ ...own.get(), removed: [site('two.com'), site('three.com')] as StoredSite[] })
    own.bringIn({ sites: [site('two.com')], removed: [site('one.com'), site('four.com')] })
    expect([own.get().sites, own.get().removed!].map((sites) => sites.map(({ id }) => id))).toEqual([['custom:one.com', 'custom:two.com'], ['custom:three.com', 'custom:four.com']])
    expect(own.bringIn('nonsense')).toEqual([])
  })
})

describe('reminders', () => {
  it('are put together by their work', () => {
    const dir = fresh()
    const own = new ReminderStore(dir, () => 50)
    own.set({ id: 1, title: 'One', cover: null }, true)
    own.bringIn({ version: 1, works: [{ id: 1, title: 'Old', cover: null, since: 9, told: [] }, { id: 2, title: 'Two', cover: null, since: 9, told: ['2026-12-01'], loud: true }, { id: 'x' }] })
    expect(own.list().map(({ id, title }) => [id, title])).toEqual([[1, 'One'], [2, 'Two']])
    expect(saved(dir, 'reminders.json').works[1]).toMatchObject({ loud: true, told: ['2026-12-01'] })
    own.bringIn(null)
    expect(new ReminderStore(dir).list()).toHaveLength(2)
  })
})

describe('the names book of a work', () => {
  const book = (names: [name: string, arabic: string, from: string][], extra: object = {}) => ({ version: 1, work: 'Berserk', names: names.map(([name, arabic, from]) => ({ name, arabic, from })), ...extra })

  it('takes over names, and what the person wrote comes before what a chapter brought', async () => {
    const dir = fresh()
    const names = new WorkNames(dir)
    await names.bringIn(book([['Guts', 'غاتس', 'c1'], ['Griffith', 'غريفيث', 'you']], { teller: { name: 'Guts', gender: 'm' } }))
    expect(await names.of('BERSERK')).toEqual([{ name: 'Guts', written: 'غاتس' }, { name: 'Griffith', written: 'غريفيث' }])
    expect(await names.teller('Berserk')).toEqual({ name: 'Guts', gender: 'm' })
    await names.set('Berserk', 'Guts', 'جاتس')
    await names.bringIn(book([['Guts', 'غاتس', 'you'], ['Griffith', 'جريفث', 'c9'], ['Casca', 'كاسكا', 'c2']]))
    expect(await names.of('Berserk')).toEqual([{ name: 'Guts', written: 'جاتس' }, { name: 'Griffith', written: 'غريفيث' }, { name: 'Casca', written: 'كاسكا' }])
    const other = new WorkNames(fresh())
    await other.add('Berserk', 'c1', [{ name: 'Guts', written: 'غاتس' }])
    await other.bringIn(book([['Guts', 'جاتس', 'you']]))
    expect(await other.of('Berserk')).toEqual([{ name: 'Guts', written: 'جاتس' }])
  })

  it('knows how names were written in what was translated on either PC', async () => {
    const names = new WorkNames(fresh())
    await names.add('Berserk', 'c1', [{ name: 'Guts', written: 'غاتس' }, { name: 'Casca', written: 'كاسكا' }])
    const theirs = book([['Guts', 'جاتس', 'you'], ['Casca', 'كاسكى', 'c2'], ['Judeau', 'جودو', 'c2']])
    await names.bringIn({ ...theirs, names: theirs.names.map((entry) => (entry.name === 'Guts' ? { ...entry, was: ['قاتس'] } : entry)) })
    expect((await names.of('Berserk')).map(({ written }) => written)).toEqual(['جاتس', 'كاسكا', 'جودو'])
    expect((await names.spellings('Berserk')).map(({ from, to }) => `${from} ${to}`).sort()).toEqual(['غاتس جاتس', 'قاتس جاتس', 'كاسكى كاسكا'].sort())
  })

  it('and nothing that is none', async () => {
    const dir = fresh()
    const names = new WorkNames(join(dir, 'names'))
    for (const raw of [null, 'x', {}, { work: 5, names: [] }, { work: 'A', names: 'x' }, { work: 'A', names: [] }]) await names.bringIn(raw)
    expect(existsSync(join(dir, 'names'))).toBe(false)
  })
})

describe('covers', () => {
  const picture = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 9])

  it('come back under their names, and one that was let go of is wanted again', async () => {
    const dir = fresh()
    const covers = new CoverStore(join(dir, 'covers'))
    expect(await covers.bringIn('road_v1_0123456789.jpg', picture)).toBe(true)
    expect(await covers.bringIn('road_v1_0123456789.jpg', picture)).toBe(false)
    await covers.letGo('road_v2_0123456789.jpg')
    await covers.bringIn('road_v2_0123456789.jpg', picture)
    await covers.clear(async () => new Set())
    expect(readdirSync(covers.directory)).toEqual(['road_v1_0123456789.jpg', 'road_v2_0123456789.jpg'])
  })

  it('and nothing else is written, whatever it is called', async () => {
    const dir = fresh()
    const covers = new CoverStore(join(dir, 'covers'))
    for (const name of ['../out.jpg', 'a/b.jpg', 'C:x.jpg', 'x.exe', 'replaced.json', '']) await expect(covers.bringIn(name, picture), name).rejects.toThrow()
    await expect(covers.bringIn('page.jpg', new TextEncoder().encode('<html>not a picture</html>'))).rejects.toThrow()
    expect(readdirSync(covers.directory)).toEqual([])
    expect(readdirSync(dir)).toEqual(['covers'])
  })
})

describe('chapters that were downloaded', () => {
  it('are known again by the folder they are in now', () => {
    const dir = fresh()
    const own = new SavedChapters(dir)
    const entry = (number: number, folder: string | null) => ({ sourceId: 'hazelwood' as const, workUrl: 'https://hazelwood.example/manga/x/', chapterUrl: `https://hazelwood.example/manga/x/${number}/`, folder })
    own.add(entry(1, 'C:\\Mine\\1'))
    own.bringIn({ version: 1, chapters: [entry(1, 'E:\\Old\\1'), entry(2, 'E:\\Old\\2'), entry(3, null), entry(4, 'Q:\\Gone\\4'), { ...entry(5, 'E:\\Old\\5'), better: 'Q:\\Up\\5' }, { chapterUrl: 'x' }] }, (path) => (path.startsWith('E:\\Old') ? path.replace('E:\\Old', 'D:\\New') : null))
    const folders = [1, 2, 3, 4, 5].map((number) => new SavedChapters(dir).get(`https://hazelwood.example/manga/x/${number}/`))
    // The text of a novel lies in the app itself and not in a folder: it is not in the backup.
    expect(folders.map((found) => found?.folder)).toEqual(['C:\\Mine\\1', 'D:\\New\\2', undefined, undefined, 'D:\\New\\5'])
    expect(folders[4]).not.toHaveProperty('better')
  })

  it('stay with the site the work is read on now, and remember the one they came from', () => {
    const dir = fresh()
    const own = new SavedChapters(dir)
    const from = (site: 'lotus' | 'hazelwood', number: number, noted?: string) => ({ sourceId: site, workUrl: `https://${site}.test/x/`, chapterUrl: `https://${site}.test/x/${number}/`, folder: `C:\\Mine\\${number}`, ...(noted ? { noted } : {}) })
    own.add(from('lotus', 1, 'https://hazelwood.test/x/1/'))
    own.bringIn({ version: 1, chapters: [from('hazelwood', 1), from('lotus', 2, 'https://hazelwood.test/x/2/')] }, (path) => path)
    expect(own.get('https://hazelwood.test/x/1/')).toBeUndefined()
    expect(own.of('C:\\Mine\\1')?.sourceId).toBe('lotus')
    expect(new SavedChapters(dir).of('C:\\Mine\\2')).toEqual(from('lotus', 2, 'https://hazelwood.test/x/2/'))
  })
})
