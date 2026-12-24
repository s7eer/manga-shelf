import type { Series } from '../../../shared/types'
import type { MoveWork } from '../library/useMoveWork'

/** The chosen folder does not look like the work's: what speaks against it, and whether to read the work from there all the same. */
export function MoveQuestion({ series, move }: { series: Series; move: MoveWork }) {
  if (!move.asked) return null
  const { ofWork, called, found } = move.asked.doubts
  const what = ofWork ? `This is the folder of “${ofWork}”` : called ? `This folder is called “${called}”` : 'This folder'
  const holds = found && `holds ${found.there || 'none'} of the ${found.of} chapters of “${series.title}”`
  return (
    <div className="missing-folder-actions" role="alert" data-testid="move-question">
      <p className="missing-folder-text">
        {ofWork || called ? <>{what}{holds && <>, and it {holds}</>}.</> : <>{what} {holds}.</>} Read “{series.title}” from there?
      </p>
      <button type="button" className="reader-control small" data-testid="move-accept" onClick={move.accept}>Use this folder</button>
      <button type="button" className="reader-control small" data-testid="move-again" onClick={() => void move.choose()}>Choose another…</button>
    </div>
  )
}
