import type { ChapterKind, ImagePage, PageList } from '../../../shared/types'
import { variantSourcePath } from '../../../shared/variants'
import { documentPool } from './documents'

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
export const MAX_PIXELS = 150_000_000
/** Image sources whose page list stays cached (current + next chapter, plus thumbnails). */
const IMAGE_SOURCES = 4
/** Used for a page whose size cannot be read at all. */
const FALLBACK_SIZE: PageSize = { width: 1000, height: 1500 }

export function chapterSourceUrl(rootPath: string, file: string, kind: ChapterKind = 'pdf', absolutePath?: string): string {
  const path = variantSourcePath(rootPath, file, absolutePath)
  if (kind === 'pdf') return `manga://file/${encodeURIComponent(path)}`
  return `manga://${kind === 'zip' ? 'zip' : 'img'}/${encodeURIComponent(path)}`
}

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

/**
 * The picture of a page, by its address. One of a site is answered before the site has said anything, so that it does
 * not come only shows while it is read. Whatever goes wrong is told in `words`: the browser's own mean nothing to a person.
 */
export async function pageBlob(address: string, words = NOT_LOADED): Promise<Blob> {
  const picture = await fetch(address, { cache: 'no-store' }).then((response) => (response.ok ? response.blob() : null)).catch(() => null)
  if (!picture) throw new Error(words)
  return picture
}

/** The same, opened to be drawn. */
export async function pageBitmap(address: string, words = NOT_LOADED): Promise<ImageBitmap> {
  const picture = await pageBlob(address, words)
  return createImageBitmap(picture).catch(() => { throw new Error(words) })
}

/** Size of one page of an image source: from its header, or by decoding it when that failed. */
export async function imagePageSize(url: string, page: number, pages?: ImagePage[]): Promise<PageSize> {
  const list = pages ?? (await imagePages(url))
  const info = list[page - 1]
  if (!info) throw new Error(`Page ${page} does not exist`)
  if (info.width && info.height) return { width: info.width, height: info.height }
  const known = measured.get(info.url)
  if (known) return known
  let size = FALLBACK_SIZE
  try {
    const bitmap = await pageBitmap(info.url)
    size = { width: bitmap.width, height: bitmap.height }
    bitmap.close()
  } catch { /* unreadable page: shown as a "could not show" sheet in the fallback size */ }
  measured.set(info.url, size)
  return size
}

function newPageCanvas(width: number, height: number): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  canvas.className = 'page-canvas'
  canvas.setAttribute('aria-hidden', 'true')
  // A CPU-backed context keeps big scans out of GPU memory (same as PDF pages).
  const context = canvas.getContext('2d', { alpha: false, willReadFrequently: true })!
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  return { canvas, context }
}

/** A plain sheet that says the page could not be shown, so one bad image never stops the chapter. */
function unreadablePage(size: PageSize, pixelWidth: number, maxEdge: number): HTMLCanvasElement {
  const scale = Math.min(1, pixelWidth / size.width, maxEdge / Math.max(size.width, size.height))
  const { canvas, context } = newPageCanvas(size.width * scale, size.height * scale)
  context.fillStyle = '#ece8e1'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.fillStyle = '#6b625a'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.font = `${Math.max(12, Math.round(canvas.width / 22))}px sans-serif`
  context.fillText('This page could not be shown', canvas.width / 2, canvas.height / 2)
  canvas.dataset.unreadable = 'true'
  return canvas
}

/**
 * Draw an image page at `pixelWidth` (never upscaled, long edge capped at `maxEdge`).
 * The image is decoded straight to the target size with createImageBitmap's resize.
 * With `placeholderOnError` an unreadable page becomes a "could not be shown" sheet.
 */
export async function renderImagePage(
  url: string,
  page: number,
  pixelWidth: number,
  options: { maxEdge: number; placeholderOnError: boolean; pages?: ImagePage[] }
): Promise<HTMLCanvasElement> {
  const pages = options.pages ?? (await imagePages(url))
  const info = pages[page - 1]
  if (!info) throw new Error(`Page ${page} does not exist`)
  let size: PageSize | null = info.width && info.height ? { width: info.width, height: info.height } : measured.get(info.url) ?? null
  try {
    if (size && size.width * size.height > MAX_PIXELS) throw new Error('This page is too large to show.')
    const blob = await pageBlob(info.url)
    let source: ImageBitmap | null = null
    if (!size) {
      // No header size: decode once at full size, then scale while drawing.
      source = await createImageBitmap(blob)
      size = { width: source.width, height: source.height }
      measured.set(info.url, size)
    }
    const scale = Math.min(1, pixelWidth / size.width, options.maxEdge / Math.max(size.width, size.height))
    const width = Math.max(1, Math.round(size.width * scale))
    const height = Math.max(1, Math.round(size.height * scale))
    const bitmap = source ?? (await createImageBitmap(blob, { resizeWidth: width, resizeHeight: height, resizeQuality: 'high' }))
    try {
      const { canvas, context } = newPageCanvas(width, height)
      context.imageSmoothingQuality = 'high'
      context.drawImage(bitmap, 0, 0, width, height)
      return canvas
    } finally {
      bitmap.close()
    }
  } catch (error) {
    if (!options.placeholderOnError) throw error
    console.warn('Image page could not be drawn', info.url, error)
    return unreadablePage(size ?? FALLBACK_SIZE, pixelWidth, options.maxEdge)
  }
}
