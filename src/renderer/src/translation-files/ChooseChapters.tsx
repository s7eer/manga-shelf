/** Which of the translated chapters of a work go into one file. */
import { useEffect, useRef, useState } from 'react'
import { plural } from '../components/common'
import type { Work } from './compare'
import { save } from './menu'
import type { Translated } from './wishes'

export function ChooseChapters({ work, translated, onDone }: { work: Work; translated: readonly Translated[]; onDone(): void }) {
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set())
  /** How many of them were looked at, while they are saved. */
  const [done, setDone] = useState<number | null>(null)
  /** Whoever closes the window has changed their mind. */
  const isOpen = useRef(true)
  useEffect(() => { isOpen.current = true; return () => { isOpen.current = false } }, [])
  const wanted = translated.filter(({ chapter }) => !left.has(chapter.key))
  const start = async (): Promise<void> => {
    setDone(0)
    const isSaved = await save(work, wanted, (now) => { setDone(now); return isOpen.current })
    if (!isOpen.current) return
    if (isSaved) onDone()
    else setDone(null)
  }
  return (
    <form onSubmit={(event) => { event.preventDefault(); void start() }}>
      <div className="translation-choose">
        <p className="micro"><bdi>{work.title}</bdi></p>
        <button type="button" className="link-button" disabled={done !== null} data-testid="translation-all"
          onClick={() => setLeft(new Set(wanted.length ? translated.map(({ chapter }) => chapter.key) : []))}>{wanted.length ? 'Select none' : 'Select all'}</button>
      </div>
      <fieldset className="add-works" disabled={done !== null}>
        <legend className="sr-only">Chapters</legend>
        {translated.map(({ chapter, part }) => (
          <label key={chapter.key} className="check">
            <input type="checkbox" checked={!left.has(chapter.key)} onChange={() => setLeft((old) => { const next = new Set(old); if (!next.delete(chapter.key)) next.add(chapter.key); return next })} />
            <bdi>{chapter.label}</bdi>
            {part && <span className="micro">{part}</span>}
          </label>
        ))}
      </fieldset>
      <button type="submit" className="button" data-first-focus disabled={!wanted.length || done !== null}>
        {done === null ? `Save ${plural(wanted.length, 'chapter')}` : `Saving ${done} of ${wanted.length}`}
      </button>
    </form>
  )
}
