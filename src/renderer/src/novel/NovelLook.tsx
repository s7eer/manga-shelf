import type { ReactNode } from 'react'
import { languageOf, type LanguageId } from '../../../shared/languages/index'
import { Option } from '../reader/ReaderTools'
import { COLUMNS, LINES, PAPERS, SIZES, type NovelPrefs, type Paper } from './prefs'

const PAPER_NAMES: Record<Paper, string> = { black: 'Black', dark: 'Dark', sepia: 'Sepia', light: 'Light' }

interface Props {
  open: boolean
  prefs: NovelPrefs
  /** The language the translation is in. */
  language: LanguageId
  onChange(change: Partial<NovelPrefs>): void
  onSize(step: 1 | -1 | 0): void
  /** The chapter has a translation: which of the two is shown. */
  translation: boolean | null
  onTranslation(on: boolean): void
  /** Rarer actions, at the foot. */
  more?: ReactNode
}

/** How the page looks: paper, letters, lines and column. Everything changes at once and is kept for every novel. */
export function NovelLook({ open, prefs, language, onChange, onSize, translation, onTranslation, more }: Props) {
  const { paper, size, line, column } = prefs
  return (
    <div className="reader-tools" id="reader-tools" role="group" aria-label="Page view" hidden={!open}>
      {translation !== null && (
        <Option label="Language">
          <button type="button" aria-pressed={translation} onClick={() => onTranslation(true)}>{languageOf(language).name}</button>
          <button type="button" aria-pressed={!translation} onClick={() => onTranslation(false)}>Original</button>
        </Option>
      )}
      <Option label="Paper">
        {PAPERS.map((id) => <button key={id} type="button" className="novel-paper" data-paper={id} data-testid={`paper-${id}`} aria-pressed={paper === id} onClick={() => onChange({ paper: id })}>{PAPER_NAMES[id]}</button>)}
      </Option>
      <Option label="Letters">
        <button type="button" aria-label="Smaller letters" disabled={size <= SIZES.least} onClick={() => onSize(-1)}>&#8722;</button>
        <button type="button" className="zoom-value" aria-label={`Letter size ${size}, back to the usual size`} data-testid="novel-size" onClick={() => onSize(0)}>{size}</button>
        <button type="button" aria-label="Larger letters" disabled={size >= SIZES.most} onClick={() => onSize(1)}>+</button>
      </Option>
      <Option label="Space between lines">
        <button type="button" aria-label="Lines closer together" disabled={line <= LINES.least} onClick={() => onChange({ line: line - LINES.step })}>&#8722;</button>
        <span className="zoom-value novel-value" data-testid="novel-line">{line.toFixed(1)}</span>
        <button type="button" aria-label="Lines further apart" disabled={line >= LINES.most} onClick={() => onChange({ line: line + LINES.step })}>+</button>
      </Option>
      <Option label="Column">
        {COLUMNS.map((id) => <button key={id} type="button" data-testid={`column-${id}`} aria-pressed={column === id} onClick={() => onChange({ column: id })}>{id[0].toUpperCase() + id.slice(1)}</button>)}
      </Option>
      {more && <div className="reader-more" id="reader-more">{more}</div>}
    </div>
  )
}
