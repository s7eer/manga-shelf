import { languageOf } from '../../../shared/languages/index'
import type { TranslatedLine } from '../../../shared/translate'
import type { Lettering } from '../../../shared/translate-prefs'
import type { Placement } from './bubbles'
import type { Rect } from './cutout'
import { pageUnit } from './fit'
import { drawPlacement, loadLettering, setLine, type Lettered } from './lettering'
import { cleanBand, drawable } from './overlay'
import { openPage, type PageReader } from './page-image'
import { bands } from './pages'

/** A bubble opened for somebody to write into: the piece of its page as it came, and without its words. */
export interface OpenBubble {
  /** Size of the page, and the place of the piece on it, in the same pixels. */
  page: { width: number; height: number }
  piece: Rect
  original: HTMLCanvasElement
  empty: HTMLCanvasElement
  /** These words as they will be lettered, with places in the piece. */
  set(text: string): Pick<Lettered, 'rows' | 'size' | 'rim'>
  /** The size of the letters when somebody writes more than there was. */
  small: number
  light: boolean
}

const FINER = 2
/** Drawing round the bubble that is shown with it, on a page 1600 pixels tall. */
const AIR = [28, 22] as const
/** White paper can go on over half the page: no further than this from the old words. */
const FAR = 150

const isOnlyMarks = (text: string): boolean => /^[\s.…!؟?،]*$/.test(text)
const round = (rects: readonly Rect[]): Rect => [Math.min(...rects.map(([l]) => l)), Math.min(...rects.map(([, t]) => t)), Math.max(...rects.map(([, , r]) => r)), Math.max(...rects.map(([, , , b]) => b))]

/** Where the paper of the bubble ends. */
function paperOf({ room: { x, y, width, height, free }, rim }: Placement): Rect[] {
  let l = width, t = height, r = 0, b = 0
  if (!rim) for (let at = 0; at < free.length; at++) if (free[at]) {
    const row = (at / width) | 0, column = at - row * width
    l = Math.min(l, column); r = Math.max(r, column + 1); t = Math.min(t, row); b = Math.max(b, row + 1)
  }
  return r > l ? [[l + x, t + y, r + x, b + y]] : []
}

export async function openBubble(reader: PageReader, number: number, line: TranslatedLine, lines: readonly TranslatedLine[], lettering: Lettering, names: readonly string[] = []): Promise<OpenBubble> {
  await loadLettering(lettering)
  const page = await openPage(reader, number)
  const row = languageOf(lettering.language), placeholder = row.capitals ? 'A' : 'ا'
  try {
    const unit = pageUnit(page.width, page.height), isIt = ({ box }: TranslatedLine): boolean => box.join() === line.box.join()
    // A title, dots and exclamation marks may stay as they were drawn, but not under other words.
    const band = bands(drawable(lines, page).map((one) => (isIt(one) ? { ...one, mended: true as const, text: isOnlyMarks(one.text) ? placeholder : one.text } : one)), page.height).find((one) => one.lines.some(isIt))
    if (!band) throw new Error('This bubble could not be opened. Try another bubble.')
    const { part, placements } = await cleanBand(page, number, band, unit, lettering.language), at = band.lines.findIndex(isIt), own: Placement = { ...placements[at], stays: false }
    const measure = document.createElement('canvas').getContext('2d')!, words = (text: string): Lettered => setLine(measure, { ...own, text }, lettering, unit, true, names)!
    const { room: { x, y, block } } = own, stood: Rect = [block[0] + x, block[1] + y, block[2] + x, block[3] + y], far = FAR * unit
    const [l, t, r, b] = round([stood, words(isOnlyMarks(line.text) ? placeholder : line.text).box, ...paperOf(own).map(([l, t, r, b]): Rect => [Math.max(l, stood[0] - far), Math.max(t, stood[1] - far), Math.min(r, stood[2] + far), Math.min(b, stood[3] + far)])])
    const piece: Rect = [Math.max(0, Math.floor(l - AIR[0] * unit)), Math.max(0, Math.floor(t - AIR[1] * unit)), Math.min(part.width, Math.ceil(r + AIR[0] * unit)), Math.min(part.height, Math.ceil(b + AIR[1] * unit))]
    const [left, top, right, bottom] = piece
    const drawn = (more: (ctx: CanvasRenderingContext2D) => void): HTMLCanvasElement => {
      const canvas = document.createElement('canvas')
      canvas.width = (right - left) * FINER
      canvas.height = (bottom - top) * FINER
      const ctx = canvas.getContext('2d')!
      ctx.scale(FINER, FINER)
      ctx.translate(-left, -top)
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(part, 0, 0)
      more(ctx)
      return canvas
    }
    const original = drawn(() => {}), empty = drawn((ctx) => {
      drawPlacement(ctx, { placement: own, rows: [], size: 1, rim: 0, taller: 1, fits: true, box: stood }, lettering)
      for (const [other, placement] of placements.entries()) {
        const set = other === at ? null : setLine(measure, placement, lettering, unit, false, names)
        if (set) drawPlacement(ctx, set, lettering)
      }
    })
    part.width = 0
    return {
      page: { width: page.width, height: page.height }, piece: [left, top + band.top, right, bottom + band.top], original, empty, light: own.light, small: words(isOnlyMarks(line.text) ? placeholder : `${line.text} ${line.text}`).size,
      set: (text) => { const { rows, size, rim } = words(text); return { size, rim, rows: rows.map((row) => ({ ...row, x: row.x - left, y: row.y - top })) } }
    }
  } finally {
    page.close()
  }
}
