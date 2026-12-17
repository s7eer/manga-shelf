/**
 * Chapter downloads from web sources: the top-bar indicator and the downloads
 * panel. The panel groups chapters by work and shows each chapter's state
 * (queued / downloading / done / failed) with its page progress.
 */
import { useEffect, useState } from 'react'
import type { SourceDownloadJobState } from '../../../shared/sources'
import { useSourceDownloads } from '../state/source-downloads'
import { useNav } from '../state/nav'
import { useSourceList } from '../state/sources'
import { DialogHead, Modal } from './Dialogs'
import { SourceDownloadGroup } from './SourceDownloadGroup'
import { countByStatus, groupDownloads, jobPercent } from './source-download-groups'

/** After the last download finishes, the indicator stays this long as a quiet "Downloaded" note. */
const FINISHED_NOTE_MS = 2 * 60_000

/** Jobs that finished within the last FINISHED_NOTE_MS; re-renders when the window closes. */
function useJustFinished(jobs: SourceDownloadJobState[]): SourceDownloadJobState[] {
  const [, setTick] = useState(0)
  const finished = jobs.filter((job) => job.status === 'done')
  const last = finished.reduce((latest, job) => Math.max(latest, job.updatedAt), 0)
  useEffect(() => {
    const left = last + FINISHED_NOTE_MS - Date.now()
    if (left <= 0) return
    const timer = setTimeout(() => setTick((tick) => tick + 1), left + 50)
    return () => clearTimeout(timer)
  }, [last])
  const since = Date.now() - FINISHED_NOTE_MS
  return finished.filter((job) => job.updatedAt > since)
}

/** "Downloading 42%" in the top bar (with a thin progress line); opens the downloads panel. */
export function SourceDownloadsIndicator() {
  const { jobs, active, panelOpen, setPanelOpen } = useSourceDownloads()
  const justFinished = useJustFinished(jobs)
  const failed = jobs.filter((job) => job.status === 'error')
  if (!active.length && !failed.length && !justFinished.length) return null
  if (!active.length && !failed.length) {
    return (
      <button
        type="button"
        className="upscale-indicator dl-indicator is-finished"
        data-testid="source-downloads-indicator"
        aria-haspopup="dialog"
        aria-expanded={panelOpen}
        title={justFinished.map((job) => `${job.seriesTitle} · ${job.chapterTitle}`).join('\n')}
        onClick={() => setPanelOpen(!panelOpen)}
      >
        <span className="dl-indicator-check" aria-hidden="true">&#10003;</span>
        {justFinished.length} downloaded
      </button>
    )
  }
  if (!active.length) {
    return (
      <button
        type="button"
        className="upscale-indicator has-failed dl-indicator"
        data-testid="source-downloads-indicator"
        aria-haspopup="dialog"
        aria-expanded={panelOpen}
        title={failed.map((job) => `${job.seriesTitle} · ${job.chapterTitle}`).join('\n')}
        onClick={() => setPanelOpen(!panelOpen)}
      >
        <span className="upscale-indicator-dot" aria-hidden="true" />
        Downloads · {failed.length} failed
      </button>
    )
  }
  const running = active.find((job) => job.status === 'running') ?? null
  const percent = running ? jobPercent(running) : null
  const waiting = active.length - (running ? 1 : 0)
  const label = !running ? 'Download queued' : percent === null ? 'Downloading…' : `Downloading ${percent}%`
  const title = [
    running ? `${running.seriesTitle} · ${running.chapterTitle}` : null,
    running?.pagesTotal ? `Page ${Math.min(running.pagesDone + 1, running.pagesTotal)} of ${running.pagesTotal}` : null,
    waiting ? `${waiting} more queued` : null,
    failed.length ? `${failed.length} failed` : null
  ].filter(Boolean).join('\n')
  return (
    <button
      type="button"
      className="upscale-indicator dl-indicator is-active"
      data-testid="source-downloads-indicator"
      aria-haspopup="dialog"
      aria-expanded={panelOpen}
      title={title}
      onClick={() => setPanelOpen(!panelOpen)}
    >
      <span className="upscale-indicator-dot" aria-hidden="true" />
      {label}
      {waiting > 0 && <span className="upscale-indicator-extra">+{waiting}</span>}
      {failed.length > 0 && <span className="dl-indicator-failed">· {failed.length} failed</span>}
      <span className="dl-indicator-line" aria-hidden="true" style={{ width: `${percent ?? 0}%` }} />
    </button>
  )
}

/** Shown when the list is empty: what downloads are and a way to Browse. */
function EmptyDownloads({ onBrowse }: { onBrowse: () => void }) {
  return (
    <div className="dl-empty" data-testid="source-downloads-empty">
      <span className="dl-empty-icon" aria-hidden="true">&#8595;</span>
      <strong>No downloads yet</strong>
      <p>Open a work in Browse and press the download button beside a chapter. It is saved for offline reading and joins your library.</p>
      <button type="button" className="reader-control small" onClick={onBrowse}>Browse sources</button>
    </div>
  )
}

/** One line under the heading: how many chapters are in each state. */
function DownloadsSummary({ jobs }: { jobs: SourceDownloadJobState[] }) {
  const counts = countByStatus(jobs)
  const parts: Array<[SourceDownloadJobState['status'], string]> = [
    ['running', `${counts.running} downloading`],
    ['queued', `${counts.queued} queued`],
    ['error', `${counts.error} failed`],
    ['done', `${counts.done} done`]
  ]
  return (
    <ul className="dl-summary" aria-label="Download summary">
      {parts.filter(([status]) => counts[status] > 0).map(([status, text]) => (
        <li key={status} className={`dl-summary-item status-${status}`}>{text}</li>
      ))}
    </ul>
  )
}

/** The downloads list: every chapter download, grouped by work, active work first. */
export function SourceDownloadsPanel() {
  const { jobs, panelOpen, setPanelOpen, cancel } = useSourceDownloads()
  const { sources } = useSourceList()
  const { navigate } = useNav()
  const close = () => setPanelOpen(false)
  const sourceNameOf = (id: string): string => sources.find((source) => source.id === id)?.name ?? id
  // The manager runs queued jobs oldest first, so list order is queue order.
  const queuePositions = new Map(jobs.filter((job) => job.status === 'queued').map((job, index) => [job.id, index + 1]))
  return (
    <Modal open={panelOpen} onClose={close} labelledBy="source-downloads-title" id="source-downloads-dialog">
      <DialogHead id="source-downloads-title" title="Downloads" onClose={close} />
      <p className="dialog-note">
        Downloaded chapters are saved in your download folder and appear in your library automatically.
      </p>
      {jobs.length === 0 ? (
        <EmptyDownloads onBrowse={() => { close(); navigate({ name: 'sources' }) }} />
      ) : (
        <>
          <DownloadsSummary jobs={jobs} />
          <div className="dl-groups" data-testid="source-downloads-panel">
            {groupDownloads(jobs).map((group) => (
              <SourceDownloadGroup
                key={group.key}
                group={group}
                sourceName={sourceNameOf(group.sourceId)}
                queuePositions={queuePositions}
                onCancel={(id) => void cancel(id)}
              />
            ))}
          </div>
        </>
      )}
    </Modal>
  )
}
