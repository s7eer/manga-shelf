/**
 * Which chapters of works on sites are on disk. A downloaded chapter is an
 * ordinary folder of pictures with a small hidden file (`NOTE`) that says where it
 * came from, so the link survives when the folder is moved to another PC. The list
 * in userData finds a chapter by its address without reading every folder.
 *
 * The reader asks for a site's chapter as always; when it is here, its pages and
 * pictures come from the folder, with or without a connection.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, promises as fsp } from 'node:fs'
import { dirname, join } from 'node:path'
import { isSourceId, type SavedChapter, type SourceId } from '../shared/sources'
import { isPageName, sortPageNames } from '../shared/scan-rules'
import { pictureFileSize } from './pages'
import { PICTURE_TYPES, pictureKind } from './picture-kind'

/** The hidden file in a downloaded chapter's folder. */
export const NOTE = '.manga-shelf.json'
/** Chapters whose picture addresses are kept in memory: the open one, the next, and a few more. */
const OPEN_CHAPTERS = 6

export interface ChapterNote {
  version: 1
  sourceId: SourceId
  workUrl: string
  workTitle: string
  chapterUrl: string
  chapterTitle: string
  /** The pages' addresses on the site, in order: page 1 is the first file. */
  pages: string[]
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isAddress = (value: unknown): value is string => typeof value === 'string' && /^https?:\/\//i.test(value) && value.length <= 4000

const pathOf = (url: string): string => { try { const at = new URL(url); return at.pathname + at.search } catch { return url } }

/** The note in a chapter folder; null when there is none, or not one of ours. */
export async function readNote(folder: string): Promise<ChapterNote | null> {
  try {
    const raw: unknown = JSON.parse(await fsp.readFile(join(folder, NOTE), 'utf8'))
    if (!isObject(raw) || !isSourceId(raw.sourceId) || !isAddress(raw.workUrl) || !isAddress(raw.chapterUrl) || !Array.isArray(raw.pages)) return null
    const text = (value: unknown): string => (typeof value === 'string' ? value : '')
    return {
      version: 1, sourceId: raw.sourceId, workUrl: raw.workUrl, workTitle: text(raw.workTitle),
      chapterUrl: raw.chapterUrl, chapterTitle: text(raw.chapterTitle), pages: raw.pages.filter(isAddress)
    }
  } catch {
    return null
  }
}

/** The page addresses of a chapter that is still being collected, whatever else its note says. */
export async function notedPages(folder: string): Promise<string[]> {
  try {
    const raw: unknown = JSON.parse(await fsp.readFile(join(folder, NOTE), 'utf8'))
    return isObject(raw) && Array.isArray(raw.pages) ? raw.pages.filter(isAddress) : []
  } catch {
    return []
  }
}

interface OpenChapter {
  url: string
  pages: string[]
}

export class SavedChapters {
  private readonly file: string
  private readonly entries = new Map<string, SavedChapter>()
  /** The same entries by their folder. */
  private readonly byFolder = new Map<string, SavedChapter>()
  private open: OpenChapter[] = []
  /** Picture address → file, for the chapters in `open`. */
  private readonly pictures = new Map<string, string>()

  constructor(directory: string) {
    this.file = join(directory, 'saved-chapters.json')
    for (const source of [this.file, `${this.file}.bak`]) if (this.load(source)) break
  }

  private load(file: string): boolean {
    try {
      const raw: unknown = JSON.parse(readFileSync(file, 'utf8'))
      if (!isObject(raw) || !Array.isArray(raw.chapters)) return false
      for (const entry of raw.chapters) {
        if (!isObject(entry) || !isSourceId(entry.sourceId) || !isAddress(entry.workUrl) || !isAddress(entry.chapterUrl)) continue
        if (entry.folder !== null && (typeof entry.folder !== 'string' || !entry.folder)) continue
        this.put({
          sourceId: entry.sourceId, workUrl: entry.workUrl, chapterUrl: entry.chapterUrl, folder: entry.folder,
          ...(typeof entry.better === 'string' && entry.better ? { better: entry.better } : {}),
          ...(entry.joined === true ? { joined: true as const } : {}),
          ...(typeof entry.pageCount === 'number' && entry.pageCount > 0 ? { pageCount: entry.pageCount } : {})
        })
      }
      return true
    } catch {
      return false
    }
  }

  private put(entry: SavedChapter): void {
    const old = this.entries.get(entry.chapterUrl)
    if (old?.folder) this.byFolder.delete(old.folder.toLowerCase())
    this.entries.set(entry.chapterUrl, entry)
    if (entry.folder) this.byFolder.set(entry.folder.toLowerCase(), entry)
  }

  private save(): void {
    try {
      mkdirSync(dirname(this.file), { recursive: true })
      const temp = `${this.file}.${process.pid}.tmp`
      writeFileSync(temp, JSON.stringify({ version: 1, chapters: [...this.entries.values()] }), 'utf8')
      if (existsSync(this.file)) renameSync(this.file, `${this.file}.bak`)
      renameSync(temp, this.file)
    } catch (error) {
      // The notes in the folders still know; only finding them takes longer.
      console.error('The list of saved chapters could not be written', error)
    }
  }

  add(entry: SavedChapter): void {
    this.put(entry)
    this.close(entry.chapterUrl)
    this.save()
  }

  /** Its pages were upscaled into this folder. */
  upscaled(chapterUrl: string, better: string): void {
    const entry = this.entries.get(chapterUrl)
    if (entry?.folder && entry.better !== better) this.add({ ...entry, better })
  }

  /** Is this folder one the app made for a chapter of a site? */
  of(folder: string): SavedChapter | undefined {
    return this.byFolder.get(folder.toLowerCase())
  }

  get(chapterUrl: string): SavedChapter | undefined {
    return this.entries.get(chapterUrl)
  }

  /** What is on disk now, of one work or of all. Folders that were deleted are left out, and forgotten. */
  async list(workUrl?: string): Promise<SavedChapter[]> {
    const wanted = [...this.entries.values()].filter((entry) => !workUrl || entry.workUrl === workUrl)
    // A drive that is away for a moment is no reason to forget its chapters.
    const here = await Promise.all(wanted.map(async (entry) => (entry.folder === null || (await fsp.stat(entry.folder).catch(() => null))?.isDirectory() ? entry : null)))
    return here.filter((entry): entry is SavedChapter => entry !== null)
  }

  /** Folders of this name in the download folder hold chapters of another work. */
  otherWorkIn(seriesFolder: string, workUrl: string): boolean {
    const inside = `${seriesFolder.toLowerCase()}\\`
    return [...this.entries.values()].some((entry) => entry.workUrl !== workUrl && entry.folder?.toLowerCase().startsWith(inside))
  }

  /** A folder with a note that the list does not know (another PC, a new userData): learn it. */
  async learn(folder: string): Promise<SavedChapter | null> {
    const known = this.of(folder)
    if (known) return known
    const note = await readNote(folder)
    if (!note) return null
    const entry = { sourceId: note.sourceId, workUrl: note.workUrl, chapterUrl: note.chapterUrl, folder }
    this.add(entry)
    return entry
  }

  /** The pages of a saved chapter as the site names them, or null when it is not here (whole). */
  async pages(chapterUrl: string): Promise<string[] | null> {
    const opened = this.open.find((chapter) => chapter.url === chapterUrl)
    const entry = this.entries.get(chapterUrl)
    if (!entry?.folder) return null
    const { folder, better, joined, pageCount } = entry
    const filesIn = (path: string): Promise<string[] | null> =>
      fsp.readdir(path).then((names) => sortPageNames(names.filter(isPageName), (name) => name).map((name) => join(path, name))).catch(() => null)
    let files = await filesIn(folder)
    if (!files?.length) return null
    const note = await readNote(folder)
    // A chapter in a folder series has no note, and its pages have no addresses but these.
    const pages = note ? note.pages : joined ? files.map((_, index) => `${chapterUrl}#${index + 1}`) : []
    // Pages were taken out, or the note is gone: the site is asked instead. (The site may have moved: its host does not count.)
    if (pages.length !== files.length || (note ? pathOf(note.chapterUrl) !== pathOf(chapterUrl) : files.length !== (pageCount ?? files.length))) return null
    const upscaled = better ? await filesIn(better) : null
    // Only when every page is there: it may have been deleted, or some pages failed.
    if (upscaled?.length === files.length) files = upscaled
    if (opened) this.close(chapterUrl)
    const paths = files
    pages.forEach((page, index) => this.pictures.set(page, paths[index]))
    this.open.push({ url: chapterUrl, pages })
    while (this.open.length > OPEN_CHAPTERS) this.close(this.open[0].url)
    return pages
  }

  /** Forget its pictures: it is not open any more, or about to be downloaded again. */
  close(chapterUrl: string): void {
    const at = this.open.findIndex((chapter) => chapter.url === chapterUrl)
    if (at < 0) return
    const [{ pages }] = this.open.splice(at, 1)
    const still = new Set(this.open.flatMap((chapter) => chapter.pages))
    for (const page of pages) if (!still.has(page)) this.pictures.delete(page)
  }

  /** A picture of a saved chapter that was opened, from its file. */
  async picture(url: string): Promise<{ bytes: Uint8Array; contentType: string } | null> {
    const file = this.pictures.get(url)
    if (!file) return null
    try {
      const bytes = new Uint8Array(await fsp.readFile(file))
      const kind = pictureKind(bytes)
      return kind ? { bytes, contentType: PICTURE_TYPES[kind] } : null
    } catch {
      return null
    }
  }

  /** True for the pictures of the saved chapters that were opened last: no site has to be asked for them. */
  has(url: string): boolean {
    return this.pictures.has(url)
  }

  /** How large such a picture is, so that its page has its shape before it is drawn. */
  async size(url: string): Promise<{ width: number; height: number } | null> {
    const file = this.pictures.get(url)
    return file ? pictureFileSize(file).catch(() => null) : null
  }

  /** The site has another address now: its chapters go along. */
  move(sourceId: string, baseUrl: string): void {
    const origin = new URL(baseUrl).origin
    const moved = (url: string): string => { const at = new URL(url); return `${origin}${at.pathname}${at.search}` }
    const mine = [...this.entries.values()].filter((entry) => entry.sourceId === sourceId)
    for (const entry of mine) {
      this.entries.delete(entry.chapterUrl)
      this.put({ ...entry, workUrl: moved(entry.workUrl), chapterUrl: moved(entry.chapterUrl) })
    }
    if (mine.length) this.save()
  }
}
