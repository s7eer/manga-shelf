import { existsSync, promises as fsp, readFileSync, renameSync, writeFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { emptyLibrary, type Bookmark, type Chapter, type ChapterKind, type Library, type Series, type Variant } from '../shared/types'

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

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** library.json in userData, written atomically (temp file + rename). */
export class LibraryStore {
  readonly file: string
  private queue: Promise<void> = Promise.resolve()

  constructor(directory: string) {
    this.file = join(directory, 'library.json')
  }

  load(): Library {
    if (!existsSync(this.file)) return emptyLibrary()
    try {
      return normalizeLibrary(JSON.parse(readFileSync(this.file, 'utf8')))
    } catch (error) {
      const aside = `${this.file}.corrupt-${Date.now()}`
      try { renameSync(this.file, aside) } catch { /* keep going with an empty library */ }
      console.error('library.json could not be read; moved to', aside, error)
      return emptyLibrary()
    }
  }

  save(library: Library): Promise<void> {
    const text = JSON.stringify(normalizeLibrary(library), null, 1)
    const run = async () => {
      const temp = `${this.file}.${process.pid}.tmp`
      await fsp.writeFile(temp, text, 'utf8')
      for (let attempt = 0; ; attempt++) {
        try {
          await fsp.rename(temp, this.file)
          return
        } catch (error) {
          // Windows can briefly lock the target (antivirus, indexer). Retry a few times.
          if (attempt >= 5) throw error
          await sleep(40 * (attempt + 1))
        }
      }
    }
    this.queue = this.queue.then(run, run)
    return this.queue
  }

  saveSync(library: Library): void {
    const text = JSON.stringify(normalizeLibrary(library), null, 1)
    const temp = `${this.file}.${process.pid}.sync.tmp`
    writeFileSync(temp, text, 'utf8')
    try {
      renameSync(temp, this.file)
    } catch (error) {
      try { unlinkSync(temp) } catch { /* ignore */ }
      throw error
    }
  }
}
