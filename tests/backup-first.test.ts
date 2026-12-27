/** The first backups there were are opened by every version after them, with all that is in them. */
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { BringBack } from '../src/main/backup/bring-back'
import { ReminderStore } from '../src/main/calendar/reminder-store'
import { CoverStore } from '../src/main/covers'
import { LibraryStore } from '../src/main/library-store'
import { SavedChapters } from '../src/main/saved-chapters'
import { SettingsStore } from '../src/main/settings-store'
import { SiteStore } from '../src/main/site-store'
import { TranslationPlaces } from '../src/main/translation-places'
import { WorkNames } from '../src/main/work-names'
import { FIRST_BACKUP } from './fixtures/backup-1'

const dirs: string[] = []
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })

it('a backup of the first kind comes back as it was made', async () => {
  const root = mkdtempSync(join(tmpdir(), 'manga-first-'))
  dirs.push(root)
  const file = join(root, 'Manga Shelf 2026-12-24.mangashelf')
  writeFileSync(file, FIRST_BACKUP)
  const userData = join(root, 'data')
  mkdirSync(userData)
  const library = new LibraryStore(userData)
  library.loadForWindow()
  const settings = new SettingsStore(userData)
  settings.load()
  const sites = new SiteStore(join(userData, 'sites.json'))
  const [reminders, names, saved] = [new ReminderStore(userData), new WorkNames(join(userData, 'translations', 'names')), new SavedChapters(userData)]
  const back = await BringBack.open(file, {
    userData, version: '9.9.9', library, settings, covers: new CoverStore(join(userData, 'covers')), sites: { bringIn: (raw) => void sites.bringIn(raw) }, reminders, names, saved,
    translated: new TranslationPlaces(join(userData, 'translations')), home: root,
    // Its drive E is F here.
    disk: { drives: async () => ['F:\\'], list: async (path) => (({ 'f:\\': ['Manga'], 'f:\\manga': ['Harbour of Fog', 'Silver Road'], 'f:\\manga\\harbour of fog': ['Chapter 1.cbz', 'Chapter 2.cbz', 'Chapter 3.cbz'], 'f:\\manga\\silver road': ['Chapter 1'] } as Record<string, string[]>)[path.toLowerCase()]?.map((name) => ({ name, folder: !name.includes('.') })) ?? null) }
  })
  expect(back.summary()).toMatchObject({ version: '1.9.6', newer: false, cut: false, missingCovers: 0, isFresh: true, holds: { works: 2, chapters: 5, followed: 1, bookmarks: 1, covers: 1, sites: 1, reminders: 1 } })
  expect((await back.look()).folders).toEqual([{ path: 'E:\\Manga\\Harbour of Fog', works: ['ميناء الضباب'], here: 'F:\\Manga\\Harbour of Fog' }])
  const { choices } = await back.bring()

  const now = new LibraryStore(userData).load().library
  expect(now.series[0]).toMatchObject({
    id: 'harbour-1a2b3c', title: 'ميناء الضباب', rootPath: 'F:\\Manga\\Harbour of Fog', volumeMap: [2, 1], volumeMapSource: 'manual', spreadOffset: true, readingDirection: 'ltr', aliases: ['Harbour of Fog'],
    customCovers: { 1: 'harbour-1a2b3c_v1_0123456789.jpg' }, workKind: { kind: 'manhwa', from: 'you' }, view: { mode: 'vertical', stripWidth: 900 }, preferredVariants: { 2: 'Color' }, chapters: [{ pageCount: 21, widePages: [3] }, { variants: [{ name: 'Color' }] }, {}]
  })
  expect(now.series[1]).toMatchObject({ title: 'Silver Road', web: { sourceId: 'hazelwood', shelved: true }, chapters: [{ key: '1' }, { key: '2' }] })
  expect(now).toMatchObject({
    progress: { 'harbour-1a2b3c': { chapterKey: '2', page: 7, share: 0.25 } }, read: { 'harbour-1a2b3c': ['1'] }, bookmarks: { 'harbour-1a2b3c': [{ id: 'b1', chapterKey: '1', page: 5 }] },
    readerPrefs: { mode: 'single', fit: 'width', zoom: 1.25 }, followed: [{ title: 'Followed' }]
  })
  expect(settings.get()).toMatchObject({ gpuAcceleration: true, autoLookupOnline: false, lightMode: 'on', translator: 'claude', anilistClientId: '77', downloadFolders: [{ path: 'F:\\Manga', layout: 'series' }], downloadMappings: { harbouroffog: 'harbour-1a2b3c' } })
  expect(sites.get()).toMatchObject({ sites: [{ name: 'موقع', recipe: { render: ['work'], search: 'https://one.com/?s={q}' } }] })
  expect(reminders.list()).toMatchObject([{ id: 5, title: 'Five', told: ['2026-12-20'] }])
  expect(await names.of('ميناء الضباب')).toEqual([{ name: 'Ana', written: 'آنا' }])
  expect(saved.get('https://hazelwood.example/manga/silver-road/1/')?.folder).toBe('F:\\Manga\\Silver Road\\Chapter 1')
  expect(choices).toEqual({ 'manga-shelf.novel': '{"paper":"sepia","size":24}', 'manga-shelf.web-work.https://hazelwood.example/manga/silver-road/': '{"direction":"ltr"}' })
  expect([readdirSync(join(userData, 'covers')), readdirSync(join(userData, 'translations')).sort(), readdirSync(join(userData, 'translations', 'novels'))]).toEqual([
    ['harbour-1a2b3c_v1_0123456789.jpg'], [`${'a'.repeat(40)}.json`, 'names', 'novels', 'places.json'], [`${'b'.repeat(40)}.json`]
  ])
})
