import type { UpscaleJobState } from '../../../shared/types'
import { isActiveUpscaleJob, useUpscaling } from '../state/upscaling'
import { DialogHead, Modal } from './Dialogs'
import { upscaleBadge } from './rail-badges'
import { RailItem } from './RailItem'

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

/** "Upscaling" in the side rail, only while there is work or a failure to see; opens the jobs panel. */
export function UpscaleItem() {
  const { jobs, active, panelOpen, setPanelOpen } = useUpscaling()
  const badge = upscaleBadge(jobs)
  if (!badge) return null
  const waiting = jobs.filter((job) => job.status === 'queued').length
  const page = active?.fileCount ? `Page ${Math.min(active.fileIndex + 1, active.fileCount)} of ${active.fileCount}` : null
  const title = badge.tone === 'failed'
    ? jobs.filter((job) => job.status === 'failed').map((job) => `${job.seriesTitle} · ${job.chapterLabel}`).join('\n')
    : [active ? `${active.seriesTitle} · ${active.chapterLabel}` : null, page, waiting ? `${waiting} waiting` : null].filter(Boolean).join('\n')
  return (
    <RailItem
      icon="spark" label="Upscaling" title={title} badge={badge} expanded={panelOpen}
      testId="upscale-indicator" onClick={() => setPanelOpen(!panelOpen)}
    />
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
