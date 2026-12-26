import { useState } from 'react'
import type { LibraryRecoveryInfo } from '../../../shared/types'
import { LibraryCopyList } from '../settings/LibraryCopies'
import { bringBackBackup } from '../state/backup'
import { NewerLibrary } from './NewerLibrary'

/**
 * Blocking screen shown when main and every backup failed validation, or when
 * an unmarked empty library needs an explicit decision. The shelf is never
 * shown as an editable empty library; starting over requires a second,
 * explicit confirmation.
 */
export function RecoveryScreen({
  recovery,
  onOpenFolder,
  onStartEmpty,
  onUseBackup,
  onKeepEmpty,
  onCheckAgain
}: {
  recovery: LibraryRecoveryInfo
  onOpenFolder: () => void
  onStartEmpty: () => Promise<void>
  onUseBackup: () => Promise<void>
  onKeepEmpty: () => Promise<void>
  onCheckAgain: () => void
}) {
  const [confirming, setConfirming] = useState(false)
  const [older, setOlder] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (failure) {
      setError(failure instanceof Error && failure.message ? failure.message : 'That choice could not be completed.')
      setBusy(false)
    }
  }

  if (recovery.newer) return <NewerLibrary recovery={recovery} onOpenFolder={onOpenFolder} onCheckAgain={onCheckAgain} />

  const empty = recovery.emptyLibrary

  if (empty) {
    return (
      <div className="fatal-screen" role="alert" id="library-recovery">
        <p className="eyebrow">Manga Shelf</p>
        <h1 className="section-title">We couldn’t open your library</h1>
        <p className="fatal-text">{recovery.message}</p>
        <p className="fatal-text">
          Nothing has been deleted. Choose which copy to open; open the folder first if you want to inspect the files.
        </p>
        <div className="fatal-actions">
          {empty.canUseBackup && (
            <button
              type="button"
              className="button"
              id="recovery-use-backup"
              disabled={busy}
              onClick={() => void run(onUseBackup)}
            >
              Use the backup from {empty.backupDate ?? 'the last good save'}
            </button>
          )}
          <button
            type="button"
            className="reader-control"
            id="recovery-keep-empty"
            disabled={busy}
            onClick={() => void run(onKeepEmpty)}
          >
            Keep the empty library
          </button>
          <button type="button" className="reader-control" id="recovery-open-folder" onClick={onOpenFolder}>
            Open folder
          </button>
          <button type="button" className="reader-control" id="recovery-check-again" onClick={onCheckAgain}>
            Check again
          </button>
        </div>
        {error && <p className="fatal-text" role="alert" id="recovery-error">{error}</p>}
      </div>
    )
  }

  return (
    <div className="fatal-screen" role="alert" id="library-recovery">
      <p className="eyebrow">Manga Shelf</p>
      <h1 className="section-title">We couldn’t open your library</h1>
      <p className="fatal-text">{recovery.message}</p>
      <p className="fatal-text">Nothing has been deleted. {recovery.olderCopies ? 'There are older copies of your library: choose one, or open the folder first to inspect the files.' : 'Open the folder to inspect the files before you decide.'}</p>
      {!confirming ? (
        <div className="fatal-actions">
          {recovery.olderCopies && (
            <button type="button" className="button" id="recovery-older-copy" aria-expanded={older} onClick={() => setOlder(!older)}>Use an older copy&#8230;</button>
          )}
          <button type="button" className={recovery.olderCopies ? 'reader-control' : 'button'} id="recovery-open-folder" onClick={onOpenFolder}>Open folder</button>
          <button type="button" className="reader-control" id="recovery-bring-backup" onClick={() => bringBackBackup()}>Restore a backup&#8230;</button>
          <button type="button" className="reader-control" id="recovery-start-empty" onClick={() => setConfirming(true)}>
            Start a new empty library
          </button>
          <button type="button" className="reader-control" id="recovery-check-again" onClick={onCheckAgain}>Check again</button>
        </div>
      ) : (
        <div className="fatal-actions" role="group" aria-label="Confirm starting a new empty library">
          <p className="fatal-text" id="recovery-confirm">
            The damaged files will be kept in a dated folder, but the shelf will start empty. This cannot be undone.
          </p>
          <button type="button" className="button" id="recovery-confirm-empty" disabled={busy} onClick={() => void run(onStartEmpty)}>
            {busy ? 'Starting…' : 'Yes, start empty'}
          </button>
          <button type="button" className="reader-control" disabled={busy} onClick={() => setConfirming(false)}>
            Cancel
          </button>
        </div>
      )}
      {error && <p className="fatal-text" role="alert" id="recovery-error">{error}</p>}
      {older && !confirming && <LibraryCopyList />}
    </div>
  )
}
