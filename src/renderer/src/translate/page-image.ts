import { TILE_MAX, type TranslateTile } from '../../../shared/translate'
import { turnSize, type Turn } from '../../../shared/turned-pages'
import { drawTurned } from '../pdf/draw-turned'
import { imagePages, isImageSource, pageBitmap } from '../pdf/sources'
import { pageRenderer } from '../pdf/renderer'
import { pageTurns } from '../state/page-turns'
import { webImageSrc } from '../state/sources'
import { TALL, TALL_WIDTH, cutBelow, type Slice } from './pages'

/** Gives the picture of one page of a chapter, whatever the chapter is made of. */
export interface PageReader {
  sourceUrl: string
  pageCount: number
  /** The image URLs of a web chapter; library chapters are read through their source. */
  webImages?: string[]
  /** Nobody waits for its pages: those of a site come after everything else. */
  isAhead?: boolean
}

const PDF_WIDTH = 1150
/** For a page that is wanted larger than usual. */
const PDF_FINE = 2000

/**
 * One page, opened for translation. Scroll comics have pages tens of thousands
 * of pixels tall, so the page is only ever drawn a part at a time.
 */
export interface OpenPage {
  /** How it was turned when it was opened: everything here is about the page as it is seen (turned-lines.ts). */
  turn: Turn
  /** The size translation works in. */
  width: number
  height: number
  part(top: number, height: number): HTMLCanvasElement
  close(): void
}

async function picture(reader: PageReader, page: number, pdfWidth: number): Promise<{ image: ImageBitmap | HTMLCanvasElement; close(): void }> {
  if (!reader.webImages && !isImageSource(reader.sourceUrl)) {
    return { image: await pageRenderer.render(reader.sourceUrl, page, { width: pdfWidth }, { priority: 5 }), close: () => {} }
  }
  const url = reader.webImages ? `${webImageSrc(reader.webImages[page - 1])}${reader.isAhead ? '?ahead' : ''}` : (await imagePages(reader.sourceUrl))[page - 1]?.url
  if (!url) throw new Error(`Page ${page} does not exist.`)
  const bitmap = await pageBitmap(url, `Page ${page} could not be loaded.`)
  return { image: bitmap, close: () => bitmap.close() }
}

/** `max` is the longest side of an ordinary page, `tallWidth` the width of a strip. */
export async function openPage(reader: PageReader, page: number, max = TILE_MAX, tallWidth = TALL_WIDTH): Promise<OpenPage> {
  const turn = pageTurns.at(reader.sourceUrl, page)
  const { image, close } = await picture(reader, page, max > TILE_MAX ? PDF_FINE : PDF_WIDTH)
  // A canvas was drawn as the page is seen.
  const left = image instanceof HTMLCanvasElement ? 0 : turn, seen = turnSize({ width: image.width, height: image.height }, left)
  const tall = seen.height > seen.width * TALL
  const scale = Math.min(1, tall ? tallWidth / seen.width : max / Math.max(seen.width, seen.height))
  const width = Math.max(1, Math.round(seen.width * scale))
  const height = Math.max(1, Math.round(seen.height * scale))
  return {
    turn,
    width,
    height,
    close,
    part(top, partHeight) {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = partHeight
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) throw new Error('The page could not be prepared for translation.')
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, width, partHeight)
      ctx.imageSmoothingQuality = 'high'
      drawTurned(ctx, image, left, [0, top / height * seen.height, seen.width, partHeight / height * seen.height], [0, 0, width, partHeight])
      return canvas
    }
  }
}

/** How much each row of a part changes along its length: about 0 where nothing is drawn. */
function unevenRows(canvas: HTMLCanvasElement): Float32Array {
  const { width, height } = canvas
  const { data } = canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, width, height)
  const rows = new Float32Array(height)
  for (let row = 0; row < height; row++) {
    let changes = 0
    for (let at = row * width * 4 + 8; at < (row + 1) * width * 4; at += 8) changes += Math.abs(data[at] - data[at - 8])
    rows[row] = changes / width
  }
  return rows
}

/** The tiles of a page, ready to send. Parts with nothing drawn on them are left out. */
export async function pageTiles(page: OpenPage): Promise<{ slice: Slice; tile: TranslateTile }[]> {
  const out: { slice: Slice; tile: TranslateTile }[] = []
  for (let top = 0; top < page.height;) {
    const part = page.part(top, Math.min(TILE_MAX, page.height - top))
    const rows = unevenRows(part)
    const height = cutBelow(rows, page.height - top)
    if (rows.subarray(0, height).some((value) => value > 1.5)) {
      const cut = height === part.height ? part : page.part(top, height)
      const blob = await new Promise<Blob | null>((resolve) => cut.toBlob(resolve, 'image/jpeg', 0.88))
      cut.width = 0
      if (!blob) throw new Error('The page could not be prepared for translation.')
      out.push({ slice: { top, height }, tile: { width: page.width, height, jpeg: new Uint8Array(await blob.arrayBuffer()) } })
    }
    part.width = 0
    top += height
  }
  return out
}
