/**
 * What sites said of their works, for as long as the app runs. The list of the newest works
 * can have times and no genres, and the catalog of the same site genres and no times: what
 * was said of a work once holds for every list it stands in.
 */
import type { SourceMangaSummary } from '../../shared/sources'

const FACTS = ['kind', 'genres', 'adult', 'rating', 'languages', 'names'] as const
type Facts = Partial<Pick<SourceMangaSummary, (typeof FACTS)[number]>>
/** Works that are remembered; the ones seen longest ago leave first. */
const MOST = 4000

const factsOf = (work: Facts): Facts =>
  Object.fromEntries(FACTS.flatMap((name) => { const said = work[name]; return said === undefined || (Array.isArray(said) && !said.length) ? [] : [[name, said]] }))

export class Told {
  private readonly works = new Map<string, Facts>()

  /** The work with everything that is known of it. What it says itself counts first. */
  add<T extends SourceMangaSummary>(work: T): T {
    const facts = { ...this.works.get(work.url), ...factsOf(work) }
    this.works.delete(work.url)
    if (Object.keys(facts).length) this.works.set(work.url, facts)
    if (this.works.size > MOST) this.works.delete(this.works.keys().next().value!)
    return { ...facts, ...work }
  }
}
