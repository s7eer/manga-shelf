import { useMemo, type ReactNode } from 'react'
import { bookmarkAt } from '../../../shared/bookmarks'
import { betterKind } from '../../../shared/kinds'
import { withFacts } from '../../../shared/page-facts'
import type { Series } from '../../../shared/types'
import { LibraryContext, useLibrary, type LibraryActions } from '../state/library'
import { useNav } from '../state/nav'
import { useOpened } from './OpenedFiles'

/**
 * The readers take their work from the library and write into it. For a work that is only open the library they see has
 * this work in it as well, and what they write goes to the work and not into the library.
 */
export function OpenedReader({ children }: { children: ReactNode }) {
  const library = useLibrary()
  const { route } = useNav().entry
  const { works, change, see, turn } = useOpened()
  const id = 'seriesId' in route ? route.seriesId : ''
  const work = works.get(id)
  const isOpen = !!work

  const { setProgress, markRead, updateSeries, learnKind, setChapterMeta, markChapterSeen, toggleBookmark, removeBookmark, seriesById } = library
  const actions = useMemo((): Partial<LibraryActions> => {
    const seen = (seriesId: string, key: string): void => { see(seriesId, key); if (seriesId !== id || !isOpen) markChapterSeen(seriesId, key) }
    if (!isOpen) return { markChapterSeen: seen }
    const changeSeries = (chapterKey: string | null, fn: (series: Series) => Series): void => change(id, chapterKey, (now) => { const series = fn(now.series); return series === now.series ? now : { ...now, series } })
    return {
      setProgress: (seriesId, progress) => (seriesId === id ? change(id, progress.chapterKey, (now) => ({ ...now, progress: { ...progress, updatedAt: Date.now() } })) : setProgress(seriesId, progress)),
      markRead: (seriesId, key) => (seriesId === id ? change(id, key, (now) => (now.read.includes(key) ? now : { ...now, read: [...now.read, key] })) : markRead(seriesId, key)),
      updateSeries: (seriesId, patch) => (seriesId === id ? changeSeries(null, (series) => ({ ...series, ...patch })) : updateSeries(seriesId, patch)),
      learnKind: (seriesId, kind) => (seriesId === id ? changeSeries(null, (series) => { const workKind = betterKind(series.workKind, kind); return workKind === series.workKind ? series : { ...series, workKind } }) : learnKind(seriesId, kind)),
      setChapterMeta: (seriesId, key, variant, meta) => {
        if (seriesId !== id) { setChapterMeta(seriesId, key, variant, meta); return }
        // Only counted: that is no reading, so nothing has to be remembered for it. Pairs that somebody shifted are, and turned pages.
        change(id, meta.pairedFrom || meta.turned !== undefined ? key : undefined, (now) => {
          const chapters = now.series.chapters.map((chapter) => {
            if (chapter.key !== key) return chapter
            if (!variant) return withFacts(chapter, meta)
            const variants = chapter.variants.map((edition) => (edition.name === variant ? withFacts(edition, meta) : edition))
            return variants.every((edition, index) => edition === chapter.variants[index]) ? chapter : { ...chapter, variants }
          })
          return chapters.every((chapter, index) => chapter === now.series.chapters[index]) ? now : { ...now, series: { ...now.series, chapters } }
        })
      },
      markChapterSeen: seen,
      toggleBookmark: (seriesId, chapterKey, page, variant, at) => {
        if (seriesId !== id) { toggleBookmark(seriesId, chapterKey, page, variant, at); return }
        const place = { chapterKey, page: Math.round(page), ...(at?.share ? { share: at.share } : {}) }
        change(id, chapterKey, (now) => {
          const there = bookmarkAt(now.bookmarks, place, at?.reach)
          return { ...now, bookmarks: there ? now.bookmarks.filter((mark) => mark !== there) : [...now.bookmarks, { id: crypto.randomUUID(), ...place, variant, createdAt: Date.now() }] }
        })
      },
      removeBookmark: (seriesId, mark) => (seriesId === id ? change(id, null, (now) => ({ ...now, bookmarks: now.bookmarks.filter((entry) => entry.id !== mark) })) : removeBookmark(seriesId, mark))
    }
  }, [isOpen, id, change, see, setProgress, markRead, updateSeries, learnKind, setChapterMeta, markChapterSeen, toggleBookmark, removeBookmark])

  const value = useMemo(() => {
    if (!work) return { ...library, ...actions }
    const { library: real } = library
    return {
      ...library, ...actions, seriesById: (seriesId: string) => (seriesId === id ? work.series : seriesById(seriesId)),
      library: {
        ...real, series: [work.series, ...real.series], progress: work.progress ? { ...real.progress, [id]: work.progress } : real.progress,
        read: { ...real.read, [id]: work.read }, bookmarks: { ...real.bookmarks, [id]: work.bookmarks }
      }
    }
  }, [library, work, actions, id, seriesById])
  // Another file in place of the one that is open: the reader begins anew for it.
  return <LibraryContext.Provider key={turn} value={value}>{children}</LibraryContext.Provider>
}
