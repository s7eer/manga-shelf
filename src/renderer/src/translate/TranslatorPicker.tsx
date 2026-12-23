import { TRANSLATORS, TRANSLATOR_NAMES, type TranslatorId, type TranslatorStatus } from '../../../shared/translate'

const SHORT = { ready: 'ready', 'signed-out': 'not signed in', 'not-installed': 'not installed' } as const

/** Which AI translates: Claude or ChatGPT, and how each stands on this computer. */
export function TranslatorPicker({ status, disabled, onChoose }: { status: TranslatorStatus | null; disabled?: boolean; onChoose: (id: TranslatorId) => void }) {
  return (
    <div className="translator-picker" role="group" aria-label="Translate with">
      {TRANSLATORS.map((id) => (
        <button key={id} type="button" className="reader-control small" data-testid={`translator-${id}`} data-state={status?.states[id]}
          aria-pressed={status?.chosen === id} disabled={disabled || !status} onClick={() => onChoose(id)}>
          <span>{TRANSLATOR_NAMES[id]}<small>{status ? SHORT[status.states[id]] : 'checking'}</small></span>
        </button>
      ))}
    </div>
  )
}
