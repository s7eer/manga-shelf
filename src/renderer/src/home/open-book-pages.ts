import type { OpenBookPages } from '../../../shared/open-book'
import type { ChapterTranslation } from '../../../shared/translate'
import type { TranslatePrefs } from '../../../shared/translate-prefs'
import type { Chapter, Progress, Series } from '../../../shared/types'
import { documentPool, openDocument, type OpenedDocument } from '../pdf/documents'
import { imagePages, isImageSource } from '../pdf/sources'
import { chapterSource } from '../reader/useChapter'
import { webImageSrc } from '../state/sources'
import { letterPage } from '../translate/letter-page'
import { TALL } from '../translate/pages'

/**
 * Makes the pictures for the open book on Home: the page read last and the one
 * before it. Never a page further on: opening the app must not tell the story.
 */

/** Width of a finished picture: twice the largest size it is shown at. */
const PICTURE_WIDTH = 860
/** Pages are worked on no taller than this. */
const WORK_HEIGHT = 1400
/** Height of a book page next to its width. */
const PAGE_SHAPE = 1.5

type Part = 'whole' | 'left' | 'right' | 'first' | 'second'

const canvasOf = (width: number, height: number): HTMLCanvasElement => {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  return canvas
}

/** A part of a picture on a sheet of its own, no taller than the working height. */
function cut(image: CanvasImageSource, width: number, height: number, part: Part): HTMLCanvasElement {
  const half = part === 'left' || part === 'right'
  const strip = part === 'first' || part === 'second'
  const w = half ? width / 2 : width
  const h = strip ? Math.min(height, width * PAGE_SHAPE) : height
  const x = part === 'right' ? width / 2 : 0
  const y = part === 'second' ? Math.min(h, height - h) : 0
  const scale = Math.min(1, WORK_HEIGHT / h)
  const canvas = canvasOf(w * scale, h * scale)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, x, y, w, h, 0, 0, canvas.width, canvas.height)
  return canvas
}

interface Pages {
  count: number
  /** The page's own size, then parts of it. */
  open(page: number): Promise<{ width: number; height: number; part(which: Part): HTMLCanvasElement; close(): void }>
}

const fromUrls = (urls: string[]): Pages => ({
  count: urls.length,
  async open(page) {
    const response = await fetch(urls[page - 1])
    if (!response.ok) throw new Error('This page could not be read.')
    const bitmap = await createImageBitmap(await response.blob())
    return { width: bitmap.width, height: bitmap.height, part: (which) => cut(bitmap, bitmap.width, bitmap.height, which), close: () => bitmap.close() }
  }
})

const fromPdf = (doc: OpenedDocument['doc']): Pages => ({
  count: doc.numPages,
  async open(number) {
    const page = await doc.getPage(number)
    try {
      const base = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: WORK_HEIGHT / base.height })
      const canvas = canvasOf(viewport.width, viewport.height)
      const canvasContext = canvas.getContext('2d', { alpha: false, willReadFrequently: true })!
      await page.render({ canvas, canvasContext, viewport, background: '#ffffff' }).promise
      return { width: canvas.width, height: canvas.height, part: (which) => cut(canvas, canvas.width, canvas.height, which), close: () => { canvas.width = 0 } }
    } finally {
      page.cleanup()
    }
  }
})

/** Work with the pages of a chapter, whatever it is made of, and let its file go again. */
async function withPages<T>(series: Series, chapter: Chapter, variant: string | null, work: (pages: Pages) => Promise<T>): Promise<T> {
  if (series.web) {
    const reply = await window.mangaShelf.sourceChapterPages(series.web.sourceId, chapter.file)
    if (!reply.ok) throw new Error(reply.message)
    return work(fromUrls(reply.value.images.map(webImageSrc)))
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
  /** The chapter's saved translation, when there is one and translations are shown. */
  translation: ChapterTranslation | null
  prefs: TranslatePrefs
}

export const translationKeyOf = (series: Series, chapter: Chapter, variant: string | null): string =>
  series.web ? chapter.file : chapterSource(series, chapter, variant).url

/** Changes when the pictures have to be made again. */
export function openBookKey({ series, chapter, progress, translation, prefs }: OpenBookSource): string {
  const lines = translation && [progress.page - 1, progress.page].map((page) => (translation.pages[page] ?? []).map((line) => line.text).join('|'))
  return JSON.stringify([1, chapter.key, translationKeyOf(series, chapter, progress.variant), progress.page, lines && [prefs.font, prefs.size, ...lines]]).slice(0, 4000)
}

export async function makeOpenBook(source: OpenBookSource): Promise<OpenBookPages> {
  const { series, chapter, progress, translation, prefs } = source
  const rtl = series.readingDirection !== 'ltr'
  return withPages(series, chapter, progress.variant, async (pages) => {
    const last = Math.min(Math.max(1, progress.page), pages.count)
    const picture = async (number: number, which: (width: number, height: number) => Part): Promise<HTMLCanvasElement> => {
      const page = await pages.open(number)
      try {
        const part = which(page.width, page.height)
        const canvas = page.part(part)
        const lines = part === 'whole' ? translation?.pages[number] : undefined
        return lines?.length ? await letterPage(canvas, lines, prefs, 2) : canvas
      } finally {
        page.close()
      }
    }
    const wide = (width: number, height: number): boolean => width > height
    /** The half of a double page that is read last, or first. */
    const half = (ending: boolean): Part => (ending === rtl ? 'left' : 'right')
    let double = false
    const latest = await picture(last, (width, height) => {
      if (height > width * TALL) { double = true; return 'second' }
      if (wide(width, height)) { double = true; return half(true) }
      return 'whole'
    })
    const earlier = double
      ? await picture(last, (width, height) => (height > width * TALL ? 'first' : half(false)))
      : last > 1
        ? await picture(last - 1, (width, height) => (height > width * TALL ? 'first' : wide(width, height) ? half(true) : 'whole'))
        : null
    return { key: openBookKey(source), latest: await finish(latest), earlier: earlier && await finish(earlier) }
  })
}
