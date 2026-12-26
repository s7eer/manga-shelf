import { existsSync, mkdtempSync, openSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  LibraryEmptySaveError,
  LibraryStore,
  LibraryUnreadableError,
  LibraryValidationError,
  normalizeLibrary
} from '../src/main/library-store'
import { StaleGenerationError, MAX_GENERATION } from '../src/main/fs-safe'
import { emptyLibrary, type Library } from '../src/shared/types'

const libraryWith = (title: string, page = 1): Library => {
  const library = emptyLibrary()
  library.series.push({
    id: 's1',
    title,
    rootPath: 'C:\\books\\manga',
    volumeMap: null,
    spreadOffset: false,
    readingDirection: 'rtl',
    chapters: [{ key: '1', number: 1, label: 'Chapter 1', file: 'ch1.pdf', variants: [] }],
    addedAt: 1
  })
  library.progress.s1 = { chapterKey: '1', page, variant: null, updatedAt: 1 }
  return library
}

const temporaryDirectory = () => mkdtempSync(join(tmpdir(), 'manga-library-'))
const readLibrary = (path: string): Library => JSON.parse(readFileSync(path, 'utf8')) as Library
const fsError = (code: string): NodeJS.ErrnoException => Object.assign(new Error(code), { code })

const backupNames = (directory: string) =>
  readdirSync(directory).filter((name) => name.startsWith('library.json.bak')).sort()
/** The rolling copies move on with every save, for the tests of the rolling itself (they wait ten minutes otherwise). */
const everySave = { copyEveryMs: 0 }

describe('library store durability', () => {
  it('loads the pre-updater library.json with progress, bookmarks, and reader preferences intact', () => {
    const directory = temporaryDirectory()
    try {
      const store = new LibraryStore(directory)
      const original = readFileSync(join(import.meta.dirname, 'fixtures/library-before-updates.json'), 'utf8')
      writeFileSync(store.file, original)
      const { generation: _generation, ...library } = JSON.parse(original)
      expect(store.load().library).toMatchObject(library)
      expect(readFileSync(store.file, 'utf8')).toBe(original)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('keeps the source of a volume split across saves and loads', async () => {
    const directory = temporaryDirectory()
    try {
      const store = new LibraryStore(directory)
      const library = libraryWith('Choujin X')
      library.series[0].volumeMap = [6, 6, 6]
      library.series[0].volumeMapSource = 'site'
      await store.save(library)
      const loaded = store.load().library
      expect(loaded.series[0].volumeMap).toEqual([6, 6, 6])
      expect(loaded.series[0].volumeMapSource).toBe('site')
      // Libraries saved before this field keep loading with no source.
      const old = libraryWith('Older library')
      old.series[0].volumeMap = [10, 10]
      await store.save(old)
      expect(store.load().library.series[0].volumeMapSource).toBeUndefined()
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('reads the name of a site as the source of a split and of a kind, and leaves it in the file', async () => {
    const directory = temporaryDirectory()
    try {
      const store = new LibraryStore(directory)
      const library = libraryWith('Choujin X')
      library.series[0].volumeMap = [6, 6, 6]
      await store.save(library)
      const old = JSON.parse(readFileSync(store.file, 'utf8'))
      Object.assign(old.series[0], { volumeMapSource: 'inkwell', workKind: { kind: 'manga', from: 'inkwell' } })
      writeFileSync(store.file, JSON.stringify(old))
      const loaded = store.load().library
      expect([loaded.series[0].volumeMapSource, loaded.series[0].workKind]).toEqual(['site', { kind: 'manga', from: 'elsewhere' }])
      // The version that wrote it knows it by that name.
      await store.save(loaded)
      expect(JSON.parse(readFileSync(store.file, 'utf8')).series[0]).toMatchObject({ volumeMapSource: 'inkwell', workKind: { kind: 'manga', from: 'inkwell' } })
      // Once somebody types a split, that counts.
      const typed = store.load().library
      typed.series[0].volumeMapSource = 'manual'
      await store.save(typed)
      expect(JSON.parse(readFileSync(store.file, 'utf8')).series[0].volumeMapSource).toBe('manual')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('keeps how far down a page reading stopped, and the view of a work', async () => {
    const directory = temporaryDirectory()
    try {
      const store = new LibraryStore(directory)
      const library = libraryWith('Lookism', 3)
      library.progress.s1.share = 0.43745
      library.series[0].view = { mode: 'vertical', strip: true, stripWidth: 968 }
      await store.save(library)
      const loaded = store.load().library
      expect(loaded.progress.s1).toEqual({ chapterKey: '1', page: 3, share: 0.43745, variant: null, updatedAt: 1 })
      expect(loaded.series[0].view).toEqual({ mode: 'vertical', strip: true, stripWidth: 968 })
      // What makes no sense is left out; the place itself and the work stay.
      const odd = JSON.parse(readFileSync(store.file, 'utf8'))
      for (const share of [-1, 0, 7, '0.5', null]) {
        odd.progress.s1.share = share
        odd.series[0].view = { mode: 'sideways', zoom: 'large' }
        writeFileSync(store.file, JSON.stringify(odd))
        const read = store.load().library
        expect(read.progress.s1).toEqual({ chapterKey: '1', page: 3, variant: null, updatedAt: 1 })
        expect(read.series[0]).not.toHaveProperty('view')
      }
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('keeps the other place where somebody has read, and that a chapter was only opened', async () => {
    const directory = temporaryDirectory()
    try {
      const store = new LibraryStore(directory)
      const library = libraryWith('One Piece', 3)
      library.progress.s1.other = { chapterKey: '818', page: 4, share: 0.25, variant: 'color' }
      library.progress.s1.glance = true
      await store.save(library)
      expect(store.load().library.progress.s1).toEqual({ chapterKey: '1', page: 3, variant: null, updatedAt: 1, glance: true, other: { chapterKey: '818', page: 4, share: 0.25, variant: 'color' } })
      const odd = JSON.parse(readFileSync(store.file, 'utf8'))
      const readAs = (other: unknown, glance: unknown = false) => {
        Object.assign(odd.progress.s1, { other, glance })
        writeFileSync(store.file, JSON.stringify(odd))
        return store.load().library.progress.s1
      }
      // What makes no sense is left out; the place stays.
      for (const nonsense of ['818', null, 7, {}, { page: 4 }, { chapterKey: 818 }, { chapterKey: '' }]) expect(readAs(nonsense, 'yes')).toEqual({ chapterKey: '1', page: 3, variant: null, updatedAt: 1 })
      expect(readAs({ chapterKey: '818', page: 'four', share: 3, variant: 9 })).toEqual({ chapterKey: '1', page: 3, variant: null, updatedAt: 1, other: { chapterKey: '818', page: 1, variant: null } })
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('writes atomically and keeps the previous copy as .bak', async () => {    const directory = temporaryDirectory()
    try {
      const store = new LibraryStore(directory)
      await store.save(libraryWith('First', 3))
      await store.save(libraryWith('Second', 7))

      expect(readLibrary(store.file).series[0].title).toBe('Second')
      expect(readLibrary(store.file).progress.s1.page).toBe(7)
      expect(readLibrary(`${store.file}.bak`).series[0].title).toBe('First')
      expect(readdirSync(directory).some((name) => name.endsWith('.tmp'))).toBe(false)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('keeps what a work is, when chapters last arrived and what AniList says of it, and drops what it does not know', async () => {
    const directory = temporaryDirectory()
    try {
      const store = new LibraryStore(directory)
      const library = libraryWith('Solo Leveling')
      const more = { country: 'KR', bannerUrl: null, color: '#112233', strip: true, alike: [{ id: 7, title: 'Tower of God', country: 'KR', coverUrl: null }] }
      const anilist = { id: 5, title: 'Solo Leveling', romaji: null, english: null, native: null, synonyms: [], description: null, genres: [], tags: [], staff: [], startYear: null, status: null, chapters: null, volumes: null, averageScore: null, siteUrl: 'https://anilist.co/manga/5', coverUrl: null, updatedAt: 1, confidence: 100, more }
      Object.assign(library.series[0], { workKind: { kind: 'manhwa', from: 'you' }, chaptersAt: 1234, askedEarlier: true, anilist })
      await store.save(library)
      expect(store.load().library.series[0]).toMatchObject({ workKind: { kind: 'manhwa', from: 'you' }, chaptersAt: 1234, askedEarlier: true, anilist: { more } })
      const strange = libraryWith('Strange')
      Object.assign(strange.series[0], { workKind: { kind: 'film', from: 'you' }, chaptersAt: 'soon', askedEarlier: 'yes', surprise: 1 })
      await store.save(strange)
      const loaded = store.load().library.series[0]
      for (const field of ['workKind', 'chaptersAt', 'askedEarlier', 'surprise']) expect(field in loaded).toBe(false)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('seeds a verified backup on the very first save, not only after the second', async () => {
    const directory = temporaryDirectory()
    try {
      const store = new LibraryStore(directory)
      await store.save(libraryWith('Only save', 5))
      expect(existsSync(`${store.file}.bak`)).toBe(true)
      expect(readLibrary(`${store.file}.bak`).series[0].title).toBe('Only save')
      const main = readLibrary(store.file) as Library & { generation?: number }
      const backup = readLibrary(`${store.file}.bak`) as Library & { generation?: number }
      expect(backup.generation).toBe(main.generation)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('recovers from .bak when library.json is corrupt', async () => {
    const directory = temporaryDirectory()
    try {
      const store = new LibraryStore(directory)
      await store.save(libraryWith('Good', 12))
      await store.save(libraryWith('Newer', 13))
      writeFileSync(store.file, '{"series": [ this is not json')

      const loaded = store.load()
      expect(loaded.recovered).toBe(true)
      expect(loaded.library.series[0].title).toBe('Good')
      expect(loaded.library.progress.s1.page).toBe(12)
      expect(loaded.notice).toMatch(/backup/i)
      expect(loaded.notice).toMatch(/saved .* ago/i)
      expect(readdirSync(directory).some((name) => name.includes('.corrupt-'))).toBe(true)
      // The good copy is restored to library.json, so the next save has a clean base.
      expect(readLibrary(store.file).series[0].title).toBe('Good')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('recovers from .bak when library.json is empty (power-cut artefact)', async () => {
    const directory = temporaryDirectory()
    try {
      const store = new LibraryStore(directory)
      await store.save(libraryWith('Good', 4))
      await store.save(libraryWith('Newer', 5))
      writeFileSync(store.file, '')

      const loaded = store.load()
      expect(loaded.recovered).toBe(true)
      expect(loaded.library.series[0].title).toBe('Good')
      expect(loaded.notice).toMatch(/less than a minute ago|minute|hour|day/i)
      expect(readdirSync(directory).some((name) => name.includes('.corrupt-'))).toBe(true)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('blocks with a recovery state instead of an editable empty shelf when damage has no backup', () => {
    const directory = temporaryDirectory()
    try {
      const store = new LibraryStore(directory)
      writeFileSync(store.file, 'not json at all')
      const loaded = store.load()
      // The old behaviour returned an empty library that the renderer could
      // edit and save over the only copy. The review flagged this as critical.
      expect(loaded.recovered).toBe(false)
      expect(loaded.library.series).toHaveLength(0)
      expect(loaded.recovery?.blocked).toBe(true)
      expect(loaded.recovery?.message).toMatch(/damaged/i)
      expect(loaded.recovery?.message).toContain(directory)
      expect(loaded.recovery?.folder).toBe(directory)
      // No empty library was written; the damaged file is preserved aside.
      expect(existsSync(store.file)).toBe(false)
      expect(readdirSync(directory).some((name) => name.includes('.corrupt-'))).toBe(true)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('retries a transient lock instead of treating it as corruption', () => {
    const directory = temporaryDirectory()
    try {
      const store = new LibraryStore(directory)
      writeFileSync(store.file, JSON.stringify(libraryWith('Locked')))
      let failures = 2
      let reads = 0
      const locked = new LibraryStore(directory, {
        readText: (path) => {
          reads++
          if (failures > 0) {
            failures--
            throw fsError('EBUSY')
          }
          return readFileSync(path, 'utf8')
        },
        wait: () => {}
      })
      const loaded = locked.load()
      expect(reads).toBe(3)
      expect(loaded.library.series[0].title).toBe('Locked')
      expect(readdirSync(directory).some((name) => name.includes('.corrupt-'))).toBe(false)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('refuses to replace a library it could not read', () => {
    const directory = temporaryDirectory()
    try {
      const store = new LibraryStore(directory)
      writeFileSync(store.file, JSON.stringify(libraryWith('Real')))
      const locked = new LibraryStore(directory, {
        readText: () => {
          throw fsError('EPERM')
        },
        wait: () => {}
      })
      expect(() => locked.load()).toThrow(LibraryUnreadableError)
      expect(existsSync(store.file)).toBe(true)
      expect(readLibrary(store.file).series[0].title).toBe('Real')
      expect(readdirSync(directory).some((name) => name.includes('.corrupt-'))).toBe(false)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('does not let an older async save win over the final sync save', async () => {
    const directory = temporaryDirectory()
    try {
      const store = new LibraryStore(directory)
      await store.save(libraryWith('Old', 2))
      const pending = store.save(libraryWith('Older', 3))
      store.saveSync(libraryWith('Final', 9))
      await pending
      expect(readLibrary(store.file).series[0].title).toBe('Final')
      expect(readLibrary(store.file).progress.s1.page).toBe(9)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('rejects a parseable but emptied {} file and uses a validated backup', async () => {
    const directory = temporaryDirectory()
    try {
      const store = new LibraryStore(directory)
      await store.save(libraryWith('Good', 12))
      await store.save(libraryWith('Newer', 13))
      writeFileSync(store.file, '{}')

      const loaded = store.load()
      expect(loaded.recovered).toBe(true)
      expect(loaded.library.series[0].title).toBe('Good')
      expect(readdirSync(directory).some((name) => name.includes('.corrupt-'))).toBe(true)
      expect(readLibrary(store.file).series[0].title).toBe('Good')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('rejects a series with missing required fields instead of silently dropping it', async () => {
    const directory = temporaryDirectory()
    try {
      const store = new LibraryStore(directory)
      await store.save(libraryWith('Good'))
      await store.save(libraryWith('Newer'))
      writeFileSync(store.file, JSON.stringify({ version: 1, series: [{ id: 's1' }] }))

      const loaded = store.load()
      expect(loaded.recovered).toBe(true)
      expect(loaded.library.series[0].title).toBe('Good')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('asks before restoring a backup over a valid but suspiciously empty shelf', async () => {
    const directory = temporaryDirectory()
    try {
      const store = new LibraryStore(directory)
      await store.save(libraryWith('Good'))
      await store.save(libraryWith('Newer'))
      // Valid schema, but no intentionalEmpty marker: this may be a legacy
      // empty save or damage. It must not be replaced silently.
      writeFileSync(store.file, JSON.stringify({
        version: 1,
        series: [],
        progress: {},
        read: {},
        bookmarks: {},
        readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 }
      }))

      const loaded = store.load()
      expect(loaded.recovered).toBe(false)
      expect(loaded.library.series).toHaveLength(0)
      expect(loaded.recovery?.blocked).toBe(true)
      expect(loaded.recovery?.emptyLibrary?.canUseBackup).toBe(true)
      expect(loaded.recovery?.emptyLibrary?.backupDate).toBeTruthy()
      expect(loaded.recovery?.message).toMatch(/empty/i)
      // Nothing was replaced or moved until the user chooses.
      expect(readdirSync(directory).some((name) => name.includes('.corrupt-'))).toBe(false)
      expect(JSON.parse(readFileSync(store.file, 'utf8')).series).toHaveLength(0)
      expect(readLibrary(`${store.file}.bak`).series[0].title).toBe('Good')

      // Saves stay blocked while the prompt is open.
      await expect(store.save(libraryWith('Should not land'))).rejects.toThrow(/damaged|recovery/i)

      store.useRecoveryBackup()
      expect(readLibrary(store.file).series[0].title).toBe('Good')
      expect(readdirSync(directory).some((name) => name.includes('.corrupt-'))).toBe(true)
      const after = store.load()
      expect(after.recovery).toBeUndefined()
      expect(after.library.series[0].title).toBe('Good')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('keeps a legacy unmarked empty library when the user chooses it', async () => {
    const directory = temporaryDirectory()
    try {
      const store = new LibraryStore(directory)
      await store.save(libraryWith('First'))
      await store.save(libraryWith('Second'))
      writeFileSync(store.file, JSON.stringify({
        version: 1,
        series: [],
        progress: {},
        read: {},
        bookmarks: {},
        readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 }
      }))

      expect(store.load().recovery?.emptyLibrary?.canUseBackup).toBe(true)
      store.keepEmptyLibrary()
      const saved = readLibrary(store.file) as Library & { intentionalEmpty?: boolean }
      expect(saved.series).toHaveLength(0)
      expect(saved.intentionalEmpty).toBe(true)
      // Backups were not rotated away while accepting the empty shelf.
      expect(readLibrary(`${store.file}.bak`).series[0].title).toBe('First')

      const after = new LibraryStore(directory).load()
      expect(after.recovery).toBeUndefined()
      expect(after.library.series).toHaveLength(0)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('keeps the rest of an empty shelf and a copy of the original file', () => {
    const directory = temporaryDirectory()
    try {
      const store = new LibraryStore(directory)
      const before = {
        version: 1, series: [], generation: 3, savedAt: 5, seriesCount: 0,
        progress: { gone: { chapterKey: '2', page: 7, variant: null, updatedAt: 1 } },
        read: { gone: ['1', '2'] }, bookmarks: { gone: [{ chapterKey: '1', page: 2, createdAt: 1 }] },
        readerPrefs: { mode: 'single', fit: 'width', zoom: 1.5 },
        followed: [{ sourceId: 'paper-moon', url: 'https://paper-moon.example/manga/x/', title: 'X', thumbnail: null, followedAt: 1 }],
        news: [], later: { choice: true }
      }
      const text = JSON.stringify(before)
      writeFileSync(store.file, text)
      expect(store.load().recovery?.emptyLibrary).toBeDefined()
      store.keepEmptyLibrary()
      expect(readLibrary(store.file)).toMatchObject({ ...before, generation: 4, intentionalEmpty: true })
      const copy = readdirSync(directory).find((name) => name.startsWith('library.replaced-'))
      expect(copy && readFileSync(join(directory, copy), 'utf8')).toBe(text)
      expect(store.load().library.read.gone).toEqual(['1', '2'])
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('still asks (with only the keep option) when an unmarked empty library has no backup', async () => {
    const directory = temporaryDirectory()
    try {
      const text = JSON.stringify({
        version: 1,
        series: [],
        progress: {},
        read: {},
        bookmarks: {},
        readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 }
      })
      writeFileSync(join(directory, 'library.json'), text)
      const store = new LibraryStore(directory)
      const loaded = store.load()
      expect(loaded.recovery?.emptyLibrary?.canUseBackup).toBe(false)
      expect(loaded.library.series).toHaveLength(0)
      store.keepEmptyLibrary()
      expect((readLibrary(store.file) as Library & { intentionalEmpty?: boolean }).intentionalEmpty).toBe(true)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('reports skipped progress, read and bookmark entries instead of dropping them silently', () => {
    const directory = temporaryDirectory()
    try {
      const library = libraryWith('Partial')
      const raw = {
        ...library,
        progress: {
          s1: { chapterKey: '1', page: 7, variant: null, updatedAt: 5 },
          broken: { page: 3 },
          alsoBroken: 'not an object'
        },
        read: {
          s1: ['1', 42, null, '2'],
          notAList: 'nope'
        },
        bookmarks: {
          s1: [
            { id: 'keep', chapterKey: '1', page: 2, variant: null, createdAt: 3 },
            { id: 'no-chapter', page: 4 },
            { id: 'no-page', chapterKey: '2' }
          ],
          brokenList: 'nope'
        }
      }
      writeFileSync(join(directory, 'library.json'), JSON.stringify(raw))

      const loaded = new LibraryStore(directory).load()
      expect(loaded.recovery).toBeUndefined()
      expect(loaded.library.progress.s1.page).toBe(7)
      expect(loaded.library.progress.broken).toBeUndefined()
      expect(loaded.library.read.s1).toEqual(['1', '2'])
      expect(loaded.library.read.notAList).toBeUndefined()
      expect(loaded.library.bookmarks.s1?.map((bookmark) => bookmark.id)).toEqual(['keep'])
      expect(loaded.library.bookmarks.brokenList).toBeUndefined()
      expect(loaded.notice).toMatch(/skipped/i)
      expect(loaded.notice).toMatch(/progress|read list|bookmark/i)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('renormalises an unsafe stored generation and keeps saving', async () => {
    const directory = temporaryDirectory()
    try {
      for (const storedGeneration of [MAX_GENERATION, Number.MAX_SAFE_INTEGER, 1.5, Number.POSITIVE_INFINITY]) {
        const store = new LibraryStore(directory)
        await store.save(libraryWith('Base'))
        const raw = JSON.parse(readFileSync(store.file, 'utf8')) as Record<string, unknown>
        raw.generation = storedGeneration
        // Number.POSITIVE_INFINITY serialises as null, like JSON.stringify(NaN).
        writeFileSync(store.file, JSON.stringify(raw))

        const loaded = store.load()
        expect(loaded.recovery).toBeUndefined()
        await expect(store.save(libraryWith('Next', 2))).resolves.toBeUndefined()
        const saved = JSON.parse(readFileSync(store.file, 'utf8')) as { generation?: number }
        expect(Number.isInteger(saved.generation)).toBe(true)
        expect(saved.generation).toBeLessThan(MAX_GENERATION)
        await expect(store.save(libraryWith('Again', 3))).resolves.toBeUndefined()
        expect(readLibrary(store.file).series[0].title).toBe('Again')
      }
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('does not resurrect a series after an explicitly intentional empty save', async () => {
    const directory = temporaryDirectory()
    try {
      const store = new LibraryStore(directory)
      await store.save(libraryWith('First'))
      await store.save(libraryWith('Second'))
      await store.save(emptyLibrary(), { allowEmpty: true })
      expect(readLibrary(store.file).series).toHaveLength(0)
      expect((readLibrary(store.file) as Library & { intentionalEmpty?: boolean }).intentionalEmpty).toBe(true)

      const loaded = new LibraryStore(directory).load()
      expect(loaded.recovery).toBeUndefined()
      expect(loaded.recovered).toBe(false)
      expect(loaded.library.series).toHaveLength(0)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('blocks when the main file and every backup are corrupt, and preserves all of them', async () => {
    const directory = temporaryDirectory()
    try {
      const store = new LibraryStore(directory, everySave)
      await store.save(libraryWith('First'))
      await store.save(libraryWith('Second'))
      await store.save(libraryWith('Third'))
      await store.save(libraryWith('Fourth'))
      expect(backupNames(directory)).toHaveLength(3)

      writeFileSync(store.file, '{"version":1,"series":')
      for (const name of backupNames(directory)) writeFileSync(join(directory, name), '{"version":1,"series":')
      for (const name of readdirSync(directory).filter((file) => file.startsWith('library.day-'))) writeFileSync(join(directory, name), '{"version":1,"series":')

      const loaded = store.load()
      expect(loaded.recovery?.blocked).toBe(true)
      expect(loaded.library.series).toHaveLength(0)
      expect(readdirSync(directory).some((name) => name.includes('.corrupt-'))).toBe(true)
      for (const name of backupNames(directory)) expect(existsSync(join(directory, name))).toBe(true)

      // No save may replace the kept files while recovery is required.
      await expect(store.save(libraryWith('Should not land'))).rejects.toThrow(/damaged/i)
      for (const name of backupNames(directory)) {
        expect(readFileSync(join(directory, name), 'utf8')).toBe('{"version":1,"series":')
      }
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('treats parseable but invalid files as damage, not as a new empty library', () => {
    for (const text of ['{}', JSON.stringify({ version: 1, series: [{ id: 's1' }] })]) {
      const directory = temporaryDirectory()
      try {
        writeFileSync(join(directory, 'library.json'), text)
        const loaded = new LibraryStore(directory).load()
        expect(loaded.recovery?.blocked).toBe(true)
        expect(loaded.library.series).toHaveLength(0)
        // A whole library stays where it is until the person has chosen; anything else is put aside.
        expect(existsSync(join(directory, 'library.json'))).toBe(text !== '{}')
      } finally {
        rmSync(directory, { recursive: true, force: true })
      }
    }
  })

  it('starts a genuine first run empty without a recovery screen', () => {
    const directory = temporaryDirectory()
    try {
      const loaded = new LibraryStore(directory).load()
      expect(loaded.recovered).toBe(false)
      expect(loaded.recovery).toBeUndefined()
      expect(loaded.library.series).toHaveLength(0)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('refuses to replace a non-empty library with an empty one unless the renderer asks', async () => {
    const directory = temporaryDirectory()
    try {
      const store = new LibraryStore(directory)
      await store.save(libraryWith('Keep me'))
      await expect(store.save(emptyLibrary())).rejects.toBeInstanceOf(LibraryEmptySaveError)
      expect(readLibrary(store.file).series[0].title).toBe('Keep me')

      await store.save(emptyLibrary(), { allowEmpty: true })
      expect(readLibrary(store.file).series).toHaveLength(0)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('never saves a structurally invalid payload', async () => {
    const directory = temporaryDirectory()
    try {
      const store = new LibraryStore(directory)
      await store.save(libraryWith('Keep me'))
      const invalid = JSON.parse(JSON.stringify(libraryWith('Bad'))) as { series: { rootPath: unknown }[]; [key: string]: unknown }
      invalid.series[0].rootPath = 42
      await expect(store.save(invalid as unknown as Library)).rejects.toBeInstanceOf(LibraryValidationError)
      await expect(store.save({} as Library)).rejects.toBeInstanceOf(LibraryValidationError)
      expect(readLibrary(store.file).series[0].title).toBe('Keep me')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('keeps exactly three verified backup generations', async () => {
    const directory = temporaryDirectory()
    try {
      const store = new LibraryStore(directory, everySave)
      for (const title of ['First', 'Second', 'Third', 'Fourth']) await store.save(libraryWith(title))
      expect(backupNames(directory)).toEqual(['library.json.bak', 'library.json.bak2', 'library.json.bak3'])
      expect(readLibrary(`${store.file}.bak`).series[0].title).toBe('Third')
      expect(readLibrary(`${store.file}.bak2`).series[0].title).toBe('Second')
      expect(readLibrary(`${store.file}.bak3`).series[0].title).toBe('First')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('refuses an older generation when a newer copy is already on disk', async () => {
    const directory = temporaryDirectory()
    try {
      const first = new LibraryStore(directory)
      await first.save(libraryWith('First'))
      const stale = new LibraryStore(directory)
      stale.load()
      await first.save(libraryWith('Second'))

      await expect(stale.save(libraryWith('Stale'))).rejects.toBeInstanceOf(StaleGenerationError)
      expect(readLibrary(first.file).series[0].title).toBe('Second')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('supersedes an async write that is already past its backup stage', async () => {
    const directory = temporaryDirectory()
    try {
      let fired = false
      const store: LibraryStore = new LibraryStore(directory, {
        writeOptions: {
          beforeRename: () => {
            if (fired) return
            fired = true
            // Simulates the quit-time sync save arriving while the async
            // commit is between its backup and its rename.
            store.saveSync(libraryWith('Sync final', 9))
          }
        }
      })
      await store.save(libraryWith('Async old', 2))
      expect(fired).toBe(true)
      expect(readLibrary(store.file).series[0].title).toBe('Sync final')
      expect(readLibrary(store.file).progress.s1.page).toBe(9)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('fails the save (and keeps the old library) when the rename is denied', async () => {
    const directory = temporaryDirectory()
    try {
      let denyMainRename = false
      const store: LibraryStore = new LibraryStore(directory, {
        writeOptions: {
          io: {
            rename: (from, to) => {
              if (denyMainRename && to === store.file) throw fsError('EACCES')
              renameSync(from, to)
            }
          }
        }
      })
      await store.save(libraryWith('First'))
      denyMainRename = true
      await expect(store.save(libraryWith('Second'))).rejects.toThrow(/EACCES|access/i)
      expect(readLibrary(store.file).series[0].title).toBe('First')
      expect(readLibrary(`${store.file}.bak`).series[0].title).toBe('First')
      expect(readdirSync(directory).some((name) => name.endsWith('.tmp'))).toBe(false)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('fails the save when the required backup cannot be written', async () => {
    const directory = temporaryDirectory()
    try {
      let failBackup = false
      const store: LibraryStore = new LibraryStore(directory, {
        ...everySave,
        writeOptions: {
          io: {
            open: (path, flags) => {
              if (failBackup && path.startsWith(`${store.file}.bak`)) throw fsError('ENOSPC')
              return openSync(path, flags)
            }
          }
        }
      })
      await store.save(libraryWith('First'))
      await store.save(libraryWith('Second'))
      failBackup = true
      await expect(store.save(libraryWith('Third'))).rejects.toThrow(/ENOSPC|space/i)
      expect(readLibrary(store.file).series[0].title).toBe('Second')
      // The previously verified backup is still there, untouched.
      expect(readLibrary(`${store.file}.bak`).series[0].title).toBe('First')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('fails the save on ENOSPC while writing the new data and leaves the main file intact', async () => {
    const directory = temporaryDirectory()
    try {
      let diskFull = false
      const store: LibraryStore = new LibraryStore(directory, {
        writeOptions: {
          io: {
            write: (fd, text) => {
              if (diskFull) throw fsError('ENOSPC')
              writeFileSync(fd, text, 'utf8')
            }
          }
        }
      })
      await store.save(libraryWith('First'))
      diskFull = true
      await expect(store.save(libraryWith('Second'))).rejects.toThrow(/ENOSPC|space/i)
      expect(readLibrary(store.file).series[0].title).toBe('First')
      expect(readdirSync(directory).some((name) => name.endsWith('.tmp'))).toBe(false)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('preserves every damaged file in a dated folder when the user starts empty', async () => {
    const directory = temporaryDirectory()
    try {
      const store = new LibraryStore(directory)
      writeFileSync(store.file, '{"version":1,"series":')
      writeFileSync(`${store.file}.bak`, 'not a library either')
      const loaded = store.load()
      expect(loaded.recovery?.blocked).toBe(true)

      const folder = store.startEmpty()
      expect(existsSync(folder)).toBe(true)
      const kept = readdirSync(folder)
      expect(kept.some((name) => name.includes('.corrupt-'))).toBe(true)
      expect(kept).toContain('library.json.bak')

      const fresh = store.load()
      expect(fresh.recovery).toBeUndefined()
      expect(fresh.library.series).toHaveLength(0)
      await store.save(libraryWith('After recovery'))
      expect(readLibrary(store.file).series[0].title).toBe('After recovery')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('saves edition folders with the series and loads libraries without them', async () => {
    const directory = temporaryDirectory()
    try {
      const store = new LibraryStore(directory)
      const library = libraryWith('Editions')
      library.series[0].editions = [{ name: 'Color', path: 'D:\\Editions\\Color' }]
      await store.save(library)

      const saved = readLibrary(store.file)
      expect(saved.series[0].editions).toEqual([{ name: 'Color', path: 'D:\\Editions\\Color' }])
      expect(store.load().library.series[0].editions).toEqual([{ name: 'Color', path: 'D:\\Editions\\Color' }])

      // An older library without editions is still valid.
      await store.save(libraryWith('No editions'))
      expect(store.load().library.series[0].editions).toBeUndefined()
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})

it('new chapters and what is known of followed works are kept; anything odd among them is dropped', () => {
  const followed = { sourceId: 'hazelwood', url: 'https://hazelwood-old.example/manga/a/', title: 'A', thumbnail: null, followedAt: 5 }
  const entry = { sourceId: 'hazelwood', work: followed.url, workTitle: 'A', thumbnail: null, url: `${followed.url}2/`, title: 'Chapter 2', seenAt: Date.now() }
  const library = normalizeLibrary({
    version: 1, series: [],
    followed: [{ ...followed, seen: ['abc1', 5, '../x'], checkedAt: 7, completed: 'yes', kind: 'novel' }, { ...followed, url: `${followed.url}b/`, kind: 'radio' }],
    news: [entry, { ...entry, url: 'file:///c:/x' }, { ...entry, url: `${followed.url}3/`, opened: true, strange: 1 }, null, 'x']
  })
  expect(library.followed).toEqual([{ ...followed, seen: ['abc1'], checkedAt: 7, kind: 'novel' }, { ...followed, url: `${followed.url}b/` }])
  expect(library.news.map((item) => [item.title, item.opened])).toEqual([['Chapter 2', undefined], ['Chapter 2', true]])
  expect(library.news[1]).not.toHaveProperty('strange')
  // A library from before opens unchanged.
  expect(normalizeLibrary({ version: 1, series: [], followed: [followed] })).toMatchObject({ followed: [followed], news: [] })
})
