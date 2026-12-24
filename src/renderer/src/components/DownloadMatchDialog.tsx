import { useEffect, useState } from 'react'
import type { DownloadMatchRequest } from '../state/library'
import { DialogHead, Modal } from './Dialogs'

/** The answer that makes a work of its own. */
const NEW = 'new'

/**
 * Asked once when a downloaded work is called like a series in the library, or
 * only almost. Nothing is added before the answer: a wrong guess would pour one
 * work's chapters into another. The answer is remembered for the next chapters.
 */
export function DownloadMatchDialog({ request, onChoose }: { request: DownloadMatchRequest | null; onChoose(choice: string | 'new' | null): void }) {
  const [selected, setSelected] = useState<string | null>(null)

  // Only alike is most often another work; the very same name twice is most often one of the two.
  useEffect(() => {
    setSelected(request ? (request.similar ? NEW : request.candidates[0]?.id ?? NEW) : null)
  }, [request])

  const chosen = request?.candidates.find((candidate) => candidate.id === selected)
  const choice = (id: string, title: string, detail: string, testId: string) => (
    <button
      key={id}
      type="button"
      className={`reader-control download-match-choice${selected === id ? ' is-chosen' : ''}`}
      aria-pressed={selected === id}
      data-testid={testId}
      onClick={() => setSelected(id)}
    >
      <strong dir="auto">{title}</strong>
      <span className="micro folder-path" title={detail}>{detail}</span>
    </button>
  )
  return (
    <Modal open={!!request} onClose={() => onChoose(null)} labelledBy="download-match-title" id="download-match-dialog">
      <DialogHead id="download-match-title" title="Which series is this?" onClose={() => onChoose(null)} />
      {request && (
        <>
          <p className="dialog-note">
            The download folder has <strong dir="auto">{request.name}</strong>, and {request.similar
              ? 'your library has a series with a similar name. Is it the same work?'
              : 'more than one series in your library is called that.'} Manga Shelf remembers your answer for its next chapters.
          </p>
          {request.inside && (
            <p className="dialog-note" data-testid="download-match-inside">
              Some of its chapters are in <strong dir="auto">{request.inside}</strong> now. If it is a new work, they move out, with what you read of them.
            </p>
          )}
          <div className="download-match-list" role="group" aria-label={`Library series for ${request.name}`}>
            {request.similar && choice(NEW, 'A new work', 'It gets a place of its own in your library', 'download-match-new')}
            {request.candidates.map((candidate) => choice(candidate.id, candidate.title, candidate.rootPath, 'download-match-choice'))}
            {!request.similar && choice(NEW, 'A new work', 'It gets a place of its own in your library', 'download-match-new')}
          </div>
          <p className="micro">
            {request.chapterCount === 1 ? '1 complete chapter is waiting.' : `${request.chapterCount} complete chapters are waiting.`}
          </p>
          <div className="settings-actions">
            <button type="button" className="button" disabled={!selected} data-testid="download-match-confirm"
              onClick={() => selected && onChoose(selected)}>
              {chosen ? <>Add to <bdi>{chosen.title}</bdi></> : 'Add as a new work'}
            </button>
          </div>
        </>
      )}
    </Modal>
  )
}
