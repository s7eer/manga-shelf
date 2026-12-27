import { turnSize, type Turn } from '../../../shared/turned-pages'
import { drawTurned } from '../pdf/draw-turned'
import { imagePages, isImageSource, pageBitmap, pageBlob } from '../pdf/sources'
import { MAX_EDGE, getPageSize, pageRenderer } from '../pdf/renderer'
import { pageTurns } from '../state/page-turns'
import { webImageSrc } from '../state/sources'
import { drawPatches } from '../translate/overlay'
import type { PageReader } from '../translate/page-image'
import { translationStore } from '../translate/store'
import { enhanceStore } from './enhance'

/**
 * The picture of a page to copy, to save or to use as a cover: as it is on the screen, with the translation
 * lettered in when that is what is being read. In a strip it is the part in the window, across its pieces.
 */

/** A stretch of a page, as shares of its height. */
export interface Piece {
  reader: PageReader
  page: number
  from: number
  to: number
  /** The enhanced copy is what shows. */
  enhanced: boolean
}

/** A PDF page is drawn at this width; text stays sharp and a double page is not enormous. */
const PDF_WIDTH = 1600
/** Longest side of a picture that is made anew. */
const LONGEST = 4000
/** Lettering is drawn finer than the page: a small page is made larger for it. */
const LETTERED_HEIGHT = 2200
const LETTERING_PATIENCE_MS = 4000

async function addressOf({ reader, page, enhanced }: Pick<Piece, 'reader' | 'page' | 'enhanced'>): Promise<string | null> {
  const copy = enhanced ? enhanceStore.get(reader.sourceUrl, page) : undefined
  if (copy?.status === 'ready' && copy.url) return copy.url
  if (reader.webImages) return webImageSrc(reader.webImages[page - 1])
  return isImageSource(reader.sourceUrl) ? (await imagePages(reader.sourceUrl))[page - 1]?.url ?? null : null
}

const lettered = ({ reader, page }: Pick<Piece, 'reader' | 'page'>): boolean =>
  translationStore.showing() && !!translationStore.chapter(reader.sourceUrl).doc?.pages[page]?.length

/** A picture to draw from: a whole page, or one of several parts of the same height that a long PDF page is drawn in. */
interface Opened {
  image: HTMLCanvasElement | ImageBitmap
  /** What it still has to be turned by; `width` and `height` are those of the page as it is seen. */
  turn: Turn
  width: number
  height: number
  index: number
  of: number
  piece: Piece
  close(): void
}

/** A PDF page, or what is wanted of it. All of a long one on one bitmap would be a thread, so it comes in parts. */
async function openPdf(piece: Piece): Promise<Opened[]> {
  const { reader: { sourceUrl }, page, from, to } = piece
  const size = await getPageSize(sourceUrl, page)
  const tall = size.height / size.width
  const width = Math.round(Math.min(PDF_WIDTH, Math.max(1, LONGEST / (tall * (to - from)))))
  const of = Math.ceil(width * tall / MAX_EDGE)
  const opened: Opened[] = []
  for (let index = Math.floor(from * of); index < Math.min(of, Math.ceil(to * of)); index++) {
    const image = await pageRenderer.render(sourceUrl, page, { width }, { priority: 0, ...(of > 1 ? { piece: { index, of } } : {}) })
    opened.push({ image, turn: 0, width: image.width, height: image.height, index, of, close: () => {}, piece: { ...piece, from: Math.max(from, index / of), to: Math.min(to, (index + 1) / of) } })
  }
  return opened
}

/** The pieces under each other on one canvas, at the size of their own pictures. */
export async function compose(pieces: Piece[]): Promise<HTMLCanvasElement> {
  await Promise.all(pieces.filter(lettered).map(({ reader, page }) => translationStore.ready(reader, [page], LETTERING_PATIENCE_MS)))
  const opened: Opened[] = []
  try {
    for (const piece of pieces) {
      const address = await addressOf(piece)
      if (address) {
        const bitmap = await pageBitmap(address), turn = pageTurns.at(piece.reader.sourceUrl, piece.page)
        opened.push({ image: bitmap, turn, ...turnSize({ width: bitmap.width, height: bitmap.height }, turn), index: 0, of: 1, close: () => bitmap.close(), piece })
      } else opened.push(...await openPdf(piece))
    }
    const widest = Math.max(...opened.map(({ width }) => width))
    const parts = opened.map((entry) => {
      const whole = entry.height * entry.of * widest / entry.width
      return { ...entry, whole, shown: whole * (entry.piece.to - entry.piece.from) }
    })
    const height = parts.reduce((sum, { shown }) => sum + shown, 0)
    const finer = pieces.some(lettered) ? Math.max(1, Math.min(2, LETTERED_HEIGHT / height)) : 1
    const scale = Math.min(finer, LONGEST / Math.max(widest, height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(widest * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('This page could not be turned into a picture.')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.imageSmoothingQuality = 'high'
    let y = 0
    for (const { image, turn, width, height, index, of, whole, shown, piece } of parts) {
      // Whole dots at both ends: a joint between two dots would let the white below shine through.
      const top = Math.round(y * scale)
      const foot = Math.round((y + shown) * scale)
      drawTurned(ctx, image, turn, [0, height * (piece.from * of - index), width, height * of * (piece.to - piece.from)], [0, top, canvas.width, foot - top])
      const patches = translationStore.showing() ? translationStore.overlay(piece.reader.sourceUrl, piece.page) : undefined
      if (patches) {
        ctx.save()
        ctx.beginPath()
        ctx.rect(0, y * scale, canvas.width, shown * scale)
        ctx.clip()
        drawPatches(ctx, patches, 0, (y - whole * piece.from) * scale, canvas.width, whole * scale)
        ctx.restore()
      }
      y += shown
    }
    return canvas
  } finally {
    for (const { close } of opened) close()
  }
}

export async function encode(canvas: HTMLCanvasElement, type: 'image/png' | 'image/jpeg'): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.92))
  canvas.width = 0
  if (!blob) throw new Error('This page could not be turned into a picture.')
  return new Uint8Array(await blob.arrayBuffer())
}

/** A page to save: its own file, byte for byte, unless it is turned, or a translation or an enhanced copy lies over it. */
export async function wholePage(piece: Piece): Promise<Uint8Array> {
  const address = lettered(piece) || pageTurns.at(piece.reader.sourceUrl, piece.page) ? null : await addressOf(piece)
  if (address) return new Uint8Array(await (await pageBlob(address)).arrayBuffer())
  return encode(await compose([{ ...piece, from: 0, to: 1 }]), 'image/jpeg')
}
