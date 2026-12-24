import { randomUUID } from 'node:crypto'
import { constants, existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync, promises as fsp } from 'node:fs'
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path'
import type {
  Library,
  UpscaleJobResult,
  UpscaleJobState,
  UpscaleOutputFormat,
  UpscalePdfPageRequest,
  UpscaleProgress,
  UpscalerModel,
  UpscalerScale,
  UpscalerStatus
} from '../shared/types'
import { archivePages, folderImages } from './pages'
import { readEntry } from './zip'
import { imageSize } from '../shared/image-size'
import { plainEnding } from '../shared/scan-rules'
import { factorFor, isScreen, type ScreenHeight } from '../shared/upscale-size'
import { isPathInside } from './upscaler'
import { chooseFolder, freeFolder, isFree, isOwnFolder, isResultFolder, workFolderOf } from './upscale-folders'

/**
 * Chapter upscaling queue: finds the source chapter in the library, extracts
 * its pages (folders and CBZ/ZIP in the main process, PDFs through the
 * renderer one page at a time), runs Real-ESRGAN, and publishes the result as
 * an "upscaled" image-folder edition. The queue lives in userData so a restart
 * resumes unfinished chapters.
 */

const JOBS_VERSION = 1
const MAX_JOBS = 30
const MAX_PAGES = 5000
const MEGABYTE = 1024 * 1024
/** Space always kept for the library, logs and the next page. */
const DISK_RESERVE = 96 * MEGABYTE
/** Conservative per-page estimate for extracted PDF PNGs plus the JPEG output. */
const PDF_PAGE_BYTES = 6 * MEGABYTE
/** Pages the program can enlarge. All others (GIF, AVIF, BMP) go into the edition as they are, so that no page is missing in it. */
const canEnlarge = (name: string): boolean => /^\.(?:png|jpg|webp)$/.test(plainEnding(extname(name)))

export interface StoredUpscaleJob extends UpscaleJobState {
  /** Absolute path of the source PDF, CBZ/ZIP or image folder. */
  sourcePath: string
  /** Page count known from the library before extraction. */
  sourcePageCount: number | null
  outputRoot: string
  /** Hidden scratch folder inside the output root (extracted pages + engine output). */
  workDir: string
  model: UpscalerModel
  scale: UpscalerScale
  /** Pages are upscaled for a screen this tall, each as far as it needs. Absent = all by `scale`. */
  screen?: ScreenHeight
}

export interface UpscaleFolderPlan {
  outputRoot: string
  seriesDir: string
  outputDir: string
  workDir: string
  pagesDir: string
  engineOutputDir: string
}

export interface UpscaleEnginePort {
  start(raw: unknown): Promise<UpscaleJobResult>
  cancel(id: string): boolean
  detectUpscaler(): Promise<UpscalerStatus>
  setPaused(paused: boolean): void
}

export interface UpscaleJobManagerOptions {
  /** userData. */
  directory: string
  readLibrary: () => Library
  defaultOutputRoot: string
  getOutputRoot?: () => string
  getModel: () => { model: UpscalerModel; scale: UpscalerScale; screen?: ScreenHeight }
  engine: UpscaleEnginePort
  /** Renders one PDF page in the renderer; absent = PDF chapters cannot be upscaled. */
  requestPdfPage?: (request: UpscalePdfPageRequest) => Promise<{ pageCount: number; png: Uint8Array }>
  onJobs?: (jobs: UpscaleJobState[]) => void
  onProgress?: (progress: UpscaleProgress) => void
  /** Moves the older edition of a chapter to the Recycle Bin. Without it, or when it fails, the older one stays beside the new one. */
  trash?: (path: string) => Promise<void>
  /** free space of the volume holding a folder. */
  freeBytes?: (path: string) => Promise<number>
  /** Test/automation hook: wait before a job starts. */
  delayMs?: number
  now?: () => number
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))
const sleep = (ms: number) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms))

class CancelledError extends Error {
  constructor() {
    super('The upscale was cancelled.')
  }
}

/* ------------------------------------------------------------------ */
/* Pure helpers (unit-tested)                                         */

export function safeFolderName(value: string, fallback: string): string {
  let name = value
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '')
  if (!name || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) name = fallback
  return name.slice(0, 80)
}

export function planUpscaleFolders(
  outputRoot: string,
  seriesTitle: string,
  chapterLabel: string,
  chapterKey: string,
  jobId: string
): UpscaleFolderPlan {
  const root = resolve(outputRoot)
  const seriesDir = join(root, safeFolderName(seriesTitle, 'Series'))
  const outputDir = join(seriesDir, safeFolderName(chapterLabel, `Chapter ${chapterKey}`))
  const workDir = workFolderOf(outputDir, jobId)
  return {
    outputRoot: root,
    seriesDir,
    outputDir,
    workDir,
    pagesDir: join(workDir, 'pages'),
    engineOutputDir: join(workDir, 'out')
  }
}

/** Free space needed before a chapter job starts. */
export function estimateUpscaleBytes(input: { sourceBytes: number; pageCount: number | null; kind: string }): number {
  const source = Math.max(0, input.sourceBytes)
  const pages = input.pageCount && input.pageCount > 0 ? input.pageCount : 0
  const fromSource = source * 2 + 64 * MEGABYTE
  const fromPages = pages ? pages * PDF_PAGE_BYTES + DISK_RESERVE : 0
  const fromImages = input.kind === 'pdf' ? 0 : source * 2 + DISK_RESERVE
  // A PDF whose page count is not known yet could be long: keep a safer reserve.
  const unknownPdf = input.kind === 'pdf' && !pages ? 512 * MEGABYTE : 0
  return Math.max(192 * MEGABYTE, fromSource, fromPages, fromImages, unknownPdf)
}

const gb = (bytes: number): string => `${(bytes / (1024 * MEGABYTE)).toFixed(1)} GB`

export function checkFreeSpace(freeBytes: number, requiredBytes: number): { ok: boolean; message?: string } {
  if (!Number.isFinite(freeBytes)) return { ok: true }
  if (freeBytes >= requiredBytes) return { ok: true }
  return {
    ok: false,
    message: `Not enough free disk space: ${gb(requiredBytes)} is needed but only ${gb(Math.max(0, freeBytes))} is free on the output drive.`
  }
}

/** Accept anything and return only well-formed jobs; a running job resumes as queued. */
export function normalizeUpscaleJobs(raw: unknown): StoredUpscaleJob[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { jobs?: unknown }).jobs)
      ? (raw as { jobs: unknown[] }).jobs
      : []
  const jobs: StoredUpscaleJob[] = []
  const seen = new Set<string>()
  for (const value of list) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue
    const item = value as Record<string, unknown>
    const text = (key: string): string => (typeof item[key] === 'string' ? (item[key] as string) : '')
    const num = (key: string): number | undefined =>
      typeof item[key] === 'number' && Number.isFinite(item[key]) ? (item[key] as number) : undefined
    const id = text('id')
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id) || seen.has(id)) continue
    const seriesId = text('seriesId')
    const chapterKey = text('chapterKey')
    const seriesTitle = text('seriesTitle')
    const chapterLabel = text('chapterLabel')
    const sourcePath = text('sourcePath')
    const outputRoot = text('outputRoot')
    const outputDir = text('outputDir')
    if (!seriesId || !chapterKey || !seriesTitle || !chapterLabel) continue
    if (!isAbsolute(sourcePath) || !isAbsolute(outputRoot) || !isAbsolute(outputDir) || !isResultFolder(outputRoot, outputDir)) continue
    const kind = item.sourceKind === 'images' || item.sourceKind === 'zip' ? item.sourceKind : 'pdf'
    const model: UpscalerModel = item.model === 'realesrgan-x4plus-anime' ? 'realesrgan-x4plus-anime' : 'realesr-animevideov3'
    const rawScale = num('scale')
    const scale: UpscalerScale = model === 'realesrgan-x4plus-anime'
      ? 4
      : rawScale === 3 || rawScale === 4 ? rawScale : 2
    const rawStatus = item.status
    if (rawStatus !== 'queued' && rawStatus !== 'running' && rawStatus !== 'paused' && rawStatus !== 'done' && rawStatus !== 'failed') {
      continue
    }
    const resumed = rawStatus === 'running' || rawStatus === 'paused'
    const status = resumed ? 'queued' : rawStatus
    const stage = item.stage === 'extracting' || item.stage === 'upscaling' || item.stage === 'saving' ? item.stage : undefined
    const pageCount = num('pageCount')
    const sourcePageCount = num('sourcePageCount') ?? (pageCount ?? null)
    const fileIndex = resumed ? 0 : Math.max(0, Math.round(num('fileIndex') ?? 0))
    const fileCount = resumed ? 0 : Math.max(0, Math.round(num('fileCount') ?? 0))
    const progress = resumed ? 0 : Math.max(0, Math.min(100, Math.round(num('progress') ?? 0)))
    const now = Date.now()
    seen.add(id)
    jobs.push({
      id,
      seriesId,
      seriesTitle,
      chapterKey,
      chapterLabel,
      sourceKind: kind,
      sourcePath,
      sourcePageCount: status === 'done' ? pageCount ?? sourcePageCount : sourcePageCount,
      outputRoot,
      outputDir,
      // Everything in this folder is deleted when the job ends: worked out here, never taken from the file.
      workDir: workFolderOf(outputDir, id),
      model,
      scale,
      ...(isScreen(item.screen) && { screen: item.screen }),
      pageCount: pageCount ?? null,
      fileIndex,
      fileCount,
      progress: status === 'done' ? 100 : progress,
      status,
      stage: status === 'queued' ? 'extracting' : stage,
      error: typeof item.error === 'string' ? item.error : undefined,
      failedPages: Array.isArray(item.failedPages)
        ? item.failedPages.filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0).slice(0, MAX_PAGES)
        : undefined,
      paused: false,
      createdAt: num('createdAt') ?? now,
      updatedAt: num('updatedAt') ?? now
    })
  }
  return jobs.slice(-MAX_JOBS)
}

function publicJob(job: StoredUpscaleJob): UpscaleJobState {
  return {
    id: job.id,
    seriesId: job.seriesId,
    seriesTitle: job.seriesTitle,
    chapterKey: job.chapterKey,
    chapterLabel: job.chapterLabel,
    sourceKind: job.sourceKind,
    outputDir: job.outputDir,
    pageCount: job.pageCount,
    fileIndex: job.fileIndex,
    fileCount: job.fileCount,
    progress: job.progress,
    status: job.status,
    stage: job.stage,
    error: job.error,
    failedPages: job.failedPages,
    paused: job.paused,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt
  }
}

/* ------------------------------------------------------------------ */
/* Manager                                                             */

const SCREEN_NAMES: Record<ScreenHeight, string> = { 1080: 'a Full HD screen', 1440: 'a 2K screen', 2160: 'a 4K screen' }
const HEAD_BYTES = 256 * 1024

/** How far each page of a job goes, 1 for one that stays as it is; a page whose size cannot be read goes by the job's own scale. */
async function pageFactors(job: StoredUpscaleJob, inputs: string[]): Promise<number[]> {
  const { screen } = job
  if (!screen) return inputs.map((input) => (canEnlarge(input) ? job.scale : 1))
  const factors: number[] = []
  for (const input of inputs) {
    if (!canEnlarge(input)) { factors.push(1); continue }
    const handle = await fsp.open(input, 'r')
    try {
      const { buffer, bytesRead } = await handle.read(Buffer.alloc(HEAD_BYTES), 0, HEAD_BYTES, 0)
      const size = imageSize(buffer.subarray(0, bytesRead))
      const factor = size ? factorFor(size, screen) : job.scale
      // The strong-lines model only knows 4×.
      factors.push(factor > 1 && job.model === 'realesrgan-x4plus-anime' ? 4 : factor)
    } finally {
      await handle.close()
    }
  }
  return factors
}

export class UpscaleJobManager {
  readonly file: string
  private readonly options: UpscaleJobManagerOptions
  private jobs: StoredUpscaleJob[]
  private active: StoredUpscaleJob | null = null
  /** Which pages of the active chapter the engine is working on (from 0): sharp ones are left out. */
  private activePages: number[] = []
  private processing = false
  private started = false
  private quitting = false
  private rendererReady = false
  private reading = false
  private readonly cancelRequested = new Set<string>()
  private readonly controllers = new Map<string, AbortController>()
  private persistedTimer: NodeJS.Timeout | undefined
  private broadcastTimer: NodeJS.Timeout | undefined
  private idleWaiters: (() => void)[] = []

  constructor(options: UpscaleJobManagerOptions) {
    this.options = options
    this.file = join(options.directory, 'upscale-jobs.json')
    this.jobs = this.load()
  }

  private now(): number {
    return this.options.now?.() ?? Date.now()
  }

  private load(): StoredUpscaleJob[] {
    if (!existsSync(this.file)) return []
    try {
      return normalizeUpscaleJobs(JSON.parse(readFileSync(this.file, 'utf8')))
    } catch (error) {
      const aside = `${this.file}.corrupt-${Date.now()}`
      try {
        renameSync(this.file, aside)
      } catch {
        // Keep going with an empty queue.
      }
      console.error('upscale-jobs.json could not be read; moved to', aside, error)
      return []
    }
  }

  /** Loaded jobs, oldest first. */
  list(): UpscaleJobState[] {
    return this.jobs.map(publicJob)
  }

  /** Allow queued jobs to run (called once the app is ready). */
  startProcessing(): void {
    this.started = true
    this.pump()
  }

  /** The renderer registered its PDF page handler. */
  setRendererReady(ready: boolean): void {
    this.rendererReady = ready
    if (ready) this.pump()
    else this.resolveIdle()
  }

  /**
   * The reader is rendering: pause the GPU job between pages. Called often, so
   * it only forwards changes and never touches the disk.
   */
  setReading(active: boolean): void {
    if (this.reading === active) return
    this.reading = active
    this.options.engine.setPaused(active)
    if (this.active && this.active.status === 'running') {
      this.active.paused = active
      this.active.updatedAt = this.now()
      this.scheduleBroadcast()
    }
  }

  isReading(): boolean {
    return this.reading
  }

  getOutputRoot(): string {
    return resolve(this.options.getOutputRoot?.() ?? this.options.defaultOutputRoot)
  }

  /** Queue the main file of a chapter. Throws a friendly error when it cannot run. */
  async start(seriesId: string, chapterKey: string): Promise<UpscaleJobState> {
    if (typeof seriesId !== 'string' || !seriesId || typeof chapterKey !== 'string' || !chapterKey) {
      throw new Error('No chapter was chosen.')
    }

    const library = this.options.readLibrary()
    const series = library.series.find((item) => item.id === seriesId)
    if (!series) throw new Error('This series is no longer in your library.')
    const chapter = series.chapters.find((item) => item.key === chapterKey)
    if (!chapter) throw new Error('This chapter is no longer in your library.')
    if (chapter.kind === 'text') throw new Error('A novel has no pages to enlarge.')
    if (series.web && !chapter.absolutePath) throw new Error('Only a chapter that was downloaded can be upscaled. Turn on Enhance in the reader instead.')

    const active = this.jobs.find(
      (job) => job.seriesId === seriesId && job.chapterKey === chapterKey && (job.status === 'queued' || job.status === 'running')
    )
    if (active) return publicJob(active)

    const kind = chapter.kind ?? 'pdf'
    // Chapters that arrived in a download folder carry their absolute path.
    const sourcePath = chapter.absolutePath ? resolve(chapter.absolutePath) : resolve(series.rootPath, chapter.file)
    if (!chapter.absolutePath && !isPathInside(series.rootPath, sourcePath)) {
      throw new Error('This chapter is outside its series folder.')
    }

    const outputRoot = this.getOutputRoot()
    for (const owned of library.series) {
      if (owned.web) continue
      const root = resolve(owned.rootPath)
      if (outputRoot === root || isPathInside(root, outputRoot)) {
        throw new Error(`Choose an output folder outside your manga folders. ${outputRoot} is inside ${owned.rootPath}.`)
      }
    }
    // A manga folder that lives inside the output folder must not collide with the
    // per-series folder this job would write into.
    const plannedChapterDir = join(
      join(outputRoot, safeFolderName(series.title, 'Series')),
      safeFolderName(chapter.label, `Chapter ${chapter.key}`)
    )
    for (const owned of library.series) {
      if (owned.web) continue
      const root = resolve(owned.rootPath)
      if (plannedChapterDir === root || isPathInside(root, plannedChapterDir)) {
        throw new Error(`Choose another output folder: ${plannedChapterDir} is a manga folder.`)
      }
    }

    const status = await this.options.engine.detectUpscaler()
    if (!status.available) throw new Error(status.reason ?? 'The upscaler is not ready.')

    const stat = await fsp.stat(sourcePath).catch(() => null)
    if (!stat || !(kind === 'pdf' ? stat.isFile() : stat.isDirectory() || stat.isFile())) {
      throw new Error('This chapter can no longer be found. Was it moved or deleted?')
    }
    try {
      await fsp.mkdir(outputRoot, { recursive: true })
    } catch (error) {
      throw new Error(`Could not create the output folder: ${messageOf(error)}`)
    }

    const pageCount = chapter.pageCount && chapter.pageCount > 0 ? chapter.pageCount : null
    const { model, scale, screen } = this.options.getModel()
    // Pages made for a 4K screen take up to twice the space.
    const required = estimateUpscaleBytes({ sourceBytes: stat.size, pageCount, kind }) * (screen === 2160 ? 2 : 1)
    const free = await this.freeBytes(outputRoot)
    const space = checkFreeSpace(free, required)
    if (!space.ok) throw new Error(space.message!)

    // A new run for the same chapter replaces older finished/failed entries.
    this.jobs = this.jobs.filter(
      (job) => !(job.seriesId === seriesId && job.chapterKey === chapterKey && (job.status === 'done' || job.status === 'failed'))
    )

    const id = randomUUID()
    const outputDir = await chooseFolder(library, {
      outputRoot, seriesId, chapterKey,
      seriesName: safeFolderName(series.title, 'Series'), chapterName: safeFolderName(chapter.label, `Chapter ${chapter.key}`),
      waiting: this.jobs.filter((job) => job.status !== 'failed')
    })
    const stamp = this.now()
    const job: StoredUpscaleJob = {
      id,
      seriesId,
      seriesTitle: series.title,
      chapterKey: chapter.key,
      chapterLabel: chapter.label,
      sourceKind: kind,
      sourcePath,
      sourcePageCount: pageCount,
      outputRoot,
      outputDir,
      workDir: workFolderOf(outputDir, id),
      model,
      scale,
      ...(screen && { screen }),
      pageCount,
      fileIndex: 0,
      fileCount: 0,
      progress: 0,
      status: 'queued',
      stage: 'extracting',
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

  /** Run a failed chapter again from the start. */
  retry(id: string): UpscaleJobState {
    const job = this.jobs.find((item) => item.id === id)
    if (!job) throw new Error('This upscale job no longer exists.')
    if (job.status !== 'failed') throw new Error('Only a failed job can be retried.')
    job.status = 'queued'
    job.stage = 'extracting'
    job.error = undefined
    job.failedPages = undefined
    job.progress = 0
    job.fileIndex = 0
    job.fileCount = 0
    job.pageCount = job.sourcePageCount
    job.paused = false
    job.updatedAt = this.now()
    this.persistNow()
    this.broadcastNow()
    this.pump()
    return publicJob(job)
  }

  /** Cancel a queued or running job; partial output and extracted pages are removed. */
  cancel(id: string): boolean {
    const job = this.jobs.find((item) => item.id === id)
    if (!job || job.status === 'done' || job.status === 'failed') return false
    this.cancelRequested.add(id)
    this.controllers.get(id)?.abort()
    this.options.engine.cancel(id)
    if (this.active?.id !== id) {
      this.jobs = this.jobs.filter((item) => item.id !== id)
      void removeWorkDirectory(job.workDir)
      this.persistNow()
      this.broadcastNow()
      this.resolveIdleIfQuiet()
    }
    return true
  }

  /**
   * App is quitting: stop the active page and leave the chapter queued so the
   * next launch resumes it. Nothing is marked failed.
   */
  quit(): void {
    this.quitting = true
    for (const controller of this.controllers.values()) controller.abort()
    if (this.active) {
      this.options.engine.cancel(this.active.id)
      this.active.status = 'queued'
      this.active.stage = 'extracting'
      this.active.paused = false
      this.active.fileIndex = 0
      this.active.fileCount = 0
      this.active.pageCount = this.active.sourcePageCount
      this.active.progress = 0
      this.active.updatedAt = this.now()
    }
    this.persistNow()
  }

  /** Engine progress forwarded by the main process. */
  handleProgress(progress: UpscaleProgress): void {
    const job = this.active
    if (job && progress.id === job.id) {
      if (progress.phase === 'running' || progress.phase === 'file-done' || progress.phase === 'file-error') {
        job.stage = 'upscaling'
        job.fileIndex = Math.max(0, progress.fileIndex)
        job.fileCount = Math.max(job.fileCount, progress.fileCount)
        job.pageCount = Math.max(job.pageCount ?? 0, progress.fileCount)
        job.progress = Math.max(0, Math.min(100, Math.round(progress.progress)))
        if (progress.phase === 'file-error') {
          const page = (this.activePages[progress.fileIndex] ?? progress.fileIndex) + 1
          job.failedPages = [...new Set([...(job.failedPages ?? []), page])].sort((a, b) => a - b)
        }
        job.paused = this.reading
        job.updatedAt = this.now()
        this.schedulePersist()
        this.scheduleBroadcast()
      }
    }
    try {
      this.options.onProgress?.(progress)
    } catch {
      // A broken listener must never stop the job.
    }
  }

  /** Resolves when no runnable job is queued or running. Used by tests. */
  whenIdle(): Promise<void> {
    if (!this.hasRunnableWork()) return Promise.resolve()
    return new Promise((resolveIdle) => this.idleWaiters.push(resolveIdle))
  }

  /* ---------------------------------------------------------------- */

  private hasRunnableWork(): boolean {
    if (this.active) return true
    return this.jobs.some((job) => job.status === 'queued' && (job.sourceKind !== 'pdf' || this.rendererReady))
  }

  private resolveIdleIfQuiet(): void {
    if (this.hasRunnableWork()) return
    const waiters = this.idleWaiters
    this.idleWaiters = []
    for (const waiter of waiters) waiter()
  }

  private resolveIdle(): void {
    const waiters = this.idleWaiters
    this.idleWaiters = []
    for (const waiter of waiters) waiter()
  }

  private trim(): void {
    const terminal = this.jobs.filter((job) => job.status === 'done' || job.status === 'failed')
    if (terminal.length <= MAX_JOBS) return
    const remove = new Set(terminal.slice(0, terminal.length - MAX_JOBS).map((job) => job.id))
    this.jobs = this.jobs.filter((job) => !remove.has(job.id))
  }

  private pump(): void {
    if (!this.started || this.processing || this.active || this.quitting) return
    const next = this.jobs.find(
      (job) => job.status === 'queued' && (job.sourceKind !== 'pdf' || this.rendererReady)
    )
    if (!next) {
      this.resolveIdleIfQuiet()
      return
    }
    this.active = next
    this.processing = true
    void this.run(next)
      .catch((error) => console.error('Upscale job crashed', error))
      .finally(() => {
        this.active = null
        this.processing = false
        this.persistNow()
        this.broadcastNow()
        this.resolveIdleIfQuiet()
        this.pump()
      })
  }

  private async run(job: StoredUpscaleJob): Promise<void> {
    const controller = new AbortController()
    this.controllers.set(job.id, controller)
    const plan = {
      pagesDir: join(job.workDir, 'pages'),
      engineOutputDir: join(job.workDir, 'out')
    }
    let removed = false
    try {
      job.status = 'running'
      job.stage = 'extracting'
      job.error = undefined
      job.failedPages = undefined
      job.progress = 0
      job.fileIndex = 0
      job.fileCount = 0
      job.pageCount = job.sourcePageCount
      job.paused = this.reading
      job.updatedAt = this.now()
      this.options.engine.setPaused(this.reading)
      this.persistNow()
      this.broadcastNow()

      // Test/automation hook: leave a window in which the queue can be inspected or cancelled.
      if (this.options.delayMs && this.options.delayMs > 0) await sleep(this.options.delayMs)
      if (controller.signal.aborted || this.quitting) throw new CancelledError()

      await fsp.rm(job.workDir, { recursive: true, force: true }).catch(() => {})
      await fsp.mkdir(plan.pagesDir, { recursive: true })
      const inputs = await this.extractPages(job, plan.pagesDir, controller.signal)
      if (controller.signal.aborted) throw new CancelledError()
      if (!inputs.length) throw new Error('This chapter has no pages to upscale.')
      if (inputs.length > MAX_PAGES) throw new Error(`This chapter is too long (the limit is ${MAX_PAGES} pages).`)

      const factors = await pageFactors(job, inputs)
      const wanted = inputs.map((_input, index) => index).filter((index) => factors[index] > 1)
      if (!wanted.length) {
        throw new Error(`Every page is already sharp enough for ${SCREEN_NAMES[job.screen!]}. To upscale it anyway, choose a larger screen in Settings.`)
      }
      this.activePages = wanted

      job.stage = 'upscaling'
      job.fileIndex = 0
      job.fileCount = wanted.length
      job.pageCount = inputs.length
      job.progress = 0
      job.updatedAt = this.now()
      this.persistNow()
      this.broadcastNow()

      const format: UpscaleOutputFormat = 'jpg'
      const result = await this.options.engine.start({
        id: job.id,
        inputs: wanted.map((index) => inputs[index]),
        outputDir: plan.engineOutputDir,
        model: job.model,
        scale: job.scale,
        ...(job.screen && { scales: wanted.map((index) => factors[index] as UpscalerScale) }),
        format
      })
      if (controller.signal.aborted || result.cancelled) throw new CancelledError()
      if (result.error) throw new Error(result.error)
      const failed = result.files.map((file, index) => ({ file, index })).filter((entry) => !entry.file.ok)
      if (failed.length) {
        job.failedPages = failed.map((entry) => wanted[entry.index] + 1).slice(0, MAX_PAGES)
        const first = failed[0].file.error ? ` ${failed[0].file.error}` : ''
        throw new Error(`${failed.length} of ${result.files.length} pages could not be upscaled.${first}`)
      }

      job.stage = 'saving'
      job.updatedAt = this.now()
      this.scheduleBroadcast()
      // Pages that were sharp enough, or cannot be enlarged, go into the edition as they are; never over another page.
      for (const [index, input] of inputs.entries()) {
        if (factors[index] === 1) await fsp.copyFile(input, join(plan.engineOutputDir, basename(input)), constants.COPYFILE_EXCL)
      }
      // A cancel that arrives just before the finished folder is published still wins.
      if (controller.signal.aborted || this.cancelRequested.has(job.id)) throw new CancelledError()
      await this.publish(job, plan.engineOutputDir)
      job.status = 'done'
      job.stage = undefined
      job.pageCount = inputs.length
      job.fileCount = inputs.length
      job.fileIndex = Math.max(0, inputs.length - 1)
      job.progress = 100
      job.paused = false
      job.error = undefined
      job.updatedAt = this.now()
    } catch (error) {
      if (this.cancelRequested.has(job.id)) {
        removed = true
      } else if (this.quitting) {
        job.status = 'queued'
        job.stage = 'extracting'
        job.progress = 0
        job.fileIndex = 0
        job.fileCount = 0
        job.pageCount = job.sourcePageCount
        job.error = undefined
        job.paused = false
        job.updatedAt = this.now()
      } else if (error instanceof CancelledError) {
        removed = true
      } else {
        job.status = 'failed'
        job.stage = undefined
        job.error = describeJobError(error)
        job.paused = false
        job.updatedAt = this.now()
      }
    } finally {
      this.controllers.delete(job.id)
      await removeWorkDirectory(job.workDir)
      // A job that already published its edition stays done even if Cancel raced the rename.
      if (this.cancelRequested.delete(job.id) && job.status !== 'done') removed = true
      if (removed) this.jobs = this.jobs.filter((item) => item.id !== job.id)
      this.persistNow()
      this.broadcastNow()
    }
  }

  /** Puts the finished pages in their place. Only an older edition of the same chapter makes room for them. */
  private async publish(job: StoredUpscaleJob, pages: string): Promise<void> {
    const { trash, readLibrary } = this.options
    if (trash && !(await isFree(job.outputDir))) {
      try {
        if (isOwnFolder(readLibrary(), job.outputDir, job)) await trash(job.outputDir)
      } catch (error) {
        console.error('The older enlarged pages could not be moved to the Recycle Bin', error)
      }
    }
    job.outputDir = await freeFolder(job.outputDir)
    await fsp.rmdir(job.outputDir).catch(() => {}) // An empty folder would stand in the way.
    await fsp.rename(pages, job.outputDir)
  }

  private async extractPages(
    job: StoredUpscaleJob,
    pagesDir: string,
    signal: AbortSignal
  ): Promise<string[]> {
    if (job.sourceKind === 'images') return this.extractImageFolder(job, signal)
    if (job.sourceKind === 'zip') return this.extractArchive(job, pagesDir, signal)
    return this.extractPdf(job, pagesDir, signal)
  }

  private async extractImageFolder(job: StoredUpscaleJob, signal: AbortSignal): Promise<string[]> {
    let names: string[]
    try {
      names = await folderImages(job.sourcePath)
    } catch (error) {
      throw new Error(describeJobError(error))
    }
    if (!names.some(canEnlarge)) throw new Error('This chapter has no PNG, JPG or WebP pages to upscale.')
    const inputs = names.map((name) => join(job.sourcePath, name))
    job.pageCount = inputs.length
    job.fileCount = inputs.length
    for (let index = 0; index < inputs.length; index++) {
      if (signal.aborted) throw new CancelledError()
      const stat = await fsp.stat(inputs[index]).catch(() => null)
      if (!stat?.isFile() || stat.size === 0) {
        throw new Error(`${basename(inputs[index])} is missing or empty. This chapter may have been moved or deleted.`)
      }
      job.fileIndex = index
      job.updatedAt = this.now()
      this.scheduleBroadcast()
    }
    return inputs
  }

  private async extractArchive(job: StoredUpscaleJob, pagesDir: string, signal: AbortSignal): Promise<string[]> {
    let entries
    try {
      entries = await archivePages(job.sourcePath)
    } catch (error) {
      throw new Error(describeJobError(error))
    }
    if (!entries.some(({ name }) => canEnlarge(name))) throw new Error('This archive has no PNG, JPG or WebP pages to upscale.')
    if (entries.length > MAX_PAGES) throw new Error(`This chapter is too long (the limit is ${MAX_PAGES} pages).`)
    job.pageCount = entries.length
    job.fileCount = entries.length
    const inputs: string[] = []
    for (let index = 0; index < entries.length; index++) {
      if (signal.aborted) throw new CancelledError()
      const entry = entries[index]
      const extension = plainEnding(extname(entry.name))
      const target = join(pagesDir, `page-${String(index + 1).padStart(4, '0')}${extension}`)
      try {
        const bytes = await readEntry(job.sourcePath, entry)
        if (!bytes.length) throw new Error('empty page')
        await fsp.writeFile(target, bytes)
      } catch (error) {
        throw new Error(`Page ${index + 1} (${basename(entry.name)}) could not be read from this archive. ${messageOf(error)}`)
      }
      inputs.push(target)
      job.fileIndex = index
      job.updatedAt = this.now()
      this.scheduleBroadcast()
    }
    return inputs
  }

  private async extractPdf(job: StoredUpscaleJob, pagesDir: string, signal: AbortSignal): Promise<string[]> {
    const request = this.options.requestPdfPage
    if (!request) throw new Error('PDF pages can only be upscaled in the app window.')
    const sourceUrl = `manga://file/${encodeURIComponent(job.sourcePath)}`
    let pageCount = job.sourcePageCount && job.sourcePageCount > 0 ? job.sourcePageCount : 0
    let page = 1
    const inputs: string[] = []
    while (true) {
      if (signal.aborted) throw new CancelledError()
      let response: { pageCount: number; png: Uint8Array }
      try {
        response = await request({ requestId: randomUUID(), jobId: job.id, sourceUrl, page })
      } catch (error) {
        if (signal.aborted) throw new CancelledError()
        throw new Error(`Page ${page} could not be rendered. ${describeJobError(error)}`)
      }
      if (signal.aborted) throw new CancelledError()
      if (!response || !(response.png instanceof Uint8Array) || response.png.byteLength === 0) {
        throw new Error(`Page ${page} could not be rendered as an image.`)
      }
      if (response.png.byteLength > 200 * MEGABYTE) throw new Error(`Page ${page} is too large to upscale.`)
      if (response.pageCount >= 1) pageCount = response.pageCount
      if (pageCount > MAX_PAGES) throw new Error(`This chapter is too long (the limit is ${MAX_PAGES} pages).`)
      const target = join(pagesDir, `page-${String(page).padStart(4, '0')}.png`)
      try {
        await fsp.writeFile(target, Buffer.from(response.png))
      } catch (error) {
        throw new Error(`Page ${page} could not be stored for upscaling. ${messageOf(error)}`)
      }
      inputs.push(target)
      job.pageCount = pageCount || null
      job.fileCount = Math.max(inputs.length, pageCount)
      job.fileIndex = page - 1
      job.updatedAt = this.now()
      this.scheduleBroadcast()
      this.schedulePersist()
      if (response.pageCount < 1) throw new Error('The PDF page count could not be read.')
      if (page >= response.pageCount) break
      page++
    }
    return inputs
  }

  private async freeBytes(path: string): Promise<number> {
    if (this.options.freeBytes) return this.options.freeBytes(path)
    try {
      const stats = await fsp.statfs(path)
      return Number(stats.bavail) * Number(stats.bsize)
    } catch {
      return Number.POSITIVE_INFINITY
    }
  }

  private schedulePersist(): void {
    windowlessClearTimeout(this.persistedTimer)
    this.persistedTimer = setTimeout(() => {
      this.persistedTimer = undefined
      this.persistNow()
    }, 500)
    this.persistedTimer.unref?.()
  }

  private persistNow(): void {
    windowlessClearTimeout(this.persistedTimer)
    this.persistedTimer = undefined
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
      console.error('Saving the upscale queue failed', error)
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
    windowlessClearTimeout(this.broadcastTimer)
    this.broadcastTimer = undefined
    try {
      this.options.onJobs?.(this.list())
    } catch (error) {
      console.error('Reporting upscale jobs failed', error)
    }
  }
}

const windowlessClearTimeout = (timer: NodeJS.Timeout | undefined): void => {
  if (timer) clearTimeout(timer)
}

function describeJobError(error: unknown): string {
  const code = (error as NodeJS.ErrnoException | undefined)?.code
  if (code === 'ENOENT' || code === 'ENOTDIR') return 'This chapter can no longer be found. Was it moved or deleted?'
  if (code === 'EACCES' || code === 'EPERM') return 'Windows did not allow Manga Shelf to read this chapter.'
  if (code === 'EBUSY') return 'This file is in use by another program. Try again in a moment.'
  if (error instanceof Error && error.message) return error.message
  return messageOf(error)
}

/** Remove a job's scratch folder (and the now-empty hidden parent). */
async function removeWorkDirectory(workDir: string): Promise<void> {
  await fsp.rm(workDir, { recursive: true, force: true }).catch(() => {})
  const parent = dirname(workDir)
  if (basename(parent) === '.upscaling') await fsp.rmdir(parent).catch(() => {})
}
