import type { FitMode, ReaderMode, ReaderPrefs } from './types'

/**
 * How one work is shown in the reader. Each work keeps its own: a manhwa scrolls as one strip while the
 * manga beside it lies open in spreads, and zooming into one leaves the others alone. Only what was chosen
 * is kept; the rest comes from what kind of work it is, and then from the setting for all works.
 */
export interface WorkView {
  mode?: ReaderMode
  fit?: FitMode
  zoom?: number
  /** Its pictures are pieces of one long strip: one width and no gaps. Seen from their shapes, or chosen. */
  strip?: boolean
  /** Width of that strip in px. */
  stripWidth?: number
}

/** Everything the reader needs to know, with nothing left open. */
export type PageView = Required<WorkView>

export const STRIP_WIDTH = 800
/** The same steps as the zoom has, 25 to 500 percent. */
const NARROWEST = STRIP_WIDTH / 4
const WIDEST = STRIP_WIDTH * 5

export const clampStripWidth = (width: number): number => Math.round(Math.min(WIDEST, Math.max(NARROWEST, width)))

const MODES: ReaderMode[] = ['spread', 'single', 'vertical']
const FITS: FitMode[] = ['height', 'width', 'original']

/** Read from a saved library: what is not a known choice is left out, and an empty view is none. */
export function readWorkView(raw: unknown): WorkView | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined
  const { mode, fit, zoom, strip, stripWidth } = raw as Record<string, unknown>
  const view: WorkView = {
    ...(MODES.includes(mode as ReaderMode) ? { mode: mode as ReaderMode } : {}),
    ...(FITS.includes(fit as FitMode) ? { fit: fit as FitMode } : {}),
    ...(typeof zoom === 'number' && zoom >= 0.25 && zoom <= 5 ? { zoom } : {}),
    ...(typeof strip === 'boolean' ? { strip } : {}),
    ...(typeof stripWidth === 'number' && Number.isFinite(stripWidth) ? { stripWidth: clampStripWidth(stripWidth) } : {})
  }
  return Object.keys(view).length ? view : undefined
}

/** `looksLikeStrip` is what the work's kind and pictures say; the work's own choice is stronger. */
export function pageView(own: WorkView | undefined, all: ReaderPrefs, looksLikeStrip: boolean): PageView {
  const strip = own?.strip ?? looksLikeStrip
  return {
    mode: own?.mode ?? (strip ? 'vertical' : all.mode),
    fit: own?.fit ?? all.fit,
    zoom: own?.zoom ?? all.zoom,
    strip,
    stripWidth: own?.stripWidth ?? STRIP_WIDTH
  }
}

interface Shape {
  width: number
  height: number
}

/** Taller than this many times its width, a picture is a piece of a strip. Pages of a book are 1.4 to 1.6. */
const TALL = 2
/** No page of a book and no notice of a scan group is this long: nothing else has to be seen. */
const ENDLESS = 6
/** Pictures to look at before the shapes are believed; more of them while only one is tall, for a chapter often begins with a group's notice. */
const ENOUGH = 3
const ENOUGH_FOR_ONE = 6

/**
 * What the shapes of a chapter's pictures say: one strip (true), pages (false), or that too few are known
 * yet (null). A single tall picture proves nothing: among 9,641 pages of ordinary manga there was one of
 * 557 x 1400, and it would have turned its chapter into a strip. So tall ones must make up half the length.
 */
export function stripFromShapes(shapes: readonly (Shape | undefined)[]): boolean | null {
  const lengths = shapes.flatMap((shape) => (shape && shape.width > 0 && shape.height > 0 ? [shape.height / shape.width] : []))
  const tall = lengths.filter((length) => length > TALL)
  const enough = Math.min(tall.length === 1 ? ENOUGH_FOR_ONE : ENOUGH, shapes.length)
  if (lengths.length < enough || !lengths.length) return lengths.some((length) => length > ENDLESS) || null
  const sum = (some: number[]): number => some.reduce((total, length) => total + length, 0)
  return sum(tall) * 2 >= sum(lengths)
}
