import { isAcross, otherSide, turnSize, type Turn } from '../../../shared/turned-pages'
import { isLight } from '../state/light'
import { pageTurns } from '../state/page-turns'
import { documentPool, setPageRendererIdleProbe } from './documents'
import type { Dots, PagePiece } from './dots'
import { saysOf, seenSides } from './page-sides'
import { drawPdfPage, forgetScans } from './pdf-page'
import { hasChanged, unfinishedFile } from './pictures'
import { FALLBACK_SIZE, imagePageSize, imagePages, isImageSource, renderImagePage, setImageSourceEvictListener, type PageSize } from './sources'

export type { Dots, PagePiece, PageSize }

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

interface Task {
  key: string
  priority: number
  prefetch: boolean
  /** Renderer incarnation the task was queued in; results from an old one are not cached. */
  generation: number
  /** A small picture for a list of pages: whoever asked for it keeps it. */
  small?: true
  run: () => Promise<HTMLCanvasElement>
  resolve: (canvas: HTMLCanvasElement) => void
  reject: (error: unknown) => void
}

export class AbortedRender extends Error {
  constructor() {
    super('render dropped')
  }
}

/** Page sizes per source URL, as the file has them (PDF points, 1 pt = 1 px for these scans; image pixels for image chapters). */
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

/** The size of a page as its file has it. */
export async function getFileSize(url: string, page: number): Promise<PageSize> {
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
    // Not kept while it is only a guess: its file may be read another time.
    if (size) sizesFor(url).set(page, size)
    return size ?? FALLBACK_SIZE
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

export const peekFileSize = (url: string, page: number): PageSize | undefined => sizeCache.get(url)?.get(page)

/** The size of a page as it is seen: one that is turned by a quarter is as wide as its file is tall. */
export const getPageSize = async (url: string, page: number): Promise<PageSize> => turnSize(await getFileSize(url, page), pageTurns.at(url, page))
export const peekPageSize = (url: string, page: number): PageSize | undefined => {
  const size = peekFileSize(url, page)
  return size && turnSize(size, pageTurns.at(url, page))
}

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

  /** A page that is turned is another picture. */
  private key(url: string, page: number, dots: Dots | null, piece?: PagePiece) {
    const turn = pageTurns.at(url, page)
    return `${url}#${page}${turn ? `~${turn}` : ''}${piece ? `/${piece.index}of${piece.of}` : ''}@${dots ? `${dots.width}x${dots.height ?? ''}` : ''}`
  }

  /**
   * True while any page render is queued or running. Background work that must
   * not disturb the renderer — such as recycling an oversized document — waits
   * for this via the pool's idle probe.
   */
  isBusy(): boolean {
    return this.running > 0 || this.queue.length > 0
  }

  /** A cached canvas for this page at exactly this size, if any. */
  peek(url: string, page: number, dots: Dots, piece?: PagePiece): HTMLCanvasElement | undefined {
    const key = this.key(url, page, dots, piece)
    const canvas = this.cache.get(key)
    if (canvas) {
      this.cache.delete(key)
      this.cache.set(key, canvas)
    }
    return canvas
  }

  /** Any cached rendering of this page (used as a placeholder while re-rendering). */
  peekAny(url: string, page: number, piece?: PagePiece): HTMLCanvasElement | undefined {
    let found: HTMLCanvasElement | undefined
    const tail = `${piece ? `/${piece.index}of${piece.of}` : ''}@`
    for (const turn of [0, 1, 2, 3]) {
      const prefix = `${url}#${page}${turn ? `~${turn}` : ''}${tail}`
      for (const [key, canvas] of this.cache) if (key.startsWith(prefix)) found = canvas
    }
    return found
  }

  render(url: string, page: number, dots: Dots, options: { priority?: number; prefetch?: boolean; piece?: PagePiece } = {}): Promise<HTMLCanvasElement> {
    const { piece } = options, turn = pageTurns.at(url, page)
    const key = this.key(url, page, dots, piece)
    const cached = this.peek(url, page, dots, piece)
    if (cached && unfinishedFile(cached)) return this.lookAgain(key, cached, () => this.render(url, page, dots, options))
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
        run: () => this.draw(url, page, turn, dots, piece),
        resolve,
        reject
      })
    })
    this.inflight.set(key, promise)
    // One that was dropped is out of here already, and the same page may be under way again.
    const forget = () => { if (this.inflight.get(key) === promise) this.inflight.delete(key) }
    promise.then(forget, forget)
    this.pump()
    return promise
  }

  /**
   * A small picture of a page, for a list of them. The pages somebody reads always come first, and it takes the place of
   * none of them here: the canvas is the caller's. A turn of the page drops what still waits (AbortedRender): ask again then.
   */
  small(url: string, page: number, width: number, maxEdge: number): Promise<HTMLCanvasElement> {
    const turn = pageTurns.at(url, page)
    return new Promise((resolve, reject) => {
      this.queue.push({
        key: `${url}#${page}~small`, priority: 1000, prefetch: true, small: true, generation: this.generation,
        run: () => this.draw(url, page, turn, { width }, undefined, maxEdge), resolve, reject
      })
      this.pump()
    })
  }

  /** A page whose file could not be read, or ended too soon, is only as good as that file: it is drawn anew when another one is there. */
  private async lookAgain(key: string, cached: HTMLCanvasElement, draw: () => Promise<HTMLCanvasElement>): Promise<HTMLCanvasElement> {
    if (!(await hasChanged(unfinishedFile(cached)!))) return cached
    if (this.cache.get(key) === cached) this.evict(key)
    return draw()
  }

  /**
   * Drop queued (not yet started) prefetch work, e.g. after the reader moved. It leaves the list of what is under way at
   * once: a page that asks for the same picture in this very moment would wait for one that never comes, and stay empty.
   */
  dropPrefetch(): void {
    const dropped = this.queue.filter((task) => task.prefetch)
    this.queue = this.queue.filter((task) => !task.prefetch)
    this.drop(dropped)
  }

  private drop(tasks: Task[]): void {
    for (const task of tasks) {
      this.inflight.delete(task.key)
      task.reject(new AbortedRender())
    }
  }

  /** Forget everything rendered from a document that was closed. */
  forgetDocument(url: string): void {
    for (const key of [...this.cache.keys()]) if (key.startsWith(`${url}#`)) this.evict(key)
    sizeCache.delete(url)
    seenSides.forget(url)
    forgetScans(url)
  }

  /** Drop every queued render and rendered page (e.g. when leaving the reader). */
  clear(): void {
    // Renders already running cannot be stopped, but their results must not
    // reappear in the cache after this reset (the reader is gone and their
    // document is about to be destroyed).
    this.generation++
    this.drop(this.queue.splice(0))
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
          if (task.generation === this.generation && !task.small) this.store(task.key, canvas)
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

  private async draw(url: string, pageNumber: number, turn: Turn, dots: Dots, piece: PagePiece = { index: 0, of: 1 }, maxEdge = MAX_EDGE): Promise<HTMLCanvasElement> {
    const canvas = await this.paint(url, pageNumber, turn, dots, piece, maxEdge)
    if (turn) canvas.dataset.drawnTurned = String(turn)
    // A page that is there tells in passing on which side of the book it lay, as its file has it.
    if (!isAcross(turn) && piece.of === 1 && !seenSides.of(url).has(pageNumber) && !unfinishedFile(canvas) && !canvas.dataset.unreadable) {
      const says = saysOf(canvas)
      seenSides.note(url, pageNumber, says && turn ? otherSide(says) : says)
    }
    return canvas
  }

  private async paint(url: string, pageNumber: number, turn: Turn, dots: Dots, piece: PagePiece, maxEdge: number): Promise<HTMLCanvasElement> {
    if (isImageSource(url)) return renderImagePage(url, pageNumber, dots, { maxEdge, placeholderOnError: true, piece, turn })
    // Leased for the whole render, so a background recycle cannot destroy this document mid-paint.
    return documentPool.withDocument(url, async (doc) => {
      const page = await doc.getPage(pageNumber)
      try {
        return await drawPdfPage(url, page, dots, piece, maxEdge, turn)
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
