import { randomUUID } from 'node:crypto'
import { promises as fsp } from 'node:fs'
import { extname, join } from 'node:path'
import { ENHANCE_MAX_PAGES, ENHANCE_MODEL, ENHANCE_SCALE } from '../shared/enhance'
import { PAGED_FILE, plainEnding } from '../shared/scan-rules'
import type {
  EnhanceEvent,
  EnhancePageResult,
  EnhanceReply,
  EnhanceRequest,
  UpscaleJobResult,
  UpscalePdfPageRequest,
  UpscalePdfPageResult,
  UpscalerStatus
} from '../shared/types'
import { enhanceCacheName, type EnhanceCache } from './enhance-cache'
import { archivePages, folderImages } from './pages'
import { decodePath } from './safe-path'
import { readEntry } from './zip'

/**
 * "Enhance while reading": the reader names the pages on screen and the next
 * few; this manager answers from the cache at once and upscales the rest with
 * the shared Real-ESRGAN engine (so there is never more than one tool process).
 * The pages on screen go first, in one tool run; the look-ahead pages follow in
 * a second run. A newer request for another chapter cancels stale work.
 * Never import Electron here: the unit tests drive this class directly.
 */

const ENGINE_INPUT = new Set(['.png', '.jpg', '.jpeg', '.webp'])
const MAX_PAGE_BYTES = 200 * 1024 * 1024
const MAX_PAGE = 5000

export type EnhanceSourceKind = 'pdf' | 'zip' | 'images' | 'web'

export interface EnhanceSource {
  url: string
  kind: EnhanceSourceKind
  path: string
}

export interface EnhanceEnginePort {
  start(raw: unknown): Promise<UpscaleJobResult>
  cancel(id: string): boolean
  detectUpscaler(): Promise<UpscalerStatus>
}

export interface EnhanceManagerOptions {
  cache: EnhanceCache
  engine: EnhanceEnginePort
  /** Only files under the library's folders may be read. */
  isAllowedFile(path: string): boolean
  /** Renders one PDF page at native size in the app window. */
  requestPdfPage?: (request: UpscalePdfPageRequest) => Promise<UpscalePdfPageResult>
  /** Resolves a web chapter URL to its page image URLs, in reading order. */
  webChapterPages?: (chapterUrl: string) => Promise<string[] | null>
  /** Fetches one web page image by URL, as bytes and its content type. */
  webImageBytes?: (imageUrl: string) => Promise<{ bytes: Uint8Array; contentType: string } | null>
  onEvent?: (event: EnhanceEvent) => void
}

/** Parse and check a manga:// chapter source URL. null = not a readable chapter. */
export function parseEnhanceSource(url: unknown, isAllowedFile: (path: string) => boolean): EnhanceSource | null {
  if (typeof url !== 'string' || url.length > 4096) return null
  const match = /^manga:\/\/(file|zip|img)\/([^/?#]+)$/.exec(url)
  if (!match) return null
  const path = decodePath(match[2])
  if (!path || !isAllowedFile(path)) return null
  const kind: EnhanceSourceKind = match[1] === 'file' ? 'pdf' : match[1] === 'zip' ? 'zip' : 'images'
  if (kind === 'pdf' && extname(path).toLowerCase() !== '.pdf') return null
  if (kind === 'zip' && !PAGED_FILE.test(path)) return null
  return { url, kind, path }
}

/** Validate an untrusted request from the renderer. */
export function validateEnhanceRequest(raw: unknown): EnhanceRequest {
  if (!raw || typeof raw !== 'object') throw new Error('Invalid enhance request.')
  const value = raw as Partial<EnhanceRequest>
  if (typeof value.generation !== 'number' || !Number.isSafeInteger(value.generation) || value.generation < 0) {
    throw new Error('Invalid enhance request.')
  }
  if (typeof value.sourceUrl !== 'string') throw new Error('Invalid enhance request.')
  if (!Array.isArray(value.pages) || value.pages.length > ENHANCE_MAX_PAGES) throw new Error('Invalid enhance request.')
  const pages: number[] = []
  for (const page of value.pages) {
    if (typeof page !== 'number' || !Number.isInteger(page) || page < 1 || page > MAX_PAGE) throw new Error('Invalid enhance request.')
    if (!pages.includes(page)) pages.push(page)
  }
  const visibleCount = typeof value.visibleCount === 'number' && Number.isInteger(value.visibleCount)
    ? Math.max(0, Math.min(pages.length, value.visibleCount))
    : 0
  return { generation: value.generation, sourceUrl: value.sourceUrl, pages, visibleCount }
}

interface WantedPage {
  page: number
  visible: boolean
}

interface ActiveRun {
  id: string
  sourceUrl: string
  pages: number[]
  cancelled: boolean
}

interface PageIdentity {
  name: string
  /** Where the engine input comes from. */
  kind: EnhanceSourceKind
  /** Image file (folders), archive entry index (zip) or the PDF page. */
  imagePath?: string
  entryIndex?: number
  /** Web page image URL (web kind only). */
  imageUrl?: string
  extension: string
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** The image extension of a web URL; '.jpg' when the URL carries none. */
function urlExtension(url: string): string {
  try {
    return extname(new URL(url).pathname).toLowerCase() || '.jpg'
  } catch {
    return '.jpg'
  }
}

/** '.png'/'.jpg'/'.webp' for known image content types; null otherwise. */
function contentTypeExtension(contentType: string): string | null {
  const mime = contentType.split(';')[0].trim().toLowerCase()
  if (mime === 'image/png') return '.png'
  if (mime === 'image/jpeg') return '.jpg'
  if (mime === 'image/webp') return '.webp'
  return null
}

export class EnhanceManager {
  private readonly options: EnhanceManagerOptions
  private generation = -1
  private source: EnhanceSource | null = null
  private wanted: WantedPage[] = []
  private active: ActiveRun | null = null
  private pumping = false
  private folderNames = new Map<string, Promise<string[]>>()
  private webPages = new Map<string, Promise<string[]>>()
  private readonly workRoot: string
  private idleWaiters: (() => void)[] = []

  constructor(options: EnhanceManagerOptions) {
    this.options = options
    this.workRoot = join(options.cache.directory, '.work')
  }

  /** Pages on screen first, then look-ahead. Cache hits answer at once; the rest are queued. */
  async request(raw: unknown): Promise<EnhanceReply> {
    const request = validateEnhanceRequest(raw)
    const source = parseEnhanceSource(request.sourceUrl, this.options.isAllowedFile) ??
      (this.options.webChapterPages ? await this.webSource(request.sourceUrl) : null)
    if (!source) throw new Error('This chapter is not in your library.')
    if (request.generation < this.generation) return { generation: request.generation, results: [], queued: [] }

    if (!this.source || this.source.url !== source.url) {
      // Another chapter: whatever was planned for the old one is stale.
      this.dropWork()
      this.folderNames.clear()
      this.webPages.clear()
    }
    this.generation = request.generation
    this.source = source

    await this.options.cache.init()
    const results: EnhancePageResult[] = []
    const queued: number[] = []
    const wanted: WantedPage[] = []
    for (let index = 0; index < request.pages.length; index++) {
      const page = request.pages[index]
      const visible = index < request.visibleCount
      let identity: PageIdentity
      try {
        identity = await this.identify(source, page)
      } catch (error) {
        results.push({ sourceUrl: source.url, page, status: 'failed', error: messageOf(error) })
        continue
      }
      if (!ENGINE_INPUT.has(identity.extension) && identity.kind !== 'pdf') {
        results.push({ sourceUrl: source.url, page, status: 'skipped', error: 'This image type cannot be enhanced.' })
        continue
      }
      const cached = await this.options.cache.lookup(identity.name)
      if (cached) {
        results.push({ sourceUrl: source.url, page, status: 'ready', url: enhancedUrl(identity.name) })
        continue
      }
      queued.push(page)
      if (this.active?.sourceUrl === source.url && this.active.pages.includes(page)) continue
      wanted.push({ page, visible })
    }

    // The user jumped: the run in progress holds none of the pages now wanted on screen.
    const visibleWork = wanted.filter((item) => item.visible).map((item) => item.page)
    if (this.active && visibleWork.length && !this.active.pages.some((page) => request.pages.includes(page))) {
      this.cancelActive()
    }
    this.wanted = wanted
    void this.pump()
    return { generation: request.generation, results, queued }
  }

  /** Toggle off or reader closed: drop the queue and stop the tool run. */
  cancel(): void {
    this.dropWork()
    this.source = null
    this.folderNames.clear()
    this.webPages.clear()
  }

  async clearCache(): Promise<ReturnType<EnhanceCache['stats']>> {
    this.cancel()
    // Let a cancelled run finish its cleanup so it cannot put a page back afterwards.
    await this.whenIdle()
    const stats = await this.options.cache.clear()
    this.emit({ type: 'cleared' })
    return stats
  }

  stats(): ReturnType<EnhanceCache['stats']> {
    return this.options.cache.stats()
  }

  /** Resolves when no run is active or queued (tests, cache clearing). */
  whenIdle(): Promise<void> {
    if (!this.active && !this.wanted.length && !this.pumping) return Promise.resolve()
    return new Promise((resolveIdle) => this.idleWaiters.push(resolveIdle))
  }

  /* ---------------------------------------------------------------- */

  private dropWork(): void {
    this.wanted = []
    this.cancelActive()
  }

  private cancelActive(): void {
    if (!this.active) return
    this.active.cancelled = true
    this.options.engine.cancel(this.active.id)
  }

  private async pump(): Promise<void> {
    if (this.pumping) return
    this.pumping = true
    try {
      while (this.wanted.length && this.source) {
        const source = this.source
        const visible = this.wanted.filter((item) => item.visible)
        const batch = (visible.length ? visible : this.wanted).map((item) => item.page)
        this.wanted = this.wanted.filter((item) => !batch.includes(item.page))
        await this.run(source, batch)
      }
    } finally {
      this.pumping = false
      if (!this.active && !this.wanted.length) {
        const waiters = this.idleWaiters
        this.idleWaiters = []
        for (const waiter of waiters) waiter()
      }
    }
  }

  private async run(source: EnhanceSource, pages: number[]): Promise<void> {
    const run: ActiveRun = { id: `enhance-${randomUUID()}`, sourceUrl: source.url, pages, cancelled: false }
    this.active = run
    const workDir = join(this.workRoot, run.id)
    const inputDir = join(workDir, 'in')
    const outputDir = join(workDir, 'out')
    const fail = (page: number, error: string) =>
      this.emitPage({ sourceUrl: source.url, page, status: 'failed', error })
    try {
      const status = await this.options.engine.detectUpscaler()
      if (run.cancelled) return
      if (!status.available) {
        for (const page of pages) fail(page, status.reason ?? 'The upscaler is not available.')
        return
      }
      await fsp.mkdir(inputDir, { recursive: true })
      const inputs: { page: number; input: string; name: string }[] = []
      for (const page of pages) {
        if (run.cancelled) return
        try {
          const identity = await this.identify(source, page)
          const input = await this.prepareInput(source, page, identity, inputDir, run.id)
          if (run.cancelled) return
          inputs.push({ page, input, name: identity.name })
        } catch (error) {
          if (run.cancelled) return
          fail(page, messageOf(error))
        }
      }
      if (!inputs.length || run.cancelled) return

      const result = await this.options.engine.start({
        id: run.id,
        inputs: inputs.map((item) => item.input),
        outputDir,
        model: ENHANCE_MODEL,
        scale: ENHANCE_SCALE,
        format: 'jpg',
        interactive: true
      })
      if (run.cancelled || result.cancelled) return
      const protect = new Set(inputs.map((item) => item.name))
      for (const item of inputs) {
        const file = result.files.find((entry) => entry.input === item.input)
        if (!file?.ok || !file.output) {
          fail(item.page, file?.error ?? result.error ?? 'The upscaler produced no image.')
          continue
        }
        try {
          await this.options.cache.put(item.name, file.output, protect)
        } catch (error) {
          fail(item.page, `The enhanced page could not be saved. ${messageOf(error)}`)
          continue
        }
        // A cache clear or chapter switch during the run: the page is cached, but nobody waits for it.
        if (run.cancelled) continue
        this.emitPage({ sourceUrl: source.url, page: item.page, status: 'ready', url: enhancedUrl(item.name) })
      }
    } catch (error) {
      if (!run.cancelled) for (const page of pages) fail(page, messageOf(error))
    } finally {
      if (this.active === run) this.active = null
      await fsp.rm(workDir, { recursive: true, force: true }).catch(() => {})
    }
  }

  /**
   * A web chapter: its URL is the identity, and the pages resolve through the
   * sources. Null when the URL is not a reachable web chapter.
   */
  private async webSource(url: string): Promise<EnhanceSource | null> {
    if (!/^https?:\/\//i.test(url)) return null
    try {
      const images = await this.webPageList(url)
      return images.length ? { url, kind: 'web', path: url } : null
    } catch {
      return null
    }
  }

  /** The page image URLs of one web chapter, resolved once per chapter. */
  private webPageList(chapterUrl: string): Promise<string[]> {
    let list = this.webPages.get(chapterUrl)
    if (!list) {
      list = this.options.webChapterPages!(chapterUrl).then((images) => {
        if (!images || !images.length) throw new Error('The chapter has no pages.')
        return images
      })
      // A failed lookup is not remembered: the next request tries again.
      list.catch(() => this.webPages.delete(chapterUrl))
      this.webPages.set(chapterUrl, list)
    }
    return list
  }

  /** Cache name and engine input details of one page of the current file version. */
  private async identify(source: EnhanceSource, page: number): Promise<PageIdentity> {
    const base = { page, model: ENHANCE_MODEL, scale: ENHANCE_SCALE }
    if (source.kind === 'web') {
      const images = await this.webPageList(source.url)
      const imageUrl = images[page - 1]
      if (!imageUrl) throw new Error(`Page ${page} does not exist.`)
      // The image URL is the identity: the same page always hashes to the same cache file.
      return {
        name: enhanceCacheName({ ...base, sourcePath: imageUrl, size: 0, mtimeMs: 0 }),
        kind: 'web',
        imageUrl,
        extension: urlExtension(imageUrl)
      }
    }
    if (source.kind === 'images') {
      const names = await this.namesOf(source.path)
      const name = names[page - 1]
      if (!name) throw new Error(`Page ${page} does not exist.`)
      const imagePath = join(source.path, name)
      const stat = await fsp.stat(imagePath)
      return {
        name: enhanceCacheName({ ...base, sourcePath: imagePath, size: stat.size, mtimeMs: stat.mtimeMs }),
        kind: 'images',
        imagePath,
        extension: plainEnding(extname(name))
      }
    }
    const stat = await fsp.stat(source.path)
    if (!stat.isFile()) throw new Error('This chapter can no longer be found.')
    const name = enhanceCacheName({ ...base, sourcePath: source.path, size: stat.size, mtimeMs: stat.mtimeMs })
    if (source.kind === 'zip') {
      const entries = await archivePages(source.path)
      const entry = entries[page - 1]
      if (!entry) throw new Error(`Page ${page} does not exist.`)
      return { name, kind: 'zip', entryIndex: page - 1, extension: plainEnding(extname(entry.name)) }
    }
    return { name, kind: 'pdf', extension: '.png' }
  }

  private namesOf(folder: string): Promise<string[]> {
    let names = this.folderNames.get(folder)
    if (!names) {
      names = folderImages(folder)
      this.folderNames.set(folder, names)
      names.catch(() => this.folderNames.delete(folder))
    }
    return names
  }

  /** Copy, extract or render the page into the run's input folder (the library is only read). */
  private async prepareInput(source: EnhanceSource, page: number, identity: PageIdentity, inputDir: string, runId: string): Promise<string> {
    if (identity.kind === 'web') {
      const fetchBytes = this.options.webImageBytes
      if (!fetchBytes) throw new Error('Web pages can only be enhanced in the app window.')
      const fetched = await fetchBytes(identity.imageUrl!)
      if (!fetched || !fetched.bytes.length) throw new Error(`Page ${page} could not be fetched.`)
      if (fetched.bytes.byteLength > MAX_PAGE_BYTES) throw new Error(`Page ${page} is too large to enhance.`)
      const extension = contentTypeExtension(fetched.contentType) ?? '.jpg'
      const target = join(inputDir, `p${page}${extension}`)
      await fsp.writeFile(target, Buffer.from(fetched.bytes))
      return target
    }
    if (identity.kind === 'images') {
      if (!ENGINE_INPUT.has(identity.extension)) throw new Error('This image type cannot be enhanced.')
      const target = join(inputDir, `p${page}${identity.extension}`)
      await fsp.copyFile(identity.imagePath!, target)
      return target
    }
    if (identity.kind === 'zip') {
      if (!ENGINE_INPUT.has(identity.extension)) throw new Error('This image type cannot be enhanced.')
      const entry = (await archivePages(source.path))[identity.entryIndex!]
      if (!entry) throw new Error(`Page ${page} does not exist.`)
      const bytes = await readEntry(source.path, entry)
      if (!bytes.length) throw new Error(`Page ${page} is empty.`)
      const target = join(inputDir, `p${page}${identity.extension}`)
      await fsp.writeFile(target, bytes)
      return target
    }
    const request = this.options.requestPdfPage
    if (!request) throw new Error('PDF pages can only be enhanced in the app window.')
    const response = await request({ requestId: randomUUID(), jobId: runId, sourceUrl: source.url, page })
    if (!response || !(response.png instanceof Uint8Array) || response.png.byteLength === 0) {
      throw new Error(`Page ${page} could not be rendered as an image.`)
    }
    if (response.png.byteLength > MAX_PAGE_BYTES) throw new Error(`Page ${page} is too large to enhance.`)
    const target = join(inputDir, `p${page}.png`)
    await fsp.writeFile(target, Buffer.from(response.png))
    return target
  }

  private emitPage(result: EnhancePageResult): void {
    this.emit({ type: 'page', generation: this.generation, result })
  }

  private emit(event: EnhanceEvent): void {
    try {
      this.options.onEvent?.(event)
    } catch {
      // A broken listener must never stop the queue.
    }
  }
}

export const enhancedUrl = (name: string): string => `manga://enhanced/${name}`
