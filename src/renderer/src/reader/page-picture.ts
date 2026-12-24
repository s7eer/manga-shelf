import { imagePages, isImageSource } from '../pdf/sources'
import { pageRenderer } from '../pdf/renderer'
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

async function bytesOf(address: string): Promise<Blob> {
  const response = await fetch(address)
  if (!response.ok) throw new Error('This page could not be read.')
  return response.blob()
}

const lettered = ({ reader, page }: Pick<Piece, 'reader' | 'page'>): boolean =>
  translationStore.showing() && !!translationStore.chapter(reader.sourceUrl).doc?.pages[page]?.length

/** The pieces under each other on one canvas, at the size of their own pictures. */
export async function compose(pieces: Piece[]): Promise<HTMLCanvasElement> {
  await Promise.all(pieces.filter(lettered).map(({ reader, page }) => translationStore.ready(reader, [page], LETTERING_PATIENCE_MS)))
  const opened: { image: CanvasImageSource; width: number; height: number; close(): void; piece: Piece }[] = []
  try {
    for (const piece of pieces) {
      const address = await addressOf(piece)
      if (address) {
        const bitmap = await createImageBitmap(await bytesOf(address))
        opened.push({ image: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close(), piece })
      } else {
        const drawn = await pageRenderer.render(piece.reader.sourceUrl, piece.page, PDF_WIDTH, { priority: 0 })
        opened.push({ image: drawn, width: drawn.width, height: drawn.height, close: () => {}, piece })
      }
    }
    const widest = Math.max(...opened.map(({ width }) => width))
    const parts = opened.map((entry) => ({ ...entry, whole: entry.height * widest / entry.width, shown: entry.height * widest / entry.width * (entry.piece.to - entry.piece.from) }))
    const height = parts.reduce((sum, { shown }) => sum + shown, 0)
    const finer = pieces.some(lettered) ? Math.max(1, Math.min(2, LETTERED_HEIGHT / height)) : 1
    const scale = Math.min(finer, LONGEST / Math.max(widest, height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(widest * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('This page could not be copied.')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.imageSmoothingQuality = 'high'
    let y = 0
    for (const { image, width, height, whole, shown, piece } of parts) {
      ctx.drawImage(image, 0, height * piece.from, width, height * (piece.to - piece.from), 0, y * scale, canvas.width, shown * scale)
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
  if (!blob) throw new Error('This page could not be copied.')
  return new Uint8Array(await blob.arrayBuffer())
}

/** A page to save: its own file, byte for byte, unless a translation or an enhanced copy lies over it. */
export async function wholePage(piece: Piece): Promise<Uint8Array> {
  const address = lettered(piece) ? null : await addressOf(piece)
  if (address) return new Uint8Array(await (await bytesOf(address)).arrayBuffer())
  return encode(await compose([{ ...piece, from: 0, to: 1 }]), 'image/jpeg')
}
