import type { EnhanceEvent, EnhancePageResult } from '../../../shared/types'
import { showNotice } from '../components/Notices'
import { hasBackend } from '../state/library'

/**
 * Renderer side of "Enhance while reading": which pages have an enhanced copy,
 * with a small set of already-decoded images so a page (or a page-turn leaf)
 * can show it in the same frame. Pages always render normally first; an
 * enhanced copy is only ever laid on top, so a failure never blocks reading.
 */

export type EnhanceStatus = 'pending' | 'ready' | 'failed' | 'skipped'

export interface EnhanceEntry {
  status: EnhanceStatus
  url?: string
  /** Decoded and ready to paint; dropped for pages far away to save memory. */
  image?: HTMLImageElement
}

/** Decoded enhanced pages kept in memory (each can be tens of megabytes). */
const DECODED_LIMIT = 8
const FAILURE_NOTICE = 'Upscaling could not sharpen this page, so it is shown as it is.'

const keyOf = (sourceUrl: string, page: number) => `${sourceUrl}#${page}`

let lastGeneration = 0

/**
 * A number for a new round of requests, higher than every one before it in this
 * window. The main process drops requests older than the newest it has seen, so
 * a reader that opened with a count of its own would be ignored.
 */
export const nextGeneration = (): number => ++lastGeneration

class EnhanceStore {
  private entries = new Map<string, EnhanceEntry>()
  private listeners = new Set<() => void>()
  private decoded: string[] = []
  private decoding = new Set<string>()
  private noticeShown = false
  private attached = false
  private epoch = 0
  private version = 0

  subscribe = (listener: () => void): (() => void) => {
    this.attach()
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Changes whenever any entry changes (for summaries such as the status chip). */
  getVersion = (): number => this.version

  /** Changes when everything was forgotten (cache cleared): the reader asks again. */
  getEpoch = (): number => this.epoch

  /** Stable snapshot for useSyncExternalStore: entries are replaced, never mutated. */
  get(sourceUrl: string, page: number): EnhanceEntry | undefined {
    return this.entries.get(keyOf(sourceUrl, page))
  }

  /** A decoded enhanced image for this page, if one is ready right now. */
  readyImage(sourceUrl: string, page: number): HTMLImageElement | undefined {
    const entry = this.get(sourceUrl, page)
    return entry?.status === 'ready' && entry.image?.complete && entry.image.naturalWidth ? entry.image : undefined
  }

  /** Pages the reader still wants: not ready, failed or skipped. */
  wants(sourceUrl: string, page: number): boolean {
    const status = this.get(sourceUrl, page)?.status
    return !status || status === 'pending'
  }

  markPending(sourceUrl: string, pages: number[]): void {
    let changed = false
    for (const page of pages) {
      const key = keyOf(sourceUrl, page)
      if (this.entries.has(key)) continue
      this.entries.set(key, { status: 'pending' })
      changed = true
    }
    if (changed) this.notify()
  }

  apply(result: EnhancePageResult): void {
    const key = keyOf(result.sourceUrl, result.page)
    if (result.status === 'ready' && result.url) {
      const current = this.entries.get(key)
      if (current?.status === 'ready' && current.url === result.url) return
      this.entries.set(key, { status: 'pending', url: result.url })
      void this.decode(key, result.url)
      return
    }
    this.set(key, { status: result.status === 'skipped' ? 'skipped' : 'failed' })
    if (result.status === 'failed') this.failed()
  }

  /** The request itself failed (engine gone, IPC error): show these pages normally. */
  failPages(sourceUrl: string, pages: number[]): void {
    for (const page of pages) {
      const key = keyOf(sourceUrl, page)
      if (this.entries.get(key)?.status !== 'ready') this.entries.set(key, { status: 'failed' })
    }
    this.notify()
    this.failed()
  }

  /** A ready page whose decoded image was dropped: decode it again. */
  ensureImage(sourceUrl: string, page: number): void {
    const key = keyOf(sourceUrl, page)
    const entry = this.entries.get(key)
    if (entry?.status === 'ready' && entry.url && !entry.image) void this.decode(key, entry.url)
  }

  /** Forget everything (leaving the reader, cache cleared). */
  clear(): void {
    this.epoch++
    for (const entry of this.entries.values()) if (entry.image && !entry.image.isConnected) entry.image.removeAttribute('src')
    this.entries.clear()
    this.decoded = []
    this.decoding.clear()
    this.notify()
  }

  /* ---------------------------------------------------------------- */

  private attach(): void {
    if (this.attached || !hasBackend()) return
    this.attached = true
    window.mangaShelf.onEnhanceEvent((event: EnhanceEvent) => {
      if (event.type === 'cleared') this.clear()
      else this.apply(event.result)
    })
  }

  private async decode(key: string, url: string): Promise<void> {
    if (this.decoding.has(key)) return
    this.decoding.add(key)
    const epoch = this.epoch
    const image = new Image()
    image.decoding = 'async'
    image.alt = ''
    image.draggable = false
    image.className = 'page-enhanced'
    image.src = url
    try {
      await image.decode()
      if (epoch !== this.epoch) return
      this.set(key, { status: 'ready', url, image })
      this.remember(key)
    } catch {
      if (epoch !== this.epoch) return
      // A missing or unreadable file: the normal page stays, quietly.
      this.set(key, { status: 'failed' })
    } finally {
      if (epoch === this.epoch) this.decoding.delete(key)
    }
  }

  private remember(key: string): void {
    this.decoded = [...this.decoded.filter((item) => item !== key), key]
    while (this.decoded.length > DECODED_LIMIT) {
      const index = this.decoded.findIndex((item) => !this.entries.get(item)?.image?.isConnected)
      if (index === -1) break
      const [oldest] = this.decoded.splice(index, 1)
      const entry = this.entries.get(oldest)
      if (entry?.image) {
        entry.image.removeAttribute('src')
        this.entries.set(oldest, { status: entry.status, url: entry.url })
      }
    }
  }

  private failed(): void {
    if (this.noticeShown) return
    this.noticeShown = true
    showNotice(FAILURE_NOTICE)
  }

  private set(key: string, entry: EnhanceEntry): void {
    this.entries.set(key, entry)
    this.notify()
  }

  private notify(): void {
    this.version++
    for (const listener of this.listeners) listener()
  }
}

export const enhanceStore = new EnhanceStore()
