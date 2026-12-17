/**
 * "Download all": queue every chapter of a work that is not already queued,
 * downloading, or saved — oldest first. Many chapters ask for an inline
 * confirmation before anything is queued.
 */
import { useMemo, useState } from 'react'
import type { SourceChapter } from '../../../shared/sources'
import { useChapterJobs } from './SourceMangaDownloads'

/** Above this many chapters, ask before queuing. */
const CONFIRM_ABOVE = 10

interface DownloadAllProps {
  /** Every chapter, oldest-first. */
  ascending: SourceChapter[]
  downloadMany(chapters: SourceChapter[], onProgress: (done: number) => void): Promise<number>
}

export function SourceMangaDownloadAll({ ascending, downloadMany }: DownloadAllProps) {
  const jobs = useChapterJobs()
  const [confirming, setConfirming] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const pending = useMemo(
    () => ascending.filter((chapter) => {
      const status = jobs.get(chapter.url)?.status
      return !status || status === 'error'
    }),
    [ascending, jobs]
  )

  if (ascending.length === 0) return null
  const allSaved = pending.length === 0 && ascending.every((chapter) => jobs.get(chapter.url)?.status === 'done')

  const start = async () => {
    setConfirming(false)
    const batch = pending
    setProgress({ done: 0, total: batch.length })
    await downloadMany(batch, (done) => setProgress({ done, total: batch.length }))
    setProgress(null)
  }

  if (progress) {
    return (
      <button type="button" className="reader-control" disabled>
        Queuing {progress.done}/{progress.total}…
      </button>
    )
  }
  if (confirming) {
    return (
      <span className="source-confirm" role="group" aria-label="Confirm download all">
        <span className="source-confirm-text">Queue {pending.length} chapters?</span>
        <button type="button" className="reader-control small is-accent" onClick={() => void start()}>Download</button>
        <button type="button" className="reader-control small" onClick={() => setConfirming(false)}>Cancel</button>
      </span>
    )
  }
  return (
    <button
      type="button"
      className="reader-control"
      disabled={pending.length === 0}
      title={pending.length === 0 ? (allSaved ? 'Every chapter is downloaded' : 'Every chapter is downloaded or queued') : `Download ${pending.length} chapters`}
      onClick={() => (pending.length > CONFIRM_ABOVE ? setConfirming(true) : void start())}
    >
      <span aria-hidden="true">↓</span>
      {pending.length === 0 ? (allSaved ? 'All downloaded' : 'All queued') : pending.length === ascending.length ? 'Download all' : `Download ${pending.length} more`}
    </button>
  )
}
