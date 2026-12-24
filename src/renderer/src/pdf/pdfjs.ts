/** pdf.js, and what needs its classes. Fetched when the first PDF is opened: it is the largest single part of the app's code. */
import { getDocument, GlobalWorkerOptions, PDFDataRangeTransport } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

GlobalWorkerOptions.workerSrc = workerUrl

export { getDocument }

/**
 * pdf.js only issues HTTP Range requests for http(s) URLs, so for manga:// we
 * hand it a range transport that fetches the bytes it asks for (206 responses).
 */
export class MangaRangeTransport extends PDFDataRangeTransport {
  private aborted = false
  /** Bytes handed to pdf.js so far (it keeps every loaded chunk). */
  loaded: number
  constructor(
    private readonly fetchRange: (begin: number, endInclusive: number) => Promise<Response>,
    length: number,
    initial: Uint8Array,
    private readonly onFailure: (error: unknown) => void
  ) {
    super(length, initial)
    this.loaded = initial.byteLength
  }

  requestDataRange(begin: number, end: number): void {
    this.fetchRange(begin, end - 1)
      .then((response) => response.arrayBuffer())
      .then((buffer) => {
        if (this.aborted) return
        this.loaded += buffer.byteLength
        this.onDataRange(begin, new Uint8Array(buffer))
      })
      .catch((error) => {
        if (this.aborted) return
        this.aborted = true
        // pdf.js has no onDataError hook in this version: the caller destroys the
        // loading task so every pending page/render promise is rejected.
        this.onFailure(error)
      })
  }

  abort(): void {
    this.aborted = true
  }
}
