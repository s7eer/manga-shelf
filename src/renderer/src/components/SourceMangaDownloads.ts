/**
 * Chapter downloads from a web-source work page: queue one chapter or many
 * through the existing download queue, and read each chapter's latest job.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { SourceChapter, SourceDownloadJobState, SourceDownloadRequest, SourceMangaDetails } from '../../../shared/sources'
import type { Series } from '../../../shared/types'
import { orderOf } from '../../../shared/chapter-order'
import { matchDownloadSeries, takesDownloads } from '../../../shared/download-folders'
import { chaptersHere } from '../sites/download-choices'
import { hasBackend, useLibrary } from '../state/library'
import { useSourceDownloads } from '../state/source-downloads'
import { showNotice } from './Notices'
import { chapterLabel } from './SourceMangaOrder'

/** The newest job of every chapter URL in the downloads list. */
export function useChapterJobs(): Map<string, SourceDownloadJobState> {
  const { jobs } = useSourceDownloads()
  return useMemo(() => {
    const byUrl = new Map<string, SourceDownloadJobState>()
    for (const job of jobs) {
      const previous = byUrl.get(job.chapterUrl)
      if (!previous || job.updatedAt >= previous.updatedAt) byUrl.set(job.chapterUrl, job)
    }
    return byUrl
  }, [jobs])
}

/** Addresses of a work's chapters that are on disk now. The list of downloads forgets; the disk does not. */
export function useSavedChapters(workUrl: string): ReadonlySet<string> {
  const { jobs } = useSourceDownloads()
  const [answer, setAnswer] = useState<{ after: string; urls: string[] }>({ after: '', urls: [] })
  const finished = useMemo(() => jobs.filter((job) => job.status === 'done' && job.workUrl === workUrl), [jobs, workUrl])
  const after = `${workUrl} ${finished.map((job) => job.id).join(' ')}`
  useEffect(() => {
    if (!hasBackend()) return
    let left = false
    void window.mangaShelf.savedChapters(workUrl)
      .then((list) => { if (!left) setAnswer({ after, urls: list.map((entry) => entry.chapterUrl) }) })
      .catch(() => undefined)
    return () => { left = true }
  }, [workUrl, after])
  // Until the disk was looked at, a chapter that has just finished counts as saved.
  return useMemo(() => new Set(answer.after === after ? answer.urls : [...answer.urls, ...finished.map((job) => job.chapterUrl)]), [answer, after, finished])
}

/**
 * The folder series that a work's chapters join: the library has it under the very
 * same name, and not from this site. A novel often has the name of its manga, and never joins it.
 */
function folderSeriesOf(work: SourceMangaDetails, series: readonly Series[], mappings: Record<string, string> = {}): Series | undefined {
  if (work.kind === 'novel' || series.some((entry) => entry.web?.url === work.url)) return undefined
  const match = matchDownloadSeries(work.title, series.filter(takesDownloads), mappings)
  return match.kind === 'exact' || match.kind === 'mapped' ? series.find((entry) => entry.id === match.seriesId) : undefined
}

const NOTHING: ReadonlySet<string> = new Set()

/** Addresses of the chapters the library has already in a folder series of the same name, wherever they came from. */
export function useFolderChapters(work: SourceMangaDetails | null): ReadonlySet<string> {
  const { library } = useLibrary()
  const [mappings, setMappings] = useState<Record<string, string>>()
  useEffect(() => {
    if (hasBackend()) void window.mangaShelf.getSettings().then((settings) => setMappings(settings.downloadMappings)).catch(() => undefined)
  }, [])
  return useMemo(() => {
    const folder = work && folderSeriesOf(work, library.series, mappings)
    return folder ? chaptersHere(work.chapters, folder) : NOTHING
  }, [work, library.series, mappings])
}

/** The download folder is chosen once and remembered; false when the user cancels the picker. */
async function ensureDownloadFolder(): Promise<boolean> {
  const settings = await window.mangaShelf.getSettings()
  if (settings.webDownloadFolder) return true
  const picked = await window.mangaShelf.pickWebDownloadFolder()
  return !!picked.webDownloadFolder
}

/**
 * Queue chapters of one work. They belong to this work: the library keeps it as one
 * series that is read from disk where it can be, and online where not.
 */
export function useQueueChapters(details: SourceMangaDetails | null) {
  const { library, saveWebWork } = useLibrary()
  const { setPanelOpen } = useSourceDownloads()
  const series = useRef(library.series)
  series.current = library.series

  /** True when the chapters go on joining a folder series; otherwise they belong to the work itself, which the library has from now on. */
  const joinsFolder = useCallback(async (work: SourceMangaDetails): Promise<boolean> => {
    const { downloadMappings } = await window.mangaShelf.getSettings()
    const mine = series.current.find((entry) => entry.web?.url === work.url)
    // Version 1.9.3 made a folder series of every download, also of a work that is read on its site. The others go there
    // too, unless the work stands on the shelf itself: else it would be there twice.
    const went = !!mine && !mine.web!.shelved && (await window.mangaShelf.savedChapters(work.url)).some((entry) => entry.joined)
    if (folderSeriesOf(work, went ? series.current.filter((entry) => entry !== mine) : series.current, downloadMappings)) return true
    if (!mine) saveWebWork(work)
    return false
  }, [saveWebWork])

  /** Queue the chapters, in the given order. */
  const download = useCallback(async (chapters: SourceChapter[]): Promise<void> => {
    if (!details || !chapters.length) return
    try {
      // The text of a novel is kept by the app itself: there is no folder to choose.
      if (details.kind !== 'novel' && !(await ensureDownloadFolder())) return
      const joins = await joinsFolder(details)
      const order = orderOf(details.chapters).map((entry) => entry.chapter)
      const maxRealNumber = order.reduce((max, chapter) => Math.max(max, chapter.number ?? 0), 0)
      const before = new Map<string, number>()
      let last = 0
      for (const chapter of order) {
        if (chapter.number === null) before.set(chapter.url, last)
        else last = chapter.number
      }
      const queued = await window.mangaShelf.downloadSourceChapters(chapters.map((chapter): SourceDownloadRequest => ({
        sourceId: details.sourceId, seriesTitle: details.title, chapterTitle: chapter.title, chapterUrl: chapter.url,
        number: chapter.number, maxRealNumber, workUrl: details.url, ...(joins ? { joins } : {}), ...(details.kind === 'novel' ? { novel: true as const } : {}),
        ...(before.has(chapter.url) ? { after: before.get(chapter.url) } : {})
      })))
      if (!queued) return
      showNotice(
        queued === 1 ? `Downloading “${chapterLabel(chapters[0])}”. It joins your library when it finishes.` : `Downloading ${queued} chapters. They join your library as they finish.`,
        [{ label: 'Show', run: () => setPanelOpen(true) }]
      )
    } catch (cause) {
      showNotice(cause instanceof Error ? cause.message : chapters.length === 1 ? 'The chapter could not be downloaded.' : 'The chapters could not be downloaded.')
    }
  }, [details, joinsFolder, setPanelOpen])

  return { download, downloadOne: useCallback((chapter: SourceChapter) => void download([chapter]), [download]) }
}
