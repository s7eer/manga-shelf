import { useSyncExternalStore } from 'react'
import { readNovelPrefs, type NovelPrefs } from './prefs'

/**
 * The preferences for novels, kept in this window's storage and not in the library file: an older version
 * of the app would drop them there. Read at once, so a chapter opens on its own paper.
 */

const KEY = 'manga-shelf.novel'
let current: NovelPrefs | null = null
const listeners = new Set<() => void>()

export function novelPrefs(): NovelPrefs {
  if (!current) {
    let saved: unknown = null
    try { saved = JSON.parse(window.localStorage.getItem(KEY) ?? 'null') } catch { /* the usual look */ }
    current = readNovelPrefs(saved)
  }
  return current
}

export function setNovelPrefs(change: Partial<NovelPrefs>): void {
  current = readNovelPrefs({ ...novelPrefs(), ...change })
  try {
    window.localStorage.setItem(KEY, JSON.stringify(current))
  } catch { /* It still holds for this visit. */ }
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useNovelPrefs = (): NovelPrefs => useSyncExternalStore(subscribe, novelPrefs)
