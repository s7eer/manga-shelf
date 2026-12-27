import type { TranslatedLine } from '../../../shared/translate'
import type { Lettering } from '../../../shared/translate-prefs'
import { cleanPage } from './clean-page'
import { pageUnit } from './fit'
import { drawPlacement, loadLettering, setLine } from './lettering'

/** An ordinary page as a new picture, `finer` times its size, with its translation lettered in. `hasTitles`: it can be a cover or a title page. */
export async function letterPage(page: HTMLCanvasElement, lines: TranslatedLine[], lettering: Lettering, finer: number, hasTitles = false, names: readonly string[] = []): Promise<HTMLCanvasElement> {
  await loadLettering(lettering)
  const { width, height } = page, unit = pageUnit(width, height)
  const placements = await cleanPage(page.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, width, height), lines, unit, hasTitles, lettering.language)
  const out = document.createElement('canvas')
  out.width = width * finer
  out.height = height * finer
  const ctx = out.getContext('2d')!
  ctx.scale(finer, finer)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(page, 0, 0)
  for (const placement of placements) {
    const line = setLine(ctx, placement, lettering, unit, false, names)
    if (line) drawPlacement(ctx, line, lettering)
  }
  return out
}
