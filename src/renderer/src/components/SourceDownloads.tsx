import type { SourceDownloadJobState } from '../../../shared/sources'
import { isActiveSourceDownload, useSourceDownloads } from '../state/source-downloads'
import { DialogHead, Modal } from './Dialogs'

function statusText(job: SourceDownloadJobState): string {
  if (job.status === 'queued') return 'Queued'
  if (job.status === 'running') {
    return job.pagesTotal
      ? `Downloading page ${Math.min(job.pagesDone + 1, job.pagesTotal)} of ${job.pagesTotal}`
      : 'Downloading…'
  }
  if (job.status === 'done') return job.pagesTotal ? `Done · ${job.pagesTotal} pages` : 'Done'
  return 'Failed'
}

/** "Downloading · 42%" in the top bar; opens the downloads panel. */
export function SourceDownloadsIndicator() {
  const { jobs, active, panelOpen, setPanelOpen } = useSourceDownloads()
  const failed = jobs.filter((job) => job.status === 'error')
  if (!active.length && !failed.length) return null
  if (!active.length) {
    return (
      <button
        type="button"
        className="upscale-indicator has-failed"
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
  const done = active.reduce((sum, job) => sum + job.pagesDone, 0)
  const total = active.reduce((sum, job) => sum + (job.pagesTotal ?? 0), 0)
  const label = total > 0 ? `Downloading ${Math.round((done / total) * 100)}%` : 'Downloading…'
  return (
    <button
      type="button"
      className="upscale-indicator"
      data-testid="source-downloads-indicator"
      aria-haspopup="dialog"
      aria-expanded={panelOpen}
      onClick={() => setPanelOpen(!panelOpen)}
    >
      <span className="upscale-indicator-dot" aria-hidden="true" />
      {label}
      {active.length > 1 && <span className="upscale-indicator-extra">+{active.length - 1}</span>}
    </button>
  )
}

/** The main downloads list: every chapter download, newest first. */
export function SourceDownloadsPanel() {
  const { jobs, panelOpen, setPanelOpen, cancel } = useSourceDownloads()
  return (
    <Modal open={panelOpen} onClose={() => setPanelOpen(false)} labelledBy="source-downloads-title" id="source-downloads-dialog">
      <DialogHead id="source-downloads-title" title="Downloads" onClose={() => setPanelOpen(false)} />
      <p className="dialog-note">
        Downloaded chapters are saved in your download folder and appear in your library automatically.
      </p>
      {jobs.length === 0 ? (
        <p className="micro" data-testid="source-downloads-empty">No downloads yet.</p>
      ) : (
        <ul className="upscale-jobs" data-testid="source-downloads-panel">
          {[...jobs].reverse().map((job) => (
            <li key={job.id} className="upscale-job" data-job-id={job.id} data-job-status={job.status}>
              <div className="upscale-job-head">
                <div className="upscale-job-title">
                  <strong>{job.chapterTitle || 'Chapter'}</strong>
                  <span className="micro">{job.seriesTitle}</span>
                </div>
                <span className="upscale-job-status">{statusText(job)}</span>
              </div>
              {(job.status === 'running' || job.status === 'done') && job.pagesTotal !== null && (
                <div
                  className="upscale-bar"
                  role="progressbar"
                  aria-label={`${job.chapterTitle} download progress`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round((job.pagesDone / job.pagesTotal) * 100)}
                >
                  <span style={{ width: `${Math.min(100, Math.round((job.pagesDone / job.pagesTotal) * 100))}%` }} />
                </div>
              )}
              {job.error && <p className="dialog-error" role="status">{job.error}</p>}
              {job.status === 'done' && job.folder && (
                <p className="micro" data-testid={`source-downloads-folder-${job.id}`}>{job.folder}</p>
              )}
              {isActiveSourceDownload(job) && (
                <div className="upscale-job-actions">
                  <button type="button" className="reader-control small" data-testid={`source-download-cancel-${job.id}`} onClick={() => void cancel(job.id)}>
                    Cancel
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Modal>
  )
}