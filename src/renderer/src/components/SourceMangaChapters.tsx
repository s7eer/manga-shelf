/**
 * The chapter list of a web-source work: a "Chapters" head with the count and an
 * Oldest/Newest toggle, then dense two-column rows like the library's volume
 * page, each with a download control that shows the chapter's queue state, or a
 * word that its site keeps it locked. One of the next chapters that is here
 * already, though nobody saved it, is called ready.
 */
import { memo, useMemo, useState } from 'react'
import type { SourceChapter, SourceDownloadJobState } from '../../../shared/sources'
import { cssVars, plural } from './common'
import type { MenuPlace } from './PopMenu'
import { PlaceLeft } from '../reader/WayBackButton'
import { chapterDate, chapterLabel, orderChapters, type ChapterOrder } from './SourceMangaOrder'
import { useChapterJobs } from './SourceMangaDownloads'

/** The chosen order, remembered for the session (every work page opens with it). */
let sessionOrder: ChapterOrder = 'oldest'

interface ChaptersProps {
  /** Every chapter, oldest-first. */
  ascending: SourceChapter[]
  /** Addresses of the chapters read to the end, of the one being read, and of those on disk. */
  read: ReadonlySet<string>
  current: string | null
  /** The other place where somebody has read, "page 4": its chapter opens there. */
  left: { url: string; inside: string } | null
  saved: ReadonlySet<string>
  /** Of those that nobody saved: the ones that are here before their reader (shared/keep-ahead.ts). */
  ready: ReadonlySet<string>
  onOpen(chapter: SourceChapter): void
  onDownload(chapter: SourceChapter): void
  /** A right click on a chapter: what else can be done with it, once the work is in the library. */
  onMore?(chapter: SourceChapter, at: MenuPlace): void
}

export function SourceMangaChapters({ ascending, read, current, left, saved, ready, onOpen, onDownload, onMore }: ChaptersProps) {
  const [order, setOrderState] = useState<ChapterOrder>(sessionOrder)
  const jobs = useChapterJobs()
  const chapters = useMemo(() => orderChapters(ascending, order), [ascending, order])
  const onDisk = useMemo(() => ascending.filter((chapter) => saved.has(chapter.url)).length, [ascending, saved])
  const waiting = useMemo(() => ascending.filter((chapter) => ready.has(chapter.url) && !saved.has(chapter.url)).length, [ascending, ready, saved])
  const locked = useMemo(() => ascending.filter((chapter) => chapter.locked).length, [ascending])
  /** The story has more before this one: the site took it over there, or does not show its beginning. */
  const begins = useMemo(() => ascending.reduce((first, { number }) => (number === null ? first : Math.min(first, Math.floor(number))), Infinity), [ascending])
  const setOrder = (next: ChapterOrder) => {
    sessionOrder = next
    setOrderState(next)
  }

  return (
    <section className="source-chapters" aria-labelledby="source-chapters-title">
      <div className="chapter-head source-chapter-head">
        <div className="source-chapter-heading">
          <h2 id="source-chapters-title">Chapters</h2>
          <span className="micro">{plural(ascending.length, 'chapter')}{onDisk > 0 && <> &#183; {onDisk} saved</>}{waiting > 0 && <> &#183; {waiting} ready</>}{locked > 0 && <> &#183; {locked} locked</>}{begins > 1 && begins < Infinity && <> &#183; starts at chapter {begins}</>}</span>
        </div>
        {ascending.length > 1 && (
          <div className="seg source-order" role="group" aria-label="Chapter order">
            {(['oldest', 'newest'] as const).map((value) => (
              <button
                key={value}
                type="button"
                className="reader-control small"
                aria-pressed={order === value}
                onClick={() => setOrder(value)}
              >
                {value === 'oldest' ? 'Oldest first' : 'Newest first'}
              </button>
            ))}
          </div>
        )}
      </div>
      {chapters.length === 0
        ? <p className="source-chapters-empty">This site lists no chapters for this work yet.</p>
        : (
          <ol className="source-chapter-list">
            {chapters.map((chapter) => {
              const job = jobs.get(chapter.url)
              const busy = job?.status === 'queued' || job?.status === 'running'
              return (
                <ChapterRow
                  key={chapter.url}
                  chapter={chapter}
                  isRead={read.has(chapter.url)}
                  isCurrent={current === chapter.url}
                  left={left?.url === chapter.url && current !== chapter.url ? left.inside : null}
                  // A saved chapter whose folder was deleted since is not saved any more, whatever the list of downloads says.
                  status={saved.has(chapter.url) && !busy ? 'done' : (job?.status === 'done' && job.workUrl ? null : job?.status) ?? (ready.has(chapter.url) ? 'ready' : null)}
                  pagesDone={job?.pagesDone ?? 0}
                  pagesTotal={job?.pagesTotal ?? null}
                  error={job?.error ?? null}
                  onOpen={onOpen}
                  onDownload={onDownload}
                  onMore={onMore}
                />
              )
            })}
          </ol>
        )}
    </section>
  )
}

type Status = SourceDownloadJobState['status'] | 'ready' | null

interface RowProps {
  chapter: SourceChapter
  isRead: boolean
  isCurrent: boolean
  left: string | null
  status: Status
  pagesDone: number
  pagesTotal: number | null
  error: string | null
  onOpen(chapter: SourceChapter): void
  onDownload(chapter: SourceChapter): void
  onMore?(chapter: SourceChapter, at: MenuPlace): void
}

/** One chapter: open it in the web reader, or download it. Memoised — lists run to hundreds of rows. */
const ChapterRow = memo(function ChapterRow({ chapter, isRead, isCurrent, left, status, pagesDone, pagesTotal, error, onOpen, onDownload, onMore }: RowProps) {
  const label = chapterLabel(chapter)
  const date = chapterDate(chapter.dateText)
  return (
    <li className={`source-chapter${isRead ? ' is-read' : ''}${isCurrent ? ' is-current' : ''}`} onContextMenu={onMore && ((event) => {
      event.preventDefault()
      // The menu key on the keyboard sends no place of its own.
      onMore(chapter, event.button === 2 ? { x: event.clientX, y: event.clientY } : { below: event.currentTarget.getBoundingClientRect() })
    })}>
      <button type="button" className="source-chapter-open" onClick={() => onOpen(chapter)}>
        <span className="source-chapter-name" dir="auto">{label}{isRead && <b className="chapter-check" aria-label="read">&#10003;</b>}</span>
        {left && <PlaceLeft inside={left} />}
        {date && <span className="source-chapter-date" dir="auto">{date}</span>}
      </button>
      {chapter.locked && (status === null || status === 'error') ? (
        <span className="source-chapter-dl is-locked" data-testid="chapter-locked" title="Locked on its site. It may open later.">Locked</span>
      ) : (
        <DownloadControl
          label={label}
          status={status}
          pagesDone={pagesDone}
          pagesTotal={pagesTotal}
          error={error}
          onClick={() => onDownload(chapter)}
        />
      )}
    </li>
  )
})

interface ControlProps {
  label: string
  status: Status
  pagesDone: number
  pagesTotal: number | null
  error: string | null
  onClick(): void
}

/** The per-chapter download button: idle, queued, downloading (pages), saved, failed (retry), or here for now. */
function DownloadControl({ label, status, pagesDone, pagesTotal, error, onClick }: ControlProps) {
  const busy = status === 'queued' || status === 'running'
  const percent = status === 'running' && pagesTotal ? Math.round((pagesDone / pagesTotal) * 100) : 0
  let text: string
  let title: string
  if (status === 'queued') {
    text = 'Queued'
    title = 'Waiting in the download queue'
  } else if (status === 'running') {
    text = pagesTotal ? `${pagesDone}/${pagesTotal}` : 'Starting'
    title = pagesTotal ? `Downloading, ${pagesDone} of ${pagesTotal} pages` : 'Downloading'
  } else if (status === 'done') {
    text = 'Saved'
    title = 'Saved on this computer. Press to download it again'
  } else if (status === 'error') {
    text = 'Retry'
    title = `The download failed${error ? `: ${error.replace(/\.$/, '')}` : ''}. Press to try again`
  } else if (status === 'ready') {
    text = 'Ready'
    title = 'Opens without a connection. Press to save it for good'
  } else {
    text = ''
    title = 'Download this chapter'
  }
  return (
    <button
      type="button"
      className={`source-chapter-dl is-${status ?? 'idle'}`}
      data-testid="source-download"
      disabled={busy}
      title={title}
      aria-label={`${title}: ${label}`}
      style={status === 'running' ? cssVars({ '--dl-progress': `${percent}%` }) : undefined}
      onClick={onClick}
    >
      <span className="source-chapter-dl-icon" aria-hidden="true">
        {status === 'done' ? '✓' : status === 'error' ? '!' : busy ? '' : '↓'}
      </span>
      {text && <span className="source-chapter-dl-text">{text}</span>}
    </button>
  )
}
