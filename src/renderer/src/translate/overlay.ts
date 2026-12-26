import { TILE_MAX, type TranslatedLine } from '../../../shared/translate'
import { preparePage } from './bubbles'
import type { Lettering } from '../../../shared/translate-prefs'
import { pageUnit } from './fit'
import { drawLettering, loadLettering } from './lettering'
import { openPage, type PageReader } from './page-image'
import { bands } from './pages'

/** Text is drawn this much finer than the page image, so it stays sharp when shown large. */
const FINER = 2

/** One small picture to lay over the page: a cleaned bubble with its Arabic lettering. */
export interface Patch {
  canvas: HTMLCanvasElement
  /** Place on the page, as fractions of it. */
  left: number
  top: number
  width: number
  height: number
}

let last: Promise<unknown> = Promise.resolve()

/** The patches of one page. Pages are prepared one after another: each needs its picture in memory. */
export function makeOverlay(reader: PageReader, page: number, lines: TranslatedLine[], lettering: Lettering): Promise<Patch[]> {
  const run = last.then(() => patchesOf(reader, page, lines, lettering))
  last = run.catch(() => {})
  return run
}

async function patchesOf(reader: PageReader, number: number, lines: TranslatedLine[], lettering: Lettering): Promise<Patch[]> {
  await loadLettering(lettering)
  const page = await openPage(reader, number)
  const out: Patch[] = []
  const unit = pageUnit(page.width, page.height)
  // No line is taller than the tile it was read from. One that is stands in a broken file, and would fill the memory.
  const drawable = lines.filter(({ box }) => (box[3] - box[1]) * page.height <= TILE_MAX * 1.1)
  try {
    for (const band of bands(drawable, page.height)) {
      const part = page.part(band.top, band.height)
      const { width, height } = part
      const ctx = part.getContext('2d', { willReadFrequently: true })!
      const image = ctx.getImageData(0, 0, width, height)
      /** Which line each painted pixel belongs to (from 1). */
      const owner = new Uint16Array(width * height)
      const inBand = band.lines.map(({ box, text }): TranslatedLine => ({
        text, box: [box[0], (box[1] * page.height - band.top) / height, box[2], (box[3] * page.height - band.top) / height]
      }))
      const placements = preparePage(image, inBand, (at, line) => { owner[at] = line + 1 })
      placements.forEach((placement, line) => {
        let [l, t, r, b] = placement.rect
        for (let at = 0; at < owner.length; at++) if (owner[at] === line + 1) {
          const x = at % width, y = (at - x) / width
          if (x < l) l = x
          if (x >= r) r = x + 1
          if (y < t) t = y
          if (y >= b) b = y + 1
        }
        const w = r - l, h = b - t
        if (w < 1 || h < 1) return
        // Only what was painted over is kept; everywhere else the page itself shows through.
        const cleaned = new ImageData(w, h)
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const from = (y + t) * width + x + l
          if (owner[from] !== line + 1) continue
          cleaned.data.set(image.data.subarray(from * 4, from * 4 + 3), (y * w + x) * 4)
          cleaned.data[(y * w + x) * 4 + 3] = 255
        }
        const small = document.createElement('canvas')
        small.width = w
        small.height = h
        small.getContext('2d')!.putImageData(cleaned, 0, 0)
        const canvas = document.createElement('canvas')
        canvas.width = w * FINER
        canvas.height = h * FINER
        const draw = canvas.getContext('2d')!
        draw.scale(FINER, FINER)
        draw.drawImage(small, 0, 0)
        draw.translate(-l, -t)
        drawLettering(draw, [placement], lettering, unit)
        small.width = 0
        out.push({ canvas, left: l / page.width, top: (band.top + t) / page.height, width: w / page.width, height: h / page.height })
      })
      part.width = 0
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
