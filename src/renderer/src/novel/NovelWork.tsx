import { nextUp, nextUpWords } from '../../../shared/next-up'
import { plural, SeriesTitle } from '../components/common'
import { readSet, useLibrary } from '../state/library'
import { useNav } from '../state/nav'

/** A novel's own page. */
export function NovelWork({ seriesId }: { seriesId: string }) {
  const { library } = useLibrary()
  const { navigate } = useNav()
  const series = library.series.find((entry) => entry.id === seriesId)
  if (!series) return null
  const read = readSet(library, seriesId)
  const next = nextUp(series, library.progress[seriesId], read)
  const open = (chapterKey: string, paragraph: number) => navigate({ name: 'novel', seriesId, chapterKey, paragraph })
  return (
    <div className="series-page" data-testid="novel-work">
      <h1 className="section-title" id="shelf-title"><SeriesTitle title={series.title} /></h1>
      <p className="series-meta" id="shelf-count">{plural(series.chapters.length, 'chapter')}</p>
      {next && <button type="button" className="button" id="read" data-focus-key="read" onClick={() => open(next.chapter.key, next.page)}>{nextUpWords(next)}</button>}
      <ol className="chapters" id="chapters">
        {series.chapters.map((chapter) => (
          <li key={chapter.key} className={`chapter-row${read.has(chapter.key) ? ' is-read' : ''}`}>
            <button type="button" className="chapter-button" data-chapter={chapter.key} data-focus-key={`chapter-${chapter.key}`} onClick={() => open(chapter.key, 1)}><span className="chapter-label" dir="auto">{chapter.label}</span></button>
          </li>
        ))}
      </ol>
    </div>
  )
}
