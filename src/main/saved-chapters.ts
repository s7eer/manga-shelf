/**
 * Which chapters of works on sites are on disk. A downloaded chapter is an
 * ordinary folder of pictures with a small hidden file (`NOTE`) that says where it
 * came from, so the link survives when the folder is moved to another PC. The list
 * in userData finds a chapter by its address without reading every folder.
 *
 * The reader asks for a site's chapter as always; when it is here, its pages and
 * pictures come from the folder, with or without a connection.
 */
import { promises as fsp } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { isSourceId, type SavedChapter, type SourceId } from '../shared/sources'
import { movedUrl } from '../shared/site-moves'
import { isPageName, sortPageNames } from '../shared/scan-rules'
import { drives, type Drives } from './drives'
import { isBlankFile } from './flushed'
import { KeptFile } from './kept-file'
import { pictureFileSize } from './pages'
import { PICTURE_TYPES, pictureKind } from './picture-kind'

/** The hidden file in a downloaded chapter's folder. */
export const NOTE = '.manga-shelf.json'
/** Chapters whose picture addresses are kept in memory: the open one, the next, and a few more. */
const OPEN_CHAPTERS = 6
/** So many chapters are looked for to see whether a folder is the one they were saved in. Some of them may have been deleted. */
const ENOUGH = 40
/** What is learned from the notes in folders comes many at a time, and is written together. */
const LEARNED_MS = 1000

export interface ChapterNote {
  version: 1
  sourceId: SourceId
  workUrl: string
  workTitle: string
  chapterUrl: string
  chapterTitle: string
  /** The number its site gives it, null for one without. Notes up to version 1.9.5 do not say it. */
  number?: number | null
  /** The pages' addresses on the site, in order: page 1 is the first file. */
  pages: string[]
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isAddress = (value: unknown): value is string => typeof value === 'string' && /^https?:\/\//i.test(value) && value.length <= 4000

const bare = (folder: string): string => folder.replace(/[\\/]+$/, '')
const isIn = (path: string, folder: string): boolean => path.toLowerCase().startsWith(`${bare(folder)}\\`.toLowerCase())
/** Where something that lay in one folder lies in the other. */
const moved = (path: string, before: string, now: string): string => join(now, path.slice(bare(before).length + 1))

const isFolder = (path: string): Promise<boolean> => fsp.stat(path).then((stat) => stat.isDirectory(), () => false)
/** Which of many folders are there: the folder they lie in is read once, instead of asking for each of a thousand chapters. */
function folderCheck(): (path: string) => Promise<boolean> {
  const read = new Map<string, Promise<ReadonlySet<string> | null>>()
  return async (path) => {
    const place = dirname(path)
    const names = read.get(place.toLowerCase()) ?? fsp.readdir(place, { withFileTypes: true })
      .then((list) => new Set(list.flatMap((entry) => (entry.isDirectory() || entry.isSymbolicLink() ? [entry.name.toLowerCase()] : []))), () => null)
    read.set(place.toLowerCase(), names)
    return (await names)?.has(basename(path).toLowerCase()) ?? isFolder(path)
  }
}
const pathOf = (url: string): string => { try { const at = new URL(url); return at.pathname + at.search } catch { return url } }

/** The note in a chapter folder; null when there is none, or not one of ours. */
export async function readNote(folder: string): Promise<ChapterNote | null> {
  try {
    const raw: unknown = JSON.parse(await fsp.readFile(join(folder, NOTE), 'utf8'))
    if (!isObject(raw) || !isSourceId(raw.sourceId) || !isAddress(raw.workUrl) || !isAddress(raw.chapterUrl) || !Array.isArray(raw.pages)) return null
    const text = (value: unknown): string => (typeof value === 'string' ? value : '')
    return {
      version: 1, sourceId: raw.sourceId, workUrl: raw.workUrl, workTitle: text(raw.workTitle),
      chapterUrl: raw.chapterUrl, chapterTitle: text(raw.chapterTitle), pages: raw.pages.filter(isAddress),
      ...(raw.number === null || (typeof raw.number === 'number' && Number.isFinite(raw.number)) ? { number: raw.number } : {})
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

/** The entries of a list out of its file; what is not whole is left out. Null when it is no such list. */
export function readSavedList(raw: unknown): SavedChapter[] | null {
  if (!isObject(raw) || !Array.isArray(raw.chapters)) return null
  return raw.chapters.flatMap((entry): SavedChapter[] => {
    if (!isObject(entry) || !isSourceId(entry.sourceId) || !isAddress(entry.workUrl) || !isAddress(entry.chapterUrl)) return []
    if (entry.folder !== null && (typeof entry.folder !== 'string' || !entry.folder)) return []
    return [{
      sourceId: entry.sourceId, workUrl: entry.workUrl, chapterUrl: entry.chapterUrl, folder: entry.folder,
      ...(typeof entry.better === 'string' && entry.better ? { better: entry.better } : {}),
      ...(entry.joined === true ? { joined: true as const } : {}),
      ...(typeof entry.pageCount === 'number' && entry.pageCount > 0 ? { pageCount: entry.pageCount } : {}),
      ...(entry.torn === true ? { torn: true as const } : {}),
      ...(isAddress(entry.noted) ? { noted: entry.noted } : {})
    }]
  })
}

interface OpenChapter {
  url: string
  pages: string[]
}

export class SavedChapters {
  private readonly kept: KeptFile
  private saving: NodeJS.Timeout | undefined
  private readonly entries = new Map<string, SavedChapter>()
  /** The same entries by their folder. */
  private readonly byFolder = new Map<string, SavedChapter>()
  /** Which chapter each folder is, as the library says it. */
  private readonly vouched = new Map<string, Pick<SavedChapter, 'sourceId' | 'workUrl' | 'chapterUrl'>>()
  private open: OpenChapter[] = []
  /** Picture address → file, for the chapters in `open`. */
  private readonly pictures = new Map<string, string>()
  /** Where a page of a site is now: the note in a folder has the address of the day its chapter was saved (SiteManager.today). */
  today = (_sourceId: SourceId, url: string): string => url

  constructor(directory: string, private readonly places: Pick<Drives, 'isThere'> = drives) {
    this.kept = new KeptFile(join(directory, 'saved-chapters.json'), (raw) => readSavedList(raw) !== null)
    for (const entry of readSavedList(this.kept.readAtStart().raw) ?? []) this.put(entry)
  }

  /**
   * The list of a backup. `to` says where a folder of it is on this PC, or null; only what is here is taken over. A folder
   * that is known stays what it is: its work may be read on another site by now.
   */
  bringIn(raw: unknown, to: (folder: string) => string | null): void {
    const before = this.entries.size
    for (const { better, ...entry } of readSavedList(raw) ?? []) {
      const folder = entry.folder && !this.entries.has(entry.chapterUrl) ? to(entry.folder) : null
      if (!folder || this.of(folder)) continue
      const upscaled = better && to(better)
      this.put({ ...entry, folder, ...(upscaled ? { better: upscaled } : {}) })
    }
    if (this.entries.size > before) this.save()
  }

  private put(entry: SavedChapter): void {
    const old = this.entries.get(entry.chapterUrl)
    if (old?.folder) this.byFolder.delete(old.folder.toLowerCase())
    this.entries.set(entry.chapterUrl, entry)
    if (entry.folder) this.byFolder.set(entry.folder.toLowerCase(), entry)
  }

  private save(): void {
    clearTimeout(this.saving)
    this.saving = undefined
    try {
      this.kept.write({ version: 1, chapters: [...this.entries.values()] })
    } catch (error) {
      // The notes in the folders still know; only finding them takes longer.
      console.error('The list of saved chapters could not be written', error)
    }
  }

  /** For what can be found again: many at once are written once. */
  private saveSoon(): void {
    this.saving ??= setTimeout(() => this.save(), LEARNED_MS)
    this.saving.unref()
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

  /** Is it on disk now, with all its pages? (A novel's chapter has no folder: its text says so itself, see novel/site-texts.ts.) */
  async isHere(chapterUrl: string): Promise<boolean> {
    const { folder, torn } = this.entries.get(chapterUrl) ?? {}
    return !!folder && !torn && await this.places.isThere(folder) && await isFolder(folder)
  }

  /** What is on disk now, of one work or of all. Folders that were deleted are left out, and chapters that lost pages, so that they can be downloaded again. */
  async list(workUrl?: string): Promise<SavedChapter[]> {
    return (await this.known(workUrl)).filter((entry) => !entry.away)
  }

  /**
   * The same, together with the chapters that are only `away`: their drive is not plugged in, or the folder for downloads
   * was moved. A chapter counts as deleted only where the folder is there that held the folder of its work. Each drive is
   * asked once (drives.ts), and nothing on it is touched before it has answered.
   */
  async known(workUrl?: string): Promise<SavedChapter[]> {
    const asked = new Map<string, Promise<boolean>>()
    const isPlaceThere = (folder: string): Promise<boolean> => {
      const place = dirname(dirname(folder))
      const key = place.toLowerCase()
      const answer = asked.get(key) ?? this.places.isThere(place).then((there) => there && isFolder(place))
      asked.set(key, answer)
      return answer
    }
    const isHere = folderCheck()
    const wanted = [...this.entries.values()].filter((entry) => !entry.torn && (!workUrl || entry.workUrl === workUrl))
    const known = await Promise.all(wanted.map(async (entry): Promise<SavedChapter | null> => {
      if (entry.folder === null) return entry
      if (!(await isPlaceThere(entry.folder))) return { ...entry, away: true }
      return await isHere(entry.folder) ? entry : null
    }))
    return known.filter((entry) => entry !== null)
  }

  /** The chapter folders inside this one, wherever they were saved from. */
  inside(folder: string): string[] {
    return [...this.byFolder.values()].flatMap(({ folder: at }) => (at && isIn(at, folder) ? [at] : []))
  }

  /**
   * Is `now` the folder that was at `before`, moved with everything in it? Then the very same chapters lie in it at the same
   * places. Another folder the app saved in once, or a copy of a part of it, is not taken for it. A chapter that joined a work
   * of files has no note, so its names and the number of its pages have to do, unless only the notes count (`byNotes`).
   */
  async isMoved(before: string, now: string, byNotes = false): Promise<boolean> {
    for (const path of this.inside(before).slice(-ENOUGH)) {
      const at = moved(path, before, now)
      const { chapterUrl, noted = chapterUrl, joined, pageCount } = this.of(path)!
      const note = await readNote(at)
      if (note) return pathOf(note.chapterUrl) === pathOf(noted)
      if (!byNotes && joined && pageCount && (await fsp.readdir(at).catch(() => [])).filter(isPageName).length === pageCount) return true
    }
    return false
  }

  /** Works that were copied or moved into this folder one by one, and whose old folders are gone or cannot be reached: where each was, and where it is. */
  async movedInto(now: string): Promise<[from: string, to: string][]> {
    const found: [string, string][] = []
    if (!(await this.places.isThere(now))) return found
    const works = new Set([...this.byFolder.values()].flatMap(({ folder }) => (folder && !isIn(folder, now) ? [dirname(folder)] : [])))
    for (const from of works) {
      const to = join(now, basename(from))
      if (await isFolder(to) && !(await this.places.isThere(from) && await isFolder(from)) && await this.isMoved(from, to)) found.push([from, to])
    }
    return found
  }

  /**
   * The folder for downloads lies elsewhere now: so do its chapters, also those without a note, and their enlarged pages. Answers
   * with the ones that were not brought along: they stay where they were, for their drive may only be unplugged.
   */
  async follow(before: string, now: string): Promise<string[]> {
    const isHere = folderCheck()
    const left: string[] = []
    for (const path of this.inside(before)) {
      const at = moved(path, before, now)
      const entry = await isHere(at) ? this.of(path) : undefined
      if (!entry) { left.push(path); continue }
      const { better, ...plain } = entry
      this.close(entry.chapterUrl)
      this.put({ ...plain, folder: at, ...(better ? { better: isIn(better, before) ? moved(better, before, now) : better } : {}) })
    }
    this.save()
    return left
  }

  /** Folders of this name in the download folder hold chapters of another work. */
  otherWorkIn(seriesFolder: string, workUrl: string): boolean {
    const inside = `${seriesFolder.toLowerCase()}\\`
    return [...this.entries.values()].some((entry) => entry.workUrl !== workUrl && entry.folder?.toLowerCase().startsWith(inside))
  }

  /** A folder with a note that the list does not know (another PC, a new userData): learn it. A second copy of a chapter answers with the first one. */
  async learn(folder: string): Promise<SavedChapter | null> {
    const known = this.of(folder)
    if (known) return known
    const note = await readNote(folder)
    if (!note) return null
    // After a move to another site the note still has the former address, and the library the one of today.
    const { sourceId, workUrl, chapterUrl } = this.vouched.get(folder.toLowerCase()) ?? { sourceId: note.sourceId, workUrl: this.today(note.sourceId, note.workUrl), chapterUrl: this.today(note.sourceId, note.chapterUrl) }
    const first = this.entries.get(chapterUrl) ?? [...this.entries.values()].find((entry) => entry.noted === note.chapterUrl)
    if (first?.folder && await this.places.isThere(first.folder) && (await fsp.stat(first.folder).catch(() => null))?.isDirectory()) return first
    const entry = { sourceId, workUrl, chapterUrl, folder, ...(chapterUrl !== note.chapterUrl ? { noted: note.chapterUrl } : {}) }
    this.put(entry)
    this.close(entry.chapterUrl)
    this.saveSoon()
    return entry
  }

  /** The pages of a saved chapter as the site names them, or null when it is not here (whole). */
  async pages(chapterUrl: string): Promise<string[] | null> {
    const opened = this.open.find((chapter) => chapter.url === chapterUrl)
    const entry = this.entries.get(chapterUrl)
    if (!entry?.folder) return null
    const { folder, better, joined, pageCount, torn } = entry
    if (!(await this.places.isThere(folder))) return null
    const filesIn = (path: string): Promise<string[] | null> =>
      fsp.readdir(path).then((names) => sortPageNames(names.filter(isPageName), (name) => name).map((name) => join(path, name))).catch(() => null)
    let files = await filesIn(folder)
    if (!files?.length) return null
    const note = await readNote(folder)
    // A chapter in a folder series has no note, and its pages have no addresses but these.
    const pages = note ? note.pages : joined ? files.map((_, index) => `${chapterUrl}#${index + 1}`) : []
    // Pages were taken out, or the note is gone: the site is asked instead. (The site may have moved: its host does not count.)
    if (pages.length !== files.length || !(note ? this.isAbout(note.chapterUrl, entry, folder) : files.length === (pageCount ?? files.length))) return null
    const upscaled = better && await this.places.isThere(better) ? await filesIn(better) : null
    // Only when every page is there: it may have been deleted, or some pages failed.
    if (upscaled?.length === files.length) files = upscaled
    // Nothing of it is left: its site is asked. A chapter that lost some of its pages is still read from here.
    if (torn && (await Promise.all(files.map(isBlankFile))).every(Boolean)) return null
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
      if (kind) return { bytes, contentType: PICTURE_TYPES[kind] }
      return await this.tear(url, file) ? await this.picture(url) : null
    } catch {
      return null
    }
  }

  /**
   * A page is no picture any more, as after a power cut. A damaged upscaled edition gives way to the pages it was made
   * from (true). Otherwise the chapter does not count as saved until it was downloaded again.
   */
  private async tear(picture: string, file: string): Promise<boolean> {
    const url = this.open.find(({ pages }) => pages.includes(picture))?.url ?? ''
    const entry = this.entries.get(url)
    if (!entry || entry.torn) return false
    const { better, ...plain } = entry
    const wasBetter = !!better && dirname(file) === better
    this.put(wasBetter ? plain : { ...entry, torn: true })
    this.save()
    return wasBetter && !!(await this.pages(url))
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

  /** A chapter under another address, or of another page of its work. Its folder stays as it is, so the address in its note is remembered. */
  private rename(entry: SavedChapter, to: { sourceId: SourceId; url: string }, chapterUrl: string): void {
    const { noted = entry.chapterUrl, ...rest } = entry
    const folder = entry.folder?.toLowerCase()
    if (folder && this.vouched.get(folder)?.chapterUrl === entry.chapterUrl) this.vouched.set(folder, { sourceId: to.sourceId, workUrl: to.url, chapterUrl })
    this.close(entry.chapterUrl)
    this.entries.delete(entry.chapterUrl)
    this.put({ ...rest, sourceId: to.sourceId, workUrl: to.url, chapterUrl, ...(noted !== chapterUrl ? { noted } : {}) })
  }

  /**
   * The work is read on another site from now on, and these are its chapters: address here, address there. One that was
   * saved from that site already keeps its place, and ours its address. Answers the way back.
   */
  moveTo(to: { sourceId: SourceId; url: string }, chapters: Iterable<readonly [from: string, to: string]>): [from: string, to: string][] {
    const moved: [string, string][] = []
    for (const [from, wanted] of chapters) {
      const entry = this.entries.get(from)
      if (!entry) continue
      const target = wanted !== from && this.entries.has(wanted) ? from : wanted
      this.rename(entry, to, target)
      moved.push([target, from])
    }
    if (moved.length) this.save()
    return moved
  }

  /**
   * The library says which chapter a folder is. The two can differ when an older copy of the library was put in place
   * after a work went to another site, or when the app was closed at that very moment.
   */
  agree(works: Iterable<{ sourceId: SourceId; url: string; chapters: Iterable<{ file: string; folder?: string }> }>): void {
    let changed = false
    const follow = (entry: SavedChapter | undefined, work: { sourceId: SourceId; url: string }, file: string): void => {
      if (!entry || (entry.chapterUrl === file && entry.workUrl === work.url) || (entry.chapterUrl !== file && this.entries.has(file))) return
      this.rename(entry, work, file)
      changed = true
    }
    const before = new Map([...this.entries.values()].flatMap((entry) => (entry.noted ? [[entry.noted, entry]] : [])))
    this.vouched.clear()
    for (const work of works) for (const { file, folder } of work.chapters) {
      if (folder) {
        this.vouched.set(folder.toLowerCase(), { sourceId: work.sourceId, workUrl: work.url, chapterUrl: file })
        follow(this.of(folder), work, file)
      }
      // It is known here by the address it had before.
      else if (!this.entries.has(file)) follow(before.get(file), work, file)
    }
    if (changed) this.save()
  }

  /** Is the note in a folder about this chapter? A work that went to another site has the former address in it. */
  private isAbout(noted: string, entry: SavedChapter, folder: string): boolean {
    if (pathOf(noted) === pathOf(entry.noted ?? entry.chapterUrl)) return true
    // Version 1.9.5 does not keep the former address, but it keeps the library, and that says which chapter the folder is.
    if (this.vouched.get(folder.toLowerCase())?.chapterUrl !== entry.chapterUrl || this.of(folder) !== entry) return false
    this.put({ ...entry, noted })
    this.save()
    return true
  }

  /** The site has another address now: its chapters go along. */
  move(sourceId: string, baseUrl: string, former?: readonly string[]): void {
    let isChanged = false
    for (const entry of [...this.entries.values()]) {
      const chapterUrl = movedUrl(entry.chapterUrl, baseUrl, former)
      // Saved from both addresses, the one from the new address is the one that is read.
      if (entry.sourceId !== sourceId || chapterUrl === entry.chapterUrl || this.entries.has(chapterUrl)) continue
      this.rename(entry, { sourceId: entry.sourceId, url: movedUrl(entry.workUrl, baseUrl, former) }, chapterUrl)
      isChanged = true
    }
    if (isChanged) this.save()
  }
}
