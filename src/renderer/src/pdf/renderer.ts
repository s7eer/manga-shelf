import { isLight } from '../state/light'
import { documentPool, setPageRendererIdleProbe } from './documents'
import { imagePageSize, imagePages, isImageSource, renderImagePage, setImageSourceEvictListener, type PageSize } from './sources'

export type { PageSize }

/** Long-edge cap for a rendered page bitmap. */
export const MAX_EDGE = 4096
/** At most this many rendered pages are kept… */
const LRU_SIZE = 12
/** …and at most this many bytes of bitmaps (high zoom on a big screen hits this first). */
const LRU_BYTES = 160 * 1024 * 1024
/** …half of that in light mode. */
const LRU_BYTES_LIGHT = 80 * 1024 * 1024
/** Never evict below this many pages (what is on screen plus the next spread). */
const LRU_MIN = 4
const CONCURRENCY = 2

export const quantize = (pixels: number): number => Math.max(32, Math.ceil(pixels / 32) * 32)

/** A page too long for one bitmap is drawn in pieces of the same height, counted from the top. */
export interface PagePiece {
  index: number
  of: number
}

interface Task {
  key: string
  priority: number
  prefetch: boolean
  /** Renderer incarnation the task was queued in; results from an old one are not cached. */
  generation: number
  run: () => Promise<HTMLCanvasElement>
  resolve: (canvas: HTMLCanvasElement) => void
  reject: (error: unknown) => void
}

export class AbortedRender extends Error {
  constructor() {
    super('render dropped')
  }
}

/** Page sizes per source URL (PDF points, 1 pt = 1 px for these scans; image pixels for image chapters). */
const sizeCache = new Map<string, Map<number, PageSize>>()

/**
 * The size map for `url`, looked up when a size is stored (not before an await): a call that
 * started before the map existed must not replace it with a fresh one and drop the sizes
 * other calls stored in the meantime.
 */
function sizesFor(url: string): Map<number, PageSize> {
  let sizes = sizeCache.get(url)
  if (!sizes) sizeCache.set(url, (sizes = new Map()))
  return sizes
}

export async function getPageSize(url: string, page: number): Promise<PageSize> {
  const known = sizeCache.get(url)?.get(page)
  if (known) return known
  if (isImageSource(url)) {
    // The page list carries every size read from the image headers: cache them all at once.
    const pages = await imagePages(url)
    const sizes = sizesFor(url)
    pages.forEach((info, index) => {
      if (info.width && info.height && !sizes.has(index + 1)) sizes.set(index + 1, { width: info.width, height: info.height })
    })
    const size = sizes.get(page) ?? (await imagePageSize(url, page, pages))
    sizesFor(url).set(page, size)
    return size
  }
  // Leased: the document cannot be recycled between getPage() and the read.
  const size = await documentPool.withDocument(url, async (doc) => {
    const pdfPage = await doc.getPage(page)
    const viewport = pdfPage.getViewport({ scale: 1 })
    return { width: viewport.width, height: viewport.height }
  })
  sizesFor(url).set(page, size)
  return size
}

export const peekPageSize = (url: string, page: number): PageSize | undefined => sizeCache.get(url)?.get(page)

/**
 * Renders pages to canvases at display size × devicePixelRatio and keeps an
 * LRU of ~12 rendered pages.
 */
const bytesOf = (canvas: HTMLCanvasElement) => canvas.width * canvas.height * 4

class PageRenderer {
  private cache = new Map<string, HTMLCanvasElement>()
  private cachedCanvases = new Set<HTMLCanvasElement>()
  private cacheBytes = 0
  private inflight = new Map<string, Promise<HTMLCanvasElement>>()
  private queue: Task[] = []
  private running = 0
  private generation = 0

  private key(url: string, page: number, pixelWidth: number, piece?: PagePiece) {
    return `${url}#${page}${piece ? `/${piece.index}of${piece.of}` : ''}@${pixelWidth}`
  }

  /**
   * True while any page render is queued or running. Background work that must
   * not disturb the renderer — such as recycling an oversized document — waits
   * for this via the pool's idle probe.
   */
  isBusy(): boolean {
    return this.running > 0 || this.queue.length > 0
  }

  /** A cached canvas for this page at exactly this width, if any. */
  peek(url: string, page: number, pixelWidth: number, piece?: PagePiece): HTMLCanvasElement | undefined {
    const key = this.key(url, page, quantize(pixelWidth), piece)
    const canvas = this.cache.get(key)
    if (canvas) {
      this.cache.delete(key)
      this.cache.set(key, canvas)
    }
    return canvas
  }

  /** Any cached rendering of this page (used as a placeholder while re-rendering). */
  peekAny(url: string, page: number, piece?: PagePiece): HTMLCanvasElement | undefined {
    const prefix = this.key(url, page, 0, piece).slice(0, -1)
    let found: HTMLCanvasElement | undefined
    for (const [key, canvas] of this.cache) if (key.startsWith(prefix)) found = canvas
    return found
  }

  render(url: string, page: number, pixelWidth: number, options: { priority?: number; prefetch?: boolean; piece?: PagePiece } = {}): Promise<HTMLCanvasElement> {
    const width = quantize(pixelWidth)
    const { piece } = options
    const key = this.key(url, page, width, piece)
    const cached = this.peek(url, page, width, piece)
    if (cached) return Promise.resolve(cached)
    const pending = this.inflight.get(key)
    if (pending) {
      const queued = this.queue.find((task) => task.key === key)
      if (queued && !options.prefetch) {
        queued.prefetch = false
        queued.priority = Math.min(queued.priority, options.priority ?? 0)
      }
      return pending
    }
    const promise = new Promise<HTMLCanvasElement>((resolve, reject) => {
      this.queue.push({
        key,
        priority: options.priority ?? 0,
        prefetch: options.prefetch ?? false,
        generation: this.generation,
        run: () => this.draw(url, page, width, piece),
        resolve,
        reject
      })
    })
    this.inflight.set(key, promise)
    const forget = () => this.inflight.delete(key)
    promise.then(forget, forget)
    this.pump()
    return promise
  }

  /** Drop queued (not yet started) prefetch work, e.g. after the reader moved. */
  dropPrefetch(): void {
    const keep: Task[] = []
    for (const task of this.queue) {
      if (task.prefetch) task.reject(new AbortedRender())
      else keep.push(task)
    }
    this.queue = keep
  }

  /** Forget everything rendered from a document that was closed. */
  forgetDocument(url: string): void {
    for (const key of [...this.cache.keys()]) if (key.startsWith(`${url}#`)) this.evict(key)
    sizeCache.delete(url)
  }

  /** Drop every queued render and rendered page (e.g. when leaving the reader). */
  clear(): void {
    // Renders already running cannot be stopped, but their results must not
    // reappear in the cache after this reset (the reader is gone and their
    // document is about to be destroyed).
    this.generation++
    for (const task of this.queue) task.reject(new AbortedRender())
    this.queue = []
    for (const key of [...this.cache.keys()]) this.evict(key)
  }

  /**
   * Called when a canvas leaves the screen. If the LRU no longer holds it, free its
   * bitmap right away instead of waiting for garbage collection (which rarely runs,
   * because the JS heap stays tiny while the bitmaps — and their GPU copies — are large).
   */
  releaseIfUnused(canvas: Node | null | undefined): void {
    if (!(canvas instanceof HTMLCanvasElement) || this.cachedCanvases.has(canvas) || canvas.isConnected) return
    canvas.width = 0
    canvas.height = 0
  }

  stats() {
    return { cached: this.cache.size, canvasBytes: this.cacheBytes, queued: this.queue.length, running: this.running }
  }

  private pump(): void {
    while (this.running < CONCURRENCY && this.queue.length) {
      this.queue.sort((a, b) => Number(a.prefetch) - Number(b.prefetch) || a.priority - b.priority)
      const task = this.queue.shift()!
      this.running++
      task
        .run()
        .then((canvas) => {
          if (task.generation === this.generation) this.store(task.key, canvas)
          task.resolve(canvas)
        }, task.reject)
        .finally(() => {
          this.running--
          this.pump()
          if (!this.running && !this.queue.length) {
            this.scheduleCleanup()
            // Renderer just went idle: now it is safe to swap oversized documents.
            void documentPool.recycleLargeDocuments()
          }
        })
    }
  }

  private cleanupTimer: number | undefined

  /** When rendering goes idle, let pdf.js drop its per-page caches (worker and main thread). */
  private scheduleCleanup() {
    window.clearTimeout(this.cleanupTimer)
    this.cleanupTimer = window.setTimeout(() => {
      if (this.running || this.queue.length) return
      void documentPool.cleanupAll()
    }, 600)
  }

  private store(key: string, canvas: HTMLCanvasElement) {
    if (this.cache.has(key)) this.evict(key)
    this.cache.set(key, canvas)
    this.cachedCanvases.add(canvas)
    this.cacheBytes += bytesOf(canvas)
    while (this.cache.size > LRU_MIN && (this.cache.size > LRU_SIZE || this.cacheBytes > (isLight() ? LRU_BYTES_LIGHT : LRU_BYTES))) {
      this.evict(this.cache.keys().next().value as string)
    }
  }

  private evict(key: string) {
    const canvas = this.cache.get(key)
    if (!canvas) return
    this.cache.delete(key)
    this.cachedCanvases.delete(canvas)
    this.cacheBytes -= bytesOf(canvas)
    // Still on screen? It is freed by releaseIfUnused() when it leaves.
    this.releaseIfUnused(canvas)
  }

  private async draw(url: string, pageNumber: number, pixelWidth: number, piece: PagePiece = { index: 0, of: 1 }): Promise<HTMLCanvasElement> {
    if (isImageSource(url)) return renderImagePage(url, pageNumber, pixelWidth, { maxEdge: MAX_EDGE, placeholderOnError: true })
    // Leased for the whole render, so a background recycle cannot destroy this document mid-paint.
    return documentPool.withDocument(url, async (doc) => {
      const page = await doc.getPage(pageNumber)
      try {
        const base = page.getViewport({ scale: 1 })
        let scale = pixelWidth / base.width
        scale = Math.min(scale, MAX_EDGE / Math.max(base.width, base.height / piece.of))
        const height = Math.max(1, Math.round(base.height * scale / piece.of))
        const viewport = page.getViewport({ scale, offsetY: -height * piece.index })
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(viewport.width))
        canvas.height = height
        canvas.className = 'page-canvas'
        canvas.setAttribute('aria-hidden', 'true')
        // A CPU-backed context keeps big scans out of GPU memory.
        const canvasContext = canvas.getContext('2d', { alpha: false, willReadFrequently: true })!
        await page.render({ canvas, canvasContext, viewport, background: '#ffffff' }).promise
        return canvas
      } finally {
        // Release decoded images held for this page.
        page.cleanup()
      }
    })
  }
}

export const pageRenderer = new PageRenderer()
documentPool.onEvict = (url) => pageRenderer.forgetDocument(url)
setImageSourceEvictListener((url) => pageRenderer.forgetDocument(url))
// documents.ts cannot import this module (that would be circular), so it asks for idleness through this probe.
setPageRendererIdleProbe(() => !pageRenderer.isBusy())
