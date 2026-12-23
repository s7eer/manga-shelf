import { LINE, fit, fontOf } from './fit'
import type { Placement } from './bubbles'

/** Draw every line in its place. The context is already scaled to page pixels. */
export function drawLettering(ctx: CanvasRenderingContext2D, placements: Placement[]): void {
  ctx.direction = 'rtl'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const measureAt = (size: number) => {
    ctx.font = fontOf(size)
    return (part: string): number => ctx.measureText(part).width
  }
  for (const { rect: [l, t, r, b], text, light, plate } of placements) {
    const { size, lines } = fit(text, r - l - (plate ? 8 : 0), b - t, measureAt)
    if (plate) {
      ctx.fillStyle = '#fff'
      ctx.beginPath()
      ctx.roundRect(l, t, r - l, b - t, 4)
      ctx.fill()
    }
    ctx.font = fontOf(size)
    ctx.fillStyle = light ? '#fff' : '#111'
    const middle = (t + b) / 2 - ((lines.length - 1) * size * LINE) / 2
    lines.forEach((line, index) => ctx.fillText(line, (l + r) / 2, middle + index * size * LINE))
  }
}
