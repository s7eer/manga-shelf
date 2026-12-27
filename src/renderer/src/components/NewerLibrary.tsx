import { useState } from 'react'
import type { LibraryRecoveryInfo } from '../../../shared/types'
import { LibraryCopyList } from '../settings/LibraryCopies'
import { UpdateNeeded, useUpdates } from './Updates'

/**
 * Shown in place of the shelf when a newer Manga Shelf saved the library. Nothing
 * is damaged, so nothing here speaks of damage or offers to start over: the way
 * on is the update, and for somebody who went back on purpose an older copy.
 */
export function NewerLibrary({ recovery, onOpenFolder, onCheckAgain }: { recovery: LibraryRecoveryInfo; onOpenFolder: () => void; onCheckAgain: () => void }) {
  const updates = useUpdates()
  const [older, setOlder] = useState(false)
  return (
    <div className="fatal-screen" role="alert" id="library-recovery" data-newer>
      <p className="eyebrow">Manga Shelf</p>
      <h1 className="section-title">This library needs a newer version of Manga Shelf</h1>
      <p className="fatal-text">{recovery.message}</p>
      {updates && <UpdateNeeded status={updates.status} />}
      <div className="fatal-actions">
        <button type="button" className="reader-control" id="recovery-check-again" onClick={onCheckAgain}>Check again</button>
        <button type="button" className="reader-control" id="recovery-open-folder" onClick={onOpenFolder}>Open folder</button>
        <button type="button" className="reader-control" id="recovery-older-copy" aria-expanded={older} onClick={() => setOlder(!older)}>Use an older copy&#8230;</button>
      </div>
      {older && <LibraryCopyList />}
    </div>
  )
}
