import type { PDFPageProxy } from 'pdfjs-dist'
import { isHalved, rowsOf, type Dots, type PagePiece } from './dots'
import { pageCanvas } from './page-canvas'

/** Draws one page of a PDF. */

/** Painted by pdf.js, `scale` dots for each point, in exactly so many rows; or only a piece of a long page. */
async function paint(page: PDFPageProxy, scale: number, rows: number, piece: PagePiece = { index: 0, of: 1 }): Promise<HTMLCanvasElement> {
  const [from, to] = rowsOf(rows, piece)
  // A box is a whole number of dots high, the page mostly a part of one more or less: it is painted that hair taller.
  const taller = rows / page.getViewport({ scale }).height
  const viewport = page.getViewport({ scale, offsetY: -from / taller })
  const { canvas, context: canvasContext } = pageCanvas(viewport.width, to - from)
  await page.render({ canvas, canvasContext, viewport, transform: [1, 0, 0, taller, 0, 0], background: '#ffffff' }).promise
  return canvas
}

/**
 * How many dots for each point the scan has that fills this page; 0 for a page that is no scan. Known once the page was
 * painted. In most manga it is 1, in a sheet of A4 with 300 dots per inch 4.17.
 */
function scanOf(page: PDFPageProxy): number {
  const { width, height } = page.getViewport({ scale: 1 })
  let widest = 0
  for (const [, picture] of page.objs as Iterable<[string, { width?: number; height?: number } | null]>) {
    if (!picture?.width || !picture.height || Math.abs(picture.width / picture.height / (width / height) - 1) > 0.02) continue
    widest = Math.max(widest, picture.width)
  }
  return widest / width
}

/** What was found on the pages of a document, by its address: the next page is mostly made the same way. */
const scans = new Map<string, number>()
export const forgetScans = (url: string): void => { scans.delete(url) }
/** A document that was not looked at yet is taken to be like the last one. */
let usual = 1

/** A page of `url`, as large as `dots` say and at most `maxEdge` long. */
export async function drawPdfPage(url: string, page: PDFPageProxy, dots: Dots, piece: PagePiece, maxEdge: number): Promise<HTMLCanvasElement> {
  const base = page.getViewport({ scale: 1 })
  const fits = dots.width / base.width
  const scale = Math.min(fits, maxEdge / Math.max(base.width, base.height / piece.of))
  const width = Math.max(1, Math.round(base.width * scale))
  const rows = (scale === fits && dots.height) || Math.max(1, Math.round(base.height * scale))
  const halvedFor = (scan: number): boolean => piece.of === 1 && isHalved(scan / scale)
  const paintIt = (twice: boolean): Promise<HTMLCanvasElement> => (twice ? paint(page, 2 * width / base.width, 2 * rows, piece) : paint(page, scale, rows, piece))

  let twice = halvedFor(scans.get(url) ?? usual)
  let painted = await paintIt(twice)
  const scan = scanOf(page)
  if (scan) {
    scans.set(url, usual = scan)
    if (halvedFor(scan) !== twice) {
      painted.width = 0
      twice = !twice
      painted = await paintIt(twice)
    }
  }
  if (!twice) return painted
  const { canvas, context } = pageCanvas(width, rows)
  context.imageSmoothingQuality = 'low'
  context.drawImage(painted, 0, 0, width, rows)
  painted.width = 0
  return canvas
}
