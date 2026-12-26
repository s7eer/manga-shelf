import { useCallback, useEffect, useMemo, useState } from 'react'
import type { SourceChapter, SourceId, SourceMangaDetails } from '../../../shared/sources'
import { readingList, siteChapters } from '../../../shared/web-series'
import { hasBackend, useLibrary } from '../state/library'
import { pagesAhead } from './chapter-ahead'
import { useNewerPages } from './newer-pages'

/** Some sites hand out picture addresses that stop working after a while. */
const KEEP_MS = 10 * 60_000
const KEPT = 6

interface PageList {
  at: number
  pages: Promise<string[]>
  /** The same, once it has come. */
  list: string[] | null
}

/** Page lists asked for a moment ago: in a strip the chapter being read and the reader around it both need one. */
const lists = new Map<string, PageList>()

export const keptList = (chapterUrl: string): string[] | null => {
  const kept = lists.get(chapterUrl)
  return pagesAhead(chapterUrl) ?? (kept?.list && Date.now() - kept.at < KEEP_MS ? kept.list : null)
}

/** The chapter is made of text: this is no reader for it (useNovelInstead.ts). */
class TextChapter extends Error {
  constructor() { super('This is a chapter of a novel. Open it from the page of its work.') }
}

/** The addresses of a chapter's pages. Asked for once, however many ask at the same time; a failure is not kept. */
export function pageList(sourceId: SourceId, chapterUrl: string, again: boolean): Promise<string[]> {
  const kept = lists.get(chapterUrl)
  if (kept && !again && Date.now() - kept.at < KEEP_MS) return kept.pages
  const entry: PageList = {
    at: Date.now(), list: null,
    pages: window.mangaShelf.sourceChapterPages(sourceId, chapterUrl).then((reply) => {
      if (!reply.ok) throw new Error(reply.message)
      if (reply.value.text) throw new TextChapter()
      if (!reply.value.images.length) throw new Error('This chapter has no pages. It may be locked on the site.')
      return (entry.list = reply.value.images)
    })
  }
  entry.pages.catch(() => { if (lists.get(chapterUrl) === entry) lists.delete(chapterUrl) })
  lists.delete(chapterUrl)
  lists.set(chapterUrl, entry)
  if (lists.size > KEPT) lists.delete(lists.keys().next().value as string)
  return entry.pages
}

export interface WebChapterState {
  /** The chapter's page image URLs in reading order; null while loading or after an error. */
  images: string[] | null
  error: string | null
  /** The site says that it has text and no pages: a novel. */
  isText: boolean
  loading: boolean
  retry(): void
}

/** Loads a web chapter's page list through the source service. */
export function useWebChapter(sourceId: SourceId, chapterUrl: string): WebChapterState {
  // Results are tagged with their chapter, so a chapter switch never shows the old pages for a frame.
  const [images, setImages] = useState<{ url: string; list: string[] } | null>(null)
  const [error, setError] = useState<{ url: string; message: string; isText: boolean } | null>(null)
  const [loading, setLoading] = useState(true)
  const [tries, setTries] = useState({ url: chapterUrl, count: 0 })
  const attempt = tries.url === chapterUrl ? tries.count : 0

  useEffect(() => {
    if (!hasBackend()) return
    let cancelled = false
    const known = attempt === 0 ? keptList(chapterUrl) : null
    setLoading(!known)
    setError(null)
    setImages(known && { url: chapterUrl, list: known })
    if (known) return
    pageList(sourceId, chapterUrl, attempt > 0)
      .then((list) => { if (!cancelled) setImages({ url: chapterUrl, list }) })
      .catch((cause) => {
        if (!cancelled) setError({ url: chapterUrl, message: cause instanceof Error ? cause.message : 'The source could not be reached.', isText: cause instanceof TextChapter })
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [sourceId, chapterUrl, attempt])

  const retry = useCallback(() => setTries(({ url, count }) => ({ url: chapterUrl, count: url === chapterUrl ? count + 1 : 1 })), [chapterUrl])
  // A chapter that was fetched ahead, or is in the strip already, is there in the first frame.
  const current = images?.url === chapterUrl ? images.list : attempt === 0 ? keptList(chapterUrl) : null
  return {
    images: useNewerPages(chapterUrl, current),
    error: error?.url === chapterUrl ? error.message : null,
    isText: error?.url === chapterUrl && error.isText,
    loading: loading || (!current && error?.url !== chapterUrl),
    retry
  }
}

export interface WebWork {
  /** The work's page, once it has loaded. */
  details: SourceMangaDetails | null
  title: string | null
  chapters: SourceChapter[] | null
  /** The site did not give the work's page. */
  silent: boolean
}

/**
 * The work's title and chapter list, for the reader's header and chapter
 * navigation. The main process caches it briefly, so this is usually free when
 * arriving from the work page. Until the site answers, and when it cannot (a saved
 * chapter read without a connection), the chapters the library knows stand in, and
 * those the site does not list are read on through as well.
 */
export function useWebWork(sourceId: SourceId, mangaUrl: string): WebWork {
  const [work, setWork] = useState<WebWork>({ details: null, title: null, chapters: null, silent: false })
  useEffect(() => {
    if (!hasBackend()) return
    let cancelled = false
    window.mangaShelf
      .sourceManga(sourceId, mangaUrl)
      .then((result) => {
        if (cancelled) return
        if (result.ok) setWork({ details: result.value, title: result.value.title, chapters: result.value.chapters, silent: false })
        else setWork((old) => ({ ...old, silent: true }))
      })
      .catch(() => {
        // What the library knows stays; reading still works.
        if (!cancelled) setWork((old) => ({ ...old, silent: true }))
      })
    return () => { cancelled = true }
  }, [sourceId, mangaUrl])
  const kept = useLibrary().library.series.find((entry) => entry.web?.url === mangaUrl)
  const listed = work.details?.url === mangaUrl ? work.chapters : null
  const chapters = useMemo(() => (!kept ? work.chapters : listed ? readingList(listed, kept) : siteChapters(kept)), [kept?.chapters, listed, work.chapters]) // eslint-disable-line react-hooks/exhaustive-deps
  return listed || !kept ? { ...work, chapters } : { details: null, title: kept.title, chapters, silent: work.silent }
}
