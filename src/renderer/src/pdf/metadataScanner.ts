import type { Chapter, ChapterKind, Series } from '../../../shared/types'
import type { PageFacts } from '../../../shared/page-facts'
import { isWide } from '../../../shared/spreads'
import type { ChapterMeta } from '../state/library'
import { isLight } from '../state/light'
import { openDocument } from './documents'
import { CHAPTERS_LIGHT, marginsTell, scanMargins, tellMargins } from './margin-scan'
import { chapterSourceUrl, fetchPageList, imagePageSize, isImageSource } from './sources'
import { pageRenderer } from './renderer'

/** Matches LibraryActions.setChapterMeta minus the seriesId. */
export type MetadataSave = (chapterKey: string, variant: string | null, meta: ChapterMeta) => void

interface ScanTarget {
  /** null = the chapter's main file, otherwise the variant name. */
  variant: string | null
  file: string
  kind?: ChapterKind
  absolutePath?: string
}

interface ScanJob {
  /** series id + chapter key + chapter file + every variant name/file; and MARGINS, when these are looked at. */
  id: string
  series: Series
  chapter: Chapter
  save: MetadataSave
  /** Generation the job was queued in; stale jobs stop after their current await. */
  generation: number
  /** This chapter is read next. */
  isNext?: true
}

/** How long to wait before asking the page renderer again whether it is busy. */
const PAUSE_MS = 250
/** A chapter that could not be read is left alone for this long: views ask again with every change of the library. */
const FAILED_MS = 60_000

/**
 * Module-level state on purpose: React StrictMode runs mount effects twice, and
 * a second queue call for the same chapters must not start a second scan.
 * `scheduled` maps scan ids to the job currently responsible for them, which
 * lets a winding-down run tell its own jobs from freshly queued ones.
 */
let generation = 0
let running = false
const queue: ScanJob[] = []
/** Looking at margins opens the pictures: that waits until all chapters are counted. */
const marginQueue: ScanJob[] = []
const MARGINS = '|margins'
/** What was counted since the window opened, by address. */
const counted = new Map<string, PageFacts>()
const scheduled = new Map<string, ScanJob>()
const completed = new Set<string>()
/** When a chapter could not be read (damaged, locked, not there). */
const failed = new Map<string, number>()

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => window.setTimeout(resolve, ms))

/**
 * setTimeout(0) rather than requestAnimationFrame: rAF is throttled (or fully
 * paused) in hidden windows, which would stall the scan indefinitely.
 */
const yieldToUi = (): Promise<void> => sleep(0)

const isCurrent = (job: ScanJob): boolean => job.generation === generation

const hasMetadata = (file: { pageCount?: number; widePages?: number[] }): boolean =>
  typeof file.pageCount === 'number' && Array.isArray(file.widePages)

function scanId(series: Series, chapter: Chapter): string {
  return JSON.stringify([
    series.id,
    chapter.key,
    chapter.file,
    chapter.absolutePath ?? '',
    ...chapter.variants.flatMap((variant) => [variant.name, variant.file, variant.absolutePath ?? ''])
  ])
}

/** Files of this chapter that still miss pageCount or widePages. */
function targetsFor(chapter: Chapter): ScanTarget[] {
  const targets: ScanTarget[] = []
  if (!hasMetadata(chapter)) targets.push({ variant: null, file: chapter.file, kind: chapter.kind, absolutePath: chapter.absolutePath })
  for (const variant of chapter.variants) {
    if (hasMetadata(variant)) continue
    targets.push({ variant: variant.name, file: variant.file, kind: variant.kind, absolutePath: variant.absolutePath })
  }
  return targets
}

/**
 * Wait while pages are being rendered for the reader, so the scan never
 * competes with what is on screen. Returns false once the job is cancelled.
 */
async function waitUntilIdle(job: ScanJob): Promise<boolean> {
  while (pageRenderer.isBusy()) {
    if (!isCurrent(job)) return false
    await sleep(PAUSE_MS)
  }
  return isCurrent(job)
}

/**
 * Read pageCount and the 1-based wide pages of one file, saving the page count
 * as soon as it is known. Always destroys its own document (never the pool's).
 */
async function scanTarget(job: ScanJob, target: ScanTarget): Promise<boolean> {
  const { series, chapter, save } = job
  try {
    if (!(await waitUntilIdle(job))) return false
    const url = chapterSourceUrl(series.rootPath, target.file, target.kind, target.absolutePath)
    if (isImageSource(url)) return await scanImageTarget(job, target, url)
    const opened = await openDocument(url)
    try {
      if (!isCurrent(job)) return false
      const pageCount = opened.doc.numPages
      save(chapter.key, target.variant, { pageCount })
      const widePages: number[] = []
      for (let page = 1; page <= pageCount; page++) {
        if (!isCurrent(job)) return false
        if (!(await waitUntilIdle(job))) return false
        const pdfPage = await opened.doc.getPage(page)
        try {
          if (!isCurrent(job)) return false
          const viewport = pdfPage.getViewport({ scale: 1 })
          if (isWide(viewport.width, viewport.height)) widePages.push(page)
        } finally {
          pdfPage.cleanup()
        }
        if (!isCurrent(job)) return false
        await yieldToUi()
      }
      if (!isCurrent(job)) return false
      counted.set(url, { pageCount, widePages })
      save(chapter.key, target.variant, { pageCount, widePages })
      return true
    } finally {
      await opened.doc.loadingTask.destroy().catch(() => {})
    }
  } catch (error) {
    console.warn('Metadata scan failed', series.id, chapter.file, target.variant, error)
    return false
  }
}

/** Archives and image folders: the page list from the main process already holds most sizes. */
async function scanImageTarget(job: ScanJob, target: ScanTarget, url: string): Promise<boolean> {
  const { pages, packed } = await fetchPageList(url, true)
  if (!isCurrent(job)) return false
  const pageCount = pages.length
  job.save(job.chapter.key, target.variant, { pageCount })
  // Unpacking ten volumes to know which pages are wide would keep a small PC busy: the reader finds out when it opens them.
  if (packed) return true
  const widePages: number[] = []
  for (let page = 1; page <= pageCount; page++) {
    const info = pages[page - 1]
    if (!(info.width && info.height)) {
      // Header could not be read: decode this page, but never while the reader is rendering.
      if (!(await waitUntilIdle(job))) return false
      await yieldToUi()
    }
    const size = await imagePageSize(url, page, pages)
    if (!isCurrent(job)) return false
    if (size && isWide(size.width, size.height)) widePages.push(page)
  }
  counted.set(url, { pageCount, widePages })
  job.save(job.chapter.key, target.variant, { pageCount, widePages })
  return true
}

/** Variants of one chapter, sequentially. Never throws. */
async function scanChapter(job: ScanJob): Promise<void> {
  const targets = targetsFor(job.chapter)
  if (!targets.length) {
    if (isCurrent(job)) completed.add(job.id)
    return
  }
  for (const target of targets) {
    if (!isCurrent(job)) return
    const done = await scanTarget(job, target)
    if (!done) {
      if (isCurrent(job)) failed.set(job.id, Date.now())
      return
    }
  }
  if (!isCurrent(job)) return
  completed.add(job.id)
}

/** Drop our scheduled entry, unless a newer job has taken the id over. */
function releaseJob(job: ScanJob): void {
  if (scheduled.get(job.id) === job) scheduled.delete(job.id)
}

async function processQueue(): Promise<void> {
  try {
    while (queue.length || marginQueue.length) {
      const counts = queue.length > 0
      const job = (counts ? queue : marginQueue).shift()
      if (!job) break
      if (!isCurrent(job)) {
        releaseJob(job)
        continue
      }
      try {
        if (counts) await scanChapter(job)
        else {
          await scanMargins({ ...job, isNext: job.isNext === true, counted, goesOn: () => waitUntilIdle(job) })
          if (isCurrent(job)) completed.add(job.id)
        }
      } finally {
        releaseJob(job)
      }
    }
  } finally {
    tellMargins()
    running = false
    // A queue call may have arrived while the loop was winding down.
    if (queue.length || marginQueue.length) start()
  }
}

function start(): void {
  if (running) return
  running = true
  void processQueue().catch((error) => console.warn('Metadata scan queue failed', error))
}

/**
 * Queue a volume's chapters for background metadata scanning. Cheap and
 * idempotent: already queued or fully scanned chapters are skipped, so views
 * can call this on every render/effect without doing extra work. `pairs`: the
 * work is read two pages at a time, so it matters which of them lay side by side.
 */
export function queueMetadataScan(series: Series, chapters: Chapter[], save: MetadataSave, pairs = false): void {
  // A work read from a site has no files to look into.
  if (series.web) return
  let added = false
  for (const chapter of chapters) {
    // A chapter of a novel is text: it has no pages to count.
    if (chapter.kind === 'text') continue
    const id = scanId(series, chapter)
    if (scheduled.has(id) || completed.has(id) || Date.now() - (failed.get(id) ?? 0) < FAILED_MS) continue
    if (!targetsFor(chapter).length) {
      // Everything is cached already: nothing to open.
      completed.add(id)
      continue
    }
    const job: ScanJob = { id, series, chapter, save, generation }
    scheduled.set(id, job)
    queue.push(job)
    added = true
  }
  if (pairs) {
    for (const [index, chapter] of (isLight() ? chapters.slice(0, CHAPTERS_LIGHT) : chapters).entries()) {
      const isNext = index === 0 && !isLight()
      const id = scanId(series, chapter) + MARGINS + (isNext ? ' of the next' : '')
      if (chapter.kind === 'text' || (!isNext && !marginsTell(chapter)) || scheduled.has(id) || completed.has(id)) continue
      const job: ScanJob = { id, series, chapter, save, generation, ...(isNext ? { isNext } : {}) }
      scheduled.set(id, job)
      marginQueue.push(job)
      added = true
    }
  }
  if (added) start()
}

/** What was read of these files may be out of date: they are looked into again when their work asks for it. */
export function scanAgain(seriesId: string): void {
  const own = JSON.stringify([seriesId]).replace(/\]$/, ',')
  for (const seen of [completed, failed]) for (const id of seen.keys()) if (id.startsWith(own)) seen.delete(id)
}

/**
 * Abandon the current scan (e.g. the view changed). A document already open is
 * still destroyed by its `finally`; a later queue call restarts the scan even
 * while the old loop is winding down.
 */
export function cancelMetadataScan(): void {
  generation++
  queue.length = 0
  marginQueue.length = 0
  scheduled.clear()
}
