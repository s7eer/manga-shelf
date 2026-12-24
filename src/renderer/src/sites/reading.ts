/** What is being read, by name: a work is the same work on every site and in the library. */
import { useMemo } from 'react'
import type { Chapter, Progress, Series } from '../../../shared/types'
import { nextUp, type NextUp } from '../../../shared/next-up'
import { nameKey } from '../../../shared/title-key'
import { useLibrary } from '../state/library'

export interface Reading {
  series: Series
  chapter: Chapter
  progress: Progress
  /** Where reading goes on: there, or in the chapter after it. */
  next: NextUp
}

export function useReading(): { of(title: string): Reading | undefined; onSites: Reading[] } {
  const { library } = useLibrary()
  return useMemo(() => {
    const all = library.series.flatMap((series): Reading[] => {
      const progress = library.progress[series.id]
      const chapter = progress && series.chapters.find((entry) => entry.key === progress.chapterKey)
      const next = chapter && nextUp(series, progress, new Set(library.read[series.id]))
      return next ? [{ series, chapter, progress, next }] : []
    }).sort((a, b) => b.progress.updatedAt - a.progress.updatedAt)
    const byName = new Map<string, Reading>()
    for (const entry of all) {
      const key = nameKey(entry.series.title)
      if (key && !byName.has(key)) byName.set(key, entry)
    }
    return { of: (title: string) => byName.get(nameKey(title)), onSites: all.filter((entry) => entry.series.web) }
  }, [library.series, library.progress, library.read])
}
