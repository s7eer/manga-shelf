import { languageOf } from '../../../shared/languages/index'
import { TRANSLATOR_NAMES } from '../../../shared/translate'
import { wishFor } from '../translation-files/wishes'
import { TranslatorPicker } from './TranslatorPicker'
import { PROGRAMS, TranslatorSetup } from './TranslatorSetup'
import type { TranslationControls } from './useTranslation'

/** The small panel above the Translate button: how it is going, what went wrong, or how to set it up. */
export function TranslateNote({ translation: t }: { translation: TranslationControls }) {
  if (!t.note) return null
  const working = t.note === 'working'
  const chosen = t.status?.chosen ?? 'claude'
  const state = t.status?.states[chosen] ?? 'not-installed'
  const target = languageOf(t.language).name
  return (
    <div className="translate-note" id="translate-note" data-note={t.note} role={t.note === 'failed' ? 'alert' : 'status'}>
      {working && <>
        <p><strong>Translating into {target}</strong></p>
        <p>{t.progress ?? (t.donePages ? `${t.donePages} of ${t.pageCount} pages are ready.` : 'Pages appear as they are ready.')}</p>
        <span className="translate-progress" aria-hidden="true"><span style={{ width: `${t.pageCount ? Math.max(4, (t.donePages / t.pageCount) * 100) : 4}%` }} /></span>
      </>}
      {t.note === 'already' && <>
        <p><strong>This chapter seems to be in {target} already</strong></p>
        <p>It would still count toward your usage.</p>
      </>}
      {t.note === 'busy' && <p>Another chapter is still being translated. This one can start when it is done.</p>}
      {t.note === 'failed' && <p>{t.message}{t.limited && t.donePages > 0 && ' What is already translated is kept.'}</p>}
      {t.note === 'failed' && t.limited && t.status && <>
        <p>You can wait, or switch to the other one:</p>
        <TranslatorPicker status={t.status} onChoose={t.choose} />
      </>}
      {t.note === 'setup' && <>
        <p><strong>{state === 'ready' ? `Translate with ${TRANSLATOR_NAMES[chosen]}` : state === 'not-installed' ? `Translating with ${TRANSLATOR_NAMES[chosen]} needs ${PROGRAMS[chosen].program}` : `${PROGRAMS[chosen].program} is not signed in`}</strong></p>
        <TranslatorPicker status={t.status} onChoose={t.choose} />
        {state !== 'ready' && <TranslatorSetup translator={chosen} state={state} />}
      </>}
      <div className="translate-actions">
        {working && <button type="button" className="reader-control small" id="translate-stop" onClick={t.stop}>Stop</button>}
        {t.note === 'already' && <button type="button" className="reader-control small" id="translate-anyway" onClick={t.anyway}>Translate anyway</button>}
        {t.note === 'failed' && <button type="button" className="reader-control small" onClick={t.recheck}>Try again</button>}
        {t.note === 'setup' && <button type="button" className="reader-control small" id="translate-recheck" onClick={t.recheck}>{state === 'ready' ? 'Translate' : 'Check again'}</button>}
        {t.note === 'setup' && <button type="button" className="reader-control small" id="translate-from-file" onClick={() => { t.dismiss(); wishFor({}) }}>Open translation…</button>}
        <button type="button" className="reader-control small" onClick={t.dismiss}>{working ? 'Hide' : 'Close'}</button>
      </div>
    </div>
  )
}
