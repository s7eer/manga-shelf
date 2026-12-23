/** What is being read, by name: a work is the same work on every site and in the library. */
import { useMemo } from 'react'
import type { Chapter, Progress, Series } from '../../../shared/types'
import { nameKey } from '../../../shared/title-key'
import { useLibrary } from '../state/library'

export interface Reading { series: Series; chapter: Chapter; progress: Progress }

export function useReading(): { of(title: string): Reading | undefined; onSites: Reading[] } {
  const { library } = useLibrary()
  return useMemo(() => {
    const all = library.series.flatMap((series): Reading[] => {
      const progress = library.progress[series.id]
      const chapter = progress && series.chapters.find((entry) => entry.key === progress.chapterKey)
      return chapter ? [{ series, chapter, progress }] : []
    }).sort((a, b) => b.progress.updatedAt - a.progress.updatedAt)
    const byName = new Map<string, Reading>()
    for (const entry of all) {
      const key = nameKey(entry.series.title)
      if (key && !byName.has(key)) byName.set(key, entry)
    }
    return { of: (title: string) => byName.get(nameKey(title)), onSites: all.filter((entry) => entry.series.web) }
  }, [library.series, library.progress])
}
