import type { UpscaleJobState } from '../../../shared/types'
import { isActiveUpscaleJob, useUpscaling } from '../state/upscaling'
import { DialogHead, Modal } from './Dialogs'

function statusText(job: UpscaleJobState): string {
  if (job.status === 'queued') return 'Queued'
  if (job.status === 'done') return `Done · ${job.pageCount ?? 0} pages`
  if (job.status === 'failed') return 'Failed'
  if (job.stage === 'extracting') {
    return job.fileCount
      ? `Extracting page ${Math.min(job.fileIndex + 1, job.fileCount)} of ${job.fileCount}`
      : 'Extracting pages…'
  }
  if (job.stage === 'saving') return 'Saving the upscaled edition…'
  if (job.paused) return 'Paused while reading'
  return job.fileCount
    ? `Page ${Math.min(job.fileIndex + 1, job.fileCount)} of ${job.fileCount} · ${Math.round(job.progress)}%`
    : 'Starting…'
}

/** "Upscaling 3/11 · 42%" in the top bar; opens the jobs panel. */
export function UpscaleIndicator() {
  const { jobs, active, panelOpen, setPanelOpen } = useUpscaling()
  const pending = jobs.filter(isActiveUpscaleJob)
  const failed = jobs.filter((job) => job.status === 'failed')
  if (!pending.length && !failed.length) return null
  if (!pending.length) {
    return (
      <button
        type="button"
        className="upscale-indicator has-failed"
        data-testid="upscale-indicator"
        aria-haspopup="dialog"
        aria-expanded={panelOpen}
        title={failed.map((job) => `${job.seriesTitle} · ${job.chapterLabel}`).join('\n')}
        onClick={() => setPanelOpen(!panelOpen)}
      >
        <span className="upscale-indicator-dot" aria-hidden="true" />
        Upscaling · {failed.length} failed
      </button>
    )
  }
  const job = active ?? pending[0]
  const page = job.fileCount ? Math.min(job.fileIndex + 1, job.fileCount) : 0
  const count = job.fileCount || job.pageCount || 0
  const label = job.paused
    ? `Upscaling ${page}/${count} · paused`
    : count
      ? `Upscaling ${page}/${count} · ${Math.round(job.progress)}%`
      : 'Upscaling…'
  return (
    <button
      type="button"
      className={`upscale-indicator${failed.length ? ' has-failed' : ''}`}
      data-testid="upscale-indicator"
      aria-haspopup="dialog"
      aria-expanded={panelOpen}
      title={`${job.seriesTitle} · ${job.chapterLabel}${pending.length > 1 ? ` (+${pending.length - 1} queued)` : ''}`}
      onClick={() => setPanelOpen(!panelOpen)}
    >
      <span className="upscale-indicator-dot" aria-hidden="true" />
      {label}
      {pending.length > 1 && <span className="upscale-indicator-extra">+{pending.length - 1}</span>}
    </button>
  )
}

export function UpscaleJobsPanel() {
  const { jobs, panelOpen, setPanelOpen, cancel, retry } = useUpscaling()
  const active = jobs.filter(isActiveUpscaleJob)
  return (
    <Modal open={panelOpen} onClose={() => setPanelOpen(false)} labelledBy="upscale-jobs-title" id="upscale-jobs-dialog">
      <DialogHead id="upscale-jobs-title" title="Upscaling" onClose={() => setPanelOpen(false)} />
      <p className="dialog-note">
        Upscaled pages are saved as a separate edition. Your original files are never changed.
        {active.length > 0 && ' Upscaling pauses for a moment while pages are drawn in the reader.'}
      </p>
      {jobs.length === 0 ? (
        <p className="micro" data-testid="upscale-jobs-empty">No upscale jobs yet.</p>
      ) : (
        <ul className="upscale-jobs" data-testid="upscale-jobs-panel">
          {jobs.map((job) => (
            <li key={job.id} className={`upscale-job status-${job.status}`} data-job-id={job.id} data-job-status={job.status}>
              <div className="upscale-job-head">
                <div className="upscale-job-title">
                  <strong>{job.chapterLabel}</strong>
                  <span className="micro">{job.seriesTitle}</span>
                </div>
                <span className="upscale-job-status">{statusText(job)}</span>
              </div>
              <div
                className="upscale-bar"
                role="progressbar"
                aria-label={`${job.chapterLabel} upscale progress`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(job.progress)}
              >
                <span style={{ width: `${Math.max(job.status === 'done' ? 100 : 0, Math.min(100, job.progress))}%` }} />
              </div>
              {job.error && <p className="dialog-error upscale-job-error" role="status">{job.error}</p>}
              <div className="upscale-job-actions">
                {isActiveUpscaleJob(job) && (
                  <button type="button" className="reader-control small" data-testid={`upscale-cancel-${job.id}`} onClick={() => void cancel(job.id)}>
                    Cancel
                  </button>
                )}
                {job.status === 'failed' && (
                  <button type="button" className="reader-control small" data-testid={`upscale-retry-${job.id}`} onClick={() => void retry(job.id)}>
                    Retry
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  )
}
