import type { ReactNode, RefObject } from 'react'
import { KeepOnShelf } from '../opened/KeepOnShelf'
import { Icon } from '../components/icons'
import { WayBackButton } from './WayBackButton'

interface Props {
  backId: string
  backLabel: string
  onBack(): void
  titleId: string
  title: ReactNode
  /** The work's name and what else identifies the chapter. */
  detail: ReactNode
  hintId: string
  hint: ReactNode
  fullscreen: boolean
  onFullscreen(): void
  /** The list of chapters; the button is hidden without one. */
  chapters?: { open: boolean; buttonRef?: RefObject<HTMLButtonElement | null>; onToggle(): void }
  /** The way back to where reading stopped, while something else is on the screen. */
  way: { words: string; onBack(): void } | null
  /** Bookmarks (library only); the button is hidden without a handler. */
  bookmarked?: boolean
  /** What B marks: a page, unless it is said. */
  marks?: string
  onBookmark?(): void
  helpOpen: boolean
  helpButtonRef: RefObject<HTMLButtonElement | null>
  onHelp(): void
}

/** The bar over the top of the page: back, what is open, its chapters, the way back to where reading stopped, bookmark, fullscreen and the shortcut sheet. */
export function ReaderBar(props: Props) {
  return (
    <header className="reader-chrome">
      <button type="button" className="reader-box" id={props.backId} data-back title={`Back to ${props.backLabel}`} onClick={props.onBack}>
        <Icon name="back" /><span className="sr-only">Back to {props.backLabel}</span>
      </button>
      <div className="reader-box reader-heading">
        <h1 id={props.titleId} dir="auto">{props.title}</h1>
        <p>{props.detail}</p>
      </div>
      {props.chapters && (
        <button ref={props.chapters.buttonRef} type="button" className="reader-box" id="reader-chapters" title="Chapters (C)"
          aria-haspopup="dialog" aria-controls="reader-chapter-list" aria-expanded={props.chapters.open} onClick={props.chapters.onToggle}>
          <Icon name="list" /><span className="sr-only">Chapters</span>
        </button>
      )}
      {props.way && <WayBackButton words={props.way.words} title={`${props.way.words} (Backspace)`} className="reader-box" onBack={props.way.onBack} />}
      <p className="sr-only" id={props.hintId}>{props.hint}</p>
      <span className="reader-gap" />
      <KeepOnShelf />
      {props.onBookmark && (
        <button type="button" className="reader-box" id="bookmark" aria-pressed={props.bookmarked ?? false} title={`Bookmark this ${props.marks ?? 'page'} (B)`} onClick={props.onBookmark}>
          <Icon name="bookmark" /><span className="sr-only">Bookmark</span>
        </button>
      )}
      <button type="button" className="reader-box" aria-pressed={props.fullscreen} title={`${props.fullscreen ? 'Exit fullscreen' : 'Fullscreen'} (F)`} onClick={props.onFullscreen}>
        <Icon name="fullscreen" /><span className="sr-only">{props.fullscreen ? 'Exit fullscreen' : 'Fullscreen'}</span>
      </button>
      <button ref={props.helpButtonRef} type="button" className="reader-box" id="reader-help-button" aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)"
        aria-haspopup="dialog" aria-controls="reader-help" aria-expanded={props.helpOpen} onClick={props.onHelp}>
        <span aria-hidden="true">?</span>
      </button>
    </header>
  )
}
