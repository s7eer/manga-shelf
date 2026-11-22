import { existsSync, promises as fsp, renameSync } from 'node:fs'
import { join } from 'node:path'
import { emptyLibrary, type Bookmark, type Chapter, type ChapterKind, type Library, type Series, type Variant } from '../shared/types'
import {
  isMissingError,
  readTextWithRetry,
  writeTextDurably,
  writeTextDurablySync
} from './fs-safe'

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const str = (value: unknown, fallback = ''): string => (typeof value === 'string' ? value : fallback)
const num = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined
const numList = (value: unknown): number[] | undefined =>
  Array.isArray(value) ? value.filter((n): n is number => typeof n === 'number' && Number.isFinite(n)) : undefined

/** Only non-PDF kinds are stored; a missing kind means 'pdf' (older libraries). */
const kindField = (value: unknown): { kind?: ChapterKind } =>
  value === 'zip' || value === 'images' ? { kind: value } : {}

function normalizeVariant(raw: unknown): Variant | null {
  if (!isObject(raw) || typeof raw.name !== 'string' || typeof raw.file !== 'string') return null
  return {
    name: raw.name,
    file: raw.file,
    ...kindField(raw.kind),
    pageCount: num(raw.pageCount),
    widePages: numList(raw.widePages),
    ...(typeof raw.absolutePath === 'string' && raw.absolutePath ? { absolutePath: raw.absolutePath } : {})
  }
}

function normalizeChapter(raw: unknown): Chapter | null {
  if (!isObject(raw) || typeof raw.key !== 'string' || typeof raw.file !== 'string') return null
  return {
    key: raw.key,
    number: num(raw.number) ?? Number.NaN,
    label: str(raw.label, raw.key),
    file: raw.file,
    ...kindField(raw.kind),
    variants: Array.isArray(raw.variants) ? raw.variants.map(normalizeVariant).filter((v): v is Variant => !!v) : [],
    pageCount: num(raw.pageCount),
    widePages: numList(raw.widePages)
  }
}

function normalizeSeries(raw: unknown): Series | null {
  if (!isObject(raw) || typeof raw.id !== 'string' || typeof raw.rootPath !== 'string') return null
  return {
    id: raw.id,
    title: str(raw.title, 'Untitled'),
    rootPath: raw.rootPath,
    volumeMap: numList(raw.volumeMap) ?? null,
    spreadOffset: raw.spreadOffset === true,
    readingDirection: raw.readingDirection === 'ltr' ? 'ltr' : 'rtl',
    chapters: Array.isArray(raw.chapters) ? raw.chapters.map(normalizeChapter).filter((c): c is Chapter => !!c) : [],
    addedAt: num(raw.addedAt) ?? Date.now(),
    preferredVariants: isObject(raw.preferredVariants)
      ? Object.fromEntries(Object.entries(raw.preferredVariants).filter((e): e is [string, string] => typeof e[1] === 'string'))
      : undefined,
    customCovers: isObject(raw.customCovers)
      ? Object.fromEntries(Object.entries(raw.customCovers).filter((e): e is [string, string] => /^\d+$/.test(e[0]) && typeof e[1] === 'string'))
      : undefined
  }
}

/** Drop malformed bookmarks; a missing createdAt becomes 0 so old entries sort first. */
function normalizeBookmark(raw: unknown): Bookmark | null {
  if (!isObject(raw)) return null
  if (typeof raw.id !== 'string' || raw.id === '') return null
  if (typeof raw.chapterKey !== 'string' || raw.chapterKey === '') return null
  const page = num(raw.page)
  if (page === undefined || page < 1) return null
  return {
    id: raw.id,
    chapterKey: raw.chapterKey,
    page: Math.round(page),
    variant: typeof raw.variant === 'string' && raw.variant !== '' ? raw.variant : null,
    createdAt: num(raw.createdAt) ?? 0
  }
}

/** Accept anything and return a well-formed Library. JSON turns NaN into null; restore it. */
export function normalizeLibrary(raw: unknown): Library {
  const library = emptyLibrary()
  if (!isObject(raw)) return library
  if (Array.isArray(raw.series)) library.series = raw.series.map(normalizeSeries).filter((s): s is Series => !!s)
  if (isObject(raw.progress)) {
    for (const [id, value] of Object.entries(raw.progress)) {
      if (!isObject(value) || typeof value.chapterKey !== 'string') continue
      library.progress[id] = {
        chapterKey: value.chapterKey,
        page: Math.max(1, Math.round(num(value.page) ?? 1)),
        variant: typeof value.variant === 'string' ? value.variant : null,
        updatedAt: num(value.updatedAt) ?? 0
      }
    }
  }
  if (isObject(raw.read)) {
    for (const [id, keys] of Object.entries(raw.read)) {
      if (Array.isArray(keys)) library.read[id] = keys.filter((k): k is string => typeof k === 'string')
    }
  }
  if (isObject(raw.bookmarks)) {
    for (const [id, list] of Object.entries(raw.bookmarks)) {
      if (!Array.isArray(list)) continue
      const bookmarks = list.map(normalizeBookmark).filter((b): b is Bookmark => !!b)
      if (bookmarks.length) library.bookmarks[id] = bookmarks
    }
  }
  if (isObject(raw.readerPrefs)) {
    const prefs = raw.readerPrefs
    if (prefs.mode === 'spread' || prefs.mode === 'single' || prefs.mode === 'vertical') library.readerPrefs.mode = prefs.mode
    if (prefs.fit === 'height' || prefs.fit === 'width' || prefs.fit === 'original') library.readerPrefs.fit = prefs.fit
    const zoom = num(prefs.zoom)
    if (zoom && zoom >= 0.25 && zoom <= 5) library.readerPrefs.zoom = zoom
  }
  return library
}

export interface LoadedLibrary {
  library: Library
  /** True when library.json was unreadable and the .bak copy was used. */
  recovered: boolean
  /** A short, non-blocking message for the window. */
  notice?: string
}

/**
 * library.json could not be read (locked, permissions, I/O) but it was not
 * corrupt. The renderer must not save an empty library over it; it shows a
 * "try again" screen instead.
 */
export class LibraryUnreadableError extends Error {
  constructor(readonly cause?: unknown) {
    super('Your library could not be read, so it has not been changed. Close any program using it, then try again.')
    this.name = 'LibraryUnreadableError'
  }
}

export interface LibraryStoreOptions {
  /** Test seam: replace the synchronous text read (defaults to fs.readFileSync). */
  readText?: (path: string) => string
  /** Test seam: replace the pause between read retries. */
  wait?: (ms: number) => void
}

/** library.json in userData, written atomically with a .bak of the previous good copy. */
export class LibraryStore {
  readonly file: string
  private queue: Promise<void> = Promise.resolve()
  /** Increments on every save, including saveSync; older async writes are abandoned. */
  private writeSequence = 0

  constructor(directory: string, private readonly options: LibraryStoreOptions = {}) {
    this.file = join(directory, 'library.json')
  }

  private read(path: string): string {
    return readTextWithRetry(path, { read: this.options.readText, wait: this.options.wait })
  }

  load(): LoadedLibrary {
    let mainText: string | undefined
    try {
      mainText = this.read(this.file)
    } catch (error) {
      // A missing file is a normal first run. Anything else (EBUSY, EPERM,
      // EACCES, EIO) is treated as "temporarily unavailable", never corruption.
      if (!isMissingError(error) || existsSync(this.file)) throw new LibraryUnreadableError(error)
      mainText = undefined
    }

    if (mainText !== undefined && mainText.trim() !== '') {
      try {
        return { library: normalizeLibrary(JSON.parse(mainText)), recovered: false }
      } catch {
        // Real parse failure: keep the damaged file, then try the previous copy.
        const aside = this.quarantine()
        const backup = this.loadBackup()
        if (backup) {
          this.restore(backup.text)
          return {
            library: backup.library,
            recovered: true,
            notice: 'Your library was recovered from a backup after a save problem.'
          }
        }
        return {
          library: emptyLibrary(),
          recovered: false,
          notice: aside
            ? 'Your library file was damaged, so Manga Shelf started with an empty shelf. A copy of the damaged file was kept.'
            : 'Your library file was damaged, so Manga Shelf started with an empty shelf.'
        }
      }
    }

    // Missing or zero-length main file (a power cut can leave it empty).
    if (mainText !== undefined) this.quarantine()
    const backup = this.loadBackup()
    if (backup) {
      this.restore(backup.text)
      return {
        library: backup.library,
        recovered: true,
        notice: 'Your library was recovered from a backup after a save problem.'
      }
    }
    return { library: emptyLibrary(), recovered: false }
  }

  /** Move a file we know is unparsable aside. Throws (blocking saves) if it cannot. */
  private quarantine(): string | null {
    const aside = `${this.file}.corrupt-${Date.now()}`
    try {
      renameSync(this.file, aside)
      return aside
    } catch (error) {
      if (isMissingError(error)) return null
      throw new LibraryUnreadableError(error)
    }
  }

  private loadBackup(): { library: Library; text: string } | null {
    let text: string
    try {
      text = this.read(`${this.file}.bak`)
    } catch (error) {
      if (isMissingError(error)) return null
      throw new LibraryUnreadableError(error)
    }
    if (!text.trim()) return null
    try {
      return { library: normalizeLibrary(JSON.parse(text)), text }
    } catch {
      return null
    }
  }

  private restore(text: string): void {
    try {
      writeTextDurablySync(this.file, text, { backup: false })
    } catch (error) {
      // The library is in memory and the .bak is still there; the next save retries.
      console.error('Could not restore library.json from its backup', error)
    }
  }

  save(library: Library): Promise<void> {
    const text = JSON.stringify(normalizeLibrary(library), null, 1)
    const sequence = ++this.writeSequence
    const run = async () => {
      if (sequence !== this.writeSequence) return
      await writeTextDurably(this.file, text, { shouldWrite: () => sequence === this.writeSequence })
    }
    this.queue = this.queue.then(run, run)
    return this.queue
  }

  saveSync(library: Library): void {
    const text = JSON.stringify(normalizeLibrary(library), null, 1)
    // A sync save is the newest state; any in-flight async save must not finish after it.
    const sequence = ++this.writeSequence
    writeTextDurablySync(this.file, text, { shouldWrite: () => sequence === this.writeSequence })
  }
}

/** True when a directory exists and can be opened (used to mark disconnected series). */
export async function directoryExists(path: string, timeoutMs = 5000): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined
  try {
    const stat = await Promise.race([
      fsp.stat(path),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Folder check timed out')), timeoutMs)
      })
    ])
    return stat.isDirectory()
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}
