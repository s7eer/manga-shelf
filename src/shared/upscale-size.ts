/**
 * How much a page is upscaled: only as far as the screen can show. Trials on
 * 2026-12-23: from the original to 2× the difference is plain, from 2× to 4× it
 * cannot be seen with the page filling the screen, not even on a 4K one.
 */

/** Screens to choose from, by height: Full HD, 2K and 4K. */
export const SCREENS = [1080, 1440, 2160] as const
export type ScreenHeight = (typeof SCREENS)[number]

export type UpscaleFactor = 1 | 2 | 3 | 4

/** Sharp enough: this much more than the screen, so there is room to zoom in a little. */
const ROOM = 1.4
/** A page this much taller than wide is a strip of a scroll comic: its width counts, not its height. */
const STRIP = 2.2
/** Width of an ordinary page next to its height. */
const PAGE_SHAPE = 0.7

export const isScreen = (value: unknown): value is ScreenHeight => SCREENS.includes(value as ScreenHeight)

/** The class of a screen, from its size in real pixels. A turned screen counts by its short side. */
export function screenClass(width: number, height: number): ScreenHeight {
  const short = Math.min(width, height)
  return short <= 1200 ? 1080 : short <= 1700 ? 1440 : 2160
}

/** How much to upscale one page for a screen; 1 leaves it as it is. */
export function factorFor(page: { width: number; height: number }, screen: ScreenHeight): UpscaleFactor {
  const strip = page.height > page.width * STRIP
  const has = strip ? page.width : page.height
  const wants = screen * ROOM * (strip ? PAGE_SHAPE : 1)
  return ([1, 2, 3] as const).find((factor) => has * factor >= wants) ?? 4
}
