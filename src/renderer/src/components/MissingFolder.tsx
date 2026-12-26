import type { Series } from '../../../shared/types'
import { useMoveWork } from '../library/useMoveWork'
import { MoveQuestion } from './MoveQuestion'

/**
 * Shown on the page of a work when its folder has moved, the USB drive is unplugged
 * or a network share is offline. Home says it once for all of them (library/AwayWorks.tsx).
 */
export function MissingFolder({ series }: { series: Series }) {
  const move = useMoveWork(series)
  return (
    <div className="missing-folder" role="status" data-testid="missing-folder">
      <p className="missing-folder-text">
        <strong>Folder not found</strong> — reconnect the drive or choose the folder again.
      </p>
      {move.asked ? <MoveQuestion series={series} move={move} /> : (
        <div className="missing-folder-actions">
          <button
            type="button"
            className="reader-control small"
            data-testid="missing-folder-choose"
            aria-label={`Choose the folder for ${series.title}`}
            onClick={() => void move.choose()}
            disabled={move.busy}
          >
            {move.busy ? 'Scanning…' : 'Choose folder…'}
          </button>
          {move.error && <span className="dialog-error">{move.error}</span>}
        </div>
      )}
    </div>
  )
}
