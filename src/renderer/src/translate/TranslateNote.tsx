import { ClaudeSetup } from './ClaudeSetup'
import type { TranslationControls } from './useTranslation'

/** The small panel above the Translate button: how it is going, what went wrong, or how to set it up. */
export function TranslateNote({ translation: t }: { translation: TranslationControls }) {
  if (!t.note) return null
  const working = t.note === 'working'
  return (
    <div className="translate-note" id="translate-note" data-note={t.note} role={t.note === 'failed' ? 'alert' : 'status'}>
      {working && <>
        <p><strong>Translating into Arabic</strong></p>
        <p>{t.donePages ? `${t.donePages} of ${t.pageCount} pages are ready.` : 'Pages appear as they are ready. You can keep reading.'}</p>
        <span className="translate-progress" aria-hidden="true"><span style={{ width: `${t.pageCount ? Math.max(4, (t.donePages / t.pageCount) * 100) : 4}%` }} /></span>
      </>}
      {t.note === 'busy' && <p>Another chapter is still being translated. This one can start when it is done.</p>}
      {t.note === 'failed' && <p>{t.message}</p>}
      {t.note === 'setup' && t.setup && <>
        <p><strong>{t.setup === 'not-installed' ? 'Translation needs Claude Code' : 'Claude Code is not signed in'}</strong></p>
        <ClaudeSetup state={t.setup} />
      </>}
      <div className="translate-actions">
        {working && <button type="button" className="reader-control small" id="translate-stop" onClick={t.stop}>Stop</button>}
        {t.note === 'failed' && <button type="button" className="reader-control small" onClick={t.recheck}>Try again</button>}
        {t.note === 'setup' && <button type="button" className="reader-control small" id="translate-recheck" onClick={t.recheck}>Check again</button>}
        <button type="button" className="reader-control small" onClick={t.dismiss}>{working ? 'Hide' : 'Close'}</button>
      </div>
    </div>
  )
}
