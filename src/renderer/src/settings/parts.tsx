import { useCallback, useState, type ReactNode } from 'react'
import { presentError } from '../../../shared/errors'

/** The pieces every settings section is made of. */

/** One setting: its name and what it does, with the control beside it or below. */
export function Item({ title, text, side, children, testId }: { title: string; text?: ReactNode; side?: ReactNode; children?: ReactNode; testId?: string }) {
  return (
    <div className="set-item" data-testid={testId}>
      <div className="set-row">
        <div className="set-words">
          <h3>{title}</h3>
          {text && <p>{text}</p>}
        </div>
        {side && <div className="set-side">{side}</div>}
      </div>
      {children}
    </div>
  )
}

/** An on/off setting. The whole row is its label. It moves at once, and back if it could not be saved. */
export function SwitchItem({ title, text, checked, disabled, onChange, testId, children }: {
  title: string; text?: ReactNode; checked: boolean; disabled?: boolean; onChange: (on: boolean) => Promise<void>; testId?: string; children?: ReactNode
}) {
  const [wanted, setWanted] = useState<boolean | null>(null)
  return (
    <div className="set-item">
      <label className="set-row">
        <span className="set-words">
          <span className="set-name">{title}</span>
          {text && <span className="set-text">{text}</span>}
        </span>
        <input type="checkbox" role="switch" className="switch" checked={wanted ?? checked} disabled={disabled && wanted === null}
          onChange={(event) => {
            setWanted(event.target.checked)
            void onChange(event.target.checked).finally(() => setWanted(null))
          }} data-testid={testId} />
      </label>
      {children}
    </div>
  )
}

export interface Choice<T extends string> {
  id: T
  name: string
  text?: ReactNode
  /** Shown at the end of the row: an example of the choice. */
  sample?: ReactNode
  testId?: string
  /** For tests and styles. */
  state?: string
}

/** One of several, as plates that say what each means. */
export function Choices<T extends string>({ label, choices, value, onChoose, columns = 1, disabled }: {
  label: string; choices: Choice<T>[]; value: T | null; onChoose: (id: T) => void; columns?: 1 | 2; disabled?: boolean
}) {
  return (
    <div className={`set-choices${columns === 2 ? ' is-two' : ''}`} role="group" aria-label={label}>
      {choices.map(({ id, name, text, sample, testId, state }) => (
        <button key={id} type="button" className="set-choice" aria-pressed={value === id} disabled={disabled}
          data-testid={testId} data-state={state} onClick={() => onChoose(id)}>
          <span><b>{name}</b>{text && <small>{text}</small>}</span>
          {sample}
        </button>
      ))}
    </div>
  )
}

/** Runs a change, shows that it is being saved, and says when it could not be. */
export function useSaving(): { saving: boolean; error: string; save: (work: () => Promise<void>) => Promise<void> } {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const save = useCallback(async (work: () => Promise<void>) => {
    setSaving(true)
    setError('')
    try {
      await work()
    } catch (cause) {
      setError(presentError(cause).message)
    } finally {
      setSaving(false)
    }
  }, [])
  return { saving, error, save }
}

export const SaveError = ({ error }: { error: string }) => (error ? <p className="dialog-error" role="alert">{error}</p> : null)
