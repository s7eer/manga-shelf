import { useCallback, useEffect, useState } from 'react'
import type { TranslatorState } from '../../../shared/translate'
import { hasBackend } from '../state/library'
import { ClaudeSetup } from './ClaudeSetup'

const SAYS: Record<TranslatorState, string> = {
  ready: 'Ready. The Translate button in the reader uses your Claude Code.',
  'signed-out': 'Claude Code is installed but not signed in.',
  'not-installed': 'Claude Code is not installed on this computer.'
}

/** Settings: is translation ready on this computer, and what is missing. */
export function TranslateSettings({ open }: { open: boolean }) {
  const [state, setState] = useState<TranslatorState | null>(null)
  const check = useCallback(() => {
    if (!hasBackend()) return
    setState(null)
    void window.mangaShelf.getTranslatorState().then(setState).catch(() => setState('not-installed'))
  }, [])
  useEffect(() => { if (open) check() }, [open, check])
  return (
    <div className="add-label" data-testid="translate-settings">
      <span>Translation into Arabic</span>
      <div className="folder-row">
        <button type="button" className="reader-control" disabled={!state || !hasBackend()} onClick={check}>Check again</button>
        <span className="folder-path" data-testid="translator-state" role="status">{state ? SAYS[state] : 'Checking…'}</span>
      </div>
      {state && state !== 'ready' && <ClaudeSetup state={state} />}
      <span className="micro">Pages you choose to translate are sent to Claude through your own account and count towards your own usage. Translations are kept on this computer; your manga files are never changed.</span>
    </div>
  )
}
