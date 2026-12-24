/** How the covers of one day share their row: large to small, as many as fit. Pure. */

export const GAP = 16
/** The widest cover, the narrowest, and how much smaller each next one is. */
const LARGE = 160
const SMALL = 118
const STEP = 0.93
/** All may become this much smaller, so that one more fits instead of hiding behind "+1". */
const SQUEEZE = 0.86
/** The plate that shows the rest. */
const MORE = 64

export interface RowPlan { sizes: number[]; shown: number }

const widths = (count: number): number[] => Array.from({ length: count }, (_, index) => Math.max(SMALL, LARGE * STEP ** index))
const room = (sizes: readonly number[]): number => sizes.reduce((sum, size) => sum + size + GAP, -GAP)

/** `width` = of the shelf beside the day's number. With `whole` all are shown, the rest in rows of small ones. */
export function rowOf(count: number, width: number, whole = false): RowPlan {
  if (!count) return { sizes: [], shown: 0 }
  const fits = (many: number, most: number): number => (most - GAP * (many - 1)) / (room(widths(many)) - GAP * (many - 1))
  let shown = count
  let scale = Math.min(1, fits(count, width))
  if (scale < SQUEEZE) {
    do shown--; while (shown > 1 && fits(shown, width - MORE - GAP) < SQUEEZE)
    scale = Math.min(1, fits(shown, width - MORE - GAP))
  }
  const sizes = widths(shown).map((size) => Math.floor(size * scale))
  if (!whole) return { sizes, shown }
  return { sizes: [...sizes, ...Array.from({ length: count - shown }, () => sizes.at(-1)!)], shown: count }
}
