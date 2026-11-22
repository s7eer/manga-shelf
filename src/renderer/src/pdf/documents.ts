import { getDocument, GlobalWorkerOptions, PDFDataRangeTransport, type PDFDocumentProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

GlobalWorkerOptions.workerSrc = workerUrl

const CHUNK = 1 << 20 // ~1 MB range chunks
const MAX_IMAGE_BYTES = 4096 * 4096 * 4
/**
 * pdf.js never gives back the chunks its range transport hands it, so a long
 * reading session keeps every page it visited in memory. Once a pooled document
 * has pulled in more than this, it is reopened on an idle renderer and the old
 * one destroyed (rendered canvases and page sizes stay cached by URL).
 */
const RECYCLE_BYTES = 96 * 1024 * 1024

/**
 * Lets the pool ask whether a page render is in flight without importing
 * renderer.ts (renderer.ts imports this module, so that would be circular).
 * renderer.ts wires this to `!pageRenderer.isBusy()`.
 */
let pageRendererIdle: () => boolean = () => true

export function setPageRendererIdleProbe(probe: () => boolean): void {
  pageRendererIdle = probe
}

export function chapterFileUrl(rootPath: string, file: string): string {
  const root = rootPath.replace(/[\\/]+$/, '')
  return `manga://file/${encodeURIComponent(`${root}\\${file}`)}`
}

async function fetchRange(url: string, begin: number, endInclusive: number): Promise<Response> {
  const response = await fetch(url, { headers: { Range: `bytes=${begin}-${endInclusive}` }, cache: 'no-store' })
  if (response.status !== 206 && response.status !== 200) throw new Error(`Could not read ${url} (${response.status})`)
  return response
}

/**
 * pdf.js only issues HTTP Range requests for http(s) URLs, so for manga:// we
 * hand it a range transport that fetches the bytes it asks for (206 responses).
 */
class MangaRangeTransport extends PDFDataRangeTransport {
  private aborted = false
  /** Bytes handed to pdf.js so far (it keeps every loaded chunk). */
  loaded: number
  constructor(private readonly url: string, length: number, initial: Uint8Array) {
    super(length, initial)
    this.loaded = initial.byteLength
  }

  requestDataRange(begin: number, end: number): void {
    fetchRange(this.url, begin, end - 1)
      .then((response) => response.arrayBuffer())
      .then((buffer) => {
        if (this.aborted) return
        this.loaded += buffer.byteLength
        this.onDataRange(begin, new Uint8Array(buffer))
      })
      .catch((error) => console.warn('range request failed', begin, end, error))
  }

  abort(): void {
    this.aborted = true
  }
}

export interface OpenedDocument {
  url: string
  doc: PDFDocumentProxy
  byteLength: number
  loadedBytes(): number
}

interface PoolEntry {
  promise: Promise<OpenedDocument>
  /** Logical clock value of the last get(); higher means more recently used. */
  used: number
}

export async function openDocument(url: string): Promise<OpenedDocument> {
  const first = await fetchRange(url, 0, CHUNK - 1)
  const total = Number(/\/(\d+)\s*$/.exec(first.headers.get('Content-Range') ?? '')?.[1] ?? first.headers.get('Content-Length'))
  const initial = new Uint8Array(await first.arrayBuffer())
  const common = {
    isEvalSupported: false,
    enableXfa: false,
    useSystemFonts: false,
    stopAtErrors: false,
    // Huge scans (ch1 is 3664x5200, joined spreads 7372x5200) are downsized in the
    // worker to at most ~16.7 MP; pages never render above 4096 px anyway.
    canvasMaxAreaInBytes: MAX_IMAGE_BYTES
  } as const
  if (!total || initial.byteLength >= total) {
    const doc = await getDocument({ data: initial, ...common }).promise
    return { url, doc, byteLength: initial.byteLength, loadedBytes: () => initial.byteLength }
  }
  const range = new MangaRangeTransport(url, total, initial)
  const doc = await getDocument({
    range,
    rangeChunkSize: CHUNK,
    disableAutoFetch: true,
    disableStream: true,
    ...common
  }).promise
  return { url, doc, byteLength: total, loadedBytes: () => range.loaded }
}

/**
 * Keeps at most `max` PDF documents open (current + next chapter) and
 * destroys the least recently used ones.
 */
export class DocumentPool {
  private entries = new Map<string, PoolEntry>()
  /** Open leases per URL (see withDocument); a leased document is never recycled. */
  private inUse = new Map<string, number>()
  private clock = 0
  private recycling = false
  constructor(private readonly max = 2) {}

  get(url: string): Promise<OpenedDocument> {
    let entry = this.entries.get(url)
    if (!entry) {
      const promise = openDocument(url)
      entry = { promise, used: 0 }
      this.entries.set(url, entry)
      promise.catch(() => this.entries.delete(url))
    }
    entry.used = ++this.clock
    this.trim()
    return entry.promise
  }

  has(url: string): boolean {
    return this.entries.has(url)
  }

  /**
   * Leases the document for `url` while `run` uses it. The lease stops
   * recycleLargeDocuments() from swapping the document (and destroying the old
   * one) underneath the caller. The check that took the lease happens before
   * `get()` is awaited, so there is no gap between resolving and using it.
   */
  async withDocument<T>(url: string, run: (doc: PDFDocumentProxy) => Promise<T>): Promise<T> {
    this.inUse.set(url, (this.inUse.get(url) ?? 0) + 1)
    try {
      const { doc } = await this.get(url)
      return await run(doc)
    } finally {
      // Runs on every path, including a failing get().
      const remaining = (this.inUse.get(url) ?? 0) - 1
      if (remaining > 0) this.inUse.set(url, remaining)
      else this.inUse.delete(url)
      void this.recycleLargeDocuments()
    }
  }

  /**
   * Reopen pooled documents whose range transport has loaded more than
   * RECYCLE_BYTES, so pdf.js drops the chunks it is holding. Only runs when no
   * page render is queued/running and skips documents that are leased; the
   * replacement takes the old entry's place (and its LRU position), so the
   * rendered canvases and cached page sizes — keyed by URL — stay valid.
   * Deliberately does not call onEvict/forgetDocument.
   */
  async recycleLargeDocuments(): Promise<void> {
    if (this.recycling || !pageRendererIdle()) return
    this.recycling = true
    try {
      const snapshot = [...this.entries]
      const oversized: { url: string; entry: PoolEntry; opened: OpenedDocument }[] = []
      for (const [url, entry] of snapshot) {
        if ((this.inUse.get(url) ?? 0) > 0) continue
        // A failed open has nothing to recycle; null keeps the rejection handled.
        const opened = await entry.promise.catch(() => null)
        if (!opened) continue
        // Evicted, replaced or trimmed while we were awaiting it.
        if (this.entries.get(url) !== entry) continue
        if (opened.loadedBytes() <= RECYCLE_BYTES) continue
        oversized.push({ url, entry, opened })
      }
      for (const { url, entry, opened } of oversized) {
        if (!pageRendererIdle()) return
        if ((this.inUse.get(url) ?? 0) > 0) continue
        if (this.entries.get(url) !== entry) continue
        const replacement: PoolEntry = { promise: openDocument(url), used: entry.used }
        replacement.promise.catch(() => {
          if (this.entries.get(url) === replacement) this.entries.delete(url)
        })
        this.entries.set(url, replacement)
        await opened.doc.loadingTask.destroy().catch(() => {})
      }
    } finally {
      this.recycling = false
    }
  }

  private trim(): void {
    while (this.entries.size > this.max) {
      let oldest: string | null = null
      let oldestUse = Infinity
      for (const [url, entry] of this.entries) {
        if (entry.used < oldestUse) { oldest = url; oldestUse = entry.used }
      }
      if (!oldest) return
      const entry = this.entries.get(oldest)!
      this.entries.delete(oldest)
      entry.promise.then(({ doc }) => doc.loadingTask.destroy()).catch(() => {})
      this.onEvict?.(oldest)
    }
  }

  onEvict?: (url: string) => void

  /** Release cached page data in all open documents (fails harmlessly while a page renders). */
  async cleanupAll(): Promise<void> {
    for (const entry of this.entries.values()) {
      try {
        const { doc } = await entry.promise
        await doc.cleanup()
      } catch { /* busy or closed */ }
    }
  }

  openCount(): number {
    return this.entries.size
  }

  async stats() {
    const docs = []
    for (const [url, entry] of this.entries) {
      try {
        const opened = await entry.promise
        docs.push({ file: decodeURIComponent(url).split(/[\\/]/).pop(), size: opened.byteLength, loaded: opened.loadedBytes() })
      } catch { /* failed */ }
    }
    return docs
  }

  async destroyAll(): Promise<void> {
    const all = [...this.entries.values()]
    this.entries.clear()
    await Promise.all(all.map((entry) => entry.promise.then(({ doc }) => doc.loadingTask.destroy()).catch(() => {})))
  }
}

export const documentPool = new DocumentPool(2)
