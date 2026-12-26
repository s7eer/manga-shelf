/**
 * Fetching the pages of a chapter that is being saved, and saying whose fault it is when some do not come.
 *
 * A site's pages and its pictures often come from two servers, and each can be in trouble alone. So the list of a
 * chapter's pages says nothing about its pictures, and a picture that does not come can mean that one page, the server
 * or the own line:
 *  - Others come after it: it is that page.
 *  - Nothing comes any more: one that came before is asked for once more. If it comes, it is those pages. If not, it is the
 *    server or the line, and the chapter can wait.
 */
export interface PageRound {
  /** The pages that are missing, by their place in the chapter. */
  missing: readonly number[]
  /** A page that came at an earlier time. */
  here?: number
  /** So many at a time. */
  lanes: number
  /** After a rest: one is asked for first, and the others once it has come. */
  careful: boolean
  /** Fetches a page and keeps it. */
  save(index: number): Promise<void>
  /** Fetches a page that is here already, from its server, and keeps nothing. */
  probe(index: number): Promise<void>
  /** Nobody answered, a pause is wanted, or words came in place of a picture: that says nothing about the page yet. */
  isUnclear(error: unknown): boolean
}

export interface PageTrouble {
  /** Why the first of them did not come. */
  error: unknown
  blame: 'page' | 'site'
}

/** Null when every page is here. What is wrong beyond doubt (a page is gone, the drive is full) is thrown at once. */
export async function fetchPages({ missing, here, lanes, careful, save, probe, isUnclear }: PageRound): Promise<PageTrouble | null> {
  const waiting = [...missing]
  let latest = here
  let first: { error: unknown } | null = null
  let fatal: { error: unknown } | null = null
  /** Failures since the last page that came. */
  let row = 0
  const next = async (): Promise<boolean> => {
    const index = waiting.shift()!
    try {
      await save(index)
      latest = index
      row = 0
      return true
    } catch (error) {
      if (isUnclear(error)) { first ??= { error }; row++ } else fatal ??= { error }
      return false
    }
  }
  const goesOn = (): boolean => !fatal && row < lanes && waiting.length > 0
  // A site in trouble is not pressed: a lane whose page did not come waits for what the others bring.
  const lane = async (): Promise<void> => { while (goesOn() && await next()) { /* the next one */ } }

  if (careful && here !== undefined) {
    const error = await probe(here).then(() => null, (why: unknown) => ({ why }))
    if (error) return { error: error.why, blame: 'site' }
  } else if (careful) await next()
  if (!row) while (goesOn()) await Promise.all(Array.from({ length: Math.min(lanes, waiting.length) }, lane))

  const [over, trouble] = [fatal, first] as ({ error: unknown } | null)[]
  if (over) throw over.error
  if (!trouble) return null
  const comes = row === 0 || (latest !== undefined && await probe(latest).then(() => true, () => false))
  return { error: trouble.error, blame: comes ? 'page' : 'site' }
}
