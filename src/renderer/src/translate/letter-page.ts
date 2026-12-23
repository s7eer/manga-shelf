import type { TranslatedLine } from '../../../shared/translate'
import type { Lettering } from '../../../shared/translate-prefs'
import { preparePage } from './bubbles'
import { pageUnit } from './fit'
import { drawLettering, loadLettering } from './lettering'

/** An ordinary page as a new picture, `finer` times its size, with its translation lettered in. */
export async function letterPage(page: HTMLCanvasElement, lines: TranslatedLine[], lettering: Lettering, finer: number): Promise<HTMLCanvasElement> {
  await loadLettering(lettering)
  const { width, height } = page
  const cleaned = document.createElement('canvas')
  cleaned.width = width
  cleaned.height = height
  const clean = cleaned.getContext('2d', { willReadFrequently: true })!
  clean.drawImage(page, 0, 0)
  const pixels = clean.getImageData(0, 0, width, height)
  const placements = preparePage(pixels, lines, () => {})
  clean.putImageData(pixels, 0, 0)
  const out = document.createElement('canvas')
  out.width = width * finer
  out.height = height * finer
  const ctx = out.getContext('2d')!
  ctx.scale(finer, finer)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(cleaned, 0, 0)
  drawLettering(ctx, placements, lettering, pageUnit(width, height))
  cleaned.width = 0
  return out
}
