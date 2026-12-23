import { useCallback, useEffect, useState } from 'react'
import { TRANSLATOR_NAMES, type TranslatorId, type TranslatorStatus } from '../../../shared/translate'
import { hasBackend } from '../state/library'
import { TranslatorPicker } from './TranslatorPicker'
import { PROGRAMS, TranslatorSetup } from './TranslatorSetup'

const says = ({ chosen, states }: TranslatorStatus): string => {
  const { program } = PROGRAMS[chosen]
  if (states[chosen] === 'ready') return `Ready. The Translate button in the reader uses your ${TRANSLATOR_NAMES[chosen]} plan.`
  return states[chosen] === 'signed-out' ? `${program} is installed but not signed in.` : `${program} is not installed on this computer.`
}

/** Settings: which AI translates, is it ready on this computer, and what is missing. */
export function TranslateSettings({ open }: { open: boolean }) {
  const [status, setStatus] = useState<TranslatorStatus | null>(null)
  const [failed, setFailed] = useState(false)
  const check = useCallback(() => {
    if (!hasBackend()) return
    setStatus(null)
    setFailed(false)
    void window.mangaShelf.getTranslatorStatus().then(setStatus).catch(() => setFailed(true))
  }, [])
  useEffect(() => { if (open) check() }, [open, check])
  const choose = (id: TranslatorId): void => {
    void window.mangaShelf.chooseTranslator(id).then(() => setStatus((now) => now && { ...now, chosen: id })).catch(() => setFailed(true))
  }
  return (
    <div className="add-label" data-testid="translate-settings">
      <span>Translation into Arabic</span>
      <TranslatorPicker status={status} onChoose={choose} />
      <div className="translate-check">
        <button type="button" className="reader-control small" disabled={(!status && !failed) || !hasBackend()} onClick={check}>Check again</button>
        <span className="micro" data-testid="translator-state" role="status">{failed ? 'This could not be checked.' : status ? says(status) : 'Checking…'}</span>
      </div>
      {status && status.states[status.chosen] !== 'ready' && <TranslatorSetup translator={status.chosen} state={status.states[status.chosen]} />}
      <span className="micro">Pages you choose to translate are sent to the one you pick, through your own account, and count towards your own usage. It never changes to the other by itself. Translations are kept on this computer; your manga files are never changed.</span>
    </div>
  )
}
