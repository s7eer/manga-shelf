/** The backup as the window sees it: saving one, bringing one back, and the one that is made every week (main/backup). */
import { useCallback, useEffect, useState } from 'react'
import type { SavedBackup } from '../../../shared/backup'
import { showNotice } from '../components/Notices'
import { hasBackend, useLibrary } from './library'
import { useNav } from './nav'
import { takeChoices, windowChoices } from './window-choices'

/** The start itself comes first. Then once an hour: the app may stay open for days. */
const FIRST_MS = 45_000
const EVERY_MS = 60 * 60_000

const listeners = new Set<(path?: string) => void>()
/** Asks for a backup to bring back, from wherever it was asked for: a button, or a file that was dropped on the window. */
export function bringBackBackup(path?: string): void {
  for (const listener of listeners) listener(path)
}
/** The dialog listens once. */
export function onBringBack(listener: (path?: string) => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function useBackup(): { save(): Promise<SavedBackup | null>; startWeekly(folder: string): ReturnType<typeof window.mangaShelf.startWeeklyBackup>; bringBack(): Promise<void> } {
  const { saveNow, replaceLibrary } = useLibrary()
  return {
    save: useCallback(async () => {
      await saveNow()
      return window.mangaShelf.saveBackup(windowChoices())
    }, [saveNow]),
    startWeekly: useCallback(async (folder) => {
      await saveNow()
      return window.mangaShelf.startWeeklyBackup(folder, windowChoices())
    }, [saveNow]),
    bringBack: useCallback(async () => {
      await replaceLibrary(async () => { takeChoices(await window.mangaShelf.bringBackup()) })
      // Sites, reminders, settings and the library are other ones now: every part of the window begins anew with them.
      window.location.reload()
    }, [replaceLibrary])
  }
}

/** How much of a backup has been written or read, in percent; null while nothing is under way. */
export function useBackupProgress(isUnderWay: boolean): number | null {
  const [percent, setPercent] = useState<number | null>(null)
  useEffect(() => {
    if (!isUnderWay || !hasBackend()) return
    const off = window.mangaShelf.onBackupProgress(({ done, total }) => setPercent(total ? Math.min(100, Math.floor((done / total) * 100)) : null))
    return () => { off(); setPercent(null) }
  }, [isUnderWay])
  return percent
}

/** Used once, by the app. */
export function useWeeklyBackup(): void {
  const { ready } = useLibrary()
  const { navigate } = useNav()
  useEffect(() => {
    if (!ready || !hasBackend()) return
    const look = (): void => {
      void window.mangaShelf.weeklyBackupDue(windowChoices()).then((words) => {
        if (words) showNotice(words, [{ label: 'Settings', run: () => navigate({ name: 'settings', section: 'library' }) }])
      }).catch((error) => console.error('The weekly backup could not be asked for', error))
    }
    const first = window.setTimeout(look, FIRST_MS)
    const timer = window.setInterval(look, EVERY_MS)
    return () => { window.clearTimeout(first); window.clearInterval(timer) }
  }, [ready, navigate])
}
