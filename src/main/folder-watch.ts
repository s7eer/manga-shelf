import { promises as fsp, watch, type FSWatcher } from 'node:fs'
import { drives } from './drives'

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
 * fs.watch also stands still until the folder has answered, and the whole app
 * with it: a second or more, again and again, when a computer on the network
 * is switched off. So the folder is asked for first, beside everything else.
 * One that is not there to begin with counts as gone; on a drive that does not
 * support watching nothing is ever reported.
 */
export function watchFolder(folder: string, onChange: () => void, onGone: () => void): FolderWatch {
  let watcher: FSWatcher | undefined
  let open = true
  let looking = false
  const end = () => {
    open = false
    watcher?.close()
  }
  const gone = () => {
    if (!open) return
    end()
    onGone()
  }
  const start = () => {
    if (!open) return
    try {
      watcher = watch(folder, { recursive: false, persistent: false }, () => {
        if (!open) return
        onChange()
        if (looking) return
        looking = true
        fsp.stat(folder).then(() => { looking = false }, gone)
      })
      watcher.on('error', gone)
    } catch (error) {
      console.error('Could not watch folder', folder, error)
    }
  }
  void drives.isThere(folder).then((there) => (there ? fsp.stat(folder).then(start, gone) : gone()))
  return { close: end }
}
