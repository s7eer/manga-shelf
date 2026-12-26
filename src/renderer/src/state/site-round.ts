/**
 * Going through the works of one site, one page after the other, to see what is new in them.
 *
 * A page that does not come can mean the site or only this work, and the answer alone does not say which. Two works that
 * were taken down (403) and stand side by side at the front once kept the news of ten others back, at every round. So:
 *  - Once the site has given anything in this round, whoever refuses speaks for itself, and the round goes on.
 *  - A site that gives nothing is left alone after two pages.
 *  - What did not answer is asked last the next time.
 * No window and no network in here: the tests play both.
 */
import type { LookupErrorCode } from '../../../shared/online'

/** Why a page did not come. `gone`: the work, for good. `closed`: this page refuses. `silent`: nobody answers, or the site wants a pause. */
export type NoPage = 'gone' | 'closed' | 'silent'

/** A site that has closed for good (the error `closed`) takes its works with it: nobody waits for it, and it is not a page that refuses. */
const MEANS: Partial<Record<LookupErrorCode, NoPage>> = { 'not-found': 'gone', 'no-site': 'gone', explicit: 'gone', locked: 'gone', closed: 'gone', server: 'closed', refused: 'closed' }
export const meaningOf = (error: LookupErrorCode): NoPage => MEANS[error] ?? 'silent'

/** After so many pages in a row that did not come a site is left alone until the next round. */
const PATIENCE = 2

export interface RoundOptions<Work> {
  /** The site's own list of newest works came through a moment ago. */
  listed: boolean
  /** Asks for the page of a work and keeps what it says. Null when it came. */
  look(work: Work): Promise<NoPage | null>
  /** Between two requests. */
  rest(): Promise<void>
  /** So many more works need no look in this round. */
  done(count: number): void
}

export interface RoundEnd<Work> {
  /** Their page refuses though the site is there. */
  refused: Work[]
  /** They did not answer. */
  unheard: Work[]
  /** The site itself does not answer. */
  silent: boolean
}

export async function goThrough<Work>(works: readonly Work[], { listed, look, rest, done }: RoundOptions<Work>): Promise<RoundEnd<Work>> {
  const refused: Work[] = []
  const unheard: Work[] = []
  let there = listed
  let failed = 0
  for (const [index, work] of works.entries()) {
    if (index) await rest()
    const why = await look(work)
    if (why === 'closed' && there) refused.push(work)
    if (why === 'silent' || (why === 'closed' && !there)) {
      unheard.push(work)
      if (++failed >= PATIENCE) {
        done(works.length - index)
        break
      }
    } else {
      there = true
      failed = 0
    }
    done(1)
  }
  return { refused, unheard, silent: failed >= PATIENCE || !there }
}

/** The order for the next round: works that did not answer lately stand at the end, those that failed most behind the others. */
export const unheardLast = <Work extends { url: string }>(works: readonly Work[], times: ReadonlyMap<string, number>): Work[] =>
  [...works].sort((a, b) => (times.get(a.url) ?? 0) - (times.get(b.url) ?? 0))
