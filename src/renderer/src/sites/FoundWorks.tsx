/** One search over every site: each work once, the best match large with every place it can be read. */
import { useEffect, useRef, useState } from 'react'
import { nextUpWords } from '../../../shared/next-up'
import type { SourceInfo } from '../../../shared/sources'
import { WorkBones, WorkCard, WorkCover } from '../components/WorkCard'
import type { AllSitesSearch } from '../state/all-sites'
import type { FoundWork } from '../state/all-sites-merge'
import { useNav } from '../state/nav'
import { sourceName } from '../state/sources'
import { readRoute } from '../state/web-library'
import { planGrid } from './grid-plan'
import { shortName } from './names'
import type { Reading, useReading } from './reading'
import { useWidth } from './useWidth'

/** Sites named under a work before "+2". */
const NAMED = 3

interface Props {
  found: AllSitesSearch
  sources: SourceInfo[]
  reading: ReturnType<typeof useReading>
  onClear(): void
}

function BestMatch({ work, mine, nameOf, focus }: { work: FoundWork; mine: Reading | undefined; nameOf(id: string): string; focus: boolean }) {
  const { navigate } = useNav()
  const box = useRef<HTMLElement>(null)
  useEffect(() => { if (focus) { window.scrollTo(0, 0); box.current?.querySelector('button')?.focus({ preventScroll: true }) } }, [focus, work.key])
  const count = work.places.length
  return (
    <section className="best" ref={box} aria-labelledby="best-title" data-testid="found-work">
      <WorkCover title={work.title} thumbnail={work.thumbnail} />
      <div>
        <h3 id="best-title" dir="auto">{work.title}</h3>
        {work.novel && <span className="mark">Novel</span>}
        <p>{count === 1 ? 'On one of your sites:' : `On ${count} of your sites. Pick where to read it:`}</p>
        <div className="best-places">
          {work.places.map((place) => (
            <button key={place.sourceId} type="button" className="reader-control" data-testid="found-place" data-focus-key={`found-${place.url}`} onClick={() => navigate({ name: 'source-manga', sourceId: place.sourceId, url: place.url })}>
              <bdi>{nameOf(place.sourceId)}</bdi>
              {mine?.series.web?.sourceId === place.sourceId && <span className="mark is-here">you are here</span>}
            </button>
          ))}
        </div>
        {mine && <button type="button" className="button" data-focus-key="found-resume" onClick={() => navigate(readRoute(mine.series, mine.next.chapter.key, mine.next.page, mine.next.variant))}>{nextUpWords(mine.next)}</button>}
      </div>
    </section>
  )
}

/** Nothing to show. Is there no such work, or did nobody answer? */
function NothingFound({ asked, silent, onAgain, onClear }: { asked: number; silent: string[]; onAgain(): void; onClear(): void }) {
  const nobody = silent.length > 0 && silent.length >= asked
  const named = silent.length > NAMED ? [...silent.slice(0, NAMED), `${silent.length - NAMED} more`] : silent
  return (
    <div className="source-state" role={silent.length ? 'alert' : undefined}>
      <p className="source-state-title">{nobody ? 'No site answered' : silent.length ? 'Nothing found' : 'Nothing is called that'}</p>
      <p className="source-state-text">
        {nobody ? 'Without a connection, what you have read or saved before still opens.'
          : silent.length ? `${new Intl.ListFormat('en-GB').format(named)} did not answer.` : 'Try its Japanese or English name.'}
      </p>
      <div className="source-state-buttons">
        {silent.length > 0 && <button type="button" className="reader-control" data-testid="search-again" onClick={onAgain}>Try again</button>}
        {!nobody && <button type="button" className="reader-control" onClick={onClear}>Clear the search</button>}
      </div>
    </div>
  )
}

/** The work the reader picked from the others, kept for the way back from its page. */
let picked: { query: string; key: string } | null = null

export function FoundWorks({ found, sources, reading, onClear }: Props) {
  const { navigate } = useNav()
  const { query, results, asked, answered, had, failed } = found
  const [choice, setChoice] = useState(picked?.query === query ? picked.key : null)
  const [moved, setMoved] = useState(false)
  useEffect(() => { if (picked?.query !== query) { picked = null; setChoice(null); setMoved(false) } }, [query])
  const [box, width] = useWidth<HTMLDivElement>()
  const nameOf = (id: string) => shortName(sourceName(sources, id))
  const waiting = answered < asked
  const best = results.find((work) => work.key === choice) ?? (results[0]?.rank > 0 ? results[0] : null)
  const others = results.filter((work) => work !== best)
  const { columns } = planGrid(others.length, others.length, width, false, false)

  /** A work on one site opens there; one on several is brought up large, to pick the site. */
  const open = (work: FoundWork) => {
    if (work.places.length === 1) return navigate({ name: 'source-manga', sourceId: work.places[0].sourceId, url: work.places[0].url })
    picked = { query, key: work.key }
    setChoice(work.key)
    setMoved(true)
  }

  return (
    <div ref={box}>
      {best && <BestMatch work={best} mine={reading.of(best.title, best.novel)} nameOf={nameOf} focus={moved && best.key === choice} />}
      <section className="section" aria-labelledby="others-title">
        <div className="section-top">
          <h3 id="others-title">{best ? 'Also found' : results.length ? 'Nothing is called that. The sites offered these:' : <>{waiting && 'Looking for '}<q dir="auto">{query}</q></>}</h3>
          <p className="micro" role="status" data-testid="found-status">
            {waiting ? `${answered - failed.length} of ${asked} sites answered` : failed.length === asked ? 'No site answered' : `${had} of ${asked} sites had something`}
            {failed.length > 0 && (waiting || results.length > 0) && <> &#183; No answer from {failed.map((source) => nameOf(source.id)).join(', ')}</>}
          </p>
        </div>
        {others.length > 0 && (
          <div className="works" style={{ '--cols': columns } as React.CSSProperties}>
            {others.map((work) => (
              <WorkCard key={work.key} title={work.title} thumbnail={work.thumbnail} focusKey={`found-${work.key}`} testId="found-work" onOpen={() => open(work)}>
                <span className="marks">
                  {work.novel && <span className="mark">Novel</span>}
                  {work.places.slice(0, NAMED).map((place) => <span key={place.sourceId} className="mark"><bdi>{nameOf(place.sourceId)}</bdi></span>)}
                  {work.places.length > NAMED && <span className="mark">+{work.places.length - NAMED}</span>}
                </span>
              </WorkCard>
            ))}
          </div>
        )}
        {results.length === 0 && waiting && <WorkBones count={columns} columns={columns} large={false} />}
        {best && others.length === 0 && !waiting && <p className="micro">No other work is named like this.</p>}
        {results.length === 0 && !waiting && <NothingFound asked={asked} silent={failed.map((source) => nameOf(source.id))} onAgain={() => found.search(query)} onClear={onClear} />}
      </section>
    </div>
  )
}
