/**
 * The next step on the page of a work: on with the next chapter. Where that cannot be read here, it leads to the site that has it;
 * on the page of another site than the one it is read on, it asks to read on here.
 */
import type { ReactNode } from 'react'
import { inSentence, type NextUp } from '../../../shared/next-up'
import type { SourceChapter, SourceInfo } from '../../../shared/sources'
import { shortName, siteAt } from '../sites/names'
import { useNav } from '../state/nav'
import { sourceName } from '../state/sources'
import { readRoute } from '../state/web-library'
import type { LineChapter } from './chapter-line'
import { goOnWords, spokenLanguage } from './page-words'
import type { KnownPlace } from './places'
import type { Reading } from './useReading'

interface Props {
  reading: Reading
  /** What comes next here, and its place in the line; null before anything was read. */
  next: NextUp | null
  entry: LineChapter | null
  /** The first chapter that can be read here. */
  first: SourceChapter | null
  /** Another site has to do it: this one is silent, or has no more. */
  best: KnownPlace | null
  /** The number of the chapter to go on with. */
  number: number | null
  /** This site has nothing after the place on the site it is read on. */
  isShort: boolean
  /** Neither here nor anywhere else. */
  isStuck: boolean
  language: string
  sources: SourceInfo[]
  busy: boolean
  again: { label: string; run(): void }
  onBest(place: KnownPlace): void
  /** Read on here: asked first. */
  onHere(): void
  onNext(): void
  onFirst(): void
}

const Arrow = () => <span aria-hidden="true">&#8594;</span>
/** Two lines on one plate: where to, and from which chapter on. */
const Two = ({ words, small, ...rest }: { words: ReactNode; small: ReactNode; testId?: string; disabled?: boolean; onClick(): void }) => (
  <button type="button" className="button site-work-elsewhere" data-testid={rest.testId} data-focus-key="source-resume" disabled={rest.disabled} onClick={rest.onClick}>
    <span>{words} <Arrow /></span><small>{small}</small>
  </button>
)

export function WhiteButton({ reading: { elsewhere, there }, next, entry, first, best, number, isShort, isStuck, language, sources, busy, again, onBest, onHere, onNext, onFirst }: Props) {
  const { navigate } = useNav()
  const nameOf = (id: string): string => shortName(sourceName(sources, id))
  const from = number !== null ? `from chapter ${number}` : next ? <>from <bdi>{inSentence(next.chapter.label)}</bdi></> : 'from the beginning'
  if (best) {
    const isOther = best.language !== language && best.language !== 'multi'
    return <Two testId="go-on-elsewhere" disabled={busy} words={isOther ? `Go on in ${spokenLanguage(best.language)}` : <>Read on <bdi>{nameOf(best.sourceId)}</bdi></>} small={<>{isOther && <><bdi>{nameOf(best.sourceId)}</bdi>, </>}{from}</>} onClick={() => onBest(best)} />
  }
  if (isStuck) return <button type="button" className="button" id="source-again" onClick={again.run}>{again.label}</button>
  if (isShort && elsewhere && there && there.next.step !== 'done') {
    const { chapter, page, variant, share } = there.next
    return <Two words={<>Read on <bdi>{siteAt(sources, elsewhere.old.web!)}</bdi></>} small={<>from <bdi>{inSentence(chapter.label)}</bdi></>} onClick={() => navigate(readRoute(elsewhere.old, chapter.key, page, variant, share))} />
  }
  if (elsewhere && !isShort) return <Two testId="read-here" words={there ? 'Read on here' : 'Read it here'} small={from} onClick={onHere} />
  if (next) return <button type="button" className="button" id="source-resume" data-focus-key="source-resume" onClick={onNext}>{goOnWords(next, entry)} <Arrow /></button>
  return first && <button type="button" className="button" data-focus-key="source-resume" onClick={onFirst}>{first.number !== null ? `Read chapter ${first.number}` : 'Start reading'} <Arrow /></button>
}
