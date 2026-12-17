/**
 * Chapter downloads from a web-source work page: queue one chapter or many
 * through the existing download queue, and read each chapter's latest job.
 */
import { useCallback, useMemo } from 'react'
import type { SourceChapter, SourceDownloadJobState, SourceId, SourceMangaDetails } from '../../../shared/sources'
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

/** The download folder is chosen once and remembered; false when the user cancels the picker. */
async function ensureDownloadFolder(): Promise<boolean> {
  const settings = await window.mangaShelf.getSettings()
  if (settings.webDownloadFolder) return true
  const picked = await window.mangaShelf.pickWebDownloadFolder()
  return !!picked.webDownloadFolder
}

/**
 * Queue chapters of one work. Finished chapters are imported into the library
 * by the existing download watcher.
 */
export function useQueueChapters(sourceId: SourceId, details: SourceMangaDetails | null) {
  const maxRealNumber = useMemo(
    () => (details?.chapters ?? []).reduce((max, item) => Math.max(max, item.number ?? 0), 0),
    [details]
  )

  const queue = useCallback(async (chapter: SourceChapter) => {
    if (!details) return
    await window.mangaShelf.downloadSourceChapter({
      sourceId,
      seriesTitle: details.title,
      chapterTitle: chapter.title,
      chapterUrl: chapter.url,
      number: chapter.number,
      maxRealNumber
    })
  }, [sourceId, details, maxRealNumber])

  /** One chapter. */
  const downloadOne = useCallback(async (chapter: SourceChapter) => {
    try {
      if (!(await ensureDownloadFolder())) return
      await queue(chapter)
      showNotice(`Downloading “${chapterLabel(chapter)}” — it joins your library when it finishes.`)
    } catch (cause) {
      showNotice(cause instanceof Error ? cause.message : 'The chapter could not be downloaded.')
    }
  }, [queue])

  /** Several chapters, in the given order; reports progress and resolves with how many were queued. */
  const downloadMany = useCallback(async (chapters: SourceChapter[], onProgress: (done: number) => void) => {
    let queued = 0
    try {
      if (!(await ensureDownloadFolder())) return 0
      for (const chapter of chapters) {
        await queue(chapter)
        queued += 1
        onProgress(queued)
      }
      showNotice(`Queued ${queued} chapter${queued === 1 ? '' : 's'} — they join your library as they finish.`)
    } catch (cause) {
      showNotice(cause instanceof Error ? cause.message : 'Some chapters could not be queued.')
    }
    return queued
  }, [queue])

  return { downloadOne, downloadMany }
}
