/**
 * A work in the library: its whole cover, which opens at the page its reader stopped at, and under it its name, how far
 * along it is and when it was last read. The cover goes on reading, the name leads to all its volumes.
 */
import { memo, useRef, useState } from 'react'
import { KIND_WORD, readsAsStrip } from '../../../shared/kinds'
import { nextUp, nextUpWords } from '../../../shared/next-up'
import { dayOf } from '../home/day-page'
import { usePageInside } from '../home/page-inside'
import { Strokes } from '../home/Ticks'
import type { WorkFacts } from '../library/work-facts'
import { goOnRoute, workRoute } from '../library/work-route'
import { coverLoaded, useWorkCover } from '../pdf/thumbnails'
import { readSet, useLibrary } from '../state/library'
import { useNav } from '../state/nav'
import { cssVars, SeriesTitle } from './common'
import { Icon } from './icons'
import { MissingFolder } from './MissingFolder'

interface Props {
  work: WorkFacts
  /** How large it stands, 0.5 to 1; null in a row where all are the same. */
  near: number | null
  /** Say what kind of work it is: only worth a word where there are several kinds. */
  showKind: boolean
  /** The site it is read from. */
  site: string | null
  missing: boolean
  now: number
}

/** The shape of each cover, so that coming back to Home moves nothing. */
const shapes = new Map<string, number>()
/** A cover as wide as this is a double page, and stands no wider than a book. */
const WIDEST = 0.8

function Cover({ work, onShape }: { work: WorkFacts; onShape(shape: number): void }) {
  const { series } = work
  const ref = useRef<HTMLSpanElement>(null)
  const url = useWorkCover(series, ref)
  const [broken, setBroken] = useState<string | null>(null)
  /** A text file has no picture, and none is on its way: its name is printed on the cover, as on its own page. */
  const plain = !url && !series.web && series.chapters[0]?.kind === 'text'
  return (
    <span className="tome-cover work-cover" ref={ref}>
      {url && url !== broken
        ? <img className="cover-art" src={url} alt="" draggable={false} loading="lazy" decoding="async" onError={() => setBroken(url)}
            onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) => {
              coverLoaded(series, naturalWidth)
              if (naturalHeight) onShape(Math.min(WIDEST, naturalWidth / naturalHeight))
            }} />
        : plain ? <span className="work-blank is-printed" dir="auto"><SeriesTitle title={series.title} /></span>
        : <span className="work-blank">{series.title.trim().charAt(0).toUpperCase()}</span>}
    </span>
  )
}

/** Strokes for books that stand large, and for the small ones. */
const LARGE_TICKS = 40
const SMALL_TICKS = 20
/** Under a cover that stands smaller than this the words are smaller too. */
const SMALL = 0.62

/** Memoised: a search or a tab moves sixty of them around, and none of them changes. */
export const SeriesCard = memo(function SeriesCard({ work, near, showKind, site, missing, now }: Props) {
  const { navigate } = useNav()
  const { library } = useLibrary()
  const { series, news, along, readAt } = work
  const [shape, setShape] = useState(() => shapes.get(series.id) ?? 0.68)
  const [page, reach] = usePageInside(series)
  const next = nextUp(series, library.progress[series.id], readSet(library, series.id))
  const text = next?.chapter.kind === 'text'
  // A strip and a novel are read like any western book.
  const opensLeft = series.readingDirection === 'ltr' || text || readsAsStrip(series) === true
  const say = next ? nextUpWords(next) : 'Open'
  return (
    <div className={`tome series-card-wrap${near === null || near < SMALL ? ' is-small' : ''}${opensLeft ? ' is-ltr' : ''}${missing ? ' is-missing' : ''}`} style={near === null ? undefined : cssVars({ '--near': near.toFixed(3) })}>
      <button
        type="button" className="tome-book" style={{ aspectRatio: shape }} data-focus-key={`book-${series.id}`} aria-label={`${series.title}: ${say}`} title={say}
        onClick={() => navigate(next ? goOnRoute(series, next) : workRoute(series), { focusKey: `book-${series.id}` })} onPointerEnter={reach} onFocus={reach}
      >
        <span className="tome-page" aria-hidden="true">
          {text ? <span className="tome-text" dir="auto">{next.chapter.label}</span> : page && <img src={page} alt="" draggable={false} />}
        </span>
        <Cover work={work} onShape={(value) => { shapes.set(series.id, value); setShape(value) }} />
        {news > 0 && <span className="mark is-new" data-testid="card-new">{news} new</span>}
        {site && <span className="mark card-site" title={`Read from ${site}`}><Icon name="globe" size={13} /></span>}
      </button>
      <button type="button" className="tome-words series-card" data-focus-key={`series-${series.id}`} title={series.title} onClick={() => navigate({ name: 'shelf', seriesId: series.id })}>
        {along > 0 ? <Strokes part={along} total={series.chapters.length} most={near !== null && near > 0.8 ? LARGE_TICKS : SMALL_TICKS} /> : <span className="strokes" />}
        <strong className="work-name card-name" dir="auto">{series.title}</strong>
        <span className="card-line">
          {showKind && work.kindKnown && <span className="card-kind">{KIND_WORD[work.kind]}</span>}
          <span className="card-meta">{work.line}</span>
        </span>
        {(readAt > 0 || site) && <small className="card-when">{[readAt ? dayOf(readAt, now) : '', site ?? ''].filter(Boolean).join(' · ')}</small>}
        {missing && <span className="card-missing">Folder not found</span>}
      </button>
      {missing && <MissingFolder series={series} compact />}
    </div>
  )
})
