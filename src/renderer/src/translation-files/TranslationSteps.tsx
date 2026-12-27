/** What the window of translation files shows (TranslationFiles.tsx): a look that takes a while, a question, and what came of it. */
import { useMemo, useState, type ReactNode } from 'react'
import { isOfText } from '../../../shared/novel'
import type { FileProblem, TranslationFile } from '../../../shared/translation-file'
import { plural } from '../components/common'
import { findWorks } from '../library/find-works'
import { namesOf } from '../library/work-facts'
import type { Route } from '../state/nav'
import type { Addition, Misfit, Work } from './compare'
import { isClash, type Outcome } from './keep'
import type { Translated } from './wishes'
import { asStart, chaptersAdded, chaptersHere, linesOf, type LeftAlone } from './words'

export type Step =
  | { at: 'looking'; file: TranslationFile; done: number }
  | { at: 'problem'; problem: FileProblem | string }
  /** Nobody knows which work of the library it is for. `unknownSite`: the address of its site, when that is not here. */
  | { at: 'work'; file: TranslationFile; unknownSite: string }
  /** Some of the chapters have a translation that says something else. */
  | { at: 'clash'; file: TranslationFile; additions: Addition[]; misfits: Misfit[] }
  | { at: 'result'; file: TranslationFile; added: Addition[]; leftAlone: LeftAlone[]; undo: Outcome['undo'] }
  | { at: 'choose'; work: Work; translated: Translated[] }
type StepAt<At extends Step['at']> = Extract<Step, { at: At }>

const Actions = ({ children }: { children: ReactNode }) => <div className="site-actions">{children}</div>

export const Looking = ({ file, done }: StepAt<'looking'>) =>
  <p className="review-status" role="status"><span className="spinner" aria-hidden="true" />Looking at chapter {Math.min(done + 1, file.chapters.length)} of {file.chapters.length}</p>

const PROBLEMS: Record<FileProblem, string> = {
  other: 'This is not a Manga Shelf translation.',
  damaged: 'This file is damaged. Ask for it again.',
  newer: 'A newer Manga Shelf made this file. Update to open it.',
  empty: 'There is no translation in this file.'
}
export const Problem = ({ problem, onUpdate, onClose }: StepAt<'problem'> & { onUpdate(): void; onClose(): void }) => (
  <>
    <p className="translation-says" role="alert">{PROBLEMS[problem as FileProblem] ?? problem}</p>
    <Actions>
      {problem === 'newer' && <button type="button" className="button" onClick={onUpdate}>Open Updates</button>}
      <button type="button" className={problem === 'newer' ? 'reader-control' : 'button'} data-first-focus onClick={onClose}>Close</button>
    </Actions>
  </>
)

/** So many works are offered. The others are found by their names. */
const OFFERED = 6
/** Somebody has the same work under another name. */
export function WhichWork({ file, unknownSite, works, onChoose, onSites, onClose }: StepAt<'work'> & { works: readonly Work[]; onChoose(work: Work): void; onSites(): void; onClose(): void }) {
  const [query, setQuery] = useState('')
  const text = file.chapters[0].kind === 'text'
  const kind = useMemo(() => works.filter((work) => isOfText(work) === text), [works, text])
  const found = useMemo(() => {
    const byName = (words: string): Work[] => findWorks(kind, words, namesOf)
    return (query.trim() ? byName(query) : [...new Set([...byName(file.title), ...kind])]).slice(0, OFFERED)
  }, [kind, file.title, query])
  return (
    <>
      <p className="translation-says" data-testid="translation-which">
        {unknownSite && `From ${unknownSite}, which is not one of your sites. `}{kind.length ? 'Which series in your library is it?' : !unknownSite && 'It is not in your library. Add the same files first, then open this one again.'}
      </p>
      {kind.length > 0 && (
        <>
          <label className="field"><input type="search" dir="auto" value={query} placeholder="Find in your library" aria-label="Find in your library" data-first-focus onChange={(event) => setQuery(event.target.value)} /></label>
          <div className="set-choices" role="group" aria-label="Series in your library">
            {found.map((work) => (
              <button key={work.id} type="button" className="set-choice" data-testid="translation-work" onClick={() => onChoose(work)}><b><bdi>{work.title}</bdi></b><small>{plural(work.chapters.length, 'chapter')}</small></button>
            ))}
            {!found.length && <p className="micro">No series is called that.</p>}
          </div>
        </>
      )}
      {(unknownSite || !kind.length) && (
        <Actions>
          {unknownSite ? <button type="button" className={kind.length ? 'reader-control' : 'button'} data-first-focus={kind.length ? undefined : true} onClick={onSites}>Open sites</button>
            : <button type="button" className="button" data-first-focus onClick={onClose}>Close</button>}
        </Actions>
      )}
    </>
  )
}

export function Clash({ additions, onChoose }: StepAt<'clash'> & { onChoose(replace: boolean): void }) {
  const [chosen, setChosen] = useState(false)
  const choose = (replace: boolean) => (): void => { setChosen(true); onChoose(replace) }
  return (
    <>
      <p className="translation-says" data-testid="translation-clash">You have a translation of {chaptersHere(additions.filter(isClash))} already.</p>
      <Actions>
        <button type="button" className="button" data-first-focus data-testid="translation-keep" disabled={chosen} onClick={choose(false)}>Keep mine</button>
        <button type="button" className="reader-control danger" data-testid="translation-replace" disabled={chosen} onClick={choose(true)}>Replace mine</button>
      </Actions>
    </>
  )
}

export const Result = ({ file, added, leftAlone, way, onRead, onUndo, onClose }: StepAt<'result'> & { way: Route | null; onRead(way: Route): void; onUndo(): void; onClose(): void }) => (
  <>
    <p className="translation-says" role="alert" data-testid="translation-result">{added.length ? asStart(chaptersAdded(added, file.language)) : 'Nothing was changed.'}</p>
    <ul className="translation-misfits" data-testid="translation-misfits">
      {linesOf(leftAlone, file).map(({ chapters, reason }) => <li key={reason}><b>{chapters}</b><span>{reason}</span></li>)}
    </ul>
    <Actions>
      {way && <button type="button" className="button" data-first-focus onClick={() => onRead(way)}>Read <span aria-hidden="true">&#8594;</span></button>}
      <button type="button" className={way ? 'reader-control' : 'button'} data-first-focus onClick={onClose}>Close</button>
      {added.length > 0 && <button type="button" className="reader-control" onClick={onUndo}>Undo</button>}
    </Actions>
  </>
)
