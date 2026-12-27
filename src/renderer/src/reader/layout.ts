import type { FitMode, ReadingDirection } from '../../../shared/types'
import { SIGN } from '../anime/anime-marks'
import type { Step } from '../../../shared/spreads'
import { STRIP_WIDTH, type PageView } from '../../../shared/work-view'
import { asTurn, type Turn } from '../../../shared/turned-pages'
import { drawWhole } from '../pdf/draw-turned'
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

/**
 * The nearest length that is a whole number of the screen's dots (`dots` of them for each pixel of the page). A picture is
 * drawn at exactly the dots its box covers: with a part of a dot left over the browser would scale it once more, which costs
 * a third of its fine detail and puts stripes into screentones.
 */
export const wholeDots = (length: number, dots = 1): number => Math.max(1, Math.round(length * dots)) / dots

/** The dots a box covers. */
export const inDots = ({ width, height }: { width: number; height: number }, dots = window.devicePixelRatio || 1): { width: number; height: number } =>
  ({ width: Math.round(width * dots), height: Math.round(height * dots) })

/** The browser rounds lengths down to a 64th of a dot: with this hair more, 877 dots do not become 876.98 and lose one. */
const HAIR = 1 / 128

/** The size of a box as it is written into the page. */
export function boxStyle({ width, height }: { width: number; height: number }, dots = window.devicePixelRatio || 1): { width: number; height: number } {
  const hair = Number.isInteger(dots) ? 0 : HAIR / dots
  return { width: width + hair, height: height + hair }
}

export interface LayoutInput {
  step: Step
  sizeOf: (page: number) => PageSize | undefined
  available: { width: number; height: number; dots?: number }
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
  height = wholeDots(Math.max(40, height), available.dots)

  let boxes: Box[] = items.map((item, index) => ({
    kind: item.kind,
    page: item.page,
    width: wholeDots(height * aspects[index], available.dots),
    height
  }))
  if (direction === 'rtl') boxes = boxes.reverse()
  return { boxes, width: boxes.reduce((sum, box) => sum + box.width, 0), height }
}

/** A page this much taller than wide is a strip of a scroll comic; whole-page height would make it a thread. */
const STRIP_ASPECT = 1 / 2.2

/** Size of one page when a chapter is read downwards: the width of the strip, or a page as the fit says. */
export function downwardBox(
  size: PageSize, available: { width: number; height: number; dots?: number },
  { strip, stripWidth, fit, zoom }: Pick<PageView, 'strip' | 'stripWidth' | 'fit' | 'zoom'>
): { width: number; height: number } {
  const aspect = size.width / size.height
  let width: number
  if (strip) width = Math.min(available.width, stripWidth)
  else if (fit === 'width') width = available.width * zoom
  else if (fit === 'original') width = size.width * zoom
  else if (aspect < STRIP_ASPECT) width = Math.min(available.width, STRIP_WIDTH) * zoom
  else width = available.height * zoom * aspect
  width = wholeDots(Math.max(40, width), available.dots)
  return { width, height: wholeDots(width / aspect, available.dots) }
}

export type Side = 'left' | 'right'

const isDrawn = (source: object): source is HTMLCanvasElement => 'getContext' in source

/** What is printed on the pages of a spread, for a snapshot of it. */
export interface Printed {
  /** A canvas was drawn as the page is seen (pdf/renderer.ts). Any other picture is as its file has it. */
  canvasFor(page: number): HTMLCanvasElement | HTMLImageElement | ImageBitmap | undefined
  turnOf?(page: number): Turn
  /** Pictures laid over the page (its translation). */
  overlayFor?(page: number): Patch[] | undefined
  /** The words on the end card, from top to bottom, and behind a small flag what is told under them. */
  end?: string[]
  note?: string
}

/** Most pixels of one snapshot: a whole page on a 4K screen. A page zoomed in further moves a little softer. */
const SNAPSHOT_PIXELS = 6_000_000

/** What is read has its own colours, whatever the design of the app is (styles/system.css). */
const colourOnBlack = (name: string): string => getComputedStyle(document.querySelector('.reader-viewport') ?? document.documentElement).getPropertyValue(name)

/** The end card, close enough to the real one that nothing jumps when the leaf lands. */
function drawEndCard(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, [eyebrow = '', title = '', detail = '']: string[], note?: string): void {
  const colour = colourOnBlack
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
  if (!note) return
  // As .flag-note in styles/flag.css.
  ctx.font = `600 13px ${colour('--font')}`
  ctx.fillStyle = colour('--panel-ink')
  ctx.fillText(note, middle + 10, y + height / 2 + 94)
  ctx.fillStyle = colour('--gold')
  ctx.translate(middle - 11 - ctx.measureText(note).width / 2, y + height / 2 + 85)
  ctx.scale(13 / 15, 16 / 18)
  for (const part of SIGN) ctx.fill(new Path2D(part))
}

/**
 * One side of the fold as a picture, for the page turn. `size` may be larger than the spread
 * (a turn between spreads of different sizes): what is outside the pages stays clear.
 */
export function composeHalf(layout: Layout, side: Side, size: { width: number; height: number }, { canvasFor, turnOf, overlayFor, end = [], note }: Printed): HTMLCanvasElement {
  const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(SNAPSHOT_PIXELS / (size.width * size.height)))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(size.width * ratio))
  canvas.height = Math.max(1, Math.round(size.height * ratio))
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas
  ctx.scale(ratio, ratio)
  const paper = colourOnBlack('--paper-light'), waiting = colourOnBlack('--surface')
  // The fold is the right edge of the left side, and the left edge of the right side.
  let x = (side === 'left' ? size.width : 0) - layout.width / 2
  const y = (size.height - layout.height) / 2
  for (const box of layout.boxes) {
    if (x < size.width && x + box.width > 0) {
      const source = box.kind === 'page' && box.page ? canvasFor(box.page) : undefined
      // A page that is still on its way, or did not come, is the same quiet sheet on the leaf as under it.
      const here = !!source && !(source instanceof HTMLImageElement && !(source.complete && source.naturalWidth))
      ctx.fillStyle = box.kind === 'page' && !here ? waiting : paper
      ctx.fillRect(x, y, box.width, box.height)
      if (box.kind === 'page' && box.page) {
        if (here && source.width) {
          const turn = turnOf?.(box.page) ?? 0
          drawWhole(ctx, source, isDrawn(source) ? asTurn(turn - Number(source.dataset.drawnTurned ?? 0)) : turn, [x, y, box.width, box.height])
        }
        const patches = overlayFor?.(box.page)
        if (patches) drawPatches(ctx, patches, x, y, box.width, box.height)
      } else {
        ctx.save()
        drawEndCard(ctx, x, y, box.width, box.height, end, note)
        ctx.restore()
      }
    }
    x += box.width
  }
  return canvas
}

/** The spread is larger than the window, so the hand moves over it first. Measured by its pages: a leaf that is turning stands out of them. */
export const isLarger = (viewport: HTMLElement, side: 'Width' | 'Height'): boolean =>
  (viewport.querySelector<HTMLElement>('.reader-stage')?.[`offset${side}`] ?? 0) > viewport[`client${side}`] + 1

/** The stage a spread lies on. The eye stays as far from a large page as from a small one, or a leaf would swing out of the window. */
export const stageStyle = (layout: Layout): { width: number; height: number; perspective: number } =>
  ({ width: layout.boxes.reduce((sum, box) => sum + boxStyle(box).width, 0), height: boxStyle(layout).height, perspective: Math.max(1400, Math.round(layout.width * 1.8)) })
