import type { FitMode, ReadingDirection } from '../../../shared/types'
import type { Step } from '../../../shared/spreads'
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
const STRIP_WIDTH = 800

/** Size of one page in vertical (continuous) mode. */
export function verticalBox(size: PageSize, available: { width: number; height: number }, fit: FitMode, zoom: number) {
  const aspect = size.width / size.height
  let width: number
  if (fit === 'width') width = available.width * zoom
  else if (fit === 'original') width = size.width * zoom
  else if (aspect < STRIP_ASPECT) width = Math.min(available.width, STRIP_WIDTH) * zoom
  else width = available.height * zoom * aspect
  width = Math.max(40, Math.round(width))
  return { width, height: Math.round(width / aspect) }
}

const PAPER = '#e7daca'
const PANEL_INK = '#342828'

/**
 * Paint one half (left or right of the spine) of a layout onto a canvas, for
 * the page-flip leaf.
 */
export function composeHalf(
  layout: Layout,
  canvasFor: (page: number) => HTMLCanvasElement | HTMLImageElement | undefined,
  half: 'left' | 'right',
  endLabel: string,
  /** Pictures laid over the page (its translation). */
  overlayFor?: (page: number) => Patch[] | undefined
): HTMLCanvasElement {
  const ratio = Math.min(window.devicePixelRatio || 1, 2)
  const halfWidth = layout.width / 2
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(halfWidth * ratio))
  canvas.height = Math.max(1, Math.round(layout.height * ratio))
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas
  ctx.scale(ratio, ratio)
  ctx.fillStyle = PAPER
  ctx.fillRect(0, 0, halfWidth, layout.height)
  let x = half === 'left' ? 0 : -halfWidth
  for (const box of layout.boxes) {
    if (box.kind === 'page' && box.page) {
      const source = canvasFor(box.page)
      if (source && source.width) ctx.drawImage(source, x, 0, box.width, box.height)
      const patches = overlayFor?.(box.page)
      if (patches) drawPatches(ctx, patches, x, 0, box.width, box.height)
    } else {
      ctx.fillStyle = PANEL_INK
      ctx.font = `400 ${Math.round(box.height / 26)}px "Dela Gothic One", sans-serif`
      ctx.textAlign = 'center'
      ctx.fillText(endLabel, x + box.width / 2, box.height / 2)
    }
    x += box.width
  }
  return canvas
}
