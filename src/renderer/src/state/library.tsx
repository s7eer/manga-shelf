import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Bookmark, Chapter, Library, Progress, ReaderPrefs, ScanResult, Series, Variant } from '../../../shared/types'
import { emptyLibrary } from '../../../shared/types'
import { knownVolumeMap } from '../../../shared/known-series'
import { mergeVariantLists, withUpscaledVariant } from '../../../shared/variants'
import { showNotice } from '../components/Notices'
import { buildVolumes, type Volume } from '../../../shared/volumes'
import { setKnownThumbnails, setPageCountListener } from '../pdf/thumbnails'
import { mockLibrary } from './mock'

export interface ChapterMeta {
  pageCount?: number
  widePages?: number[]
}

export interface LibraryActions {
  /** customCovers: covers already stored in userData/covers (online lookup), volume → file name. */
  addSeries(scan: ScanResult, title: string, volumeMap: number[] | null, customCovers?: Record<string, string>): Series
  updateSeries(id: string, patch: Partial<Omit<Series, 'id'>>): void
  rescanSeries(id: string, scan: ScanResult): { added: number; removed: number }
  removeSeries(id: string): void
  setProgress(seriesId: string, progress: Omit<Progress, 'updatedAt'>): void
  markRead(seriesId: string, chapterKey: string): void
  setChapterMeta(seriesId: string, chapterKey: string, variant: string | null, meta: ChapterMeta): void
  /** Add or replace the "Upscaled" edition of a chapter (a finished job). */
  applyUpscaledEdition(seriesId: string, chapterKey: string, outputDir: string, pageCount?: number, widePages?: number[]): void
  toggleBookmark(seriesId: string, chapterKey: string, page: number, variant: string | null): void
  removeBookmark(seriesId: string, id: string): void
  /** Set (or clear with null) a volume's custom cover; the old file is deleted. */
  setCustomCover(seriesId: string, volume: number, name: string | null): void
  setReaderPrefs(patch: Partial<ReaderPrefs>): void
}

interface LibraryContextValue extends LibraryActions {
  library: Library
  ready: boolean
}

const LibraryContext = createContext<LibraryContextValue | null>(null)

export const hasBackend = (): boolean => typeof window !== 'undefined' && !!window.mangaShelf

const newId = (title: string) => {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'series'
  return `${slug}-${crypto.randomUUID().slice(0, 6)}`
}

/** Merge a fresh scan with cached page metadata, matching by file name. */
function mergeChapters(old: Chapter[], scan: ScanResult): Chapter[] {
  const byFile = new Map<string, { pageCount?: number; widePages?: number[] }>()
  for (const chapter of old) {
    byFile.set(chapter.file, chapter)
    for (const variant of chapter.variants) byFile.set(variant.file, variant)
  }
  return scan.chapters.map((chapter) => {
    const cached = byFile.get(chapter.file)
    const variants = chapter.variants.map((variant): Variant => {
      const v = byFile.get(variant.file)
      return { ...variant, pageCount: v?.pageCount, widePages: v?.widePages }
    })
    // Editions outside the series root (upscaled chapters) are not visible to a folder scan.
    const kept = mergeVariantLists(variants, old.find((item) => item.file === chapter.file)?.variants)
    return {
      ...chapter,
      pageCount: cached?.pageCount,
      widePages: cached?.widePages,
      variants: kept
    }
  })
}

export function LibraryProvider({ children }: { children: ReactNode }) {
  const [library, setLibrary] = useState<Library>(emptyLibrary)
  const [ready, setReady] = useState(false)
  const latest = useRef(library)
  const dirty = useRef(false)
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => {
    let cancelled = false
    if (!hasBackend()) {
      setLibrary(mockLibrary())
      setReady(true)
      return
    }
    window.mangaShelf.loadLibrary().then(({ library: loaded, thumbnails }) => {
      if (cancelled) return
      setKnownThumbnails(thumbnails)
      latest.current = loaded
      setLibrary(loaded)
      setReady(true)
    })
    return () => { cancelled = true }
  }, [])

  const flush = useCallback(() => {
    window.clearTimeout(timer.current)
    if (!dirty.current || !hasBackend()) return
    dirty.current = false
    void window.mangaShelf.saveLibrary(latest.current).catch((error) => {
      dirty.current = true
      console.error('Saving library failed', error)
    })
  }, [])

  useEffect(() => {
    const unload = () => {
      window.clearTimeout(timer.current)
      if (dirty.current && hasBackend()) {
        dirty.current = false
        window.mangaShelf.saveLibrarySync(latest.current)
      }
    }
    window.addEventListener('beforeunload', unload)
    return () => window.removeEventListener('beforeunload', unload)
  }, [])

  const update = useCallback((recipe: (draft: Library) => Library) => {
    setLibrary((previous) => {
      const next = recipe(previous)
      if (next === previous) return previous
      latest.current = next
      dirty.current = true
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(flush, 250)
      return next
    })
  }, [flush])

  const mapSeries = useCallback((id: string, fn: (series: Series) => Series) =>
    update((lib) => ({ ...lib, series: lib.series.map((s) => (s.id === id ? fn(s) : s)) })), [update])

  const actions = useMemo<LibraryActions>(() => ({
    addSeries(scan, title, volumeMap, customCovers) {
      const series: Series = {
        id: newId(title),
        title: title.trim() || scan.folderName,
        rootPath: scan.rootPath,
        volumeMap,
        spreadOffset: false,
        readingDirection: 'rtl',
        chapters: mergeChapters([], scan),
        addedAt: Date.now(),
        ...(customCovers && Object.keys(customCovers).length ? { customCovers: { ...customCovers } } : {})
      }
      update((lib) => ({ ...lib, series: [...lib.series, series] }))
      return series
    },
    updateSeries(id, patch) {
      mapSeries(id, (series) => ({ ...series, ...patch }))
    },
    rescanSeries(id, scan) {
      const before = latest.current.series.find((s) => s.id === id)
      const oldFiles = new Set(before?.chapters.map((c) => c.file) ?? [])
      const newFiles = new Set(scan.chapters.map((c) => c.file))
      mapSeries(id, (series) => ({ ...series, chapters: mergeChapters(series.chapters, scan) }))
      return {
        added: [...newFiles].filter((f) => !oldFiles.has(f)).length,
        removed: [...oldFiles].filter((f) => !newFiles.has(f)).length
      }
    },
    removeSeries(id) {
      update((lib) => {
        const progress = { ...lib.progress }
        const read = { ...lib.read }
        const bookmarks = { ...lib.bookmarks }
        delete progress[id]
        delete read[id]
        delete bookmarks[id]
        return { ...lib, series: lib.series.filter((s) => s.id !== id), progress, read, bookmarks }
      })
    },
    setProgress(seriesId, progress) {
      update((lib) => {
        const old = lib.progress[seriesId]
        if (old && old.chapterKey === progress.chapterKey && old.page === progress.page && old.variant === progress.variant) {
          // Still bump recency so the hero follows the series being read.
          if (Date.now() - old.updatedAt < 5000) return lib
        }
        return { ...lib, progress: { ...lib.progress, [seriesId]: { ...progress, updatedAt: Date.now() } } }
      })
    },
    markRead(seriesId, chapterKey) {
      update((lib) => {
        const keys = lib.read[seriesId] ?? []
        if (keys.includes(chapterKey)) return lib
        return { ...lib, read: { ...lib.read, [seriesId]: [...keys, chapterKey] } }
      })
    },
    setChapterMeta(seriesId, chapterKey, variant, meta) {
      update((lib) => {
        const series = lib.series.find((s) => s.id === seriesId)
        const chapter = series?.chapters.find((c) => c.key === chapterKey)
        if (!series || !chapter) return lib
        const target = variant ? chapter.variants.find((v) => v.name === variant) : chapter
        if (!target) return lib
        const samePages = meta.pageCount === undefined || target.pageCount === meta.pageCount
        const sameWide = meta.widePages === undefined || JSON.stringify(target.widePages) === JSON.stringify(meta.widePages)
        if (samePages && sameWide) return lib
        const patched = { ...target, ...Object.fromEntries(Object.entries(meta).filter(([, v]) => v !== undefined)) }
        const nextChapter: Chapter = variant
          ? { ...chapter, variants: chapter.variants.map((v) => (v.name === variant ? (patched as Variant) : v)) }
          : (patched as Chapter)
        return {
          ...lib,
          series: lib.series.map((s) => (s.id !== seriesId ? s : { ...s, chapters: s.chapters.map((c) => (c.key === chapterKey ? nextChapter : c)) }))
        }
      })
    },
    applyUpscaledEdition(seriesId, chapterKey, outputDir, pageCount, widePages) {
      update((lib) => {
        const series = lib.series.find((item) => item.id === seriesId)
        const chapter = series?.chapters.find((item) => item.key === chapterKey)
        if (!series || !chapter) return lib
        const existing = chapter.variants.find((variant) => variant.name === 'upscaled')
        if (
          existing?.absolutePath === outputDir
          && existing.pageCount === (pageCount ?? chapter.pageCount)
          && JSON.stringify(existing.widePages) === JSON.stringify(widePages ?? chapter.widePages)
        ) {
          return lib
        }
        const nextChapter = withUpscaledVariant(chapter, outputDir, pageCount, widePages)
        return {
          ...lib,
          series: lib.series.map((item) =>
            item.id !== seriesId
              ? item
              : { ...item, chapters: item.chapters.map((c) => (c.key === chapterKey ? nextChapter : c)) }
          )
        }
      })
    },
    setCustomCover(seriesId, volume, name) {
      const old = latest.current.series.find((s) => s.id === seriesId)?.customCovers?.[String(volume)]
      if (old && old !== name && hasBackend()) void window.mangaShelf.removeCover(old)
      mapSeries(seriesId, (series) => {
        const covers = { ...(series.customCovers ?? {}) }
        if (name) covers[String(volume)] = name
        else delete covers[String(volume)]
        return { ...series, customCovers: covers }
      })
    },
    toggleBookmark(seriesId, chapterKey, page, variant) {
      if (!Number.isFinite(page) || page < 1) return
      update((lib) => {
        const current: Bookmark[] = lib.bookmarks[seriesId] ?? []
        // One bookmark per chapter page; the variant is not part of the match.
        const existing = current.find((b) => b.chapterKey === chapterKey && b.page === Math.round(page))
        const next = existing
          ? current.filter((b) => b.id !== existing.id)
          : [...current, { id: crypto.randomUUID(), chapterKey, page: Math.round(page), variant, createdAt: Date.now() }]
        return { ...lib, bookmarks: { ...lib.bookmarks, [seriesId]: next } }
      })
    },
    removeBookmark(seriesId, id) {
      update((lib) => {
        const current = lib.bookmarks[seriesId]
        if (!current) return lib
        const next = current.filter((b) => b.id !== id)
        if (next.length === current.length) return lib
        const bookmarks = { ...lib.bookmarks }
        if (next.length) bookmarks[seriesId] = next
        else delete bookmarks[seriesId]
        return { ...lib, bookmarks }
      })
    },
    setReaderPrefs(patch) {
      update((lib) => ({ ...lib, readerPrefs: { ...lib.readerPrefs, ...patch } }))
    }
  }), [update, mapSeries])

  useEffect(() => {
    setPageCountListener((seriesId, chapterKey, pageCount) => actions.setChapterMeta(seriesId, chapterKey, null, { pageCount }))
    return () => setPageCountListener(null)
  }, [actions])

  useEffect(() => {
    if (!hasBackend()) return
    return window.mangaShelf.onFolderChanged((rootPath) => {
      const matches = latest.current.series.filter((series) => series.rootPath.toLowerCase() === rootPath.toLowerCase())
      if (!matches.length) return
      void window.mangaShelf.scanFolder(rootPath).then((scan) => {
        for (const series of latest.current.series) {
          if (series.rootPath.toLowerCase() === rootPath.toLowerCase()) actions.rescanSeries(series.id, scan)
        }
      }).catch((error) => console.error('Automatic folder rescan failed', rootPath, error))
    })
  }, [actions])

  // Auto-import: the main process reports new series folders once the library is loaded.
  useEffect(() => {
    if (!hasBackend() || !ready) return
    const off = window.mangaShelf.onAutoImport((scan) => {
      const root = scan.rootPath.toLowerCase()
      if (!scan.chapters.length || latest.current.series.some((series) => series.rootPath.toLowerCase() === root)) return
      actions.addSeries(scan, scan.folderName, scan.suggestedVolumeMap ?? knownVolumeMap(scan.folderName))
      showNotice(`Added: ${scan.folderName}`)
    })
    window.mangaShelf.autoImportReady()
    return off
  }, [ready, actions])

  const value = useMemo(() => ({ library, ready, ...actions }), [library, ready, actions])
  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>
}

export function useLibrary(): LibraryContextValue {
  const value = useContext(LibraryContext)
  if (!value) throw new Error('useLibrary outside LibraryProvider')
  return value
}

/* ---------- derived helpers ---------- */

export const volumesOf = (series: Series): Volume[] => buildVolumes(series.chapters, series.volumeMap)

export function readSet(library: Library, seriesId: string): Set<string> {
  return new Set(library.read[seriesId] ?? [])
}

export const isVolumeFinished = (volume: Volume, read: Set<string>): boolean =>
  volume.chapters.length > 0 && volume.chapters.every((chapter) => read.has(chapter.key))

export function chapterPageCount(chapter: Chapter, variant: string | null): number | undefined {
  if (!variant) return chapter.pageCount
  return chapter.variants.find((v) => v.name === variant)?.pageCount
}

export interface ResumeInfo {
  series: Series
  chapter: Chapter
  volume: Volume
  progress: Progress | null
}

/** The most recently read series, or the newest series if nothing was read yet. */
export function currentResume(library: Library): ResumeInfo | null {
  let best: { series: Series; progress: Progress } | null = null
  for (const series of library.series) {
    const progress = library.progress[series.id]
    if (progress && (!best || progress.updatedAt > best.progress.updatedAt)) best = { series, progress }
  }
  if (best) {
    const chapter = best.series.chapters.find((c) => c.key === best.progress.chapterKey)
    const volumes = volumesOf(best.series)
    const volume = volumes.find((v) => v.chapters.includes(chapter!))
    if (chapter && volume) return { series: best.series, chapter, volume, progress: best.progress }
  }
  const newest = [...library.series].sort((a, b) => b.addedAt - a.addedAt)[0]
  if (!newest || !newest.chapters.length) return null
  const volume = volumesOf(newest)[0]
  return { series: newest, chapter: newest.chapters[0], volume, progress: null }
}
