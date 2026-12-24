/** The library's tabs, shelves and order. Pure, no React. */
import { WORK_KINDS, type WorkKind } from '../../../shared/kinds'
import type { WorkFacts } from './work-facts'

/** Shelves that fill themselves. */
export const SHELVES = ['reading', 'new', 'waiting', 'finished'] as const
export type Shelf = (typeof SHELVES)[number]
export const SHELF_NAMES: Record<Shelf, string> = { reading: 'Reading', new: 'Something new', waiting: 'Not started', finished: 'Finished' }

export const SORTS = ['read', 'newest', 'name', 'added'] as const
export type Sort = (typeof SORTS)[number]
export const SORT_NAMES: Record<Sort, string> = { read: 'Last read', newest: 'Newest chapter', name: 'Name', added: 'Last added' }

export const isOn = (shelf: Shelf, work: WorkFacts): boolean => (shelf === 'new' ? work.news > 0 : work.state === shelf)

/** How many there are of each, only those that exist, in the order they are always named in. */
function countBy<K extends string, T>(all: readonly K[], works: readonly T[], belongs: (key: K, work: T) => boolean): { key: K; count: number }[] {
  return all.map((key) => ({ key, count: works.filter((work) => belongs(key, work)).length })).filter(({ count }) => count > 0)
}
export const countKinds = (works: readonly { kind: WorkKind }[]) => countBy(WORK_KINDS, works, (kind, work) => work.kind === kind)
export const countShelves = (works: readonly WorkFacts[]) => countBy(SHELVES, works, isOn)

/** The chosen kind, unless its last work is gone: then everything is shown. */
export const kindThatExists = (works: readonly { kind: WorkKind }[], chosen: WorkKind | null): WorkKind | null =>
  (chosen && works.some((work) => work.kind === chosen) && works.some((work) => work.kind !== chosen) ? chosen : null)

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
/** "The Ravages of Time" stands under R. */
const nameToSort = (title: string): string => title.replace(/^(?:the|an?)\s+/i, '')

const ORDER: Record<Sort, (a: WorkFacts, b: WorkFacts) => number> = {
  read: (a, b) => b.readAt - a.readAt || b.series.addedAt - a.series.addedAt,
  newest: (a, b) => b.newestAt - a.newestAt || b.series.addedAt - a.series.addedAt,
  name: (a, b) => byName.compare(nameToSort(a.series.title), nameToSort(b.series.title)),
  added: (a, b) => b.series.addedAt - a.series.addedAt
}
export const sortWorks = (works: readonly WorkFacts[], sort: Sort): WorkFacts[] => [...works].sort(ORDER[sort])

/** A cover on the shelf is never narrower or wider than this, gap included. */
const NARROW = 172
const WIDE = 252

/**
 * Columns for so many covers: as many as fit, unless one or two fewer fill the last
 * row better. A few works stand larger. It follows from all the works there are, so
 * the covers keep their size while a search or a tab leaves some of them out.
 */
export function shelfColumns(covers: number, width: number): number {
  const most = Math.max(2, Math.floor(width / NARROW))
  const least = Math.min(most, Math.max(2, Math.ceil(width / WIDE)))
  if (covers <= least) return least
  let best = most
  let fewest = Infinity
  for (let columns = most; columns >= least; columns--) {
    const empty = (columns - (covers % columns)) % columns
    if (empty < fewest) { fewest = empty; best = columns }
  }
  return best
}
