/** How a page of covers is laid out so its rows come out full. Pure, no React. */

/** A cover is never narrower or wider than this, gap included. */
const NARROW = 172
const WIDE = 236
/** The large first work takes four places. */
const LARGE_EXTRA = 3
const ENOUGH_FOR_LARGE = 7

export interface GridPlan {
  columns: number
  /** The first work is four places large. */
  large: boolean
  /** How many works to show now; the rest wait for "Show more". */
  shown: number
}

/**
 * `first` is how many works the site's first page had: the columns follow from it
 * alone, so they stay put while more is loaded. `more` = the site has another page.
 */
export function planGrid(first: number, count: number, width: number, more: boolean, mayBeLarge = true): GridPlan {
  const most = Math.max(2, Math.floor(width / NARROW))
  let columns = most
  let large = false
  if (mayBeLarge && first >= ENOUGH_FOR_LARGE) {
    let spare = Infinity
    for (let next = most; next >= Math.max(4, Math.min(most, Math.ceil(width / WIDE))); next--) {
      // The large work is two rows high: it needs two rows to stand in.
      if (first + LARGE_EXTRA < next * 2) continue
      const over = (first + LARGE_EXTRA) % next
      if (over < spare) { spare = over; columns = next; large = true }
    }
  }
  const extra = large ? LARGE_EXTRA : 0
  const rows = Math.floor((count + extra) / columns)
  return { columns, large, shown: more && rows > 0 ? rows * columns - extra : count }
}
