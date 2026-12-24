/** The short status shown under Sites, Downloads and Upscaling in the side rail. Pure functions, no React. */
import type { SourceDownloadJobState } from '../../../shared/sources'
import type { UpscaleJobState } from '../../../shared/types'
import { jobPercent } from './source-download-groups'

export interface RailBadge {
  text: string
  tone: 'busy' | 'failed' | 'done'
}

/** After the last download finishes, the badge stays this long as a quiet "1 saved". */
export const FINISHED_NOTE_MS = 2 * 60_000

export function downloadsBadge(jobs: SourceDownloadJobState[], now: number): RailBadge | null {
  const running = jobs.find((job) => job.status === 'running')
  if (running) {
    const percent = jobPercent(running)
    return { text: percent === null ? 'Starting' : `${percent}%`, tone: 'busy' }
  }
  if (jobs.some((job) => job.status === 'queued')) return { text: 'Queued', tone: 'busy' }
  const failed = jobs.filter((job) => job.status === 'error').length
  if (failed) return { text: `${failed} failed`, tone: 'failed' }
  const saved = jobs.filter((job) => job.status === 'done' && job.updatedAt > now - FINISHED_NOTE_MS).length
  return saved ? { text: `${saved} saved`, tone: 'done' } : null
}

/** New chapters that wait to be opened. */
export const newsBadge = (waiting: number): RailBadge | null => (waiting > 0 ? { text: `${waiting > 99 ? '99+' : waiting} new`, tone: 'done' } : null)

export function upscaleBadge(jobs: UpscaleJobState[]): RailBadge | null {
  const running = jobs.find((job) => job.status === 'running' || job.status === 'paused')
  if (running) return { text: running.paused || running.status === 'paused' ? 'Paused' : `${Math.round(running.progress)}%`, tone: 'busy' }
  if (jobs.some((job) => job.status === 'queued')) return { text: 'Queued', tone: 'busy' }
  const failed = jobs.filter((job) => job.status === 'failed').length
  return failed ? { text: `${failed} failed`, tone: 'failed' } : null
}
