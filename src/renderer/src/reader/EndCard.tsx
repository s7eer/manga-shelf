import { AnimeNote } from '../anime/AnimeFlag'
import { saidOf, type AnimeMark } from '../anime/anime-marks'
import { boxStyle } from './layout'

/**
 * What the card at the end of a chapter says: a small line, a title and what a press does. The page
 * turn prints the same words on its leaf. `detail` goes before "Continue reading" ("Volume 3 · ").
 */
export const endCardWords = (rtl: boolean, nextLabel: string | null, detail = '', lastTitle = 'End of series'): string[] =>
  nextLabel ? ['End of chapter', `${nextLabel} ${rtl ? '←' : '→'}`, `${detail}Continue reading`] : ['End of chapter', lastTitle]

interface Props {
  /** Extra classes for the box's place in the spread (" is-solo", " is-left", …). */
  placement: string
  width: number
  height: number
  /** See endCardWords. */
  words: string[]
  /** The next chapter's label, or null at the end of the series. */
  nextLabel: string | null
  /** The anime ends with this chapter, or a season of it. */
  mark?: AnimeMark
  onNext(): void
}

/** The "End of chapter" card of the paged modes; a click continues into the next chapter. */
export function EndCard({ placement, width, height, words: [eyebrow, title, detail], nextLabel, mark, onNext }: Props) {
  return (
    <button type="button" className={`page-button end-card${placement}`}
      style={boxStyle({ width, height })}
      disabled={!nextLabel}
      onClick={onNext}
      aria-label={[mark && saidOf(mark), nextLabel ? `End of chapter. Continue to ${nextLabel}` : title].filter(Boolean).join('. ')}>
      <span className="end-inner">
        <span className="eyebrow">{eyebrow}</span>
        <strong className="end-title">{title}</strong>
        {detail && <span className="micro">{detail}</span>}
      </span>
      {mark && <AnimeNote mark={mark} />}
    </button>
  )
}
