import type { FitMode, ReadingDirection } from '../../../shared/types'
import type { Step } from '../../../shared/spreads'
import { STRIP_WIDTH, type PageView } from '../../../shared/work-view'
import type { PageSize } from '../pdf/renderer'
import { drawPatches, type Patch } from '../translate/overlay'

export interface Box {
  kind: 'page' | 'end'
  page?: number
  width: number
  height: number
}

export interface Layout {
  /** Boxes in on-screen order, left to right. */
  boxes: Box[]
  width: number
  height: number
}

export const DEFAULT_SIZE: PageSize = { width: 1800, height: 2600 }

export interface LayoutInput {
  step: Step
  sizeOf: (page: number) => PageSize | undefined
  available: { width: number; height: number }
  fit: FitMode
  zoom: number
  direction: ReadingDirection
}

export function computeLayout({ step, sizeOf, available, fit, zoom, direction }: LayoutInput): Layout {
  const items: { kind: 'page' | 'end'; page?: number; size: PageSize }[] = step.pages.map((page) => ({
    kind: 'page' as const,
    page,
    size: sizeOf(page) ?? DEFAULT_SIZE
  }))
  if (step.end) {
    const partner = items[0]?.size ?? DEFAULT_SIZE
    items.push({ kind: 'end', size: partner.width > partner.height ? DEFAULT_SIZE : partner })
  }
  const aspects = items.map((item) => item.size.width / item.size.height)
  const totalAspect = aspects.reduce((a, b) => a + b, 0) || 1

  let height: number
  if (fit === 'width') height = (available.width * zoom) / totalAspect
  else if (fit === 'original') height = (items[0]?.size.height ?? DEFAULT_SIZE.height) * zoom
  else height = available.height * zoom
  height = Math.max(40, Math.round(height))

  let boxes: Box[] = items.map((item, index) => ({
    kind: item.kind,
    page: item.page,
    width: Math.round(height * aspects[index]),
    height
  }))
  if (direction === 'rtl') boxes = boxes.reverse()
  return { boxes, width: boxes.reduce((sum, box) => sum + box.width, 0), height }
}

/** A page this much taller than wide is a strip of a scroll comic; whole-page height would make it a thread. */
const STRIP_ASPECT = 1 / 2.2

/** Size of one page when a chapter is read downwards: the width of the strip, or a page as the fit says. */
export function downwardBox(
  size: PageSize, available: { width: number; height: number },
  { strip, stripWidth, fit, zoom }: Pick<PageView, 'strip' | 'stripWidth' | 'fit' | 'zoom'>
): { width: number; height: number } {
  const aspect = size.width / size.height
  let width: number
  if (strip) width = Math.min(available.width, stripWidth)
  else if (fit === 'width') width = available.width * zoom
  else if (fit === 'original') width = size.width * zoom
  else if (aspect < STRIP_ASPECT) width = Math.min(available.width, STRIP_WIDTH) * zoom
  else width = available.height * zoom * aspect
  width = Math.max(40, Math.round(width))
  return { width, height: Math.max(1, Math.round(width / aspect)) }
}

export type Side = 'left' | 'right'

/** What is printed on the pages of a spread, for a snapshot of it. */
export interface Printed {
  canvasFor(page: number): HTMLCanvasElement | HTMLImageElement | ImageBitmap | undefined
  /** Pictures laid over the page (its translation). */
  overlayFor?(page: number): Patch[] | undefined
  /** The words on the end card, from top to bottom. */
  end?: string[]
}

/** Most pixels of one snapshot: a whole page on a 4K screen. A page zoomed in further moves a little softer. */
const SNAPSHOT_PIXELS = 6_000_000

/** The end card, close enough to the real one that nothing jumps when the leaf lands. */
function drawEndCard(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, [eyebrow = '', title = '', detail = '']: string[]): void {
  const colour = (name: string): string => getComputedStyle(document.documentElement).getPropertyValue(name)
  const middle = x + width / 2
  const lines: [text: string, font: string, ink: string, down: number][] = [
    [eyebrow, `500 13px ${colour('--font')}`, '--panel-dark', -36],
    [title, `400 24px ${colour('--display')}`, '--panel-ink', 0],
    [detail, `500 13px ${colour('--font')}`, '--panel-dark', 36]
  ]
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  for (const [text, font, ink, down] of lines) {
    ctx.font = font
    ctx.fillStyle = colour(ink)
    ctx.fillText(text, middle, y + height / 2 + (detail ? down : down / 1.8 + 8))
  }
}

/**
 * One side of the fold as a picture, for the page turn. `size` may be larger than the spread
 * (a turn between spreads of different sizes): what is outside the pages stays clear.
 */
export function composeHalf(layout: Layout, side: Side, size: { width: number; height: number }, { canvasFor, overlayFor, end = [] }: Printed): HTMLCanvasElement {
  const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(SNAPSHOT_PIXELS / (size.width * size.height)))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(size.width * ratio))
  canvas.height = Math.max(1, Math.round(size.height * ratio))
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas
  ctx.scale(ratio, ratio)
  const paper = getComputedStyle(document.documentElement).getPropertyValue('--paper-light')
  const waiting = getComputedStyle(document.documentElement).getPropertyValue('--surface')
  // The fold is the right edge of the left side, and the left edge of the right side.
  let x = (side === 'left' ? size.width : 0) - layout.width / 2
  const y = (size.height - layout.height) / 2
  for (const box of layout.boxes) {
    if (x < size.width && x + box.width > 0) {
      const source = box.kind === 'page' && box.page ? canvasFor(box.page) : undefined
      // A page that is still on its way is the same quiet sheet on the leaf as under it.
      const here = !!source && !(source instanceof HTMLImageElement && !source.complete)
      ctx.fillStyle = box.kind === 'page' && !here ? waiting : paper
      ctx.fillRect(x, y, box.width, box.height)
      if (box.kind === 'page' && box.page) {
        if (here && source.width) ctx.drawImage(source, x, y, box.width, box.height)
        const patches = overlayFor?.(box.page)
        if (patches) drawPatches(ctx, patches, x, y, box.width, box.height)
      } else drawEndCard(ctx, x, y, box.width, box.height, end)
    }
    x += box.width
  }
  return canvas
}

/** The stage a spread lies on. The eye stays as far from a large page as from a small one, or a leaf would swing out of the window. */
export const stageStyle = (layout: Layout): { width: number; height: number; perspective: number } =>
  ({ width: layout.width, height: layout.height, perspective: Math.max(1400, Math.round(layout.width * 1.8)) })
