/**
 * Chapter download queue for web sources. Each job fetches the chapter's page
 * images through the source's connector and writes them as a plain image-folder
 * chapter: <root>/<Series>/<Chapter N - title>/001.jpg, …
 *
 * A chapter appears whole or not at all. Its pages are collected in a hidden
 * folder beside it (<Series>/.part-<job>), each one is checked to be a picture,
 * and only then the folder gets its name. A failed or interrupted download keeps
 * that folder, so trying again fetches only what is missing. A folder the app did
 * not make is never written into and never deleted.
 *
 * The queue lives in userData so the downloads list survives a restart; a job
 * that was running when the app closed goes on where it stopped. While a site is
 * silent its chapters wait, and go on by themselves (site-rests.ts). A power cut
 * takes what is not on the drive yet, so the queue and the pages are sent there
 * before they count (flushed.ts), and a page that was kept is looked at again.
 */
import { randomUUID } from 'node:crypto'
import { existsSync, promises as fsp } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { isSourceId, type SavedChapter, type SourceDownloadJobState, type SourceDownloadRequest, type SourceId } from '../shared/sources'
import { readChapterName } from '../shared/chapter-name'
import { safeFolderName } from '../shared/folder-name'
import { formatNumber, isPageName, parseDownloadChapterName } from '../shared/scan-rules'
import { textHash } from '../shared/text-hash'
import { movedUrl } from '../shared/site-moves'
import type { LookupErrorCode } from '../shared/online'
import { drives, makeFolder } from './drives'
import { flushFolder, isBlankFile, renamePatiently, writeFlushed } from './flushed'
import { errorCode } from './fs-safe'
import { KeptFile } from './kept-file'
import { classifyError, LookupError } from './lookup'
import { samePicture } from './page-lists'
import { fetchPages } from './page-round'
import { isWholePicture, PICTURE_ENDINGS, pictureKind, type PictureKind } from './picture-kind'
import { NOTE, notedPages, readNote, type ChapterNote, type SavedChapters } from './saved-chapters'
import { SiteRests, waitsFor, type WaitsFor } from './site-rests'
import { NoPicture } from './web-pictures'

/** Until version 1, pages were written straight into the chapter's own folder (see HalfChapter). */
const JOBS_VERSION = 2
/** Finished jobs kept in the list (what is on disk is known by saved-chapters.ts). Failed ones all stay, to be tried again. */
const MAX_DONE = 30
/** After this many chapters of a site failed one after the other for the same kind of reason, it is left alone. */
const PATIENCE = 3
const MAX_PAGES = 2000
/** Chapter pages download this many at a time; files keep their fixed names. */
const DOWNLOAD_CONCURRENCY = 4
/** A hidden folder that no list knows, and that nobody touched for this long, is a leftover. */
const LEFT_ALONE_MS = 24 * 60 * 60_000

export interface StoredSourceDownloadJob extends SourceDownloadJobState {
  /** Chapter URL on the site (dedupe key). */
  chapterUrl: string
  /** The site's chapter number; null for specials. */
  number: number | null
  /** Largest real chapter number of the work; specials get numbers above it. */
  maxRealNumber: number
  /** Number of the chapter a special comes after. */
  after?: number
  /** The hidden folder with the pages that arrived so far. */
  part?: string
  /** What version 1.9.3 left behind when this download failed or was interrupted. */
  half?: HalfChapter
  /** It failed because its site was gone or turned the app away, not because of the chapter. */
  siteTrouble?: true
}

/** A chapter that version 1.9.3 began to write into its own folder: how many pages it says it saved, and when it was at work. */
interface HalfChapter {
  pages: number
  from: number
  to: number
}

export interface SourceDownloadManagerOptions {
  /** userData. */
  directory: string
  /** Download root for jobs; null = not chosen yet. */
  getRoot: () => string | null
  /** Image URLs of a chapter, in reading order. `text`: it has none, because it is the chapter of a novel. */
  chapterPages: (sourceId: SourceId, chapterUrl: string) => Promise<
    { ok: true; images: string[]; text?: true } | { ok: false; message: string; error?: LookupErrorCode }
  >
  /** One image through its connector; null when the host is unknown. May throw. `anew`: from its site, also when it lies here. */
  fetchImage: (url: string, options?: { signal?: AbortSignal; anew?: boolean }) => Promise<{ bytes: Uint8Array; contentType: string } | null>
  /** The text of a novel's chapter, kept by the app itself; null for a site of pictures, unless the chapter is known to be of a `novel`. */
  saveText?: (sourceId: SourceId, chapterUrl: string, novel: boolean) => Promise<{ ok: true } | { ok: false; message: string; error?: LookupErrorCode }> | null
  /** The list of chapters on disk: finished ones are added to it. */
  saved?: SavedChapters
  /** Moves an older copy of a chapter out of the way (the Recycle Bin). */
  discard?: (folder: string) => Promise<void>
  /** The first rest of a site that does not answer. */
  restMs?: number
  onJobs?: (jobs: SourceDownloadJobState[]) => void
}

class CancelledError extends Error {
  constructor() {
    super('The download was cancelled.')
  }
}

/** The site did not hand out the chapter, and said why. */
class RefusedError extends Error {
  constructor(message: string, readonly code: LookupErrorCode | undefined) {
    super(message)
  }
}

/** Words came in place of a page: mostly "Too many requests". */
class NoPageError extends Error {
  constructor(page: number) {
    super(`The site sent something else than a picture for page ${page}. It may want a pause; try again in a few minutes.`)
  }
}

/** Some pages did not come. `own`: others of the site do, so it is these pages. `came`: the chapter got a little further. */
class MissingPagesError extends Error {
  constructor(readonly reason: unknown, readonly own: boolean, readonly came: boolean) {
    super('Some pages of this chapter did not come.')
  }
}

/** Nobody has said yet where downloads go. */
class NoFolderError extends Error {
  constructor() {
    super('No download folder is chosen yet.')
  }
}

/** Another program holds a new file. The app may write in that folder, so the next chapter is tried. */
class HeldError extends Error {
  constructor() {
    super('A virus scanner or another program is holding the new files. Try again.')
  }
}

/** What was just written gets its name. */
const giveName = (from: string, to: string): Promise<void> => renamePatiently(from, to).catch((error: unknown) => { throw /^E(?:PERM|ACCES|BUSY)$/.test(errorCode(error) ?? '') ? new HeldError() : error })

/** What the drive says when a file could not be written: "ENOSPC", "EPERM". */
const driveProblem = (error: unknown): string | null => {
  const code = (error as NodeJS.ErrnoException | null)?.code
  return typeof code === 'string' && /^E[A-Z]+$/.test(code) ? code : null
}

/** The folder for downloads is what is wrong: another one helps, and trying again does not. */
const isFolderTrouble = (error: unknown): boolean => error instanceof NoFolderError || driveProblem(error) !== null

const codeOf = (error: unknown): LookupErrorCode | undefined => (error instanceof LookupError || error instanceof RefusedError ? error.code : undefined)

/** What a chapter waits for when the trouble says nothing about it: pictures where words came, or its site. */
const waitOf = (error: unknown): WaitsFor | null => (error instanceof NoPageError ? 'pictures' : waitsFor(codeOf(error)))

/** The site is closed to the app, its pictures do not come, or the drive takes nothing: the next chapter would fare no better. */
const nextWouldFail = (error: unknown): boolean => isFolderTrouble(error) || ['offline', 'timeout', 'rate-limited', 'human-check', 'server', 'no-site', 'moved', 'down', 'refused', 'closed'].includes(codeOf(error) ?? '')

/* ------------------------------------------------------------------ */
/* Pure helpers (unit-tested)                                         */

const ILLEGAL_FOLDER_CHARS = /[<>:"/\\|?*\u0000-\u001f]/g

/** A stable small hash (djb2) used for synthetic special-chapter numbers. */
export function smallHash(text: string): number {
  let hash = 5381
  for (let index = 0; index < text.length; index++) hash = ((hash << 5) + hash + text.charCodeAt(index)) >>> 0
  return hash
}

/**
 * The folder name for a downloaded chapter. It must parse with
 * parseDownloadChapterName so the download watcher recognises it:
 *  - a title that says the chapter's own number ("Chapter 1044") is used as-is;
 *  - any other numbered chapter becomes "Chapter 354 - title" (a leading copy of
 *    the number is dropped). "828 - 1 & 2" is chapter 828, not chapter 1;
 *  - a special chapter (no number on the site) gets a stable number just above
 *    the chapter it comes `after`, or above every real chapter when that is not
 *    known, so it never collides with one.
 */
export function chapterFolderName(chapterTitle: string, number: number | null, maxRealNumber: number, after?: number): string {
  const title = chapterTitle.replace(ILLEGAL_FOLDER_CHARS, ' ').replace(/\s+/g, ' ').trim()
  const cut = (name: string): string => name.slice(0, 150).replace(/[. ]+$/, '')
  // A title is only used as it is when it says "Chapter" itself, with the number the site gives.
  const said = readChapterName(title)
  if (said.said && !said.special && said.number !== null && (number === null || said.number === number)) return cut(title)
  let suffix = title
  if (number != null && number >= 0) {
    // Drop a leading copy of the number ("354 - مشروع" -> "مشروع"); "0B - …" keeps its letter.
    const leading = new RegExp(String.raw`^\s*${String(number).replace(/\./g, '\\.')}(?![\p{L}\p{N}])\s*[-–—]?\s*`, 'u')
    suffix = title.replace(leading, '').trim()
    const name = cut(`Chapter ${formatNumber(number)}${suffix ? ` - ${suffix}` : ''}`)
    // "Chapter 83 - Vol2 Ch3" would be read as chapter 3: then the number stands alone.
    const read = parseDownloadChapterName(name)
    return read && read.number !== number ? `Chapter ${formatNumber(number)}` : name
  }
  const synthetic = (after ?? maxRealNumber) + (smallHash(chapterTitle) % 400 + 1) / 1000
  return cut(`Chapter ${formatNumber(Number(synthetic.toFixed(3)))}${suffix ? ` - ${suffix}` : ''}`)
}

/** What the name of a chapter's folder says: its place among the others, and the number its site gave it; null when that number was made up (see above). */
export function siteNumber(folderName: string, chapterTitle: string): { number: number | null; place: number } {
  const place = parseDownloadChapterName(folderName)?.number
  if (place === undefined) return { number: null, place: 0 }
  return { number: Math.round((place % 1) * 1000) === smallHash(chapterTitle) % 400 + 1 ? null : place, place }
}

/** What went wrong, in words for a person. */
export function downloadProblem(error: unknown): string {
  if (error instanceof LookupError) {
    switch (error.code) {
      case 'offline': return 'The connection broke off.'
      case 'timeout': return 'The site took too long to answer.'
      case 'not-found': return 'A page of this chapter is gone from the site.'
      case 'rate-limited': return 'The site asked for a pause. Try again in a few minutes.'
      case 'human-check': return 'The site asks visitors to prove they are human, so its chapters cannot be downloaded.'
      case 'locked': return 'This chapter is locked on its site.'
      case 'moved': return 'The site has another address now. Give it the new one in Sites.'
      case 'down': return 'The site is down or being repaired. Try again later.'
      case 'refused': return 'The site does not let Manga Shelf have this chapter.'
      case 'closed': return 'The site has closed.'
      default: return 'The site had a problem answering.'
    }
  }
  switch (driveProblem(error)) {
    case null: break
    case 'ENOSPC': return 'The drive with your downloads is full. Free some space or choose another folder.'
    case 'EACCES': case 'EPERM': case 'EROFS': return 'Manga Shelf may not write into your download folder. Choose another folder.'
    case 'ENOENT': return 'Your download folder is not there. Reconnect its drive or choose another folder.'
    default: return 'This chapter could not be written to the drive. Try again.'
  }
  return error instanceof Error && /\s/.test(error.message) ? error.message : 'The download stopped. Try again.'
}

/** Accept anything and return only well-formed jobs; a running job resumes as queued. */
export function normalizeDownloadJobs(raw: unknown): StoredSourceDownloadJob[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { jobs?: unknown }).jobs)
      ? (raw as { jobs: unknown[] }).jobs
      : []
  const jobs: StoredSourceDownloadJob[] = []
  const seen = new Set<string>()
  const old = !(typeof (raw as { version?: unknown } | null)?.version === 'number' && (raw as { version: number }).version >= 2)
  for (const value of list) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue
    const item = value as Record<string, unknown>
    const text = (key: string): string => (typeof item[key] === 'string' ? (item[key] as string) : '')
    const num = (key: string): number | undefined =>
      typeof item[key] === 'number' && Number.isFinite(item[key]) ? (item[key] as number) : undefined
    const id = text('id')
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id) || seen.has(id)) continue
    const sourceId = text('sourceId')
    if (!isSourceId(sourceId)) continue
    const seriesTitle = text('seriesTitle')
    const chapterUrl = text('chapterUrl')
    if (!seriesTitle || !chapterUrl) continue
    const rawStatus = item.status
    if (rawStatus !== 'queued' && rawStatus !== 'running' && rawStatus !== 'done' && rawStatus !== 'error') continue
    // A job interrupted by a restart is queued again; the pages it has are still in its folder.
    const resumed = rawStatus === 'running'
    const status = resumed ? 'queued' : rawStatus
    const now = Date.now()
    seen.add(id)
    const half = status === 'done' ? undefined : old ? halfOf(num('pagesDone'), num('createdAt'), resumed ? now : num('updatedAt')) : readHalf(item.half)
    // Version 1.9.3 listed a chapter once for every try.
    const before = old && status === 'error' ? jobs.find((job) => job.chapterUrl === chapterUrl && job.status === 'error') : undefined
    if (before) {
      before.half = joinHalves(before.half, half)
      continue
    }
    jobs.push({
      id,
      sourceId,
      seriesTitle,
      chapterTitle: text('chapterTitle'),
      chapterUrl,
      number: typeof item.number === 'number' && Number.isFinite(item.number) ? item.number : null,
      maxRealNumber: num('maxRealNumber') ?? 0,
      ...(num('after') !== undefined ? { after: num('after') } : {}),
      ...(/^https?:\/\//i.test(text('workUrl')) ? { workUrl: text('workUrl'), ...(item.joins === true ? { joins: true as const } : {}) } : {}),
      ...(item.novel === true ? { novel: true as const } : {}),
      // Only a folder of this very job: a changed file must not make the app delete another one.
      ...(text('part').endsWith(`.part-${id}`) ? { part: text('part') } : {}),
      ...(half ? { half } : {}),
      pagesTotal: resumed ? null : num('pagesTotal') ?? null,
      pagesDone: resumed ? 0 : Math.max(0, Math.round(num('pagesDone') ?? 0)),
      folder: status === 'done' ? text('folder') || null : null,
      error: typeof item.error === 'string' ? item.error : null,
      ...(status === 'done' && (num('more') ?? 0) > 0 ? { more: Math.round(num('more')!) } : {}),
      ...(status === 'error' && item.folderTrouble === true ? { folderTrouble: true as const } : {}),
      ...(status === 'error' && item.siteTrouble === true ? { siteTrouble: true as const } : {}),
      status,
      createdAt: num('createdAt') ?? now,
      updatedAt: num('updatedAt') ?? now
    })
  }
  return trimFinished(jobs)
}

/** What a job of version 1.9.3 left behind; one that never began left nothing. */
const halfOf = (pages = 0, from = 0, to = 0): HalfChapter | undefined => (pages > 0 || to > from ? { pages, from, to } : undefined)

function readHalf(raw: unknown): HalfChapter | undefined {
  const { pages, from, to } = (raw ?? {}) as Partial<Record<keyof HalfChapter, unknown>>
  return typeof pages === 'number' && typeof from === 'number' && typeof to === 'number' ? { pages, from, to } : undefined
}

/** Two tries of one chapter wrote into the same folder. */
const joinHalves = (a: HalfChapter | undefined, b: HalfChapter | undefined): HalfChapter | undefined =>
  (a && b ? { pages: Math.max(a.pages, b.pages), from: Math.min(a.from, b.from), to: Math.max(a.to, b.to) } : a ?? b)

/**
 * Is this folder nothing but the pages version 1.9.3 wrote for this job before it
 * stopped? Another downloader calls its pages 001.jpg too, so the names prove
 * nothing: there have to be as many as the job says it saved, or all of them were
 * written while it was at work.
 */
async function isHalfChapter(folder: string, half: HalfChapter, pagesTotal: number): Promise<boolean> {
  const names = await fsp.readdir(folder).catch(() => null)
  // Closed before its first page.
  if (!names?.length) return names !== null
  if (names.length >= pagesTotal) return false
  if (!names.every((name) => Number(/^(\d{3,})\.(?:jpg|png|webp|gif|avif)$/.exec(name)?.[1] ?? Infinity) <= pagesTotal)) return false
  if (names.length === half.pages) return true
  const written = await Promise.all(names.map((name) => fsp.stat(join(folder, name)).then((stat) => stat.mtimeMs, () => 0)))
  // Files and the list of downloads do not share a clock to the millisecond.
  return written.every((time) => time >= half.from - 2000 && time <= half.to + 2000)
}

/** Two chapters of one work, which its address tells where it is known: a comic and its novel often share the name. */
const sameWork = (a: SourceDownloadJobState, b: SourceDownloadJobState): boolean =>
  a.sourceId === b.sourceId && (a.workUrl ?? a.seriesTitle) === (b.workUrl ?? b.seriesTitle)

/** Keep the newest finished jobs; what waits, runs or failed is never dropped without a word. The next finished one of the work remembers how many went before it. */
function trimFinished(jobs: StoredSourceDownloadJob[]): StoredSourceDownloadJob[] {
  const done = jobs.filter((job) => job.status === 'done')
  const remove = done.slice(0, -MAX_DONE)
  if (!remove.length) return jobs
  for (const [index, job] of remove.entries()) {
    const heir = done.slice(index + 1).find((other) => sameWork(job, other))
    if (heir) heir.more = (heir.more ?? 0) + 1 + (job.more ?? 0)
  }
  const gone = new Set(remove)
  return jobs.filter((job) => !gone.has(job))
}

function publicJob(job: StoredSourceDownloadJob): SourceDownloadJobState {
  return {
    id: job.id,
    sourceId: job.sourceId,
    chapterUrl: job.chapterUrl,
    seriesTitle: job.seriesTitle,
    chapterTitle: job.chapterTitle,
    status: job.status,
    pagesTotal: job.pagesTotal,
    pagesDone: job.pagesDone,
    folder: job.folder,
    ...(job.workUrl ? { workUrl: job.workUrl } : {}),
    ...(job.joins ? { joins: true } : {}),
    ...(job.novel ? { novel: true } : {}),
    error: job.error,
    ...(job.more ? { more: job.more } : {}),
    ...(job.folderTrouble ? { folderTrouble: true } : {}),
    createdAt: job.createdAt,
    updatedAt: job.updatedAt
  }
}

/** A finished chapter in the list of what is on disk. */
const savedAs = (job: StoredSourceDownloadJob, workUrl: string): SavedChapter => ({
  sourceId: job.sourceId, workUrl, chapterUrl: job.chapterUrl, folder: job.folder,
  ...(job.joins ? { joined: true as const, ...(job.pagesTotal ? { pageCount: job.pagesTotal } : {}) } : {})
})

/** What it brings, unless the chapter is cancelled before: then nobody waits any longer. */
function unlessCancelled<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  let stop = (): void => {}
  const cancelled = new Promise<never>((_, reject) => { stop = () => reject(new CancelledError()) })
  if (signal.aborted) stop()
  signal.addEventListener('abort', stop)
  work.catch(() => {})
  return Promise.race([work, cancelled]).finally(() => signal.removeEventListener('abort', stop))
}

const isFolder = (path: string): Promise<boolean> => fsp.stat(path).then((stat) => stat.isDirectory(), () => false)
const partOf = (job: Pick<StoredSourceDownloadJob, 'id'>): string => `.part-${job.id}`

/** Nothing but zeros: what a power cut left of a chapter, up to version 1.9.5. */
async function isBlankChapter(folder: string): Promise<boolean> {
  const names = await fsp.readdir(folder).catch(() => [] as string[])
  return names.length > 0 && (await Promise.all(names.map((name) => isBlankFile(join(folder, name))))).every(Boolean)
}

/* ------------------------------------------------------------------ */
/* Manager                                                             */

export class SourceDownloadManager {
  private readonly kept: KeptFile
  private readonly options: SourceDownloadManagerOptions
  private jobs: StoredSourceDownloadJob[]
  private notice: string | undefined
  /** Jobs of an earlier run: the app may have ended in the moment their chapter was finished. */
  private readonly earlier: Set<string>
  /** Folders of works that were looked through for what an older queue left. */
  private readonly tidied = new Set<string>()
  private active: StoredSourceDownloadJob | null = null
  private processing = false
  private started = false
  private quitting = false
  private readonly cancelRequested = new Set<string>()
  /** Chapters of a site that failed one after the other because of the site, or of the drive. */
  private readonly troubles = new Map<SourceId, number>()
  /** Sites that do not answer at the moment, or want a pause. */
  private readonly rests: SiteRests
  private readonly controllers = new Map<string, AbortController>()
  private broadcastTimer: NodeJS.Timeout | undefined

  constructor(options: SourceDownloadManagerOptions) {
    this.options = options
    this.kept = new KeptFile(join(options.directory, 'source-downloads.json'), (raw) => Array.isArray(raw) || Array.isArray((raw as { jobs?: unknown } | null)?.jobs))
    this.rests = new SiteRests(() => this.pump(), options.restMs)
    const { raw, lost } = this.kept.readAtStart()
    this.jobs = normalizeDownloadJobs(raw)
    this.earlier = new Set(this.jobs.filter((job) => job.status === 'queued').map((job) => job.id))
    if (lost) this.notice = 'The list of your downloads was damaged and could not be restored. Finished chapters are still here.'
  }

  /** What the person should hear about the list, once. */
  takeNotice(): string | undefined {
    const { notice } = this
    this.notice = undefined
    return notice
  }

  /** Jobs for the downloads list, oldest first. The first that waits for a silent site says so. */
  list(): SourceDownloadJobState[] {
    const told = new Set<SourceId>()
    return this.jobs.map((job) => {
      const why = job.status === 'queued' && !told.has(job.sourceId) ? this.rests.why(job.sourceId) : undefined
      if (why) told.add(job.sourceId)
      return { ...publicJob(job), ...(why ? { waitsFor: why } : {}) }
    })
  }

  /** Allow queued jobs to run (called once the app is ready). */
  startProcessing(): void {
    this.started = true
    this.pump()
    void this.nameAgain().catch((error) => console.error('Finished chapters could not be looked at', error))
  }

  /** A power cut can take back the last names Windows gave. Such a chapter is whole, on the list as done, and still in its hidden folder. */
  private async nameAgain(): Promise<void> {
    for (const job of this.jobs.filter(({ status }) => status === 'done')) {
      const part = job.folder && join(dirname(job.folder), partOf(job))
      if (part && await drives.isThere(part) && await isFolder(part) && !(await isFolder(job.folder!))) await renamePatiently(part, job.folder!)
    }
  }

  /** Queue one chapter. A queued/running duplicate of the same chapter is not added twice. */
  async enqueue(request: SourceDownloadRequest): Promise<SourceDownloadJobState> {
    const { job } = this.add(request)
    this.changed()
    return publicJob(job)
  }

  /** Queue many chapters in one go (the list is written and sent once); answers how many wait now that did not before. */
  enqueueAll(requests: SourceDownloadRequest[]): number {
    const added = requests.filter((request) => this.add(request).fresh).length
    if (added > 0) this.changed()
    return added
  }

  private add(request: SourceDownloadRequest): { job: StoredSourceDownloadJob; fresh: boolean } {
    if (!request.chapterUrl || !/^https?:\/\//i.test(request.chapterUrl)) throw new Error('This chapter could not be found.')
    const existing = this.jobs.find((job) => job.chapterUrl === request.chapterUrl && job.status !== 'done')
    if (existing) {
      // One line for each chapter: what failed before is tried again, not listed twice.
      const failed = existing.status === 'error'
      if (failed) this.again(existing)
      return { job: existing, fresh: failed }
    }
    const stamp = Date.now()
    const job: StoredSourceDownloadJob = {
      id: randomUUID(),
      sourceId: request.sourceId,
      seriesTitle: request.seriesTitle.slice(0, 200),
      chapterTitle: request.chapterTitle.slice(0, 200),
      chapterUrl: request.chapterUrl,
      number: request.number,
      maxRealNumber: Math.max(0, request.maxRealNumber),
      ...(request.after !== undefined ? { after: request.after } : {}),
      ...(request.workUrl ? { workUrl: request.workUrl, ...(request.joins ? { joins: true as const } : {}) } : {}),
      ...(request.novel ? { novel: true as const } : {}),
      status: 'queued',
      pagesTotal: null,
      pagesDone: 0,
      folder: null,
      error: null,
      createdAt: stamp,
      updatedAt: stamp
    }
    this.jobs.push(job)
    this.rests.end(job.sourceId)
    return { job, fresh: true }
  }

  /** Somebody changed the list: tidy it, keep it, show it, and go on with the next chapter. */
  private changed(): void {
    this.trim()
    this.persistNow(true)
    this.broadcastNow()
    this.pump()
  }

  private again(job: StoredSourceDownloadJob): void {
    this.troubles.delete(job.sourceId)
    this.rests.end(job.sourceId)
    job.status = 'queued'
    job.error = null
    delete job.folderTrouble
    delete job.siteTrouble
    job.updatedAt = Date.now()
  }

  /**
   * Version 1.9.3 did not note which work a chapter belongs to, and made a folder series of what it saved. Works whose
   * chapters are known say it now, so that their pages know what is on disk and open it from there.
   */
  adopt(works: Iterable<{ url: string; chapters: readonly string[] }>): void {
    const orphans = new Map(this.jobs.flatMap((job) => (job.status === 'done' && job.folder && !job.workUrl ? [[job.chapterUrl, job]] : [])))
    if (!orphans.size) return
    let found = false
    for (const { url, chapters } of works) for (const chapterUrl of chapters) {
      const job = orphans.get(chapterUrl)
      if (!job || job.workUrl) continue
      Object.assign(job, { workUrl: url, joins: true })
      this.options.saved?.add(savedAs(job, url))
      found = true
    }
    if (!found) return
    this.persistNow()
    this.broadcastNow()
  }

  /**
   * The site has another address now: its downloads go along, also the one that runs. Nobody waits any more for an answer from the
   * old one, and what failed because of it is tried again.
   */
  move(sourceId: SourceId, baseUrl: string, former?: readonly string[]): void {
    let isChanged = false
    for (const job of this.jobs) {
      const chapterUrl = movedUrl(job.chapterUrl, baseUrl, former)
      if (job.sourceId !== sourceId || chapterUrl === job.chapterUrl) continue
      job.chapterUrl = chapterUrl
      if (job.workUrl) job.workUrl = movedUrl(job.workUrl, baseUrl, former)
      if (job.siteTrouble) this.again(job)
      isChanged = true
    }
    if (!isChanged) return
    this.troubles.delete(sourceId)
    this.rests.end(sourceId)
    this.changed()
  }

  /** Try failed downloads again; the pages that arrived are kept. Answers how many wait now. */
  retry(ids: readonly string[]): number {
    const wanted = new Set(ids)
    const failed = this.jobs.filter((job) => job.status === 'error' && wanted.has(job.id))
    for (const job of failed) this.again(job)
    if (failed.length) this.changed()
    return failed.length
  }

  /** Another folder was chosen, or the same one is there again: what could not be written goes on. Answers how many wait now. */
  folderChanged(): number {
    return this.retry(this.jobs.filter((job) => job.folderTrouble).map((job) => job.id))
  }

  /**
   * A site that refuses, or whose pictures do not come, is not asked for a hundred
   * more chapters, and neither is one whose chapters cannot be written: those say
   * so, and are there to be tried again. `drive`: what is wrong with the folder. The newest chapters stand at the top of
   * the list, and the ones that were tried far below them.
   */
  private leaveAlone(sourceId: SourceId, drive: string | null): void {
    this.troubles.delete(sourceId)
    for (const job of this.jobs) {
      if (job.sourceId !== sourceId || job.status !== 'queued') continue
      job.status = 'error'
      job.error = drive ? `Not tried. ${drive}` : `Not tried: the ${PATIENCE} chapters before it failed too.`
      if (drive) job.folderTrouble = true
      else job.siteTrouble = true
      job.updatedAt = Date.now()
    }
  }

  /** Cancel queued or running jobs, or clear failed ones away; the pages collected so far are removed. Answers how many. */
  cancel(ids: readonly string[]): number {
    const wanted = new Set(ids)
    const dropped = this.jobs.filter((job) => job.status !== 'done' && wanted.has(job.id))
    const running = dropped.find((job) => job.id === this.active?.id)
    if (running) {
      this.cancelRequested.add(running.id)
      this.controllers.get(running.id)?.abort()
    }
    const gone = new Set(dropped.filter((job) => job !== running))
    if (gone.size) {
      this.jobs = this.jobs.filter((job) => !gone.has(job))
      for (const job of gone) this.dropPart(job)
      this.persistNow(true)
      this.broadcastNow()
    }
    return dropped.length
  }

  /** Remove the hidden folder of a job, and that of its work when nothing else is in it. Never anything else. */
  private dropPart({ id, part }: StoredSourceDownloadJob): void {
    // Windows holds a page that was written a moment ago.
    if (part?.endsWith(partOf({ id }))) void fsp.rm(part, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).then(() => fsp.rmdir(dirname(part))).catch(() => undefined)
  }

  /** App is quitting: stop the active page and leave the job queued so the next launch goes on with it. */
  quit(): void {
    this.quitting = true
    this.rests.stop()
    for (const controller of this.controllers.values()) controller.abort()
    if (this.active && this.active.status === 'running') {
      this.active.status = 'queued'
      this.active.pagesDone = 0
      this.active.pagesTotal = null
      this.active.updatedAt = Date.now()
      this.persistNow()
    }
  }

  private trim(): void {
    const kept = trimFinished(this.jobs)
    if (kept.length < this.jobs.length) for (const job of this.jobs) if (!kept.includes(job)) this.dropPart(job)
    this.jobs = kept
  }

  private pump(): void {
    if (!this.started || this.quitting || this.processing || this.active) return
    const next = this.rests.next(this.jobs.filter((job) => job.status === 'queued'))
    if (!next) return
    this.active = next
    this.processing = true
    void this.run(next)
      .catch((error) => console.error('Source download job crashed', error))
      .finally(() => {
        this.active = null
        this.processing = false
        this.pump()
      })
  }

  private async run(job: StoredSourceDownloadJob): Promise<void> {
    const controller = new AbortController()
    const root = this.options.getRoot()
    this.controllers.set(job.id, controller)
    try {
      job.status = 'running'
      job.error = null
      job.pagesDone = 0
      job.pagesTotal = null
      job.updatedAt = Date.now()
      this.broadcastNow()

      if (!(await this.saveText(job, controller.signal))) {
        const folder = (this.earlier.delete(job.id) ? await this.finishedBefore(job) : null) ?? await this.savePages(job, controller.signal)
        if (folder === null) {
          // On a site with both kinds nobody had said so: a download from before the app read its novels.
          job.novel = true
          await this.saveText(job, controller.signal)
        } else {
          job.folder = folder
          delete job.part
        }
      }
      job.status = 'done'
      delete job.half
      this.troubles.delete(job.sourceId)
      if (job.workUrl) {
        this.options.saved?.add(savedAs(job, job.workUrl))
      }
    } catch (thrown) {
      const pages = thrown instanceof MissingPagesError ? thrown : null
      const error = pages ? pages.reason : thrown
      // Another folder was chosen meanwhile: it goes on there.
      const elsewhere = isFolderTrouble(error) && this.options.getRoot() !== root
      // An answer all the same, if not the one that was hoped for.
      if (!(error instanceof CancelledError) && !waitOf(error) && !isFolderTrouble(error)) this.rests.answered(job.sourceId)
      if (!(error instanceof CancelledError) && !elsewhere && !this.waits(job, error, pages)) {
        job.status = 'error'
        job.error = downloadProblem(error)
        if (isFolderTrouble(error)) job.folderTrouble = true
        else if (nextWouldFail(error)) job.siteTrouble = true
        const failed = !pages?.own && nextWouldFail(error) ? (this.troubles.get(job.sourceId) ?? 0) + 1 : 0
        this.troubles.set(job.sourceId, failed)
        if (failed >= PATIENCE) this.leaveAlone(job.sourceId, isFolderTrouble(error) ? job.error : null)
      }
    } finally {
      job.updatedAt = Date.now()
      this.controllers.delete(job.id)
      if (this.cancelRequested.delete(job.id) && job.status !== 'done') {
        this.jobs = this.jobs.filter((item) => item.id !== job.id)
        this.dropPart(job)
      } else if (job.status === 'running') {
        // Another folder was chosen, or the app is closing and the next start goes on with it.
        job.status = 'queued'
      }
      this.trim()
      this.persistNow()
      this.broadcastNow()
    }
  }

  /** The site is silent or wants a pause, and this chapter waits for it. Then it is no failure. */
  private waits(job: StoredSourceDownloadJob, error: unknown, pages: MissingPagesError | null): boolean {
    const why = waitOf(error)
    // Words in place of one page, while the others come, stay words.
    if (!why || (pages?.own && error instanceof NoPageError)) return false
    if (!this.rests.mayWait(job, why, pages ?? undefined)) return false
    // While its own pages hang the other chapters go on. Without any, it waits a little itself.
    if (!pages?.own || !this.jobs.some((other) => other !== job && other.status === 'queued' && other.sourceId === job.sourceId)) this.rests.begin(job.sourceId, why)
    job.status = 'queued'
    job.pagesTotal = null
    job.pagesDone = 0
    return true
  }

  /** Keep the text of a novel's chapter. False for a chapter that is made of pictures, as far as anybody knows. */
  private async saveText(job: StoredSourceDownloadJob, signal: AbortSignal): Promise<boolean> {
    const asked = this.options.saveText?.(job.sourceId, job.chapterUrl, job.novel === true)
    if (!asked) return false
    const result = await unlessCancelled(asked, signal)
    if (!result.ok) throw new RefusedError(result.message, result.error)
    this.rests.answered(job.sourceId)
    job.folder = null
    return true
  }

  /**
   * The app ended in the moment this chapter got its name, and the list of downloads does not know it: then it is here.
   * Only a folder counts that is younger than the job, for a chapter that is here can be wanted once more.
   */
  private async finishedBefore(job: StoredSourceDownloadJob): Promise<string | null> {
    const root = this.options.getRoot()
    const { saved } = this.options
    const usual = root && join(this.seriesFolder(resolve(root), job), chapterFolderName(job.chapterTitle, job.number, job.maxRealNumber, job.after))
    for (const folder of new Set([saved?.get(job.chapterUrl)?.folder, usual])) {
      const made = folder ? await fsp.stat(folder).catch(() => null) : null
      if (!folder || !made?.isDirectory() || made.birthtimeMs < job.createdAt || (await this.chapterIn(folder)) !== job.chapterUrl) continue
      const { length } = (await fsp.readdir(folder)).filter(isPageName)
      if (!length) continue
      job.pagesTotal = job.pagesDone = length
      return folder
    }
    return null
  }

  /** The address of the chapter this folder holds, as the list of saved ones or the note in it says. */
  private async chapterIn(folder: string): Promise<string | undefined> {
    return this.options.saved?.of(folder)?.chapterUrl ?? (await readNote(folder))?.chapterUrl
  }

  /** Collect a chapter's pages in the hidden folder, then give it its name. Answers with the folder, or null when it is no chapter of pictures. */
  private async savePages(job: StoredSourceDownloadJob, signal: AbortSignal): Promise<string | null> {
    const root = this.options.getRoot()
    if (!root) throw new NoFolderError()
    this.options.saved?.close(job.chapterUrl)
    // A site can take a minute for this page. Whoever cancels does not wait for it.
    const result = await unlessCancelled(this.options.chapterPages(job.sourceId, job.chapterUrl), signal)
    if (!result.ok) throw new RefusedError(result.message, result.error)
    if (result.text) return null
    const images = result.images.slice(0, MAX_PAGES)
    if (!images.length) throw new Error('This chapter has no pages. It may be locked on the site.')
    job.pagesTotal = images.length
    job.updatedAt = Date.now()
    this.broadcastNow()

    // Made again when it was deleted. When its whole drive is away, this fails and says so.
    await makeFolder(resolve(root))
    const series = this.seriesFolder(resolve(root), job)
    const part = job.part && resolve(job.part, '..') === series ? job.part : join(series, partOf(job))
    // Another folder was chosen since, or its work has another one by now: the one it began in is not gone on with.
    if (part !== job.part) this.dropPart(job)
    job.part = part
    await this.tidy(series)
    const have = await this.keptPages(part, images)
    if (!have.size) await fsp.rm(part, { recursive: true, force: true })
    await fsp.mkdir(part, { recursive: true })
    const note: ChapterNote = { version: 1, sourceId: job.sourceId, workUrl: job.workUrl ?? '', workTitle: job.seriesTitle, chapterUrl: job.chapterUrl, chapterTitle: job.chapterTitle, number: job.number, pages: images }
    await writeFlushed(join(part, NOTE), JSON.stringify(note))
    this.persistNow()
    job.pagesDone = have.size

    // Pages download a few at a time (the connector's image pool caps the real
    // parallelism); each file keeps its fixed index name, so the order is right.
    let came = false
    const trouble = await fetchPages({
      missing: images.flatMap((_, index) => (have.has(index) ? [] : [index])),
      here: [...have].at(-1),
      lanes: DOWNLOAD_CONCURRENCY,
      careful: this.rests.why(job.sourceId) !== undefined,
      save: async (index) => {
        await this.savePage(images[index], index, part, signal)
        if (!came) this.rests.answered(job.sourceId)
        came = true
        job.pagesDone++
        job.updatedAt = Date.now()
        this.scheduleBroadcast()
      },
      probe: async (index) => { await this.fetchPage(images[index], index, signal, true) },
      isUnclear: (error) => waitOf(error) !== null
    })
    if (signal.aborted) throw new CancelledError()
    if (trouble) throw new MissingPagesError(trouble.error, trouble.blame === 'page', came)

    // Without a work on its site to belong to, the chapter is a plain folder of pictures.
    if (!job.workUrl || job.joins) await fsp.rm(join(part, NOTE), { force: true })
    await flushFolder(part)
    if (signal.aborted) throw new CancelledError()
    const { folder, older } = await this.finalFolder(series, job, images.length)
    if (older) await this.discard(folder)
    await giveName(part, folder)
    job.pagesDone = images.length
    return folder
  }

  /** A page from its server. `anew`: also when somebody has read it and it lies here. */
  private async fetchPage(url: string, index: number, signal: AbortSignal, anew = false): Promise<{ bytes: Uint8Array; kind: PictureKind }> {
    const image = await this.options.fetchImage(url, { signal, anew }).catch((error: unknown) => {
      throw signal.aborted ? new CancelledError() : error instanceof NoPicture ? new NoPageError(index + 1) : new LookupError(classifyError(error))
    })
    if (signal.aborted) throw new CancelledError()
    if (!image || !image.bytes.length) throw new Error(`Page ${index + 1} could not be downloaded.`)
    const kind = pictureKind(image.bytes)
    if (!kind) throw new NoPageError(index + 1)
    return { bytes: image.bytes, kind }
  }

  private async savePage(url: string, index: number, part: string, signal: AbortSignal): Promise<void> {
    const { bytes, kind } = await this.fetchPage(url, index, signal)
    const target = join(part, `${String(index + 1).padStart(3, '0')}${PICTURE_ENDINGS[kind]}`)
    // Written under another name first: a page that was cut off never counts as one that is here.
    await fsp.writeFile(`${target}.tmp`, bytes)
    await giveName(`${target}.tmp`, target)
  }

  /** The pages of an earlier try that are whole and still belong to this list of pages. What is not whole goes: a power cut leaves the names of pages, and zeros in them. */
  private async keptPages(part: string, images: string[]): Promise<Set<number>> {
    const have = new Set<number>()
    const pages = await notedPages(part)
    if (pages.length !== images.length || !pages.every((page, index) => samePicture(page, images[index]))) return have
    for (const name of await fsp.readdir(part).catch(() => [] as string[])) {
      if (name === NOTE) continue
      const match = /^(\d{3,})\.(?:jpg|png|webp|gif|avif)$/.exec(name)
      const bytes = match && await fsp.readFile(join(part, name)).catch(() => null)
      const kind = bytes && pictureKind(bytes)
      if (kind && isWholePicture(bytes, kind)) have.add(Number(match[1]) - 1)
      else await fsp.rm(join(part, name), { force: true })
    }
    return have
  }

  /** Hidden folders of downloads that no list knows any more, because it was lost once: nobody goes on with them. A second copy of the app may be at work in a fresh one. */
  private async tidy(series: string): Promise<void> {
    if (this.tidied.has(series)) return
    this.tidied.add(series)
    const known = new Set(this.jobs.map(partOf))
    for (const name of await fsp.readdir(series).catch(() => [] as string[])) {
      if (known.has(name) || !/^\.part-[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(name)) continue
      const touched = await fsp.stat(join(series, name)).then(({ mtimeMs }) => mtimeMs, () => Infinity)
      if (Date.now() - touched > LEFT_ALONE_MS) await fsp.rm(join(series, name), { recursive: true, force: true }).catch(() => undefined)
    }
  }

  /** The folder of the work. Two works never share one, also when their long names begin alike. */
  private seriesFolder(root: string, job: StoredSourceDownloadJob): string {
    const name = safeFolderName(job.seriesTitle, 'Series')
    const folder = join(root, name)
    if (!job.workUrl || job.joins || !this.options.saved?.otherWorkIn(folder, job.workUrl)) return folder
    return join(root, `${name.slice(0, 70).trim()} ${textHash(job.workUrl).slice(0, 4)}`)
  }

  /** The chapter's folder, and whether an older copy the app made itself is in it. */
  private async finalFolder(series: string, job: StoredSourceDownloadJob, pagesTotal: number): Promise<{ folder: string; older: boolean }> {
    const name = chapterFolderName(job.chapterTitle, job.number, job.maxRealNumber, job.after)
    const mine = async (folder: string): Promise<boolean> => (await this.chapterIn(folder)) === job.chapterUrl
      || this.jobs.some((other) => other.id !== job.id && other.chapterUrl === job.chapterUrl && other.folder === folder)
    for (let copy = 1; ; copy++) {
      const folder = join(series, copy === 1 ? name : `${name} (${copy})`)
      if (!existsSync(folder)) return { folder, older: false }
      if (await mine(folder)) return { folder, older: true }
      const unknown = !this.options.saved?.of(folder) && !this.jobs.some((other) => other.folder === folder)
      const worthless = copy === 1 && unknown && ((job.half && await isHalfChapter(folder, job.half, pagesTotal)) || await isBlankChapter(folder))
      if (worthless && await this.toBin(folder)) return { folder, older: false }
    }
  }

  /** Into the Recycle Bin, or not at all. */
  private async toBin(folder: string): Promise<boolean> {
    try {
      await this.options.discard!(folder)
      return true
    } catch {
      return false
    }
  }

  private async discard(folder: string): Promise<void> {
    try {
      if (this.options.discard) return await this.options.discard(folder)
    } catch (error) {
      console.error('The older copy of a chapter could not be moved to the Recycle Bin', error)
    }
    await fsp.rm(folder, { recursive: true, force: true })
  }

  /** `asked`: somebody wanted this change, so the copy of the list has to know it as well. */
  private persistNow(asked = false): void {
    try {
      this.kept.write({ version: JOBS_VERSION, jobs: this.jobs }, asked)
    } catch (error) {
      console.error('Saving the source download queue failed', error)
    }
  }

  private scheduleBroadcast(): void {
    if (this.broadcastTimer) return
    // The whole list is sent each time: a queue of a thousand chapters is sent about once a second.
    this.broadcastTimer = setTimeout(() => {
      this.broadcastTimer = undefined
      this.broadcastNow()
    }, Math.min(1500, 120 + this.jobs.length))
    this.broadcastTimer.unref?.()
  }

  private broadcastNow(): void {
    clearTimeout(this.broadcastTimer)
    this.broadcastTimer = undefined
    try {
      this.options.onJobs?.(this.list())
    } catch (error) {
      console.error('Reporting source download jobs failed', error)
    }
  }
}