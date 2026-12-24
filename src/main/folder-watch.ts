import { promises as fsp, watch, type FSWatcher } from 'node:fs'

export interface FolderWatch {
  close(): void
}

/**
 * fs.watch for one folder (not the folders in it). When the folder itself is
 * deleted, Windows repeats that event about 280,000 times a second. Whoever
 * starts a short wait anew at each of them never gets to look, and keeps one
 * processor core busy until the app is closed. So the watch ends by itself as
 * soon as its folder is gone, and says so once.
 *
 * Null when the folder cannot be watched at all: missing, or a drive that does
 * not support it.
 */
export function watchFolder(folder: string, onChange: () => void, onGone: () => void): FolderWatch | null {
  let watcher: FSWatcher
  let open = true
  let looking = false
  const end = () => {
    if (!open) return
    open = false
    watcher.close()
  }
  try {
    watcher = watch(folder, { recursive: false, persistent: false }, () => {
      if (!open) return
      onChange()
      if (looking) return
      looking = true
      fsp.stat(folder).then(() => { looking = false }, () => {
        if (!open) return
        end()
        onGone()
      })
    })
  } catch {
    return null
  }
  watcher.on('error', () => {
    if (!open) return
    end()
    onGone()
  })
  return { close: end }
}
