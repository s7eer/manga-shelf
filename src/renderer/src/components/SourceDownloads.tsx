/**
 * Chapter downloads from web sources: the side rail entry and the downloads
 * panel. The panel groups chapters by work and shows each chapter's state
 * (queued / downloading / done / failed) with its page progress.
 */
import { useEffect, useState } from 'react'
import type { SourceDownloadJobState } from '../../../shared/sources'
import { useDownloadPlace, type DownloadPlace } from '../state/download-place'
import { useSourceDownloads } from '../state/source-downloads'
import { useNav } from '../state/nav'
import { sourceName, useSourceList } from '../state/sources'
import { FolderPath } from './common'
import { DialogHead, Modal } from './Dialogs'
import { SourceDownloadGroup } from './SourceDownloadGroup'
import { downloadsBadge, FINISHED_NOTE_MS } from './rail-badges'
import { RailItem } from './RailItem'
import { countByStatus, groupDownloads } from './source-download-groups'

/** The clock the badge is read against; ticks once when the "saved" note is due to disappear. */
function useBadgeClock(jobs: SourceDownloadJobState[]): number {
  const [, setTick] = useState(0)
  const last = jobs.reduce((latest, job) => (job.status === 'done' ? Math.max(latest, job.updatedAt) : latest), 0)
  useEffect(() => {
    const left = last + FINISHED_NOTE_MS - Date.now()
    if (left <= 0) return
    const timer = setTimeout(() => setTick((tick) => tick + 1), left + 50)
    return () => clearTimeout(timer)
  }, [last])
  return Date.now()
}

/** "Downloads" in the side rail, with the state of the queue under it; opens the downloads panel. */
export function SourceDownloadsItem() {
  const { jobs, active, panelOpen, setPanelOpen } = useSourceDownloads()
  const badge = downloadsBadge(jobs, useBadgeClock(jobs))
  const running = active.find((job) => job.status === 'running') ?? null
  const waiting = active.length - (running ? 1 : 0)
  const failed = jobs.filter((job) => job.status === 'error').length
  const title = [
    running ? `${running.seriesTitle} · ${running.chapterTitle}` : null,
    running?.pagesTotal ? `Page ${Math.min(running.pagesDone + 1, running.pagesTotal)} of ${running.pagesTotal}` : null,
    waiting ? `${waiting} waiting` : null,
    failed ? `${failed} failed` : null
  ].filter(Boolean).join('\n')
  return (
    <RailItem
      icon="download" label="Downloads" title={title} expanded={panelOpen}
      badge={badge} badgeTestId="source-downloads-indicator"
      onClick={() => setPanelOpen(!panelOpen)}
    />
  )
}

/** Shown when the list is empty: where downloads begin, and the way there. */
function EmptyDownloads({ onBrowse }: { onBrowse: () => void }) {
  return (
    <div className="dl-empty" data-testid="source-downloads-empty">
      <span className="dl-empty-icon" aria-hidden="true">&#8595;</span>
      <strong>No downloads yet</strong>
      <p>Open a series in Sites and press the download button beside a chapter.</p>
      <button type="button" className="reader-control small" onClick={onBrowse}>Open Sites</button>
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
    ['done', `${counts.done} saved`]
  ]
  return (
    <ul className="dl-summary" aria-label="Download summary">
      {parts.filter(([status]) => counts[status] > 0).map(([status, text]) => (
        <li key={status} className={`dl-summary-item status-${status}`}>{text}</li>
      ))}
    </ul>
  )
}

/** The folder they are saved in, and the way to another one: chosen wrongly, or on a drive that is gone, no chapter arrives. */
function PlaceLine({ folder, gone, error, choose }: DownloadPlace) {
  return (
    <div className="dl-place" data-testid="download-place">
      <p className="set-path" title={folder ?? undefined}>
        {folder ? <FolderPath path={folder} /> : 'No folder is chosen yet.'}
        {gone && <> <span className="edition-missing">Folder not found</span></>}
      </p>
      <button type="button" className="reader-control small" data-testid="change-download-place" onClick={() => void choose()}>
        {folder ? 'Choose another folder' : 'Choose a folder'}&#8230;
      </button>
      {error && <p className="dialog-error" role="alert">{error}</p>}
    </div>
  )
}

/** The downloads list: every chapter download, grouped by work, active work first. */
export function SourceDownloadsPanel() {
  const { jobs, panelOpen, setPanelOpen, cancel, retry } = useSourceDownloads()
  const { sources } = useSourceList()
  const { navigate } = useNav()
  const place = useDownloadPlace(panelOpen)
  const close = () => setPanelOpen(false)
  const sourceNameOf = (id: string): string => sourceName(sources, id)
  const isNovelSite = (id: string): boolean => sources.find((source) => source.id === id)?.novels === true
  // The manager runs queued jobs oldest first, so list order is queue order.
  const queuePositions = new Map(jobs.filter((job) => job.status === 'queued').map((job, index) => [job.id, index + 1]))
  /** The text of novels is kept by the app itself: no folder is asked for. */
  const onlyText = jobs.length > 0 && jobs.every((job) => job.novel || isNovelSite(job.sourceId))
  return (
    <Modal open={panelOpen} onClose={close} labelledBy="source-downloads-title" id="source-downloads-dialog">
      <DialogHead id="source-downloads-title" title="Downloads" onClose={close} />
      {!onlyText && (jobs.length > 0 || place.folder) && <PlaceLine {...place} />}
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
                onCancel={(ids) => void cancel(ids)}
                onRetry={(ids) => void retry(ids)}
              />
            ))}
          </div>
        </>
      )}
    </Modal>
  )
}
