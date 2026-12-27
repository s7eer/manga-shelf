import { useEffect } from 'react'
import { nextChapters, useNextChapter, type NextChapter } from './next-chapter'
import type { PageReader } from './page-image'
import type { ChapterTitle } from './store'
import type { TranslationControls } from './useTranslation'

interface Props {
  /** "Page view" is open. The switch does its work also while it is closed. */
  isOpen: boolean
  reader: PageReader | null
  title: ChapterTitle
  /** The page that is looked at. */
  page: number
  translation: TranslationControls
  /** Null: there is none, or it is locked. Undefined: not known yet. */
  next: NextChapter | null | undefined
}

/** "Translate the next chapter too", in "Page view" of both page readers. Not in a chapter that is in the reader's language as it is. */
export function NextChapterSwitch({ isOpen, reader, title, page, translation, next }: Props) {
  const { isOn, line } = useNextChapter({ reader, title, page, already: translation.already, isWhole: translation.complete, next })
  const isAsked = isOpen && !isOn && !translation.already
  useEffect(() => { if (isAsked) void nextChapters.ask() }, [isAsked])
  if (translation.already) return null
  return (
    <div className="reader-next">
      <button type="button" className="reader-switch" id="translate-next" role="switch" aria-checked={isOn} aria-describedby="translate-next-line" onClick={() => nextChapters.turn(!isOn)}>Translate the next chapter too<span aria-hidden="true" /></button>
      <p className="micro" id="translate-next-line">{line}</p>
    </div>
  )
}
