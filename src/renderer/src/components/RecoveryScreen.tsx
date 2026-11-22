import { useState } from 'react'
import type { LibraryRecoveryInfo } from '../../../shared/types'

/**
 * Blocking screen shown when main and every backup failed validation. The
 * shelf is never shown as an editable empty library; starting over requires a
 * second, explicit confirmation.
 */
export function RecoveryScreen({
  recovery,
  onOpenFolder,
  onStartEmpty,
  onCheckAgain
}: {
  recovery: LibraryRecoveryInfo
  onOpenFolder: () => void
  onStartEmpty: () => Promise<void>
  onCheckAgain: () => void
}) {
  const [confirming, setConfirming] = useState(false)
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const start = async () => {
    setStarting(true)
    setError(null)
    try {
      await onStartEmpty()
    } catch (failure) {
      setError(failure instanceof Error && failure.message ? failure.message : 'The new library could not be started.')
      setStarting(false)
    }
  }

  return (
    <div className="fatal-screen" role="alert" id="library-recovery">
      <p className="eyebrow">Manga Shelf</p>
      <h1 className="section-title">We couldn’t open your library</h1>
      <p className="fatal-text">{recovery.message}</p>
      <p className="fatal-text">Nothing has been deleted. Open the folder to inspect the files before you decide.</p>
      {!confirming ? (
        <div className="fatal-actions">
          <button type="button" className="button" id="recovery-open-folder" onClick={onOpenFolder}>Open folder</button>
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
          <button type="button" className="button" id="recovery-confirm-empty" disabled={starting} onClick={() => void start()}>
            {starting ? 'Starting…' : 'Yes, start empty'}
          </button>
          <button type="button" className="reader-control" disabled={starting} onClick={() => setConfirming(false)}>
            Cancel
          </button>
        </div>
      )}
      {error && <p className="fatal-text" role="alert" id="recovery-error">{error}</p>}
    </div>
  )
}
