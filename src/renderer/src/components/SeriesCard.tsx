/** A work on the shelf: its whole cover, its name, one line about it and how far along it is. */
import { memo, useRef, useState } from 'react'
import { KIND_WORD } from '../../../shared/kinds'
import type { WorkFacts } from '../library/work-facts'
import { coverLoaded, useWorkCover } from '../pdf/thumbnails'
import { useNav } from '../state/nav'
import { cssVars, SeriesTitle } from './common'
import { Icon } from './icons'
import { MissingFolder } from './MissingFolder'
import { WorkCard } from './WorkCard'

interface Props {
  work: WorkFacts
  /** Say what kind of work it is: only worth a word where there are several kinds. */
  showKind: boolean
  /** The site it is read from. */
  site: string | null
  missing: boolean
}

function ShelfCover({ work }: { work: WorkFacts }) {
  const { series } = work
  const ref = useRef<HTMLSpanElement>(null)
  const url = useWorkCover(series, ref)
  const [broken, setBroken] = useState<string | null>(null)
  /** A text file has no picture, and none is on its way: its name is printed on the cover, as on its own page. */
  const plain = !url && !series.web && series.chapters[0]?.kind === 'text'
  return (
    <span className="work-cover" aria-hidden="true" ref={ref}>
      {url && url !== broken
        ? <img className="cover-art" src={url} alt="" draggable={false} loading="lazy" decoding="async"
            onLoad={(event) => coverLoaded(series, event.currentTarget.naturalWidth)} onError={() => setBroken(url)} />
        : plain ? <span className="work-blank is-printed" dir="auto"><SeriesTitle title={series.title} /></span>
        : <span className="work-blank">{series.title.trim().charAt(0).toUpperCase()}</span>}
      {work.along > 0 && <span className="book-read" style={cssVars({ '--read': `${Math.round(work.along * 100)}%` })} />}
    </span>
  )
}

/** Memoised: a search or a tab moves sixty of them around, and none of them changes. */
export const SeriesCard = memo(function SeriesCard({ work, showKind, site, missing }: Props) {
  const { navigate } = useNav()
  const { series, news } = work
  return (
    <div className={`series-card-wrap${missing ? ' is-missing' : ''}`}>
      <WorkCard
        title={series.title} className="series-card" focusKey={`series-${series.id}`}
        cover={<ShelfCover work={work} />}
        mark={news > 0 && <span className="mark is-new" data-testid="card-new">{news} new</span>}
        onOpen={() => navigate({ name: 'shelf', seriesId: series.id })}
      >
        <span className="card-line">
          {showKind && work.kindKnown && <span className="card-kind">{KIND_WORD[work.kind]}</span>}
          <span className="card-meta">{work.line}</span>
        </span>
        {site && <span className="mark card-site" title={`Read from ${site}`}><Icon name="globe" size={13} /><span className="sr-only">read from {site}</span></span>}
        {missing && <span className="card-missing">Folder not found</span>}
      </WorkCard>
      {missing && <MissingFolder series={series} compact />}
    </div>
  )
})
