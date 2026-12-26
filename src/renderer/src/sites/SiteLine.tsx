/** One site that has a work, in a low line: its name, a ruler of the chapters it has, and that in words. */
import { memo, useMemo } from 'react'
import { ChapterRuler } from '../strips/ChapterRuler'
import { hereWords, missingWords, placeAt } from '../strips/chapter-ruler'
import { onRuler, type Stock } from './chapters-there'

interface Props {
  name: string
  /** Under its name: "Georgian", where a site has the work in another language than those around it. */
  language?: string
  /** `looking`: it is still being asked whether it has the work. `asking`: it has, and its chapters are on their way. */
  state: 'looking' | 'asking' | 'here' | 'silent'
  stock?: Stock | null
  /** The last chapter on any site: all of them share one ruler. */
  last: number
  /** The chapter the reader is in, and how much of it is read. */
  place?: { number: number; inside: number } | null
  /** It is read there. */
  isHome?: boolean
  focusKey?: string
  testId?: string
  onOpen?(): void
}

const SAYS = { looking: 'Looking', asking: '', here: '', silent: 'No answer' }

export const SiteLine = memo(function SiteLine({ name, language, state, stock, last, place, isHome = false, focusKey, testId = 'found-line', onOpen }: Props) {
  const chapters = useMemo(() => (stock?.count ? onRuler(stock, last) : null), [stock, last])
  const stands = chapters && place ? placeAt(chapters, place.number, place.inside) : null
  const words = chapters ? hereWords(chapters) : state === 'here' ? 'No chapters' : SAYS[state], missing = chapters && missingWords(chapters)
  const label = [name, language, isHome && 'you read it here', state === 'asking' ? 'its chapters are on their way' : words, missing].filter(Boolean).join(', ')
  const inside = (
    <>
      <b><bdi>{name}</bdi>{isHome && <i className="found-line-home" />}{language && <small>{language}</small>}</b>
      {chapters ? <ChapterRuler chapters={chapters} place={stands} look="line" /> : state === 'looking' || state === 'asking' ? <span className="bone" /> : <span className="found-line-none" />}
      <em>{words}{missing && <small>{missing}</small>}</em>
    </>
  )
  // A double click on "4 more sites" ends on the line that came in its place.
  if (!onOpen) return <div className={`found-line is-${state}`} data-testid={testId}>{inside}</div>
  return <button type="button" className={`found-line is-${state}`} data-testid={testId} data-focus-key={focusKey} aria-label={label} onClick={({ detail }) => { if (detail < 2) onOpen() }}>{inside}</button>
})
