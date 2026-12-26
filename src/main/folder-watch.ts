import { promises as fsp, watch, type FSWatcher } from 'node:fs'
import { drives } from './drives'
import type { FolderEvent } from './folder-changes'

export interface FolderWatch {
  close(): void
}

export interface WatchOptions {
  /** Also what happens in the folders inside. Windows watches all of them through the one folder, so that costs nothing more. */
  inside?: boolean
  /** Watching goes on after a rest (see `restWatches`): something may have happened meanwhile. */
  onBack?: () => void
}

/**
 * A watch holds its folder open, and Windows renames, moves and ejects nothing as long as anything in it is held open:
 * neither the folder "Manga" around all works nor the USB drive they lie on. Nobody does that inside this app. So while
 * its window is not in front nothing is held at all. Who watches a folder looks for himself now and then, and once when
 * the person is back.
 */
const watches = new Set<{ rest(): void; wake(): void }>()
let resting = false

export const areWatchesResting = (): boolean => resting
export function restWatches(on: boolean): void {
  if (resting === on) return
  resting = on
  for (const one of [...watches]) if (on) one.rest(); else one.wake()
}

/**
 * fs.watch for one folder, or for everything in it. When the folder itself is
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
 *
 * The watch of a folder that is renamed goes along with it and says nothing. That it
 * is not where it was is only seen by looking (watched-folders.ts).
 */
export function watchFolder(folder: string, onChange: (event: FolderEvent, name: string | null) => void, onGone: () => void, { inside = false, onBack }: WatchOptions = {}): FolderWatch {
  let watcher: FSWatcher | undefined
  let open = true
  let looking = false
  /** Counts the starts: one that was still asking when the watch had to rest is no longer meant. */
  let turn = 0
  const end = () => {
    open = false
    watches.delete(entry)
    watcher?.close()
  }
  const gone = () => {
    if (!open) return
    end()
    onGone()
  }
  const start = async (): Promise<void> => {
    const mine = ++turn
    const there = await drives.isThere(folder) && await fsp.stat(folder).then(() => true, () => false)
    if (!open || mine !== turn) return
    if (!there) return gone()
    if (resting) return
    try {
      watcher = watch(folder, { recursive: inside, persistent: false }, (event, name) => {
        if (!open || mine !== turn) return
        onChange(event, name)
        if (looking) return
        looking = true
        fsp.stat(folder).then(() => { looking = false }, () => { if (mine === turn) gone() })
      })
      watcher.on('error', () => { if (mine === turn) gone() })
    } catch (error) {
      console.error('Could not watch folder', folder, error)
    }
  }
  const entry = {
    rest: () => {
      turn++
      looking = false
      watcher?.close()
      watcher = undefined
    },
    wake: () => { void start().then(() => { if (open) onBack?.() }) }
  }
  watches.add(entry)
  void start()
  return { close: end }
}
