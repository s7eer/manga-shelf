/**
 * Ordering for the downloads panel: chapters grouped by the work they belong to,
 * the work that is downloading right now first, then works still waiting, then
 * works with failures, then finished works. Pure functions, no React.
 */
import type { SourceDownloadJobState } from '../../../shared/sources'

export type DownloadStatus = SourceDownloadJobState['status']

/** Chapters of one work, in display order. */
export interface DownloadGroup {
  key: string
  sourceId: SourceDownloadJobState['sourceId']
  seriesTitle: string
  jobs: SourceDownloadJobState[]
  /** All chapters, also the finished ones the list has let go of. */
  counts: Record<DownloadStatus, number>
}

/** A finished chapter stands for those of its work that were finished before it and left the list. */
const weightOf = (job: SourceDownloadJobState): number => 1 + (job.status === 'done' ? job.more ?? 0 : 0)

/** Rows inside a group: the running chapter, then the queue in the order it runs, then failures, then finished. */
const STATUS_ORDER: Record<DownloadStatus, number> = { running: 0, queued: 1, error: 2, done: 3 }

const emptyCounts = (): Record<DownloadStatus, number> => ({ queued: 0, running: 0, done: 0, error: 0 })

/** Share of a job's pages already saved, 0–100; null while the page count is unknown. */
export function jobPercent(job: SourceDownloadJobState): number | null {
  if (job.status === 'done') return 100
  if (!job.pagesTotal) return null
  return Math.min(100, Math.round((job.pagesDone / job.pagesTotal) * 100))
}

/** Count jobs per status. */
export function countByStatus(jobs: SourceDownloadJobState[]): Record<DownloadStatus, number> {
  const counts = emptyCounts()
  for (const job of jobs) counts[job.status] += weightOf(job)
  return counts
}

/**
 * Group jobs (the manager's list, oldest first) by work. Queued rows keep the
 * manager's order, which is the order they will download in; failed and finished
 * rows show the most recent first.
 */
export function groupDownloads(jobs: SourceDownloadJobState[]): DownloadGroup[] {
  const groups = new Map<string, DownloadGroup & { order: Map<string, number> }>()
  jobs.forEach((job, index) => {
    // By its address where it is known: a site can have a comic and the novel of the same name.
    const key = `${job.sourceId}\u0000${job.workUrl ?? job.seriesTitle}`
    let group = groups.get(key)
    if (!group) {
      group = { key, sourceId: job.sourceId, seriesTitle: job.seriesTitle, jobs: [], counts: emptyCounts(), order: new Map() }
      groups.set(key, group)
    }
    group.jobs.push(job)
    group.order.set(job.id, index)
    group.counts[job.status] += weightOf(job)
  })
  const rank = (group: DownloadGroup): number =>
    group.counts.running ? 0 : group.counts.queued ? 1 : group.counts.error ? 2 : 3
  const latest = (group: DownloadGroup): number => Math.max(...group.jobs.map((job) => job.updatedAt))
  return [...groups.values()]
    .map(({ order, ...group }) => ({
      ...group,
      jobs: [...group.jobs].sort((a, b) => {
        const byStatus = STATUS_ORDER[a.status] - STATUS_ORDER[b.status]
        if (byStatus) return byStatus
        const position = (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0)
        return a.status === 'queued' ? position : -position
      })
    }))
    .sort((a, b) => rank(a) - rank(b) || latest(b) - latest(a))
}
