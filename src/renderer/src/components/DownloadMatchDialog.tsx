import { useEffect, useState } from 'react'
import type { DownloadMatchRequest } from '../state/library'
import { plural } from './common'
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
  const choice = (id: string, title: string, testId: string, detail?: string) => (
    <button
      key={id}
      type="button"
      className="set-choice"
      aria-pressed={selected === id}
      data-testid={testId}
      onClick={() => setSelected(id)}
    >
      <span><b dir="auto">{title}</b>{detail && <small>{detail}</small>}</span>
    </button>
  )
  return (
    <Modal open={!!request} onClose={() => onChoose(null)} labelledBy="download-match-title" id="download-match-dialog">
      <DialogHead id="download-match-title" title="Which series is this?" onClose={() => onChoose(null)} />
      {request && (
        <>
          <p className="dialog-note">
            <strong dir="auto">{request.name}</strong>, {plural(request.chapterCount, 'chapter')}. {request.similar
              ? 'Your library has a series with a similar name. Is it the same series?'
              : 'More than one series in your library is called that.'}
          </p>
          {request.inside && (
            <p className="dialog-note" data-testid="download-match-inside">
              A new series will use the chapters inside <strong dir="auto">{request.inside}</strong>.
            </p>
          )}
          <div className="set-choices" role="group" aria-label={`Library series for ${request.name}`}>
            {request.similar && choice(NEW, 'A new series', 'download-match-new')}
            {request.candidates.map((candidate) => choice(candidate.id, candidate.title, 'download-match-choice', candidate.rootPath))}
            {!request.similar && choice(NEW, 'A new series', 'download-match-new')}
          </div>
          <div className="settings-actions">
            <button type="button" className="button" disabled={!selected} data-testid="download-match-confirm"
              onClick={() => selected && onChoose(selected)}>
              {chosen ? <>Add to <bdi>{chosen.title}</bdi></> : 'Add as a new series'}
            </button>
          </div>
        </>
      )}
    </Modal>
  )
}
