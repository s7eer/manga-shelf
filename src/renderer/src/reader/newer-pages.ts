/**
 * A chapter that is opened on another day starts with the page list of that day, while its site is asked. When pages
 * were added or taken away since, the new list takes its place a moment later.
 */
import { useSyncExternalStore } from 'react'
import { hasBackend } from '../state/library'

const newer = new Map<string, string[]>()
const listeners = new Set<() => void>()

if (hasBackend()) window.mangaShelf.onChapterPages(({ chapterUrl, images }) => {
  newer.set(chapterUrl, images)
  for (const tell of listeners) tell()
})

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** The pages to show: `list`, or the newer one that came since. */
export function useNewerPages(chapterUrl: string, list: string[] | null): string[] | null {
  const news = useSyncExternalStore(subscribe, () => newer.get(chapterUrl))
  return list && (news ?? list)
}
