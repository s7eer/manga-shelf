import { useEffect, useState } from 'react'
import type { DownloadMatchRequest } from '../state/library'
import { DialogHead, Modal } from './Dialogs'

/**
 * Asked once when a downloaded series name could mean more than one library
 * series. The choice is remembered as a download mapping, so the question does
 * not come back for the next chapter.
 */
export function DownloadMatchDialog({ request, onChoose }: { request: DownloadMatchRequest | null; onChoose(choice: string | 'new' | null): void }) {
  const [selected, setSelected] = useState<string | null>(null)

  useEffect(() => {
    setSelected(request?.candidates[0]?.id ?? null)
  }, [request])

  return (
    <Modal open={!!request} onClose={() => onChoose(null)} labelledBy="download-match-title" id="download-match-dialog">
      <DialogHead id="download-match-title" title="Which series is this?" onClose={() => onChoose(null)} />
      {request && (
        <>
          <p className="dialog-note">
            The download folder has a series called <strong>{request.name}</strong>, and more than one series in your library could be it.
            Choose the right one once; Manga Shelf remembers it for new chapters.
          </p>
          <div className="download-match-list" role="radiogroup" aria-label={`Library series for ${request.name}`}>
            {request.candidates.map((candidate) => (
              <button
                key={candidate.id}
                type="button"
                className={`reader-control download-match-choice${selected === candidate.id ? ' is-chosen' : ''}`}
                aria-pressed={selected === candidate.id}
                data-testid="download-match-choice"
                onClick={() => setSelected(candidate.id)}
              >
                <strong>{candidate.title}</strong>
                <span className="micro folder-path" title={candidate.rootPath}>{candidate.rootPath}</span>
              </button>
            ))}
          </div>
          <p className="micro">
            {request.chapterCount === 1 ? '1 complete chapter is waiting.' : `${request.chapterCount} complete chapters are waiting.`}
          </p>
          <div className="settings-actions">
            <button type="button" className="button" disabled={!selected} data-testid="download-match-confirm"
              onClick={() => selected && onChoose(selected)}>
              Add to this series
            </button>
            <button type="button" className="reader-control" data-testid="download-match-new" onClick={() => onChoose('new')}>
              Add as a new series
            </button>
          </div>
        </>
      )}
    </Modal>
  )
}
