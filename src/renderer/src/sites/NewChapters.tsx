/** What came out since the last look: the works that are followed or on the shelf, by day. */
import { useState } from 'react'
import { agoText, currentNews, newsByDay, newsLabel, waitingNews, watchedWorks, type NewsDay, type NewsRow } from '../../../shared/new-chapters'
import type { SourceInfo } from '../../../shared/sources'
import { plural } from '../components/common'
import { COVER } from '../components/SitePicture'
import { useFollowChecks } from '../state/follow-checks'
import { useLibrary } from '../state/library'
import { useNav } from '../state/nav'
import { sourceName, webImageSrc } from '../state/sources'
import { useOpenWebChapter } from '../state/web-library'
import { shortName } from './names'

const DAY_NAMES: Record<NewsDay, string> = { today: 'Today', yesterday: 'Yesterday', week: 'This week' }
/** Works of one day before the rest folds behind "Show all". */
const ROWS = 6

export function NewChapters({ sources }: { sources: SourceInfo[] }) {
  const { library, openNews } = useLibrary()
  const { navigate } = useNav()
  const openWebChapter = useOpenWebChapter()
  const checks = useFollowChecks()
  const [opening, setOpening] = useState<string | null>(null)
  const [whole, setWhole] = useState<ReadonlySet<NewsDay>>(new Set())
  /** Once everything was seen, the list makes room for the works of the site below. */
  const [again, setAgain] = useState(false)
  const now = Date.now()
  const watched = watchedWorks(library)
  const news = currentNews(library)
  const days = newsByDay(news, now)
  if (!watched.length && !days.length) return null
  const waiting = waitingNews(news, now)
  const nameOf = (id: string): string => shortName(sourceName(sources, id))
  // A work that was taken down says nothing about the others.
  const looked = Math.min(...watched.filter((work) => !checks.refused.has(work.url)).map((work) => work.checkedAt))

  const open = async ({ sourceId, work, novel, next }: NewsRow): Promise<void> => {
    if (!novel) { navigate({ name: 'source-reader', sourceId, mangaUrl: work, chapterUrl: next.url, page: 1 }); return }
    // The reader for novels reads from the library: one that is only followed is noted there first.
    setOpening(work)
    const answer = await window.mangaShelf.sourceManga(sourceId, work).catch(() => null)
    setOpening(null)
    if (answer?.ok && answer.value.chapters.some((chapter) => chapter.url === next.url)) openWebChapter(answer.value, next.url, 1)
    else navigate({ name: 'source-manga', sourceId, url: work })
  }

  return (
    <section className="section" aria-labelledby="news-title" data-testid="new-chapters">
      <div className="section-top">
        <h3 id="news-title">New chapters</h3>
        <div className="news-tools">
          <span className="micro" role="status" data-testid="news-status">
            {checks.running ? `Looking, ${checks.done} of ${plural(checks.total, 'work')}`
              : checks.silent.length ? `No answer from ${checks.silent.map(nameOf).join(', ')}`
              : looked > 0 && Number.isFinite(looked) ? `Looked ${agoText(looked, now)}` : ''}
          </span>
          {waiting > 0 && <button type="button" className="reader-control small" onClick={() => openNews(news.map((entry) => entry.url))}>Mark all as seen</button>}
          <button type="button" className="reader-control small" data-testid="check-now" title={plural(watched.length, 'work')} disabled={checks.running || !watched.length} onClick={checks.checkNow}>Check now</button>
        </div>
      </div>
      {waiting === 0 && !again && (
        <p className="micro">
          {days.length ? 'You have seen everything new.' : 'Nothing new in the last days.'}
          {days.length > 0 && <> <button type="button" className="link-button" onClick={() => setAgain(true)}>Show this week</button></>}
        </p>
      )}
      {(waiting > 0 || again) && days.map(({ day, rows }) => (
        <div key={day} className="news-day" role="group" aria-label={DAY_NAMES[day]} data-day={day}>
          <h4 className="micro">{DAY_NAMES[day]}</h4>
          <div className="rows">
            {(whole.has(day) ? rows : rows.slice(0, ROWS)).map((row) => (
              <button
                key={row.work} type="button" className={`row${row.waiting ? '' : ' is-seen'}`} data-testid="news-row" data-focus-key={`news-${row.work}`}
                aria-busy={opening === row.work} disabled={opening !== null} onClick={() => void open(row)}
              >
                <span className="row-cover" aria-hidden="true">
                  {row.thumbnail && <img src={webImageSrc(row.thumbnail, COVER.card)} alt="" draggable={false} loading="lazy" onError={(event) => { event.currentTarget.hidden = true }} />}
                </span>
                <span className="row-words">
                  <strong dir="auto">{row.workTitle}</strong>
                  <small>{newsLabel(row)}</small>
                  <small>{opening === row.work ? 'Opening' : agoText(row.time, now)} &#183; <bdi>{nameOf(row.sourceId)}</bdi></small>
                </span>
                {row.waiting > 0 && <span className="mark is-new">{row.waiting} new</span>}
              </button>
            ))}
          </div>
          {rows.length > ROWS && !whole.has(day) && (
            <button type="button" className="reader-control small" onClick={() => setWhole(new Set([...whole, day]))}>Show all {rows.length}</button>
          )}
        </div>
      ))}
    </section>
  )
}
