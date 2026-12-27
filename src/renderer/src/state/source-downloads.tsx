/**
 * The chapter download queue for web sources: the job list, cancel, and the
 * downloads-panel state. One subscription to the main-process events; the queue
 * itself lives in the main process and survives restarts.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { SourceDownloadJobState } from '../../../shared/sources'
import { firstReading } from './first-reading'
import { hasBackend } from './library'

const ACTIVE = new Set<SourceDownloadJobState['status']>(['queued', 'running'])

export const isActiveSourceDownload = (job: SourceDownloadJobState): boolean => ACTIVE.has(job.status)

interface SourceDownloadsContextValue {
  jobs: SourceDownloadJobState[]
  active: SourceDownloadJobState[]
  /** True while a chapter URL has a queued or running job. */
  busyFor(chapterUrl: string): boolean
  panelOpen: boolean
  setPanelOpen(open: boolean): void
  /** Cancel what waits or runs, or clear failed ones away. */
  cancel(ids: string[]): Promise<void>
  /** Try failed downloads again. */
  retry(ids: string[]): Promise<void>
}

const SourceDownloadsContext = createContext<SourceDownloadsContextValue | null>(null)

export function SourceDownloadsProvider({ children }: { children: ReactNode }) {
  const [jobs, setJobs] = useState<SourceDownloadJobState[]>([])
  const [panelOpen, setPanelOpen] = useState(false)

  useEffect(() => {
    if (!hasBackend()) return
    const reading = firstReading(setJobs)
    const off = window.mangaShelf.onSourceDownloadEvent(reading.heard)
    void window.mangaShelf.listSourceDownloads().then(reading.answered).catch(() => undefined)
    return () => { reading.stop(); off() }
  }, [])

  const cancel = useCallback(async (ids: string[]) => {
    try {
      await window.mangaShelf.cancelSourceDownloads(ids)
    } catch (error) {
      console.warn('Could not cancel the download', error)
    }
  }, [])

  const retry = useCallback(async (ids: string[]) => {
    try {
      await window.mangaShelf.retrySourceDownloads(ids)
    } catch (error) {
      console.warn('Could not try the download again', error)
    }
  }, [])

  const active = useMemo(() => jobs.filter(isActiveSourceDownload), [jobs])
  const busyFor = useCallback(
    (chapterUrl: string) => jobs.some((job) => job.chapterUrl === chapterUrl && isActiveSourceDownload(job)),
    [jobs]
  )

  const value = useMemo<SourceDownloadsContextValue>(
    () => ({ jobs, active, busyFor, panelOpen, setPanelOpen, cancel, retry }),
    [jobs, active, busyFor, panelOpen, cancel, retry]
  )
  return <SourceDownloadsContext.Provider value={value}>{children}</SourceDownloadsContext.Provider>
}

export function useSourceDownloads(): SourceDownloadsContextValue {
  const value = useContext(SourceDownloadsContext)
  if (!value) throw new Error('useSourceDownloads outside SourceDownloadsProvider')
  return value
}