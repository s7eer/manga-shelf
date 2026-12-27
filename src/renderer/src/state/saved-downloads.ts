/**
 * Chapters downloaded from a site belong to the work they came from: when one is
 * finished it is noted on that work, which goes on the shelf. At the start the
 * library is put in step with what is really on disk.
 */
import { useEffect, useRef } from 'react'
import type { SavedChapter } from '../../../shared/sources'
import { inStepWithDisk } from '../../../shared/web-series'
import { showNotice } from '../components/Notices'
import { hasBackend, useLibrary } from './library'
import { requestOpenSeries } from './open-series'
import { isActiveSourceDownload, useSourceDownloads } from './source-downloads'

export function useSavedDownloads(): void {
  const { ready, library, attachSaved, updateSeries, bringBackSaved } = useLibrary()
  const { jobs, setPanelOpen } = useSourceDownloads()
  /** Jobs that were finished before this run are in the library already. */
  const known = useRef<Set<string> | null>(null)
  /** Chapters saved since the last message, by the work's address: they are told together, once nothing of the work is left to load. */
  const untold = useRef(new Map<string, { id: string; chapters: number }>())
  const latest = useRef(library)
  latest.current = library

  useEffect(() => {
    if (!ready || !hasBackend()) return
    void window.mangaShelf.savedChapters().then((saved) => {
      const byWork = new Map<string, SavedChapter[]>()
      for (const entry of saved) if (!entry.joined) byWork.set(entry.workUrl, [...(byWork.get(entry.workUrl) ?? []), entry])
      for (const series of latest.current.series) {
        if (!series.web) continue
        const { url, shelved } = series.web
        const known = byWork.get(url) ?? []
        const chapters = inStepWithDisk(series.chapters, known)
        if (chapters !== series.chapters) updateSeries(series.id, { chapters })
        // A work that was only read stays off the shelf; its saved chapters are shown on its page.
        const here = known.filter((entry) => !entry.away)
        if (!here.length || !shelved) continue
        attachSaved(url, here)
        // Chapters that a version up to 1.9.5 lost: the site had taken them down, and their drive was away that day.
        const files = new Set(series.chapters.map((chapter) => chapter.file))
        if (here.some((entry) => !files.has(entry.chapterUrl))) void bringBackSaved(url)
      }
    }).catch((error) => console.error('The saved chapters could not be read', error))
  }, [ready]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!ready) return
    // What joined a folder series is told by the download folder's watcher.
    const done = jobs.filter((job) => job.status === 'done' && job.workUrl && !job.joins)
    if (!known.current) {
      // The first list: only what finished in this run is news. (The list is empty until the main process answered.)
      if (jobs.length) known.current = new Set(done.map((job) => job.id))
      return
    }
    for (const job of done) {
      if (known.current.has(job.id)) continue
      known.current.add(job.id)
      const work = attachSaved(job.workUrl!, [{ sourceId: job.sourceId, workUrl: job.workUrl!, chapterUrl: job.chapterUrl, folder: job.folder }])
      if (work) untold.current.set(job.workUrl!, { id: work.id, chapters: (untold.current.get(job.workUrl!)?.chapters ?? 0) + 1 })
    }
    for (const [workUrl, { id, chapters }] of untold.current) {
      if (jobs.some((job) => job.workUrl === workUrl && isActiveSourceDownload(job))) continue
      untold.current.delete(workUrl)
      const title = latest.current.series.find((series) => series.id === id)?.title
      if (!title) continue
      const failed = jobs.filter((job) => job.workUrl === workUrl && job.status === 'error').length
      showNotice(
        `${chapters === 1 ? 'A chapter' : `${chapters} chapters`} of ${title} can be read offline now${failed ? `. ${failed} download${failed === 1 ? '' : 's'} failed` : ''}`,
        [failed ? { label: 'Show', run: () => setPanelOpen(true) } : { label: 'Open', run: () => requestOpenSeries(id) }]
      )
    }
  }, [jobs, ready, attachSaved, setPanelOpen])
}
