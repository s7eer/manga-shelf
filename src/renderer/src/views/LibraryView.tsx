import { useRef } from 'react'
import type { Library, Series } from '../../../shared/types'
import { nextUp, type NextUp } from '../../../shared/next-up'
import { currentResume, readSet, useLibrary } from '../state/library'
import { useNav } from '../state/nav'
import { readRoute } from '../state/web-library'
import { isShelved } from '../../../shared/web-series'
import { useVolumeCover } from '../pdf/thumbnails'
import { volumesOf } from '../state/library'
import { Hero } from '../home/Hero'
import { LibraryShelf } from '../library/LibraryShelf'
import { FollowingStrip } from '../components/FollowingStrip'
import { SeriesTitle } from '../components/common'

interface RecentEntry {
  series: Series
  next: NextUp
}

/** Other series with valid reading progress, most recent first, at most eight: files and works read on sites alike. */
function recentEntries(library: Library, excludeId: string | undefined): RecentEntry[] {
  const read = library.series
    .filter((series) => series.id !== excludeId && series.chapters.some((chapter) => chapter.key === library.progress[series.id]?.chapterKey))
    .sort((a, b) => library.progress[b.id].updatedAt - library.progress[a.id].updatedAt)
    .slice(0, 8)
  return read.flatMap((series) => {
    const next = nextUp(series, library.progress[series.id], readSet(library, series.id))
    return next ? [{ series, next }] : []
  })
}

const placeWords = ({ chapter, page, step }: NextUp): string =>
  step === 'resume' ? `${chapter.label} · Page ${page}` : step === 'next' ? `${chapter.label} is next` : `${chapter.label} · finished`

function RecentItem({ series, next }: RecentEntry) {
  const { navigate } = useNav()
  const { removeSeries } = useLibrary()
  const ref = useRef<HTMLButtonElement>(null)
  const coverUrl = useVolumeCover(series, volumesOf(series)[0], ref)
  const open = () => navigate(
    readRoute(series, next.chapter.key, next.page, next.variant),
    { focusKey: `recent-${series.id}` }
  )
  return (
    <div className="recent-entry">
    <button
      ref={ref}
      type="button"
      className="recent-item"
      data-focus-key={`recent-${series.id}`}
      onClick={open}
    >
      <span className="recent-cover" aria-hidden="true">
        {coverUrl && <img src={coverUrl} alt="" draggable={false} />}
      </span>
      <span className="recent-info">
        <span className="recent-name"><SeriesTitle title={series.title} /></span>
        <span className="recent-meta">{placeWords(next)}</span>
      </span>
    </button>
    {!isShelved(series) && (
      <button type="button" className="recent-remove" aria-label={`Remove ${series.title} from recently read`} title="Remove from recently read"
        onClick={() => removeSeries(series.id)}><span aria-hidden="true">&#215;</span></button>
    )}
    </div>
  )
}

export function LibraryView({ onAdd }: { onAdd: () => void }) {
  const { library } = useLibrary()
  const resume = currentResume(library)
  const recents = recentEntries(library, resume?.series.id)
  return (
    <>
      <Hero onAdd={onAdd} />
      <FollowingStrip />
      {recents.length > 0 && (
        <section className="recent" aria-labelledby="recent-title">
          <h2 className="eyebrow recent-title" id="recent-title">Recently read</h2>
          <div className="recent-row">
            {recents.map((entry) => (
              <RecentItem key={entry.series.id} {...entry} />
            ))}
          </div>
        </section>
      )}
      <LibraryShelf onAdd={onAdd} />
    </>
  )
}
