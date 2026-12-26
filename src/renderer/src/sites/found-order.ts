/**
 * What stands where on the page of a search. Sites answer one after another: while most are still on their way the page finds its
 * order, and from then on nothing moves any more. What comes later stands behind the rest. Pure, no React.
 */
import type { FoundWork } from '../state/all-sites-merge'

export interface FoundOrder {
  /** The work that stands large, by its key. */
  best: string | null
  /** Somebody chose it from the others. */
  chosen: boolean
  /** The others, as they stand. */
  others: readonly string[]
  /** Everything has its place. */
  still: boolean
}
export const NO_ORDER: FoundOrder = { best: null, chosen: false, others: [], still: false }

/** What is known stays where it is, without what has gone, and the rest comes behind it. */
export function keepOrder(before: readonly string[], now: readonly string[]): string[] {
  const here = new Set(now), known = new Set(before)
  return [...before.filter((key) => here.has(key)), ...now.filter((key) => !known.has(key))]
}

/**
 * The order after one more answer. `results`: the best first. `clear`: enough has come to say which one is meant; a work that
 * would be replaced a moment later is not shown.
 */
export function arrange(before: FoundOrder, results: readonly FoundWork[], { clear, still }: { clear: boolean; still: boolean }): FoundOrder {
  const first = results[0]?.rank > 0 ? results[0] : null, shown = results.find(({ key }) => key === before.best)
  // Later than that only the very name that was typed takes the place of another work.
  const stays = shown && (before.chosen || (before.still && (!first || first.rank <= shown.rank)))
  const best = stays ? shown.key : clear || shown ? first?.key ?? null : null
  const others = results.flatMap(({ key }) => (key === best ? [] : [key]))
  return { best, chosen: !!stays && before.chosen, others: before.still ? keepOrder(before.others, others) : others, still }
}

/** Another work stands large, and the one that did takes its place among the others. */
export const chooseWork = (before: FoundOrder, key: string): FoundOrder => ({
  ...before, best: key, chosen: true, still: true, others: before.others.flatMap((other) => (other === key ? before.best ?? [] : [other]))
})
