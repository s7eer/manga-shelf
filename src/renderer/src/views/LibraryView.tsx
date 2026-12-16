import { useRef } from 'react'
import type { Chapter, Library, Progress, Series } from '../../../shared/types'
import type { FollowedWork } from '../../../shared/sources'
import { currentResume, useLibrary } from '../state/library'
import { useNav } from '../state/nav'
import { useVolumeCover } from '../pdf/thumbnails'
import { volumesOf } from '../state/library'
import { useFollow, useSourceList, webImageSrc } from '../state/sources'
import { Hero } from '../components/Hero'
import { SeriesCard } from '../components/SeriesCard'
import { pad, SeriesTitle } from '../components/common'

interface RecentEntry {
  series: Series
  chapter: Chapter
  progress: Progress
}

/** Other series with valid reading progress, most recent first, at most four. */
function recentEntries(library: Library, excludeId: string | undefined): RecentEntry[] {
  const entries: RecentEntry[] = []
  for (const series of library.series) {
    if (series.id === excludeId) continue
    const progress = library.progress[series.id]
    if (!progress) continue
    const chapter = series.chapters.find((c) => c.key === progress.chapterKey)
    if (!chapter) continue
    entries.push({ series, chapter, progress })
  }
  return entries.sort((a, b) => b.progress.updatedAt - a.progress.updatedAt).slice(0, 4)
}

function RecentItem({ series, chapter, progress }: RecentEntry) {
  const { navigate } = useNav()
  const ref = useRef<HTMLButtonElement>(null)
  const coverUrl = useVolumeCover(series, volumesOf(series)[0], ref)
  const open = () => navigate(
    { name: 'reader', seriesId: series.id, chapterKey: chapter.key, page: progress.page, variant: progress.variant },
    { focusKey: `recent-${series.id}` }
  )
  return (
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
        <span className="recent-meta">{chapter.label} &#183; Page {progress.page}</span>
      </span>
    </button>
  )
}

/** At most this many followed works are shown in "Currently following". */
const FOLLOWING_LIMIT = 8

/** One followed work; opens its page on the source it was followed from. */
function FollowingItem({ work, sourceName }: { work: FollowedWork; sourceName: string }) {
  const { navigate } = useNav()
  return (
    <button
      type="button"
      className="recent-item"
      data-focus-key={`following-${work.url}`}
      onClick={() => navigate({ name: 'source-manga', sourceId: work.sourceId, url: work.url })}
    >
      <span className="recent-cover" aria-hidden="true">
        {work.thumbnail && <img src={webImageSrc(work.thumbnail)} alt="" draggable={false} />}
      </span>
      <span className="recent-info">
        <span className="recent-name"><SeriesTitle title={work.title} /></span>
        <span className="recent-meta">{sourceName}</span>
      </span>
    </button>
  )
}

export function LibraryView({ onAdd }: { onAdd: () => void }) {
  const { library } = useLibrary()
  const { followed } = useFollow()
  const { sources } = useSourceList()
  const resume = currentResume(library)
  const recents = recentEntries(library, resume?.series.id)
  const sourceNameOf = (id: string): string => sources.find((source) => source.id === id)?.name ?? id
  return (
    <>
      <Hero onAdd={onAdd} />
      {followed.length > 0 && (
        <section className="recent" aria-labelledby="following-title">
          <h2 className="eyebrow recent-title" id="following-title">Currently following</h2>
          <div className="recent-row">
            {followed.slice(0, FOLLOWING_LIMIT).map((work) => (
              <FollowingItem key={work.url} work={work} sourceName={sourceNameOf(work.sourceId)} />
            ))}
          </div>
        </section>
      )}
      {recents.length > 0 && (
        <section className="recent" aria-labelledby="recent-title">
          <h2 className="eyebrow recent-title" id="recent-title">Recently read</h2>
          <div className="recent-row">
            {recents.map((entry) => (
              <RecentItem key={entry.series.id} series={entry.series} chapter={entry.chapter} progress={entry.progress} />
            ))}
          </div>
        </section>
      )}
      <div className="library-head">
        <h2 className="section-title" id="library-title">Your library</h2>
        <span className="micro" id="series-count">{pad(library.series.length)} series</span>
      </div>
      <div className="collection" id="collection">
        {library.series.map((series) => <SeriesCard key={series.id} series={series} />)}
        <button type="button" className="add-card" id="add" onClick={onAdd} data-focus-key="add">
          <span className="add-icon" aria-hidden="true">+</span>
          <strong>Add manga</strong>
          <small>Choose a folder of PDFs</small>
        </button>
      </div>
    </>
  )
}
