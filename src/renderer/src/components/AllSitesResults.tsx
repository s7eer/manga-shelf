/** Results of one search over every site: each work once, with the sites that have it. */
import { useState } from 'react'
import type { SourceInfo } from '../../../shared/sources'
import type { AllSitesSearch } from '../state/all-sites'
import type { FoundWork } from '../state/all-sites-merge'
import { useNav } from '../state/nav'
import { sourceName, webImageSrc } from '../state/sources'

const shortName = (sources: SourceInfo[], id: string): string => sourceName(sources, id).split(' — ')[0]
/** Sites shown under a work before "+2". */
const SHOWN = 3

function WorkCard({ work, sources }: { work: FoundWork; sources: SourceInfo[] }) {
  const { navigate } = useNav()
  const [broken, setBroken] = useState(false)
  const [open, setOpen] = useState(false)
  const places = open ? work.places : work.places.slice(0, SHOWN)
  const go = (place: FoundWork['places'][number]) => navigate({ name: 'source-manga', sourceId: place.sourceId, url: place.url }, { focusKey: `found-${work.key}` })
  return (
    <div className="found-work" data-testid="found-work">
      <button type="button" className="source-card" data-focus-key={`found-${work.key}`} onClick={() => go(work.places[0])}>
        <span className="source-card-cover" aria-hidden="true">
          {work.thumbnail && !broken
            ? <img src={webImageSrc(work.thumbnail)} alt="" draggable={false} loading="lazy" onError={() => setBroken(true)} />
            : <span className="source-card-blank">{work.title.trim().charAt(0).toUpperCase()}</span>}
        </span>
        <span className="source-card-info"><span className="source-card-name" dir="auto">{work.title}</span></span>
      </button>
      <div className="found-places">
        {places.map((place) => (
          <button key={place.sourceId} type="button" className="found-place" aria-label={`${work.title} on ${shortName(sources, place.sourceId)}`} onClick={() => go(place)}>
            <bdi>{shortName(sources, place.sourceId)}</bdi>
          </button>
        ))}
        {!open && work.places.length > SHOWN && <button type="button" className="found-place" onClick={() => setOpen(true)}>+{work.places.length - SHOWN}</button>}
      </div>
    </div>
  )
}

export function AllSitesResults({ found, sources }: { found: AllSitesSearch; sources: SourceInfo[] }) {
  const { query, results, asked, answered, failed } = found
  if (!query) {
    return (
      <div className="source-state">
        <p className="source-state-title">Search every site at once</p>
        <p className="source-state-text">Type a title above. Each work shows which of your sites have it.</p>
      </div>
    )
  }
  const waiting = answered < asked
  return (
    <>
      <p className="micro found-status" role="status" data-testid="found-status">
        {waiting ? `${answered} of ${asked} sites answered…` : `${asked} sites searched`}
        {failed.length > 0 && <> &#183; No answer from {failed.map((source) => shortName(sources, source.id)).join(', ')}</>}
      </p>
      {results.length > 0
        ? <div className="source-grid">{results.map((work) => <WorkCard key={work.key} work={work} sources={sources} />)}</div>
        : !waiting && (
          <div className="source-state">
            <p className="source-state-title">Nothing matched</p>
            <p className="source-state-text">None of your sites has a work titled like “{query}”. Try its English or original name.</p>
          </div>
        )}
    </>
  )
}
