/**
 * Small pictures of the pages of a chapter, for the slider and for the view of all pages.
 *
 *  - Made only when somebody wants to see them, one or two at a time, what is wanted most first. What is not wanted any
 *    more is not made. A page that is drawn already is taken from there.
 *  - They are opened beside the window's own thread, and kept as small files (about 20 KB): a volume of 200 pages takes 4 MB.
 *  - Of a file every page can be had. Of a site only the pages that are on this computer, unless `fetch` is said.
 */
import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { imageSize } from '../../../shared/image-size'
import { isAcross, turnSize, type Turn } from '../../../shared/turned-pages'
import { drawWhole } from '../pdf/draw-turned'
import { hasChanged, unfinishedFile, type FileAsRead } from '../pdf/pictures'
import { AbortedRender, getPageSize, pageRenderer, type PageSize } from '../pdf/renderer'
import { isImageSource } from '../pdf/sources'
import { hasBackend } from '../state/library'
import { isLight } from '../state/light'
import { pageTurns } from '../state/page-turns'
import { webImageSrc } from '../state/sources'
import type { PageReader } from '../translate/page-image'

export interface Mini {
  url: string
  width: number
  height: number
}

/** The tallest a page is shown here, and how wide a strip is, on the screen (reader-pages.css). */
const PAGE_HEIGHT = 240
const STRIP_WIDTH = 200
/** No side is longer than this. */
const LONGEST = 16_000
/** Opening a picture takes four bytes for each of its dots. A larger one than this is not opened for a small picture. */
const MOST_DOTS = 60_000_000
const MOST_DOTS_LIGHT = 20_000_000
/** How large a picture is stands in its first bytes. */
const HEAD = 256 * 1024
/** Chapters whose small pictures are kept: the open one and the one before it. */
const KEPT = 2
/** After a turn of the page the renderer is left alone for a moment. */
const AGAIN_MS = 120
/** Which pages of a site are here is looked up at most so often. */
const LOOK_MS = 1000

const together = (): number => (isLight() ? 1 : 2)
/** Dots for one of those on the screen: a little more than there are, so that lettering stays lettering. */
const finer = (): number => Math.min(2, Math.max(1.25, window.devicePixelRatio || 1))

async function encoded(canvas: HTMLCanvasElement): Promise<Mini> {
  const { width, height } = canvas
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82))
  canvas.width = 0
  if (!blob) throw new Error('A small picture could not be made.')
  return { url: URL.createObjectURL(blob), width, height }
}

export class Minis {
  private readonly made = new Map<number, Mini>()
  private readonly failed = new Set<number>()
  private readonly making = new Set<number>()
  /** Pages whose file could not be read, or ended too soon, when their picture was made. It may be whole by now. */
  private readonly unfinished = new Map<number, FileAsRead>()
  /** Who wants which pages. Whoever asked last comes first. */
  private readonly wishes = new Map<object, { pages: readonly number[]; fetch: boolean }>()
  private readonly listeners = new Set<() => void>()
  private readonly over = new AbortController()
  /** Pages of a site that are on this computer. */
  private here: ReadonlySet<number> = new Set()
  private looked = -Infinity
  /** Counts what became known. */
  private version = 0

  /** `strip`: its pictures are pieces of one, and not pages. */
  constructor(readonly reader: PageReader, readonly strip: boolean) {
    this.over.signal.addEventListener('abort', pageTurns.hear((url, pages) => { if (url === reader.sourceUrl) this.turned(pages) }))
  }

  /** These pages were turned: their pictures are others now. */
  private turned(pages: readonly number[]): void {
    for (const page of pages) this.forget(page)
    this.tell()
    this.work()
  }

  private forget(page: number): void {
    const old = this.made.get(page)
    this.made.delete(page)
    if (old) URL.revokeObjectURL(old.url)
  }

  readonly peek = (page: number): Mini | undefined => this.made.get(page)
  readonly news = (): number => this.version

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /** Can there be a picture of this page without asking its site? */
  readonly has = (page: number): boolean => this.made.has(page) || (!this.failed.has(page) && (!this.reader.webImages || this.here.has(page)))

  /** `who` wants these pages, the most important first, and none of those it wanted before. `fetch`: also from their site. */
  want(who: object, pages: readonly number[], fetch = false): void {
    this.wishes.delete(who)
    if (pages.length) this.wishes.set(who, { pages, fetch })
    this.work()
  }

  /** Somebody wants to see them: what is not there, or not whole, may be by now. */
  async look(): Promise<void> {
    const { webImages } = this.reader
    if (!hasBackend() || performance.now() - this.looked < LOOK_MS) return
    this.looked = performance.now()
    if (webImages) await this.lookFor(webImages)
    else await Promise.all([...this.unfinished].map(([page, file]) => this.lookAgain(page, file)))
  }

  /** Which pages of a site are here now? Files have all of theirs. */
  private async lookFor(webImages: readonly string[]): Promise<void> {
    // One that did not come may have been fetched since.
    this.failed.clear()
    const asked = webImages.flatMap((_, index) => (this.here.has(index + 1) ? [] : [index + 1]))
    const known = await window.mangaShelf.pictureSizes(asked.map((page) => webImages[page - 1])).catch(() => [])
    const fresh = asked.filter((_, index) => known[index] && !known[index].stated)
    if (!fresh.length) return
    this.here = new Set([...this.here, ...fresh])
    this.tell()
    this.work()
  }

  private async lookAgain(page: number, file: FileAsRead): Promise<void> {
    if (!this.made.has(page) || !(await hasChanged(file)) || this.over.signal.aborted || !this.unfinished.delete(page)) return
    this.forget(page)
    this.tell()
    this.work()
  }

  close(): void {
    this.over.abort()
    this.wishes.clear()
    this.listeners.clear()
    for (const { url } of this.made.values()) URL.revokeObjectURL(url)
    this.made.clear()
  }

  private tell(): void {
    this.version++
    for (const listener of [...this.listeners]) listener()
  }

  private next(): number | undefined {
    for (const { pages, fetch } of [...this.wishes.values()].reverse()) {
      const page = pages.find((entry) => !this.made.has(entry) && !this.failed.has(entry) && !this.making.has(entry) && (fetch || this.has(entry)))
      if (page !== undefined) return page
    }
  }

  private work(): void {
    if (this.over.signal.aborted) return
    while (this.making.size < together()) {
      const page = this.next()
      if (page === undefined) return
      this.making.add(page)
      const turn = pageTurns.at(this.reader.sourceUrl, page)
      void this.make(page, turn).then((mini) => {
        // Turned meanwhile, it is made anew.
        if (this.over.signal.aborted || turn !== pageTurns.at(this.reader.sourceUrl, page)) { URL.revokeObjectURL(mini.url); return }
        this.made.set(page, mini)
        this.tell()
      }, async (error: unknown) => {
        // The page was turned, and that comes first.
        if (error instanceof AbortedRender) await new Promise((resolve) => { window.setTimeout(resolve, AGAIN_MS) })
        else if (!this.over.signal.aborted) { this.failed.add(page); this.tell() }
      }).finally(() => {
        this.making.delete(page)
        this.work()
      })
    }
  }

  /** Dots across for a picture so large; a double page has twice as many as one alone. */
  private widthOf({ width, height }: PageSize): number {
    const wanted = this.strip ? STRIP_WIDTH * finer() : PAGE_HEIGHT * finer() * width / height
    return Math.max(1, Math.round(Math.min(width, wanted, LONGEST * width / height)))
  }

  private async make(page: number, turn: Turn): Promise<Mini> {
    const { sourceUrl, webImages } = this.reader
    if (webImages) return encoded(await this.fromSite(webImages[page - 1], turn))
    const drawn = this.strip ? undefined : pageRenderer.peekAny(sourceUrl, page)
    if (drawn?.width && Number(drawn.dataset.drawnTurned ?? 0) === turn) {
      this.note(page, drawn)
      return encoded(smaller(drawn, this.widthOf(drawn)))
    }
    const size = await getPageSize(sourceUrl, page)
    if (isImageSource(sourceUrl)) mayOpen(size)
    const small = await pageRenderer.small(sourceUrl, page, this.widthOf(size), LONGEST)
    this.note(page, small)
    return encoded(small)
  }

  private note(page: number, canvas: HTMLCanvasElement): void {
    const file = unfinishedFile(canvas)
    if (file) this.unfinished.set(page, file)
  }

  private async fromSite(address: string, turn: Turn): Promise<HTMLCanvasElement> {
    const response = await fetch(webImageSrc(address), { signal: this.over.signal })
    if (!response.ok) throw new Error('This page is not here.')
    const blob = await response.blob()
    const size = imageSize(new Uint8Array(await blob.slice(0, HEAD).arrayBuffer()))
    if (!size) throw new Error('Nobody knows how large this picture is.')
    mayOpen(size)
    const seen = turnSize(size, turn), width = this.widthOf(seen), height = Math.max(1, Math.round(seen.height * width / seen.width))
    const bitmap = await createImageBitmap(blob, { ...(isAcross(turn) ? { resizeWidth: height, resizeHeight: width } : { resizeWidth: width, resizeHeight: height }), resizeQuality: 'high' })
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d', { alpha: false })!
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    drawWhole(context, bitmap, turn, [0, 0, width, height])
    bitmap.close()
    return canvas
  }
}

function mayOpen({ width, height }: PageSize): void {
  if (width * height > (isLight() ? MOST_DOTS_LIGHT : MOST_DOTS)) throw new Error('This picture is too large to be opened for a small one.')
}

/** A page that is drawn already, small. */
function smaller(drawn: HTMLCanvasElement, width: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = Math.max(1, Math.round(canvas.width * drawn.height / drawn.width))
  const context = canvas.getContext('2d', { alpha: false })!
  context.imageSmoothingQuality = 'high'
  context.drawImage(drawn, 0, 0, canvas.width, canvas.height)
  return canvas
}

/* ---------- the chapters that are open ---------- */

const open: Minis[] = []
let readers = 0

/** A folder that got more pages, or a site with another list of them, begins anew. */
function minisOf(reader: PageReader, strip: boolean): Minis {
  const { sourceUrl, pageCount, webImages } = reader
  const at = open.findIndex((minis) => minis.strip === strip && minis.reader.sourceUrl === sourceUrl && minis.reader.pageCount === pageCount && minis.reader.webImages === webImages)
  const [minis] = at < 0 ? [new Minis(reader, strip)] : open.splice(at, 1)
  open.push(minis)
  while (open.length > KEPT) open.shift()!.close()
  return minis
}

/** The small pictures of the chapter that is open. Leaving the reader lets go of all of them. */
export function useMinis(reader: PageReader | null, strip: boolean): Minis | null {
  const minis = useMemo(() => reader && minisOf(reader, strip), [reader, strip])
  useEffect(() => {
    readers++
    return () => {
      readers--
      queueMicrotask(() => { if (!readers) for (const old of open.splice(0)) old.close() })
    }
  }, [])
  return minis
}

const never = (): (() => void) => () => {}

/** The small picture of a page, as soon as there is one. */
export const useMini = (minis: Minis | null, page: number): Mini | undefined =>
  useSyncExternalStore(minis?.subscribe ?? never, () => minis?.peek(page))

/** Draws anew with everything that becomes known of them. */
export const useMiniNews = (minis: Minis | null): number => useSyncExternalStore(minis?.subscribe ?? never, () => minis?.news() ?? 0)
