import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from 'react'
import { languageOf, type LanguageId } from '../../../shared/languages/index'
import type { KnownName } from '../../../shared/translate'
import { presentError } from '../../../shared/errors'
import { fold } from '../novel/search'
import { hasBackend } from '../state/library'
import { translationStore } from '../translate/store'
import { translatedMarks } from '../translation-files/translated-marks'
import { Icon } from './icons'

/** A long novel has hundreds of names. More than this at once say nothing: a few letters find one sooner. */
const MOST_SHOWN = 60
const SEARCH_FROM = 12

/**
 * The names of a work and how translations write them in the reader's language, on the page of a manga and of a novel alike.
 * A name that is corrected here is written that way from then on, and also in the chapters that were translated
 * before. A story that is read as both has one book (main/stories.ts).
 */
export function NamesBook({ work }: { work: string }) {
  const [book, setBook] = useState<{ language: LanguageId; names: KnownName[] } | null>(null)
  const [error, setError] = useState('')
  const [adding, setAdding] = useState(false)
  const [query, setQuery] = useState('')
  // A translation out of a file brings names, and one that is taken out takes them along.
  const version = useSyncExternalStore(translatedMarks.subscribe, translatedMarks.version)
  const language = useSyncExternalStore(translationStore.subscribe, translationStore.language)
  const row = languageOf(language)
  useEffect(() => { void translationStore.loadPrefs() }, [])
  useEffect(() => {
    if (!hasBackend()) return
    let gone = false
    void window.mangaShelf.getWorkNames(work, language).then((list) => { if (!gone) setBook({ language, names: list }) }).catch(() => {})
    return () => { gone = true }
  }, [work, version, language])
  /** The names of the language that is chosen now; none while the book of another language is still there. */
  const names = book?.language === language ? book.names : null
  const found = useMemo(() => {
    const wanted = fold(query).trim()
    return (names ?? []).filter(({ name, written }) => !wanted || fold(name).includes(wanted) || fold(written).includes(wanted))
  }, [names, query])

  const save = useCallback(async (name: string, written: string | null): Promise<boolean> => {
    const of = language
    setError('')
    try {
      const list = await window.mangaShelf.setWorkName(work, name, written, of)
      setBook({ language: of, names: list })
      translationStore.namesChanged()
      return true
    } catch (cause) {
      setError(presentError(cause).message)
      return false
    }
  }, [work, language])

  // Nothing was translated yet: there is nothing to show, and nothing to explain.
  if (!names?.length && !adding) return null
  return (
    <section className="section" aria-labelledby="names-title" data-testid="names-book">
      <div className="section-top">
        <h3 id="names-title">Names in {row.name}</h3>
        {names && names.length > SEARCH_FROM && (
          <label className="field novel-search">
            <Icon name="find" size={18} />
            <input type="search" dir="auto" value={query} placeholder={`Find in ${names.length} names`} aria-label="Find a name" data-testid="name-search" onChange={(event) => setQuery(event.target.value)} />
          </label>
        )}
        <button type="button" className="reader-control small" onClick={() => setAdding((on) => !on)} aria-expanded={adding}>{adding ? 'Close' : 'Add a name'}</button>
      </div>
      <p className="micro" data-testid="names-why">Every translation of this series writes them this way. Change one here and it changes in all its chapters.</p>
      {error && <p className="dialog-error" role="alert">{error}</p>}
      {adding && <NewName language={language} onSave={async (name, written) => { if (await save(name, written)) setAdding(false) }} />}
      <ul className="novel-names">
        {found.slice(0, MOST_SHOWN).map((entry) => <NameRow key={entry.name} entry={entry} language={language} onSave={save} />)}
      </ul>
      {query.trim() && !found.length && <p className="micro" role="status">No name has these letters.</p>}
      {found.length > MOST_SHOWN && <p className="micro novel-names-rest">The first {MOST_SHOWN} of {found.length} are shown.</p>}
    </section>
  )
}

function NameRow({ entry, language, onSave }: { entry: KnownName; language: LanguageId; onSave(name: string, written: string | null): Promise<boolean> }) {
  const row = languageOf(language)
  const [text, setText] = useState(entry.written)
  /** Somebody has typed here: an answer on its way must not write over it. */
  const typed = useRef(false)
  useEffect(() => { if (!typed.current) setText(entry.written) }, [entry.written])
  const save = (): void => {
    const wanted = text.trim()
    typed.current = false
    if (!wanted) setText(entry.written)
    else if (wanted !== entry.written) void onSave(entry.name, wanted).then((done) => { if (!done && !typed.current) setText(entry.written) })
  }
  return (
    <li className="novel-name">
      <bdi>{entry.name}</bdi>
      <input type="text" dir={row.direction} lang={row.id} maxLength={60} value={text} aria-label={`${entry.name} in ${row.name}`} spellCheck={false}
        onChange={(event) => { typed.current = true; setText(event.target.value) }} onBlur={save}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
          // Escape takes the change back and does not leave the page.
          if (event.key === 'Escape') { typed.current = false; event.preventDefault(); setText(entry.written) }
        }} />
      <button type="button" className="bookmark-remove" aria-label={`Remove ${entry.name}`} title="Remove this name" onClick={() => void onSave(entry.name, null)}>&#215;</button>
    </li>
  )
}

function NewName({ language, onSave }: { language: LanguageId; onSave(name: string, written: string): Promise<void> }) {
  const row = languageOf(language)
  const [name, setName] = useState('')
  const [written, setWritten] = useState('')
  const submit = (event: FormEvent): void => { event.preventDefault(); void onSave(name.trim(), written.trim()) }
  return (
    <form className="novel-name is-new" onSubmit={submit}>
      <input type="text" dir="auto" maxLength={60} value={name} placeholder="Name in the original language" aria-label="Name in the original language" autoFocus onChange={(event) => setName(event.target.value)} />
      <input type="text" dir={row.direction} lang={row.id} maxLength={60} value={written} placeholder={row.inItself} aria-label={`The name in ${row.name}`} onChange={(event) => setWritten(event.target.value)} />
      <button type="submit" className="reader-control small" disabled={!name.trim() || !written.trim()}>Add</button>
    </form>
  )
}
