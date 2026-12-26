import { EDGE, isPlain, rowsOfEdge, sideOf, type PageSays } from '../../../shared/page-sides'
import { isWide } from '../../../shared/spreads'

/**
 * What the margins of drawn pages say about the side of the book they lay on (shared/page-sides.ts). A page that is drawn
 * to be read tells it in passing. Whoever wants to know it of others draws them this wide.
 */
export const LOOK_WIDTH = 300
/** No page is drawn taller for it. */
export const LOOK_HEIGHT = 1200
/** On a smaller picture the margin runs into the drawing beside it. */
const LEAST_WIDTH = 260

/** Both edges of a picture; null when nothing can be said by it. */
function edgesOf({ width, height }: { width: number; height: number }): { left: number; right: number; top: number; across: number; down: number } | null {
  if (width < LEAST_WIDTH || isWide(width, height)) return null
  const left = Math.floor(width * EDGE.from)
  const across = Math.max(1, Math.round(width * EDGE.to) - left)
  const top = Math.round(height * EDGE.ends)
  return { left, right: width - left - across, top, across, down: height - 2 * top }
}

const isPlainAt = (context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, left: number, top: number, across: number, down: number): boolean =>
  isPlain(rowsOfEdge(context.getImageData(left, top, across, down).data, across, down))

/** What a page says that is drawn; null when nothing can be said by this picture. */
export function saysOf(page: HTMLCanvasElement): PageSays | null {
  const edges = edgesOf(page)
  const context = edges && page.getContext('2d')
  if (!edges || !context) return null
  const { left, right, top, across, down } = edges
  return sideOf(isPlainAt(context, left, top, across, down), isPlainAt(context, right, top, across, down))
}

/** The same for an opened picture: only its edges are drawn. */
export function saysOfBitmap(page: ImageBitmap): PageSays | null {
  const edges = edgesOf(page)
  if (!edges) return null
  const { left, right, top, across, down } = edges
  const context = new OffscreenCanvas(across * 2, down).getContext('2d', { alpha: false, willReadFrequently: true })
  if (!context) return null
  context.fillStyle = '#fff'
  context.fillRect(0, 0, across * 2, down)
  context.drawImage(page, left, top, across, down, 0, 0, across, down)
  context.drawImage(page, right, top, across, down, across, 0, across, down)
  return sideOf(isPlainAt(context, 0, 0, across, down), isPlainAt(context, across, 0, across, down))
}

/**
 * A picture opened small from its address, beside the window's own thread. It is asked for under a name of its own: the
 * browser would let go of a picture that it is about to show when the same address is read as a file.
 */
export async function openSmall(address: string): Promise<ImageBitmap | null> {
  const file = await fetch(`${address}#margins`).then((response) => (response.ok ? response.blob() : null)).catch(() => null)
  return file && createImageBitmap(file, { resizeWidth: LOOK_WIDTH, resizeQuality: 'medium' }).catch(() => null)
}

/** The same for a picture by its address. */
export async function saysOfPicture(address: string): Promise<PageSays | null> {
  const small = await openSmall(address)
  if (!small) return null
  try {
    return saysOfBitmap(small)
  } finally {
    small.close()
  }
}

/** News comes in together: many pages can be drawn within a moment. */
const TOGETHER_MS = 40

/** What was seen since the window opened, by chapter: the address of its file, or of its page on a site. */
class SeenSides {
  private readonly chapters = new Map<string, Map<number, PageSays>>()
  private readonly listeners = new Set<() => void>()
  private counter = 0
  private timer = 0

  /** Changes with everything that is seen. */
  readonly version = (): number => this.counter

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  of(chapter: string): ReadonlyMap<number, PageSays> {
    return this.chapters.get(chapter) ?? new Map()
  }

  note(chapter: string, page: number, says: PageSays | null): void {
    if (!says || this.chapters.get(chapter)?.get(page) === says) return
    this.chapters.set(chapter, (this.chapters.get(chapter) ?? new Map<number, PageSays>()).set(page, says))
    this.counter++
    if (!this.timer) this.timer = window.setTimeout(() => { this.timer = 0; for (const listener of [...this.listeners]) listener() }, TOGETHER_MS)
  }

  /** A file can be another one when it is opened again. */
  forget(chapter: string): void {
    this.chapters.delete(chapter)
  }
}

export const seenSides = new SeenSides()
