import { useRef } from 'react'
import type { Chapter, Library, Progress, Series } from '../../../shared/types'
import { currentResume, useLibrary } from '../state/library'
import { useNav } from '../state/nav'
import { useVolumeCover } from '../pdf/thumbnails'
import { volumesOf } from '../state/library'
import { Hero } from '../components/Hero'
import { SeriesCard } from '../components/SeriesCard'
import { FollowingStrip } from '../components/FollowingStrip'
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
