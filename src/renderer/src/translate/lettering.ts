import type { Lettering } from '../../../shared/translate-prefs'
import type { Placement } from './bubbles'
import { FACES, fit, fontOf, largestFor } from './fit'

/** Draw every line in its place. The context is already scaled to page pixels; `unit` is the page's (see pageUnit). */
export function drawLettering(ctx: CanvasRenderingContext2D, placements: Placement[], lettering: Lettering, unit: number): void {
  const { line } = FACES[lettering.font]
  ctx.direction = 'rtl'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const measureAt = (size: number) => {
    ctx.font = fontOf(lettering.font, size)
    return (part: string): number => ctx.measureText(part).width
  }
  for (const { rect: [l, t, r, b], text, light, plate } of placements) {
    const { size, lines } = fit(text, r - l, b - t, largestFor(lettering, unit), line, measureAt)
    if (plate) {
      ctx.fillStyle = '#fff'
      ctx.beginPath()
      ctx.roundRect(l, t, r - l, b - t, 4)
      ctx.fill()
    }
    ctx.font = fontOf(lettering.font, size)
    ctx.fillStyle = light ? '#fff' : '#111'
    const middle = (t + b) / 2 - ((lines.length - 1) * size * line) / 2
    lines.forEach((part, index) => ctx.fillText(part, (l + r) / 2, middle + index * size * line))
  }
}

/** Load the font before anything is measured with it. */
export const loadLettering = (lettering: Lettering): Promise<unknown> => document.fonts.load(fontOf(lettering.font, 20), 'ابت1a')
