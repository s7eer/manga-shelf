/**
 * One work in the downloads panel: a heading with the work's title, source and
 * chapter count, then one row per chapter with its status, page progress, the
 * failure reason with Try again, and Cancel for chapters that are queued or downloading.
 */
import { useState } from 'react'
import type { SourceDownloadJobState } from '../../../shared/sources'
import { isActiveSourceDownload } from '../state/source-downloads'
import { SeriesTitle } from './common'
import { jobPercent, type DownloadGroup, type DownloadStatus } from './source-download-groups'

/** Finished chapters shown per work before the rest fold behind "Show older". */
const DONE_VISIBLE = 3

const STATUS_LABEL: Record<DownloadStatus, string> = {
  queued: 'Queued',
  running: 'Downloading',
  done: 'Saved',
  error: 'Failed'
}

const WAITS_FOR: Record<NonNullable<SourceDownloadJobState['waitsFor']>, string> = {
  answer: 'No answer from the site. Manga Shelf will try again.',
  pause: 'The site asked for a pause. Manga Shelf will continue after the pause.',
  pictures: 'The site sends no pictures. Manga Shelf will try again.'
}

/** The small line under a chapter title. */
function detailText(job: SourceDownloadJobState, queuePosition: number | undefined): string {
  if (job.waitsFor) return WAITS_FOR[job.waitsFor]
  if (job.status === 'queued') return queuePosition === 1 ? 'Next in line' : `Waiting · #${queuePosition ?? '?'} in line`
  if (job.status === 'running') {
    return job.pagesTotal
      ? `${job.pagesDone} / ${job.pagesTotal} pages · ${jobPercent(job) ?? 0}%`
      : 'Getting the chapter…'
  }
  if (job.status === 'done') return job.pagesTotal ? `${job.pagesTotal} pages saved` : 'Saved'
  return job.pagesTotal ? `${job.pagesDone} of ${job.pagesTotal} pages are here` : 'Not downloaded'
}

/** The last two parts of a folder path ("Series\Chapter 12"), each isolated so Arabic names keep their order. */
function FolderTail({ folder }: { folder: string }) {
  const separator = folder.includes('\\') ? '\\' : '/'
  const parts = folder.split(/[\\/]+/).filter(Boolean)
  const tail = parts.slice(-2)
  const cut = parts.length > tail.length
  return (
    <>
      {cut && '…'}
      {tail.map((part, index) => (
        <span key={index}>{index > 0 || cut ? separator : ''}<bdi>{part}</bdi></span>
      ))}
    </>
  )
}

function DownloadRow({ job, queuePosition, onCancel, onRetry }: {
  job: SourceDownloadJobState
  queuePosition: number | undefined
  onCancel: (ids: string[]) => void
  onRetry: (ids: string[]) => void
}) {
  const percent = jobPercent(job)
  const showBar = job.status === 'running' || (job.status === 'error' && percent !== null && percent > 0)
  return (
    <li className={`dl-job status-${job.status}`} data-job-id={job.id} data-job-status={job.status}>
      <span className="dl-status">{STATUS_LABEL[job.status]}</span>
      <span className="dl-job-main">
        <span className="dl-job-title" dir="auto">{job.chapterTitle || 'Chapter'}</span>
        <span className="dl-job-detail">{detailText(job, queuePosition)}</span>
      </span>
      {isActiveSourceDownload(job) && (
        <button
          type="button"
          className="dl-cancel"
          data-testid={`source-download-cancel-${job.id}`}
          aria-label={`Cancel ${job.chapterTitle || 'chapter'} download`}
          onClick={() => onCancel([job.id])}
        >
          <span aria-hidden="true">&#215;</span> Cancel
        </button>
      )}
      {job.status === 'error' && (
        <span className="dl-failed-actions">
          <button type="button" className="reader-control small" data-testid={`source-download-retry-${job.id}`} aria-label={`Try ${job.chapterTitle || 'the chapter'} again`} onClick={() => onRetry([job.id])}>Try again</button>
          <button type="button" className="dl-cancel" aria-label={`Remove ${job.chapterTitle || 'the chapter'} from the list`} onClick={() => onCancel([job.id])}>Remove</button>
        </span>
      )}
      {showBar && (
        <span
          className={`dl-bar${percent === null ? ' is-indeterminate' : ''}`}
          role="progressbar"
          aria-label={`${job.chapterTitle} download progress`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent ?? undefined}
        >
          <span style={percent === null ? undefined : { width: `${percent}%` }} />
        </span>
      )}
      {job.status === 'error' && job.error && (
        <p className="dl-error" role="status">{job.error}</p>
      )}
      {job.status === 'done' && job.folder && (
        <p className="dl-folder" title={job.folder} data-testid={`source-downloads-folder-${job.id}`}>
          Saved in <FolderTail folder={job.folder} />
        </p>
      )}
    </li>
  )
}

export function SourceDownloadGroup({ group, sourceName, queuePositions, onCancel, onRetry }: {
  group: DownloadGroup
  sourceName: string
  /** 1-based place in the whole queue for every queued job. */
  queuePositions: Map<string, number>
  onCancel: (ids: string[]) => void
  onRetry: (ids: string[]) => void
}) {
  const [showAllDone, setShowAllDone] = useState(false)
  const { counts, jobs } = group
  const chapters = Object.values(counts).reduce((sum, count) => sum + count, 0)
  const doneJobs = jobs.filter((job) => job.status === 'done')
  const hiddenDone = showAllDone ? 0 : Math.max(0, doneJobs.length - DONE_VISIBLE)
  const hidden = new Set(hiddenDone ? doneJobs.slice(DONE_VISIBLE).map((job) => job.id) : [])
  const queued = jobs.filter((job) => job.status === 'queued')
  const failed = jobs.filter((job) => job.status === 'error')
  return (
    <section className="dl-group" aria-label={group.seriesTitle}>
      <header className="dl-group-head">
        <span className="dl-group-title">
          <strong dir="auto"><SeriesTitle title={group.seriesTitle} /></strong>
          <span className="dl-group-meta">
            <span dir="auto">{sourceName}</span> · {counts.done} of {chapters} {chapters === 1 ? 'chapter' : 'chapters'} saved
          </span>
        </span>
        {failed.length > 1 && (
          <>
            <button type="button" className="dl-group-cancel" data-testid="source-download-retry-all" onClick={() => onRetry(failed.map((job) => job.id))}>
              Try again: {failed.length} failed
            </button>
            <button type="button" className="dl-group-cancel" data-testid="source-download-remove-all" onClick={() => onCancel(failed.map((job) => job.id))}>
              Remove {failed.length} failed chapters
            </button>
          </>
        )}
        {queued.length > 1 && (
          <button type="button" className="dl-group-cancel" onClick={() => onCancel(queued.map((job) => job.id))}>
            Cancel {queued.length} queued
          </button>
        )}
      </header>
      <ul className="dl-jobs">
        {jobs.filter((job) => !hidden.has(job.id)).map((job) => (
          <DownloadRow key={job.id} job={job} queuePosition={queuePositions.get(job.id)} onCancel={onCancel} onRetry={onRetry} />
        ))}
      </ul>
      {doneJobs.length > DONE_VISIBLE && (
        <button type="button" className="dl-more" aria-expanded={showAllDone} onClick={() => setShowAllDone(!showAllDone)}>
          {showAllDone ? 'Show fewer finished' : `Show ${hiddenDone} older finished`}
        </button>
      )}
    </section>
  )
}
