import { openBookKeyFor, type OpenBookPages } from '../../../shared/open-book'
import { isLanguageId, type LanguageId } from '../../../shared/languages/index'
import type { ChapterTranslation } from '../../../shared/translate'
import type { TranslatePrefs } from '../../../shared/translate-prefs'
import type { Chapter, Progress, Series } from '../../../shared/types'
import { textHash } from '../../../shared/text-hash'
import { chapterPageCount } from '../../../shared/variants'
import { readTurned, turnAt, turnSize, type Turn } from '../../../shared/turned-pages'
import { drawTurned } from '../pdf/draw-turned'
import { documentPool, openDocument, type OpenedDocument } from '../pdf/documents'
import { imagePages, isImageSource, pageBitmap } from '../pdf/sources'
import { chapterSource, preferredVariant } from '../reader/useChapter'
import { webImageSrc } from '../state/sources'
import { letterPage } from '../translate/letter-page'
import { linesInPiece } from '../translate/pages'
import { canHaveTitle } from '../translate/titles'
import { translationStore } from '../translate/store'
import { linesAsSeen } from '../translate/turned-lines'
import { isDouble, isStrip, lastHalf, opening, pageBelow, placeOf, type Part, type Shape } from './page-below'

/**
 * Makes the pictures for the open book on Home: the page read last, the one before it, and the one that
 * comes to light when the page read last is lifted, each with its saved translation.
 */

/** Width of a finished picture: twice the largest size it is shown at. */
const PICTURE_WIDTH = 860
/** Pages are worked on no taller than this. */
const WORK_HEIGHT = 1400

const canvasOf = (width: number, height: number): HTMLCanvasElement => {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  return canvas
}

/** A part of a picture on a sheet of its own, no taller than the working height. `width` and `height` are those of the page as it is seen. */
function cut(image: HTMLCanvasElement | ImageBitmap, turn: Turn, width: number, height: number, part: Part): HTMLCanvasElement {
  const [left, top, right, bottom] = placeOf(part, { width, height })
  const x = left * width, y = top * height, w = (right - left) * width, h = (bottom - top) * height
  const scale = Math.min(1, WORK_HEIGHT / h)
  const canvas = canvasOf(w * scale, h * scale)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.imageSmoothingQuality = 'high'
  drawTurned(ctx, image, turn, [x, y, w, h], [0, 0, canvas.width, canvas.height])
  return canvas
}

interface OpenedPage extends Shape {
  turn: Turn
  part(which: Part): Promise<HTMLCanvasElement>
  close(): void
}
interface Source { count: number; open(page: number, turn: Turn): Promise<OpenedPage> }

const fromUrls = (urls: string[]): Source => ({
  count: urls.length,
  async open(page, turn) {
    const bitmap = await pageBitmap(urls[page - 1]), { width, height } = turnSize({ width: bitmap.width, height: bitmap.height }, turn)
    return { turn, width, height, part: async (which) => cut(bitmap, turn, width, height, which), close: () => bitmap.close() }
  }
})

const fromPdf = (doc: OpenedDocument['doc']): Source => ({
  count: doc.numPages,
  async open(number, turn) {
    const page = await doc.getPage(number), rotation = page.rotate + turn * 90
    const base = page.getViewport({ scale: 1, rotation })
    return {
      turn,
      width: base.width,
      height: base.height,
      async part(which) {
        const viewport = page.getViewport({ scale: WORK_HEIGHT / base.height, rotation })
        const canvas = canvasOf(viewport.width, viewport.height)
        const canvasContext = canvas.getContext('2d', { alpha: false, willReadFrequently: true })!
        await page.render({ canvas, canvasContext, viewport, background: '#ffffff' }).promise
        const out = cut(canvas, 0, canvas.width, canvas.height, which)
        canvas.width = 0
        return out
      },
      close: () => { page.cleanup() }
    }
  }
})

/** The pages of one chapter, each opened once and held until `release`. */
class Pages {
  readonly count: number
  private readonly held = new Map<number, Promise<OpenedPage>>()
  private readonly shapes = new Map<number, Shape>()
  private readonly turned: string | undefined
  constructor(private readonly source: Source, private readonly prefs: TranslatePrefs, private readonly translation: ChapterTranslation | null, turned: string | undefined, private readonly names: readonly string[]) {
    this.count = source.count
    this.turned = readTurned(turned, source.count)
  }

  private open(page: number): Promise<OpenedPage> {
    let opened = this.held.get(page)
    if (!opened) this.held.set(page, (opened = this.source.open(page, turnAt(this.turned, page))))
    return opened
  }

  shape = async (page: number): Promise<Shape> => {
    const known = this.shapes.get(page)
    if (known) return known
    const { width, height } = await this.open(page)
    this.shapes.set(page, { width, height })
    return { width, height }
  }

  /** A part of a page as a finished picture, with the translation of what lies in it. */
  async picture(page: number, part: Part): Promise<Uint8Array> {
    const opened = await this.open(page), canvas = await opened.part(part)
    const seen = linesAsSeen(this.translation?.pages[page] ?? [], opened.turn), lines = part === 'whole' ? seen : linesInPiece(seen, placeOf(part, opened))
    return finish(lines.length ? await letterPage(canvas, lines, this.prefs, 2, part === 'whole' && canHaveTitle(page, canvas), this.names) : canvas)
  }

  release(): void {
    for (const opened of this.held.values()) opened.then((page) => page.close(), () => {})
    this.held.clear()
  }
}

/** Work with the pages of a chapter, whatever it is made of, and let its file go again. */
async function withSource<T>(series: Series, chapter: Chapter, variant: string | null, work: (source: Source) => Promise<T>): Promise<T> {
  if (series.web) {
    const reply = await window.mangaShelf.sourceChapterPages(series.web.sourceId, chapter.file)
    if (!reply.ok) throw new Error(reply.message)
    return work(fromUrls(reply.value.images.map((url) => webImageSrc(url))))
  }
  const { url } = chapterSource(series, chapter, variant)
  if (isImageSource(url)) return work(fromUrls((await imagePages(url)).map((page) => page.url)))
  // A document the reader has open is borrowed; any other is closed again.
  if (documentPool.has(url)) return documentPool.withDocument(url, (doc) => work(fromPdf(doc)))
  const opened = await openDocument(url)
  try {
    return await work(fromPdf(opened.doc))
  } finally {
    await opened.doc.loadingTask.destroy()
  }
}

async function finish(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const scale = Math.min(1, PICTURE_WIDTH / canvas.width)
  const out = canvasOf(canvas.width * scale, canvas.height * scale)
  const ctx = out.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(canvas, 0, 0, out.width, out.height)
  canvas.width = 0
  const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, 'image/jpeg', 0.86))
  out.width = 0
  if (!blob) throw new Error('A page could not be kept.')
  return new Uint8Array(await blob.arrayBuffer())
}

export interface OpenBookSource {
  series: Series
  chapter: Chapter
  progress: Progress
  /** Two pages are read at a time. */
  facing: boolean
  /** The chapter's saved translation, when there is one and translations are shown. */
  translation: ChapterTranslation | null
  prefs: TranslatePrefs
  /** The names of the work, which are never parted with a hyphen. */
  names: readonly string[]
}

/** How the pages of this edition are turned (shared/turned-pages.ts). */
export const turnedOf = (chapter: Chapter, variant: string | null): string | undefined => (chapter.variants.find(({ name }) => name === variant) ?? chapter).turned

export const translationKeyOf = (series: Series, chapter: Chapter, variant: string | null): string =>
  series.web ? chapter.file : chapterSource(series, chapter, variant).url

/** A chapter's saved translation, or null when it has none or the original pages are being shown. */
export const savedTranslation = async (series: Series, chapter: Chapter, variant: string | null, pageCount: number | undefined, language: LanguageId): Promise<ChapterTranslation | null> =>
  (pageCount && translationStore.showing()
    ? window.mangaShelf.loadMendedTranslation({ language, sourceUrl: translationKeyOf(series, chapter, variant), pageCount }, series.title).catch(() => null)
    : null)

const chapterAfter = (series: Series, chapter: Chapter): Chapter | undefined =>
  series.chapters[series.chapters.findIndex((entry) => entry.key === chapter.key) + 1]

/** Changes when the pictures have to be made again. */
export function openBookKey({ series, chapter, progress, facing, translation, prefs }: OpenBookSource): string {
  const { page, variant } = progress
  const lines = translation && [page - 1, page, page + 1, page + 2].map((number) => (translation.pages[number] ?? []).map((line) => line.text).join('|'))
  const ends = page >= (chapterPageCount(chapter, variant) ?? Infinity), next = ends ? chapterAfter(series, chapter) : undefined
  // Only where something is turned: the pictures of all other works stay what they are.
  const turns = [...[page - 1, page, page + 1, page + 2].map((number) => turnAt(turnedOf(chapter, variant), number)), next ? turnAt(turnedOf(next, preferredVariant(series, next.key)), 1) : 0].join('')
  return openBookKeyFor(chapter.key, translationKeyOf(series, chapter, variant), page, prefs.language, facing,
    next?.key ?? null, lines && textHash(JSON.stringify([prefs.font, prefs.size, ...lines])), ...(/[1-3]/.test(turns) ? [turns] : []))
}

/** The language the pictures of a kept book were made for; null where that cannot be told. Earlier versions wrote none: they knew only Arabic. */
export function openBookLanguage(key: string): LanguageId | null {
  try {
    const parts: unknown = JSON.parse(key)
    if (!Array.isArray(parts)) return null
    return isLanguageId(parts[4]) ? parts[4] : 'ar'
  } catch {
    return null
  }
}

/** The first page of the chapter after this one; null when this is the last. */
async function firstOfNext({ series, chapter, prefs, names }: OpenBookSource, rtl: boolean): Promise<Uint8Array | null> {
  const next = chapterAfter(series, chapter)
  if (!next) return null
  const variant = preferredVariant(series, next.key)
  return withSource(series, next, variant, async (source) => {
    const pages = new Pages(source, prefs, await savedTranslation(series, next, variant, source.count, prefs.language), turnedOf(next, variant), names)
    try {
      return await pages.picture(1, opening(await pages.shape(1), rtl))
    } finally {
      pages.release()
    }
  })
}

/** `early` gets the book as soon as it can lie open; the page below follows. */
export async function makeOpenBook(source: OpenBookSource, early: (pages: OpenBookPages) => void): Promise<OpenBookPages> {
  const { series, chapter, progress, facing, translation, prefs, names } = source
  const rtl = series.readingDirection !== 'ltr'
  const key = openBookKey(source)
  // Kept under this key, a book without its page below is made again next time.
  const unfinished = `${key} without the next page`.slice(-4000)
  const made = await withSource(series, chapter, progress.variant, async (from) => {
    const pages = new Pages(from, prefs, translation, turnedOf(chapter, progress.variant), names)
    try {
      const last = Math.min(Math.max(1, progress.page), pages.count)
      const here = await pages.shape(last)
      const parts: [earlier: Part, latest: Part] | null = isStrip(here) ? ['first', 'second'] : isDouble(here) ? [lastHalf(!rtl), lastHalf(rtl)] : null
      const latest = await pages.picture(last, parts?.[1] ?? 'whole')
      const earlier = parts ? await pages.picture(last, parts[0]) : last > 1 ? await pages.picture(last - 1, opening(await pages.shape(last - 1), rtl)) : null
      pages.release()
      early({ key: unfinished, latest, earlier, next: null })
      try {
        const below = await pageBelow({ page: last, count: pages.count, rtl, facing }, pages.shape)
        return { latest, earlier, next: below && await pages.picture(below.page, below.part), ended: !below }
      } catch {
        return { latest, earlier, next: null, ended: false }
      }
    } finally {
      pages.release()
    }
  })
  const { latest, earlier, ended } = made
  let next = made.next
  let complete = !!next
  if (ended) {
    try {
      next = await firstOfNext(source, rtl)
      complete = true
    } catch { /* The next chapter cannot be reached now: blank paper, and another try next time. */ }
  }
  return { key: complete ? key : unfinished, latest, earlier, next }
}
