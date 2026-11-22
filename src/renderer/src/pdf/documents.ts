import { getDocument, GlobalWorkerOptions, PDFDataRangeTransport, type PDFDocumentProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

GlobalWorkerOptions.workerSrc = workerUrl

const CHUNK = 1 << 20 // ~1 MB range chunks
const MAX_IMAGE_BYTES = 4096 * 4096 * 4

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
  private entries = new Map<string, { promise: Promise<OpenedDocument>; used: number }>()
  private clock = 0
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
