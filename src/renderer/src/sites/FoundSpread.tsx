/** The work that fits best, large: its name, what it is about, where to read it in each language, and its closed book in front of its picture. */
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { languageName } from '../../../shared/languages'
import { nextUpWords } from '../../../shared/next-up'
import { coverShape } from '../home/day-page'
import '../home/letters'
import { cssVars } from '../components/common'
import { PrintedName } from '../components/PrintedName'
import { usePicture } from '../strips/look-once'
import { webImageSrc } from '../state/sources'
import { reachWords, type Choice, type Place } from './chapters-there'
import { bookAt, pictureBeforeBook, type SpreadPlan } from './found-spread'
import { shortName } from './names'
import type { Reading } from './reading'
import { useCover } from './useCover'
import type { WorkFacts } from './work-about'

interface Props {
  title: string
  novel: boolean
  plan: SpreadPlan
  /** The addresses of its cover on its sites, and on AniList. */
  covers: readonly string[]
  /** Undefined while it is on its way. */
  facts: WorkFacts | null | undefined
  story: string | null | undefined
  /** All of the story is shown. */
  whole: boolean
  onWhole(whole: boolean): void
  by: string | null
  /** The last chapter on any site, 0 while no list is here. */
  last: number
  /** Most sites have said what they have: how many chapters there are is no longer a guess. */
  known: boolean
  choices: readonly Choice[]
  /** The one to begin with, by its place among them; -1 where reading goes on somewhere. */
  first: number
  mine: Reading | undefined
  /** What the site it is read on is called. */
  home: string | null
  onOpen(place: Place): void
  onResume(): void
  /** The picture was pressed. */
  onLook(): void
}

/** Three lines of the text, and the rest after "More". `wide`: it is measured again when its place changes. */
function Story({ text, wide, open, onOpen }: { text: string; wide: number; open: boolean; onOpen(open: boolean): void }) {
  const [long, setLong] = useState(open)
  const box = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => { const { current } = box; if (current && !open) setLong(current.scrollHeight > current.clientHeight + 2) }, [text, wide, open])
  return (
    <div className="found-story">
      <p ref={box} className={open ? 'is-open' : ''} dir="auto">{text}</p>
      <button type="button" className="link-button" aria-expanded={open} hidden={!long} onClick={() => onOpen(!open)}>{open ? 'Less' : 'More'}</button>
    </div>
  )
}

/** "Takehiko Inoue, since 1998. 327 chapters" */
function factsLine(novel: boolean, by: string | null, facts: WorkFacts | null | undefined, last: number) {
  const since = facts?.since && (facts.ended ? `${facts.since}` : `since ${facts.since}`)
  const who = novel ? (by ? <>A novel by <bdi>{by}</bdi></> : 'A novel') : by && <bdi>{by}</bdi>
  const count = last > 0 && `${last} ${last === 1 ? 'chapter' : 'chapters'}`, ended = facts?.ended && !novel && 'Finished'
  return <>{who}{who && since && ', '}{since}{(who || since) && (ended || count) && '. '}{ended}{ended && count && ', '}{count}</>
}

function Picture({ plan, title, covers, facts, onLook }: Pick<Props, 'plan' | 'title' | 'covers' | 'facts' | 'onLook'>) {
  const { src: book, seen: bookFacts } = useCover(covers, plan.picture - plan.behind - bookAt(plan), facts === undefined), art = facts?.art ? webImageSrc(facts.art) : null, artFacts = usePicture(art)
  // Without a wide picture, or while nobody knows of one that did not come, the cover stands behind its own book.
  const wide = art && artFacts !== 'gone' ? { src: art, seen: artFacts } : facts === undefined ? null : { src: book, seen: bookFacts }
  const shape = bookFacts && bookFacts !== 'gone' ? coverShape(bookFacts.ratio, 1) : undefined
  const lies = wide?.src && wide.seen && wide.seen !== 'gone' ? pictureBeforeBook(wide.seen, plan, bookAt(plan, shape)) : null
  return (
    <button type="button" className="found-art" tabIndex={-1} aria-hidden="true" data-testid="found-art" onClick={onLook}>
      <span className="found-key">{lies && <img key={wide!.src} src={wide!.src!} alt="" draggable={false} decoding="async" style={lies} />}</span>
      {bookFacts && <span className="closed-book"><span className="closed-book-cover">{book ? <img key={book} src={book} alt="" draggable={false} style={{ aspectRatio: shape }} /> : <PrintedName title={title} />}</span></span>}
    </button>
  )
}

const varsOf = ({ high, picture, behind }: SpreadPlan) => cssVars({ '--found-h': `${high.toFixed(1)}px`, '--found-art': `${picture.toFixed(1)}px`, '--found-behind': `${behind.toFixed(1)}px` })
const Bones = () => <><span className="bone found-bone-line" /><span className="bone found-bone-line" /><span className="bone found-bone-line is-short" /></>

export function FoundSpread(props: Props) {
  const { title, novel, plan, story, whole, onWhole, by, facts, last, known, choices, first, mine, home, onOpen, onResume } = props, { name } = plan
  const plate = (at: number): string => (at === first ? 'button found-go' : 'reader-control found-go'), arrow = (at: number): ReactNode => at === first && <span aria-hidden="true"> &#8594;</span>
  // The way on in a work that is being read. One that was read to its end is only read again.
  const resume = mine && (
    <button type="button" className={plate(-1)} data-focus-key="found-resume" data-testid="found-resume" onClick={onResume}>
      <span>{nextUpWords(mine.next)}{arrow(-1)}</span><small>{home ? <bdi>{home}</bdi> : 'In your library'}</small>
    </button>
  )
  return (
    <section className="found" aria-labelledby="found-title" data-testid="found-best" style={varsOf(plan)}>
      <div className="found-words">
        <h3 className="found-name" id="found-title" tabIndex={-1} dir="auto" aria-label={title} title={name.lines.join(' ') === title ? undefined : title} style={{ fontSize: name.size }}>
          {name.lines.map((line, at) => <span key={at}>{line}{' '}</span>)}
        </h3>
        <div className="found-rest">
          {/* Its place stays where nobody has a story: the name would drop. */}
          {story ? <Story text={story} wide={plan.words} open={whole} onOpen={onWhole} /> : <div className="found-story" aria-hidden="true">{story === undefined && <Bones />}</div>}
          <p className="found-facts">{(facts !== undefined || known) && factsLine(novel, by, facts, known ? last : facts?.chapters ?? 0)}</p>
          <div className="found-goes">
            {first < 0 && resume}
            {choices.map(({ language, place }, at) => (place ? (
              <button key={language} type="button" className={plate(at)} data-focus-key={`found-${language}`} data-testid="found-language" onClick={() => onOpen(place)}>
                <span>Read in {languageName(language)}{arrow(at)}</span>
                <small><bdi>{shortName(place.site.name)}</bdi>{place.stock && `, ${reachWords(place.stock, last)}`}</small>
              </button>
            ) : <span key={language} className="bone found-go-bone" aria-hidden="true" />))}
            {first >= 0 && resume}
          </div>
        </div>
      </div>
      <Picture {...props} />
    </section>
  )
}

/** Its shape while it is not clear which work is meant. */
export function SpreadBones({ plan }: { plan: SpreadPlan }) {
  return (
    <div className="found" role="status" aria-label="Looking" style={varsOf(plan)}>
      <div className="found-words" aria-hidden="true">
        <span className="bone found-name-bone" style={{ height: plan.name.size * 0.8 }} />
        <div className="found-rest">
          <div className="found-story"><Bones /></div>
          <div className="found-goes"><span className="bone found-go-bone" /><span className="bone found-go-bone" /></div>
        </div>
      </div>
      <span className="found-art" aria-hidden="true"><span className="found-key" /></span>
    </div>
  )
}
