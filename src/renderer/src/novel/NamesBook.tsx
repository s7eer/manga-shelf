import { useCallback, useEffect, useState, type FormEvent } from 'react'
import type { KnownName } from '../../../shared/translate'
import { presentError } from '../../../shared/errors'
import { hasBackend } from '../state/library'

/**
 * The names of a work and how translations write them in Arabic. A name that is
 * corrected here is written that way from then on, and also in the chapters that
 * were translated before. Its manga and its novel share the book.
 */
export function NamesBook({ work }: { work: string }) {
  const [names, setNames] = useState<KnownName[] | null>(null)
  const [error, setError] = useState('')
  const [adding, setAdding] = useState(false)

  useEffect(() => {
    if (!hasBackend()) return
    let gone = false
    void window.mangaShelf.getWorkNames(work).then((list) => { if (!gone) setNames(list) }).catch(() => {})
    return () => { gone = true }
  }, [work])

  const save = useCallback(async (name: string, arabic: string | null): Promise<boolean> => {
    setError('')
    try {
      setNames(await window.mangaShelf.setWorkName(work, name, arabic))
      return true
    } catch (cause) {
      setError(presentError(cause).message)
      return false
    }
  }, [work])

  // Nothing was translated yet: there is nothing to show, and nothing to explain.
  if (!names?.length && !adding) return null
  return (
    <section className="section" aria-labelledby="names-title" data-testid="names-book">
      <div className="section-top">
        <h3 id="names-title">Names in Arabic</h3>
        <button type="button" className="reader-control small" onClick={() => setAdding((on) => !on)} aria-expanded={adding}>{adding ? 'Close' : 'Add a name'}</button>
      </div>
      <p className="novel-names-note">Translations write these names this way. Correct one, and it is corrected in every chapter.</p>
      {error && <p className="dialog-error" role="alert">{error}</p>}
      {adding && <NewName onSave={async (name, arabic) => { if (await save(name, arabic)) setAdding(false) }} />}
      <ul className="novel-names">
        {names?.map((entry) => <NameRow key={entry.name} entry={entry} onSave={save} />)}
      </ul>
    </section>
  )
}

function NameRow({ entry, onSave }: { entry: KnownName; onSave(name: string, arabic: string | null): Promise<boolean> }) {
  const [text, setText] = useState(entry.arabic)
  useEffect(() => setText(entry.arabic), [entry.arabic])
  const save = (): void => {
    const wanted = text.trim()
    if (!wanted) setText(entry.arabic)
    else if (wanted !== entry.arabic) void onSave(entry.name, wanted).then((done) => { if (!done) setText(entry.arabic) })
  }
  return (
    <li className="novel-name">
      <bdi>{entry.name}</bdi>
      <input type="text" dir="rtl" lang="ar" maxLength={60} value={text} aria-label={`${entry.name} in Arabic`} spellCheck={false}
        onChange={(event) => setText(event.target.value)} onBlur={save}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
          // Escape takes the change back and does not leave the page.
          if (event.key === 'Escape') { event.preventDefault(); setText(entry.arabic) }
        }} />
      <button type="button" className="bookmark-remove" aria-label={`Forget ${entry.name}`} title="Forget this name" onClick={() => void onSave(entry.name, null)}>&#215;</button>
    </li>
  )
}

function NewName({ onSave }: { onSave(name: string, arabic: string): Promise<void> }) {
  const [name, setName] = useState('')
  const [arabic, setArabic] = useState('')
  const submit = (event: FormEvent): void => { event.preventDefault(); void onSave(name.trim(), arabic.trim()) }
  return (
    <form className="novel-name is-new" onSubmit={submit}>
      <input type="text" dir="auto" maxLength={60} value={name} placeholder="As it is in the book" aria-label="The name as it is in the book" autoFocus onChange={(event) => setName(event.target.value)} />
      <input type="text" dir="rtl" lang="ar" maxLength={60} value={arabic} placeholder="بالعربية" aria-label="The name in Arabic" onChange={(event) => setArabic(event.target.value)} />
      <button type="submit" className="reader-control small" disabled={!name.trim() || !arabic.trim()}>Add</button>
    </form>
  )
}
