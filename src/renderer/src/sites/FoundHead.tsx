/** The head of a search: on how many sites the work is, one stroke for each site that was asked, and who did not answer. */
import { useLayoutEffect, useRef } from 'react'
import type { AllSitesSearch } from '../state/all-sites'
import { glide } from './glide'
import { silentNames } from './names'

const sites = (count: number): string => `${count} ${count === 1 ? 'site' : 'sites'}`

function headingOf({ turn, best, asked, failed, waiting, still }: AllSitesSearch): string {
  const count = best?.places.length ?? 0
  // There are sites without a search. Where one has no others, nobody was asked.
  if (!asked) return turn ? 'No search here' : 'Looking'
  if (waiting.length) return count ? `${sites(count)} so far` : still ? 'Nothing so far' : 'Looking'
  if (failed.length === asked) return 'No site answered'
  return count ? `On ${sites(count)}` : 'No site has it'
}

export function FoundHead({ found }: { found: AllSitesSearch }) {
  const { best, asked, answered, failed, waiting } = found
  const has = best?.places.length ?? 0, silent = failed.length, heard = answered - silent
  const strokes = [...Array<string>(has).fill('has'), ...Array<string>(Math.max(0, asked - has - silent - waiting.length)).fill('no'), ...Array<string>(silent).fill('silent'), ...Array<string>(waiting.length).fill('waits')]
  // The strokes stand behind the heading: when that gets shorter, they glide after it.
  const heading = headingOf(found), title = useRef<HTMLHeadingElement>(null), row = useRef<HTMLDivElement>(null), wide = useRef(0)
  useLayoutEffect(() => {
    const now = title.current!.offsetWidth
    if (wide.current > now) glide(row.current, { x: wide.current - now })
    wide.current = now
  }, [heading])
  return (
    <div className="found-head">
      <h2 ref={title} className="section-title" id="sources-title">{heading}</h2>
      <div ref={row} className={`found-asked${asked > 20 ? ' is-many' : ''}`} role="status" data-testid="found-status" data-done={!waiting.length || undefined}>
        {strokes.map((state, at) => <i key={at} className={`is-${state}`} aria-hidden="true" />)}
        {silent < asked && (
          <span>
            {silent ? <>{heard} of {asked} answered,<br /> <bdi>{silentNames(failed)}</bdi> did not</>
              : waiting.length ? <>{answered} of {sites(asked)}<br /> have answered</>
              : asked === 1 ? 'It has answered' : <>All {sites(asked)}<br /> have answered</>}
          </span>
        )}
      </div>
    </div>
  )
}
