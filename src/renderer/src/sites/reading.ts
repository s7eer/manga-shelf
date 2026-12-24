/** What is being read, by name: a work is the same work on every site and in the library. A novel is not its manga. */
import { useMemo } from 'react'
import { isNovel } from '../../../shared/kinds'
import type { Chapter, Progress, Series } from '../../../shared/types'
import { nameKey } from '../../../shared/title-key'
import { useLibrary } from '../state/library'

export interface Reading { series: Series; chapter: Chapter; progress: Progress }

const workName = (title: string, novel: boolean): string => `${nameKey(title)}${novel ? ' novel' : ''}`

export function useReading(): { of(title: string, novel?: boolean): Reading | undefined; onSites: Reading[] } {
  const { library } = useLibrary()
  return useMemo(() => {
    const all = library.series.flatMap((series): Reading[] => {
      const progress = library.progress[series.id]
      const chapter = progress && series.chapters.find((entry) => entry.key === progress.chapterKey)
      return chapter ? [{ series, chapter, progress }] : []
    }).sort((a, b) => b.progress.updatedAt - a.progress.updatedAt)
    const byName = new Map<string, Reading>()
    for (const entry of all) {
      const key = nameKey(entry.series.title) && workName(entry.series.title, isNovel(entry.series))
      if (key && !byName.has(key)) byName.set(key, entry)
    }
    return { of: (title: string, novel = false) => byName.get(workName(title, novel)), onSites: all.filter((entry) => entry.series.web) }
  }, [library.series, library.progress])
}
