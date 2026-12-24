/**
 * Chapters downloaded from a site belong to the work they came from: when one is
 * finished it is noted on that work, which goes on the shelf. At the start the
 * library is put in step with what is really on disk.
 */
import { useEffect, useRef } from 'react'
import type { SavedChapter } from '../../../shared/sources'
import { showNotice } from '../components/Notices'
import { hasBackend, useLibrary } from './library'
import { requestOpenSeries } from './open-series'
import { useSourceDownloads } from './source-downloads'

/** Chapters that finish one after the other are told together. */
const GATHER_MS = 4_000

export function useSavedDownloads(): void {
  const { ready, library, attachSaved, updateSeries } = useLibrary()
  const { jobs } = useSourceDownloads()
  /** Jobs that were finished before this run are in the library already. */
  const known = useRef<Set<string> | null>(null)
  const waiting = useRef(new Map<string, { chapters: number; timer: number }>())
  const latest = useRef(library)
  latest.current = library

  useEffect(() => {
    if (!ready || !hasBackend()) return
    void window.mangaShelf.savedChapters().then((saved) => {
      const byWork = new Map<string, SavedChapter[]>()
      for (const entry of saved) byWork.set(entry.workUrl, [...(byWork.get(entry.workUrl) ?? []), entry])
      for (const series of latest.current.series) {
        if (!series.web) continue
        const own = byWork.get(series.web.url) ?? []
        const here = new Set(own.map((entry) => entry.chapterUrl))
        // A work that was only read stays off the shelf; its saved chapters are shown on its page.
        if (own.length && series.web.shelved) attachSaved(series.web.url, own)
        // Folders that were deleted: the chapter is read from the site again.
        if (series.chapters.some((chapter) => chapter.absolutePath && !here.has(chapter.file))) {
          updateSeries(series.id, { chapters: series.chapters.map((chapter) => {
            if (!chapter.absolutePath || here.has(chapter.file)) return chapter
            const { absolutePath: _path, kind: _kind, ...rest } = chapter
            return rest
          }) })
        }
      }
    }).catch((error) => console.error('The saved chapters could not be read', error))
  }, [ready]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!ready) return
    const done = jobs.filter((job) => job.status === 'done' && job.workUrl)
    if (!known.current) {
      // The first list: only what finished in this run is news. (The list is empty until the main process answered.)
      if (jobs.length) known.current = new Set(done.map((job) => job.id))
      return
    }
    for (const job of done) {
      if (known.current.has(job.id)) continue
      known.current.add(job.id)
      const work = attachSaved(job.workUrl!, [{ sourceId: job.sourceId, workUrl: job.workUrl!, chapterUrl: job.chapterUrl, folder: job.folder }])
      if (!work) continue
      const old = waiting.current.get(work.id)
      window.clearTimeout(old?.timer)
      const chapters = (old?.chapters ?? 0) + 1
      waiting.current.set(work.id, { chapters, timer: window.setTimeout(() => {
        waiting.current.delete(work.id)
        const title = latest.current.series.find((series) => series.id === work.id)?.title
        if (title) showNotice(`${chapters === 1 ? 'A chapter' : `${chapters} chapters`} of ${title} can be read offline now`, [{ label: 'Open', run: () => requestOpenSeries(work.id) }])
      }, GATHER_MS) })
    }
  }, [jobs, ready, attachSaved])
}
