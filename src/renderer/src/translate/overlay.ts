import type { LanguageId } from '../../../shared/languages/index'
import { TILE_MAX, type Box, type TranslatedLine } from '../../../shared/translate'
import type { Lettering } from '../../../shared/translate-prefs'
import type { Placement } from './bubbles'
import { cleanPage } from './clean-page'
import { pageUnit } from './fit'
import { drawPlacement, loadLettering, setLine } from './lettering'
import { openPage, type OpenPage, type PageReader } from './page-image'
import { bands } from './pages'
import { canHaveTitle } from './titles'

/** Text is drawn this much finer than the page image, so it stays sharp when shown large. */
const FINER = 2

/** One small picture to lay over the page: a cleaned bubble with its new lettering. */
export interface Patch {
  canvas: HTMLCanvasElement
  /** Place on the page, as fractions of it. */
  left: number
  top: number
  width: number
  height: number
  /** Whose words these are, and where they stand on the page. */
  line: TranslatedLine
  words: Box
}

/** Setting words longer than this without a pause is felt when a page is turned meanwhile. */
const PAUSE_MS = 8

let last: Promise<unknown> = Promise.resolve()

/**
 * The patches of one page. Pages are prepared one after another: each needs its picture in memory. One that is not wanted any more when its turn
 * comes gets none.
 */
export function makeOverlay(reader: PageReader, page: number, lines: TranslatedLine[], lettering: Lettering, isWanted = (): boolean => true, names: readonly string[] = []): Promise<Patch[]> {
  const run = last.then(() => (isWanted() ? patchesOf(reader, page, lines, lettering, names) : []))
  last = run.catch(() => {})
  return run
}

/** A part of a page without its old letters, and where each of its lines goes. The picture itself is as it was. */
export async function cleanBand(page: OpenPage, number: number, band: ReturnType<typeof bands>[number], unit: number, language?: LanguageId): Promise<{ part: HTMLCanvasElement; placements: Placement[] }> {
  const part = page.part(band.top, band.height), { width, height } = part
  const image = part.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, width, height)
  const inBand = band.lines.map((line): TranslatedLine => ({
    ...line, box: [line.box[0], (line.box[1] * page.height - band.top) / height, line.box[2], (line.box[3] * page.height - band.top) / height]
  }))
  return { part, placements: await cleanPage(image, inBand, unit, canHaveTitle(number, page, band.top), language) }
}

/** No line is taller than the tile it was read from. One that is stands in a broken file, and would fill the memory. */
export const drawable = (lines: readonly TranslatedLine[], page: Pick<OpenPage, 'height'>): TranslatedLine[] => lines.filter(({ box }) => (box[3] - box[1]) * page.height <= TILE_MAX * 1.1)

async function patchesOf(reader: PageReader, number: number, lines: TranslatedLine[], lettering: Lettering, names: readonly string[]): Promise<Patch[]> {
  await loadLettering(lettering)
  const page = await openPage(reader, number)
  const out: Patch[] = []
  const unit = pageUnit(page.width, page.height), measure = document.createElement('canvas').getContext('2d')!
  try {
    for (const band of bands(drawable(lines, page), page.height)) {
      const { part, placements } = await cleanBand(page, number, band, unit, lettering.language)
      part.width = 0
      let since = performance.now()
      for (const [at, placement] of placements.entries()) {
        if (performance.now() - since > PAUSE_MS) { await new Promise((resolve) => setTimeout(resolve)); since = performance.now() }
        const line = setLine(measure, placement, lettering, unit, false, names)
        if (!line) continue
        // Only what was painted over is kept, and the words; everywhere else the page itself shows through. The picture is as large as both.
        const { patch } = placement, [wl, wt, wr, wb] = line.box
        const l = Math.floor(Math.min(wl, patch?.x ?? wl)), t = Math.floor(Math.min(wt, patch?.y ?? wt))
        const w = Math.ceil(Math.max(wr, patch ? patch.x + patch.width : wr)) - l, h = Math.ceil(Math.max(wb, patch ? patch.y + patch.height : wb)) - t
        const canvas = document.createElement('canvas')
        canvas.width = w * FINER
        canvas.height = h * FINER
        const draw = canvas.getContext('2d')!
        draw.scale(FINER, FINER)
        draw.translate(-l, -t)
        drawPlacement(draw, line, lettering)
        out.push({ canvas, left: l / page.width, top: (band.top + t) / page.height, width: w / page.width, height: h / page.height, line: band.lines[at], words: [wl / page.width, (band.top + wt) / page.height, wr / page.width, (band.top + wb) / page.height] })
      }
    }
    return out
  } finally {
    page.close()
  }
}

/** Draw a page's patches onto a canvas where the page is `width` × `height` at (x, y): the page-turn leaf. */
export function drawPatches(ctx: CanvasRenderingContext2D, patches: Patch[], x: number, y: number, width: number, height: number): void {
  for (const patch of patches) ctx.drawImage(patch.canvas, x + patch.left * width, y + patch.top * height, patch.width * width, patch.height * height)
}
