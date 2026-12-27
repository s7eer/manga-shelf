import { isAcross, turnSize, type Turn } from '../../../shared/turned-pages'
import { MOST_PICTURE_DOTS } from '../../../shared/image-size'
import type { ChapterKind, ImagePage, PageList } from '../../../shared/types'
import { documentPool } from './documents'
import { isHalved, rowsOf, type Dots, type PagePiece } from './dots'
import { drawTurned } from './draw-turned'
import { pageCanvas } from './page-canvas'
import { openPicture, readFile, setUnfinished } from './pictures'

export { chapterSourceUrl } from '../../../shared/source-url'

/**
 * Page sources: one URL per chapter file, whatever its format.
 *   pdf     manga://file/<encoded file path>    (pdf.js, see documents.ts)
 *   zip     manga://zip/<encoded archive path>  (pages: manga://zip/<archive>/<index>; CBZ, CBR, CB7 and CBT alike)
 *   images  manga://img/<encoded folder path>   (pages: manga://img/<image path>)
 * The source URL is the key the renderer, its caches and the reader use; for
 * image sources the page list (with each page's size) comes from the main process.
 */

export interface PageSize {
  width: number
  height: number
}

/** Refuse to decode images above this many pixels (a 12000 × 12500 scan); they would exhaust memory. */
export const MAX_PIXELS = MOST_PICTURE_DOTS
/** Image sources whose page list stays cached (current + next chapter, plus thumbnails). */
const IMAGE_SOURCES = 4
/** Used for a page whose size cannot be read at all: it is shown as a "could not show" sheet. */
export const FALLBACK_SIZE: PageSize = { width: 1000, height: 1500 }

export function sourceKindOf(url: string): Exclude<ChapterKind, 'text'> {
  if (url.startsWith('manga://zip/')) return 'zip'
  if (url.startsWith('manga://img/')) return 'images'
  return 'pdf'
}

export const isImageSource = (url: string): boolean => sourceKindOf(url) !== 'pdf'

const sourcePath = (url: string): string => decodeURIComponent(url.slice(url.indexOf('/', 'manga://'.length) + 1))

/** Turn an IPC or decoding failure into a sentence people can read. */
export function friendlyMessage(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error)
  return text.replace(/^Error invoking remote method '[^']+':\s*/, '').replace(/^(?:Error:\s*)+/, '')
}

/* ---------- image page lists ---------- */

const imageSources = new Map<string, Promise<ImagePage[]>>()
let onImageSourceEvict: ((url: string) => void) | null = null
export const setImageSourceEvictListener = (listener: (url: string) => void) => { onImageSourceEvict = listener }

/** Ask the main process for the pages (without caching). `quietly`: an archive that would have to be unpacked is only counted. */
export async function fetchPageList(url: string, quietly = false): Promise<PageList> {
  const kind = sourceKindOf(url)
  if (kind === 'pdf') throw new Error('Not an image chapter')
  try {
    const list = await window.mangaShelf.listPages(kind, sourcePath(url), quietly)
    if (!list.pages.length) throw new Error('This chapter has no pages.')
    return list
  } catch (error) {
    throw new Error(friendlyMessage(error))
  }
}

/** The pages of an image source, cached for the few most recently used sources. */
export function imagePages(url: string): Promise<ImagePage[]> {
  let promise = imageSources.get(url)
  if (promise) {
    imageSources.delete(url)
    imageSources.set(url, promise)
    return promise
  }
  promise = fetchPageList(url).then((list) => list.pages)
  imageSources.set(url, promise)
  promise.catch(() => { if (imageSources.get(url) === promise) imageSources.delete(url) })
  while (imageSources.size > IMAGE_SOURCES) {
    const oldest = imageSources.keys().next().value as string
    imageSources.delete(oldest)
    onImageSourceEvict?.(oldest)
  }
  return promise
}

/** Archives and PDFs are whole when they can be opened at all; a folder can still be filled while it is read. */
export const canGrow = (url: string): boolean => sourceKindOf(url) === 'images'

/** Looks into an open folder of pictures once more. True when it holds other pages now: whoever opens it next gets those. */
export async function hasOtherPages(url: string): Promise<boolean> {
  const known = canGrow(url) ? imageSources.get(url) : undefined
  if (!known) return false
  const [before, now] = await Promise.all([known, fetchPageList(url).then((list) => list.pages)])
  if (imageSources.get(url) !== known) return false
  const isBeginning = before.every((page, index) => page.url === now[index]?.url)
  if (isBeginning && before.length === now.length) return false
  // Pages that came in between change the numbers of those behind them.
  if (!isBeginning) onImageSourceEvict?.(url)
  imageSources.set(url, Promise.resolve(now))
  return true
}

/* ---------- format-independent entry points ---------- */

/** Open a chapter file (or reuse it) and return its page count. */
export async function openSource(url: string): Promise<{ pageCount: number }> {
  if (isImageSource(url)) return { pageCount: (await imagePages(url)).length }
  const { doc } = await documentPool.get(url)
  return { pageCount: doc.numPages }
}

/** Forget which pages the image sources have, and how large those are: a file can have others the next time it is opened. */
export function forgetPageLists(): void {
  const urls = [...imageSources.keys()]
  imageSources.clear()
  for (const url of urls) onImageSourceEvict?.(url)
}

/** Close every open PDF and forget image page lists (leaving the reader). */
export async function closeAllSources(): Promise<void> {
  forgetPageLists()
  await documentPool.destroyAll()
}

/** Forget a failed source so "Try again" can open it again (PDF document or image page list). */
export async function invalidateSource(url: string): Promise<void> {
  if (isImageSource(url)) {
    imageSources.delete(url)
    onImageSourceEvict?.(url)
    return
  }
  await documentPool.invalidate(url)
}

const measured = new Map<string, PageSize>()

const NOT_LOADED = 'This page could not be loaded.'

/** Its site has had too many requests. Only told of pages that nobody waits for (manga://web/...?ahead). */
export class SiteAsksToWait extends Error {}

/**
 * The picture of a page, by its address. One of a site is answered before the site has said anything, so that it does
 * not come only shows while it is read. Whatever goes wrong is told in `words`: the browser's own mean nothing to a person.
 */
export async function pageBlob(address: string, words = NOT_LOADED): Promise<Blob> {
  const response = await fetch(address, { cache: 'no-store' }).catch(() => null)
  if (response?.status === 429) throw new SiteAsksToWait(words)
  const picture = response?.ok ? await response.blob().catch(() => null) : null
  if (!picture) throw new Error(words)
  return picture
}

/** The same, opened to be drawn. One whose file ends too soon is opened as far as it goes. */
export async function pageBitmap(address: string, words = NOT_LOADED): Promise<ImageBitmap> {
  const picture = await pageBlob(address, words)
  return openPicture(picture).then(({ bitmap }) => bitmap, () => { throw new Error(words) })
}

/** Size of one page of an image source: from its header, or by decoding it when that failed. Null while it cannot be read at all. */
export async function imagePageSize(url: string, page: number, pages?: ImagePage[]): Promise<PageSize | null> {
  const list = pages ?? (await imagePages(url))
  const info = list[page - 1]
  if (!info) throw new Error(`Page ${page} does not exist`)
  if (info.width && info.height) return { width: info.width, height: info.height }
  const known = measured.get(info.url)
  if (known) return known
  const bitmap = await pageBitmap(info.url).catch(() => null)
  if (!bitmap) return null
  const size = { width: bitmap.width, height: bitmap.height }
  bitmap.close()
  measured.set(info.url, size)
  return size
}

/** Said under it. The second one is about a file that may still be on its way, or a drive that is asleep. */
const TOO_LARGE = 'It is too large.'
const LATER = 'It appears here once its file can be read.'

/** A plain sheet that says the page could not be shown, so one bad image never stops the chapter. */
function unreadablePage(size: PageSize, pixelWidth: number, maxEdge: number, why: string): HTMLCanvasElement {
  const scale = Math.min(1, pixelWidth / size.width, maxEdge / Math.max(size.width, size.height))
  const { canvas, context } = pageCanvas(size.width * scale, size.height * scale)
  const { width, height } = canvas
  context.fillStyle = '#ece8e1'
  context.fillRect(0, 0, width, height)
  context.fillStyle = '#6b625a'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  const large = Math.max(12, Math.round(width / 22))
  const small = Math.max(10, Math.round(large * 0.68))
  context.font = `${large}px sans-serif`
  context.fillText('This page could not be shown', width / 2, height / 2)
  context.font = `${small}px sans-serif`
  context.fillText(why, width / 2, height / 2 + large + small)
  canvas.dataset.unreadable = 'true'
  return canvas
}

/**
 * Draw an image page to fill `dots`, or a piece of a long one. It is never made larger than it is, and its long edge is at
 * most `maxEdge`. The image is decoded straight to the size it is drawn from (dots.ts).
 * With `placeholderOnError` an unreadable page becomes a "could not be shown" sheet. Such a sheet, and a page whose file
 * ends too soon, know their file (`unfinishedFile`): it may only be on its way.
 */
export async function renderImagePage(
  url: string,
  page: number,
  dots: Dots,
  options: { maxEdge: number; placeholderOnError: boolean; pages?: ImagePage[]; piece?: PagePiece; turn?: Turn }
): Promise<HTMLCanvasElement> {
  const pages = options.pages ?? (await imagePages(url))
  const info = pages[page - 1]
  if (!info) throw new Error(`Page ${page} does not exist`)
  const { index, of } = options.piece ?? { index: 0, of: 1 }, { turn = 0 } = options
  /** As the file has it. */
  let size: PageSize | null = info.width && info.height ? { width: info.width, height: info.height } : measured.get(info.url) ?? null
  let read: Awaited<ReturnType<typeof readFile>> | null = null
  try {
    if (size && size.width * size.height > MAX_PIXELS) throw new Error('This page is too large to show.')
    read = await readFile(info.url)
    const { file } = read
    if (!file) throw new Error(NOT_LOADED)
    // No header size, or only a piece is wanted: opened once in its own size, then scaled while drawing.
    let opened = size && of === 1 ? null : await openPicture(file)
    if (!size) {
      size = { width: opened!.bitmap.width, height: opened!.bitmap.height }
      measured.set(info.url, size)
    }
    const seen = turnSize(size, turn)
    const fits = dots.width / seen.width
    const scale = Math.min(1, fits, options.maxEdge / Math.max(seen.width, seen.height / of))
    const width = Math.max(1, Math.round(seen.width * scale))
    const whole = (scale === fits && dots.height) || Math.max(1, Math.round(seen.height * scale))
    const [from, to] = rowsOf(whole, { index, of })
    const height = Math.max(1, to - from)
    const larger = seen.height / whole
    const times = isHalved(larger) ? 2 : 1
    const [across, down] = isAcross(turn) ? [height, width] : [width, height]
    opened ??= await openPicture(file, { resizeWidth: across * times, resizeHeight: down * times, resizeQuality: larger > 4 ? 'high' : 'low' })
    const { bitmap, whole: isWhole } = opened
    try {
      const { canvas, context } = pageCanvas(width, height)
      const { width: wide, height: high } = turnSize(bitmap, turn)
      context.imageSmoothingQuality = wide > width * 2 ? 'high' : 'low'
      drawTurned(context, bitmap, turn, [0, high * from / whole, wide, high * height / whole], [0, 0, width, height])
      if (!isWhole) setUnfinished(canvas, read)
      return canvas
    } finally {
      bitmap.close()
    }
  } catch (error) {
    if (!options.placeholderOnError) throw error
    console.warn('Image page could not be drawn', info.url, error)
    const sheet = unreadablePage(turnSize(size ?? FALLBACK_SIZE, turn), dots.width, options.maxEdge, read ? LATER : TOO_LARGE)
    if (read) setUnfinished(sheet, read)
    return sheet
  }
}
