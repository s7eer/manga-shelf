/**
 * The flag of the anime: a thin leaning pole and a small cloth, gold with black words. Red is the reader's own place, so this one is told by
 * its shape and its word as well. It flies on the ruler (strips/ChapterRuler.tsx) and over the page of a reader; across a list it is a line.
 */
import { cssVars } from '../components/common'
import { plateWords, saidOf, SIGN, wordsOf, type AnimeMark, type PageFlagAt } from './anime-marks'

const quieter = ({ isStop }: AnimeMark): string => (isStop ? '' : ' is-quiet')

/** The same without words, before a line or on a plate. */
export const FlagSign = () => <svg className="flag-sign" viewBox="0 0 15 18" aria-hidden="true">{SIGN.map((part) => <path key={part} d={part} />)}</svg>

/** Behind a chapter of a list, or of a strip. It says the page as well: there one does not see it. */
export function AnimeLine({ mark, row: Row = 'li' }: { mark: AnimeMark; row?: 'li' | 'div' }) {
  const { words, small } = wordsOf(mark), { page } = mark, near = [small, page !== null && `${small ? 'page' : 'Page'} ${page}`].filter(Boolean).join(', ')
  return (
    <Row className={`flag-line${quieter(mark)}`} role="separator" aria-label={[words, near].filter(Boolean).join(', ')} data-testid="anime-line">
      <FlagSign /><b>{words}</b>{near && <small>{near}</small>}
    </Row>
  )
}

/** Over a page of a reader. It lies on nothing that can be pressed, and moves nothing. */
export function PageFlag({ mark, at: { left, top, high, wide, isBack, stands, down } }: { mark: AnimeMark; at: PageFlagAt }) {
  const { words, small } = wordsOf(mark)
  return (
    <p className={`flag page-flag${isBack ? ' is-back' : ''}${stands ? ' stands' : ''}${quieter(mark)}`} style={{ left, top, ...cssVars({ '--high': `${high}px`, '--wide': `${wide}px`, '--down': `${down}px` }) }} data-testid="page-flag">
      <b><span>{stands ? <>{words}{small && <small>{small}</small>}</> : saidOf(mark)}</span></b>
    </p>
  )
}

/** On the card at the end of a chapter. */
export const AnimeNote = ({ mark }: { mark: AnimeMark }) => <span className="flag-note"><FlagSign />{saidOf(mark)}</span>

/** Behind the plate of a chapter, in the space before the next one. The stylesheet shows the words that fit the plate. */
export const PlateFlag = ({ mark }: { mark: AnimeMark }) => (
  <span className={`flag plate-flag is-back${quieter(mark)}`} data-testid="plate-flag"><b>{['wide', 'usual', 'narrow'].map((plate, i) => <span key={plate} className={`for-${plate}`}>{plateWords(mark)[i]}</span>)}</b></span>
)
