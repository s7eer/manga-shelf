/** When the page of sites was looked at last: from there on something is new, and there stands the red line. */
const KEY = 'manga-shelf:sites-visit'
/** Away for longer than this, and coming back is another visit. */
const AWAY_MS = 30 * 60_000

/** `seen`: the page was on the screen then. `before`: the end of the visit before this one. */
interface Visits { seen: number; before: number | null }

const isTime = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0
function read(): Visits | null {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Visits> | null
    return raw && isTime(raw.seen) ? { seen: raw.seen, before: isTime(raw.before) ? raw.before : null } : null
  } catch { return null }
}
let visits: Visits | null = null
const keep = (next: Visits): void => {
  visits = next
  try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* it counts until the app closes */ }
}

/** The page is opened. Answers when the last visit ended, or null when there was none. */
export function beginVisit(now: number): number | null {
  const last = (visits ??= read())
  // A clock that was set back says nothing about how long ago that was.
  const isAnother = !!last && last.seen <= now && now - last.seen > AWAY_MS
  const before = !last ? null : isAnother ? last.seen : last.before !== null && last.before <= now ? last.before : null
  keep({ seen: now, before })
  return before
}

/** The page is still there, or it is left now. */
export function noteVisit(now: number): void {
  if (visits) keep({ ...visits, seen: now })
}
