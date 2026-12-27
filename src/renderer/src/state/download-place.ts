/** Where chapters from sites are saved: which folder, whether it is there, and the way to another one. */
import { useCallback, useEffect, useState } from 'react'
import { samePath, type DownloadFolderStatus } from '../../../shared/download-folders'
import { presentError } from '../../../shared/errors'
import { firstReading } from './first-reading'
import { hasBackend } from './library'

export interface DownloadPlace {
  /** Null until the first download asks for one. */
  folder: string | null
  /** It is chosen, but its drive is away or it was deleted. */
  gone: boolean
  error: string | null
  /** Ask for another folder. What the one before could not take goes on there by itself. */
  choose(): Promise<void>
}

/** The folder is among the ones that are looked through; one that is not says nothing about itself. */
export const isFolderGone = (folder: string | undefined, folders: readonly DownloadFolderStatus[]): boolean =>
  !!folder && folders.some((entry) => samePath(entry.path, folder) && !entry.exists)

/** `wanted`: the place is on the screen. */
export function useDownloadPlace(wanted: boolean): DownloadPlace {
  const [folder, setFolder] = useState<string | null>(null)
  const [folders, setFolders] = useState<DownloadFolderStatus[]>([])
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!wanted || !hasBackend()) return
    const reading = firstReading(setFolders)
    void window.mangaShelf.getSettings().then((settings) => { if (!reading.stopped) setFolder(settings.webDownloadFolder ?? null) }).catch(() => undefined)
    void window.mangaShelf.getDownloadFolders().then(reading.answered).catch(() => undefined)
    const off = window.mangaShelf.onDownloadFolders(reading.heard)
    return () => { reading.stop(); off() }
  }, [wanted])
  const choose = useCallback(async () => {
    setError(null)
    try {
      setFolder((await window.mangaShelf.pickWebDownloadFolder()).webDownloadFolder ?? null)
    } catch (cause) {
      setError(presentError(cause).message)
    }
  }, [])
  return { folder, gone: isFolderGone(folder ?? undefined, folders), error, choose }
}
