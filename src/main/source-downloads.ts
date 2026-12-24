/**
 * Chapter download queue for web sources. Each job fetches the chapter's page
 * images through the source's connector and writes them as a plain image-folder
 * chapter — <root>/<Series>/<Chapter N - title>/001.jpg, … — so the existing
 * download watcher imports it into the library exactly like any other download.
 *
 * The queue lives in userData so the downloads list survives a restart; a job
 * that was running when the app closed is resumed as queued (every page is
 * rewritten, which is harmless).
 */
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync, promises as fsp } from 'node:fs'
import { join, resolve } from 'node:path'
import { isSourceId, type SourceDownloadJobState, type SourceDownloadRequest, type SourceId } from '../shared/sources'
import { readChapterName } from '../shared/chapter-name'
import { formatNumber } from '../shared/scan-rules'
import { safeFolderName } from './upscale-jobs'

const JOBS_VERSION = 1
/** Finished and failed jobs kept in the list. */
const MAX_JOBS = 30
const MAX_PAGES = 2000
/** Chapter pages download this many at a time; files keep their fixed names. */
const DOWNLOAD_CONCURRENCY = 4

export interface StoredSourceDownloadJob extends SourceDownloadJobState {
  /** Chapter URL on the site (dedupe key). */
  chapterUrl: string
  /** The site's chapter number; null for specials. */
  number: number | null
  /** Largest real chapter number of the work; specials get numbers above it. */
  maxRealNumber: number
}

export interface SourceDownloadManagerOptions {
  /** userData. */
  directory: string
  /** Download root for jobs; null = not chosen yet. */
  getRoot: () => string | null
  /** Image URLs of a chapter, in reading order. */
  chapterPages: (sourceId: SourceId, chapterUrl: string) => Promise<
    { ok: true; images: string[] } | { ok: false; message: string }
  >
  /** One image through its connector; null when the host is unknown. May throw. */
  fetchImage: (url: string) => Promise<{ bytes: Uint8Array; contentType: string } | null>
  onJobs?: (jobs: SourceDownloadJobState[]) => void
}

class CancelledError extends Error {
  constructor() {
    super('The download was cancelled.')
  }
}

/* ------------------------------------------------------------------ */
/* Pure helpers (unit-tested)                                         */

const ILLEGAL_FOLDER_CHARS = /[<>:"/\\|?*\u0000-\u001f]/g

/** A stable small hash (djb2) used for synthetic special-chapter numbers. */
export function smallHash(text: string): number {
  let hash = 5381
  for (let index = 0; index < text.length; index++) hash = ((hash << 5) + hash + text.charCodeAt(index)) >>> 0
  return hash
}

const EXTENSION_FOR_MIME: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/avif': '.avif'
}

/** A page file extension for a content type; anything else is written as .jpg. */
export function extensionForContentType(contentType: string): string {
  const mime = contentType.split(';')[0].trim().toLowerCase()
  return EXTENSION_FOR_MIME[mime] ?? '.jpg'
}

/**
 * The folder name for a downloaded chapter. It must parse with
 * parseDownloadChapterName so the download watcher recognises it:
 *  - a title that already parses ("Chapter 1044") is used as-is;
 *  - a numbered chapter becomes "Chapter 354 - title" (a leading copy of the
 *    number in the title is dropped);
 *  - a special chapter (no number on the site) gets a stable synthetic number
 *    just above every real chapter number, so it never collides with one.
 */
export function chapterFolderName(chapterTitle: string, number: number | null, maxRealNumber: number): string {
  const title = chapterTitle.replace(ILLEGAL_FOLDER_CHARS, ' ').replace(/\s+/g, ' ').trim()
  // A title is only used as it is when it says "Chapter" itself, with the number the site gives.
  const said = readChapterName(title)
  if (said.said && !said.special && said.number !== null && (number === null || said.number === number)) return title.slice(0, 150).replace(/[. ]+$/, '')
  let suffix = title
  if (number != null && number > 0) {
    // Drop a leading copy of the number ("354 - مشروع" -> "مشروع").
    const leading = new RegExp(String.raw`^\s*${String(number).replace(/\./g, '\\.')}\s*[-–—]?\s*`)
    suffix = title.replace(leading, '').trim()
    const name = `Chapter ${formatNumber(number)}${suffix ? ` - ${suffix}` : ''}`
    return name.slice(0, 150).replace(/[. ]+$/, '')
  }
  const synthetic = maxRealNumber + (smallHash(chapterTitle) % 400 + 1) / 1000
  const name = `Chapter ${formatNumber(synthetic)}${suffix ? ` - ${suffix}` : ''}`
  return name.slice(0, 150).replace(/[. ]+$/, '')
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
    // A job interrupted by a restart starts over from page 1.
    const resumed = rawStatus === 'running'
    const status = resumed ? 'queued' : rawStatus
    const now = Date.now()
    seen.add(id)
    jobs.push({
      id,
      sourceId,
      seriesTitle,
      chapterTitle: text('chapterTitle'),
      chapterUrl,
      number: typeof item.number === 'number' && Number.isFinite(item.number) ? item.number : null,
      maxRealNumber: num('maxRealNumber') ?? 0,
      pagesTotal: resumed ? null : num('pagesTotal') ?? null,
      pagesDone: resumed ? 0 : Math.max(0, Math.round(num('pagesDone') ?? 0)),
      folder: status === 'done' ? text('folder') || null : null,
      error: typeof item.error === 'string' ? item.error : null,
      status,
      createdAt: num('createdAt') ?? now,
      updatedAt: num('updatedAt') ?? now
    })
  }
  return trimFinished(jobs)
}

/** Keep the newest MAX_JOBS finished or failed jobs; waiting and running ones are never dropped. */
function trimFinished(jobs: StoredSourceDownloadJob[]): StoredSourceDownloadJob[] {
  const terminal = jobs.filter((job) => job.status === 'done' || job.status === 'error')
  if (terminal.length <= MAX_JOBS) return jobs
  const remove = new Set(terminal.slice(0, terminal.length - MAX_JOBS).map((job) => job.id))
  return jobs.filter((job) => !remove.has(job.id))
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
    error: job.error,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt
  }
}

/* ------------------------------------------------------------------ */
/* Manager                                                             */

export class SourceDownloadManager {
  readonly file: string
  private readonly options: SourceDownloadManagerOptions
  private jobs: StoredSourceDownloadJob[]
  private active: StoredSourceDownloadJob | null = null
  private processing = false
  private started = false
  private readonly cancelRequested = new Set<string>()
  private readonly controllers = new Map<string, AbortController>()
  private persistTimer: NodeJS.Timeout | undefined
  private broadcastTimer: NodeJS.Timeout | undefined

  constructor(options: SourceDownloadManagerOptions) {
    this.options = options
    this.file = join(options.directory, 'source-downloads.json')
    this.jobs = this.load()
  }

  private load(): StoredSourceDownloadJob[] {
    if (!existsSync(this.file)) return []
    try {
      return normalizeDownloadJobs(JSON.parse(readFileSync(this.file, 'utf8')))
    } catch (error) {
      const aside = `${this.file}.corrupt-${Date.now()}`
      try {
        renameSync(this.file, aside)
      } catch {
        // Keep going with an empty queue.
      }
      console.error('source-downloads.json could not be read; moved to', aside, error)
      return []
    }
  }

  /** Jobs for the downloads list, oldest first. */
  list(): SourceDownloadJobState[] {
    return this.jobs.map(publicJob)
  }

  /** Allow queued jobs to run (called once the app is ready). */
  startProcessing(): void {
    this.started = true
    this.pump()
  }

  /** Queue one chapter. A queued/running duplicate of the same chapter is not added twice. */
  async enqueue(request: SourceDownloadRequest): Promise<SourceDownloadJobState> {
    if (!request.chapterUrl || !/^https?:\/\//i.test(request.chapterUrl)) throw new Error('This chapter could not be found.')
    const existing = this.jobs.find(
      (job) => job.chapterUrl === request.chapterUrl && (job.status === 'queued' || job.status === 'running')
    )
    if (existing) return publicJob(existing)
    const stamp = Date.now()
    const job: StoredSourceDownloadJob = {
      id: randomUUID(),
      sourceId: request.sourceId,
      seriesTitle: request.seriesTitle.slice(0, 200),
      chapterTitle: request.chapterTitle.slice(0, 200),
      chapterUrl: request.chapterUrl,
      number: request.number,
      maxRealNumber: Math.max(0, request.maxRealNumber),
      status: 'queued',
      pagesTotal: null,
      pagesDone: 0,
      folder: null,
      error: null,
      createdAt: stamp,
      updatedAt: stamp
    }
    this.jobs.push(job)
    this.trim()
    this.persistNow()
    this.broadcastNow()
    this.pump()
    return publicJob(job)
  }

  /** Cancel a queued or running job; a running job removes its partial folder. */
  cancel(id: string): boolean {
    const job = this.jobs.find((item) => item.id === id)
    if (!job || job.status === 'done' || job.status === 'error') return false
    this.cancelRequested.add(id)
    this.controllers.get(id)?.abort()
    if (this.active?.id !== id) {
      this.jobs = this.jobs.filter((item) => item.id !== id)
      this.persistNow()
      this.broadcastNow()
    }
    return true
  }

  /** App is quitting: stop the active page and leave the job queued so the next launch resumes it. */
  quit(): void {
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
    this.jobs = trimFinished(this.jobs)
  }

  private pump(): void {
    if (!this.started || this.processing || this.active) return
    const next = this.jobs.find((job) => job.status === 'queued')
    if (!next) return
    this.active = next
    this.processing = true
    void this.run(next)
      .catch((error) => console.error('Source download job crashed', error))
      .finally(() => {
        this.active = null
        this.processing = false
        this.persistNow()
        this.broadcastNow()
        this.pump()
      })
  }

  private async run(job: StoredSourceDownloadJob): Promise<void> {
    const controller = new AbortController()
    this.controllers.set(job.id, controller)
    let chapterDir: string | null = null
    let removed = false
    try {
      job.status = 'running'
      job.error = null
      job.pagesDone = 0
      job.updatedAt = Date.now()
      this.persistNow()
      this.broadcastNow()

      const root = this.options.getRoot()
      if (!root) throw new Error('Choose a download folder first (Settings → Web downloads).')
      const result = await this.options.chapterPages(job.sourceId, job.chapterUrl)
      if (controller.signal.aborted) throw new CancelledError()
      if (!result.ok) throw new Error(result.message)
      const images = result.images.slice(0, MAX_PAGES)
      if (!images.length) throw new Error('This chapter has no pages.')
      job.pagesTotal = images.length
      job.updatedAt = Date.now()
      this.broadcastNow()

      chapterDir = join(
        resolve(root),
        safeFolderName(job.seriesTitle, 'Series'),
        chapterFolderName(job.chapterTitle, job.number, job.maxRealNumber)
      )
      const folder = chapterDir
      await fsp.mkdir(folder, { recursive: true })

      // Pages download a few at a time (the connector's image pool caps the
      // real parallelism); each file keeps its fixed index name, so the folder
      // ends up identical to a serial download, just faster.
      let nextIndex = 0
      let failure: Error | null = null
      const worker = async (): Promise<void> => {
        while (!failure) {
          const index = nextIndex++
          if (index >= images.length) return
          if (controller.signal.aborted) throw new CancelledError()
          const image = await this.options.fetchImage(images[index])
          if (!image || !image.bytes.length) {
            failure = new Error(`Page ${index + 1} could not be downloaded.`)
            return
          }
          const target = join(folder, `${String(index + 1).padStart(3, '0')}${extensionForContentType(image.contentType)}`)
          await fsp.writeFile(target, image.bytes)
          job.pagesDone++
          job.updatedAt = Date.now()
          this.scheduleBroadcast()
          this.schedulePersist()
        }
      }
      const results = await Promise.allSettled(
        Array.from({ length: Math.min(DOWNLOAD_CONCURRENCY, images.length) }, worker)
      )
      const rejected = results.find((result) => result.status === 'rejected')
      if (rejected) throw rejected.reason
      if (failure) throw failure
      if (controller.signal.aborted) throw new CancelledError()

      job.status = 'done'
      job.folder = chapterDir
      job.pagesDone = images.length
      job.pagesTotal = images.length
      job.updatedAt = Date.now()
    } catch (error) {
      if (error instanceof CancelledError) {
        removed = true
      } else {
        job.status = 'error'
        job.error = error instanceof Error ? error.message : String(error)
        job.updatedAt = Date.now()
      }
    } finally {
      this.controllers.delete(job.id)
      if (this.cancelRequested.delete(job.id) && job.status !== 'done') removed = true
      if (removed) {
        this.jobs = this.jobs.filter((item) => item.id !== job.id)
        if (chapterDir) await fsp.rm(chapterDir, { recursive: true, force: true }).catch(() => {})
      }
      this.persistNow()
      this.broadcastNow()
    }
  }

  private schedulePersist(): void {
    clearTimeout(this.persistTimer)
    this.persistTimer = setTimeout(() => {
      this.persistTimer = undefined
      this.persistNow()
    }, 500)
    this.persistTimer.unref?.()
  }

  private persistNow(): void {
    clearTimeout(this.persistTimer)
    this.persistTimer = undefined
    try {
      mkdirSync(resolve(this.file, '..'), { recursive: true })
      const temp = `${this.file}.${process.pid}.tmp`
      writeFileSync(temp, JSON.stringify({ version: JOBS_VERSION, jobs: this.jobs }, null, 1), 'utf8')
      renameSync(temp, this.file)
    } catch (error) {
      try {
        unlinkSync(`${this.file}.${process.pid}.tmp`)
      } catch {
        // ignore
      }
      console.error('Saving the source download queue failed', error)
    }
  }

  private scheduleBroadcast(): void {
    if (this.broadcastTimer) return
    this.broadcastTimer = setTimeout(() => {
      this.broadcastTimer = undefined
      this.broadcastNow()
    }, 120)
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