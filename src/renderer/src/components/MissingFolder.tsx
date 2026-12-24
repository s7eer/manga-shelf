import { useState } from 'react'
import type { Series } from '../../../shared/types'
import { presentError } from '../../../shared/errors'
import { hasBackend, useLibrary } from '../state/library'
import { scanWork } from '../state/scan-work'

/**
 * Shown on a series card, its shelf and its detail page when the folder has
 * moved, the USB drive is unplugged or a network share is offline.
 */
export function MissingFolder({ series, compact = false }: { series: Series; compact?: boolean }) {
  const { relocateSeries } = useLibrary()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const choose = async () => {
    if (!hasBackend()) return
    setError('')
    try {
      const path = await window.mangaShelf.pickFolder()
      if (!path) return
      setBusy(true)
      const scan = await scanWork(series, undefined, path)
      if (!scan.chapters.length) {
        setError('No chapters were found in that folder.')
        return
      }
      relocateSeries(series.id, scan)
    } catch (cause) {
      setError(presentError(cause).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={`missing-folder${compact ? ' is-compact' : ''}`} role="status" data-testid="missing-folder">
      <p className="missing-folder-text">
        <strong>Folder not found</strong> — reconnect the drive or choose the folder again.
      </p>
      <div className="missing-folder-actions">
        <button
          type="button"
          className="reader-control small"
          data-testid="missing-folder-choose"
          aria-label={`Choose the folder for ${series.title}`}
          onClick={() => void choose()}
          disabled={busy}
        >
          {busy ? 'Scanning…' : 'Choose folder…'}
        </button>
        {error && <span className="dialog-error">{error}</span>}
      </div>
    </div>
  )
}
