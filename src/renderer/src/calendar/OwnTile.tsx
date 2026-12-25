/**
 * One of the person's own works, set like the books on Home: the number is cut out of the black. Here it is the day of the
 * next chapter: solid while it lies ahead, and to look through once the chapter can be there.
 */
import { useRef } from 'react'
import { aheadWords, dayHere, daysBetween, morningInAmerica, type Day } from '../../../shared/calendar/days'
import type { When } from '../../../shared/calendar/when'
import { cssVars } from '../components/common'
import { COVER } from '../components/SitePicture'
import { inkOf, shortTitle } from '../home/day-page'
import { useArt } from '../home/key-art'
import { artVars, lightVars } from '../home/pic-vars'
import { Strokes } from '../home/Ticks'
import { useWorkCover } from '../pdf/thumbnails'
import { useNav } from '../state/nav'
import { webImageSrc } from '../state/sources'
import type { Series } from '../../../shared/types'
import type { Entry } from './calendar-days'
import { RemindButton } from './RemindButton'

const NOBODY = { id: '', title: '', rootPath: '', chapters: [], volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 0 } as Series
/** The picture's height next to its width, and the most of it the number takes. */
const HIGH = 0.25
const MOST_NUMBER = 0.4
/** Strokes from the last chapter to the next: more days than this are no longer counted one by one. */
const MOST_STROKES = 40
/** The numbers come one after the other, but nobody waits four seconds for the last one of sixty. */
const LAST_TURN = 6

/** The days from the last chapter to the next, and how many of them are over. */
function wayTo(when: When, today: Day): { part: number; total: number } | null {
  if (!when.day || !when.last) return null
  const from = dayHere(morningInAmerica(when.last))
  const [total, gone] = [daysBetween(from, when.day), daysBetween(from, today)]
  return total > 1 && total <= MOST_STROKES && gone >= 0 && gone <= total ? { part: (gone + 0.5) / (total + 1), total: total + 1 } : null
}

/** `onOpen`: for a work that is not in the library and only has a bell. */
export function OwnTile({ entry, today, turn, onOpen }: { entry: Entry; today: Day; turn: number; onOpen(entry: Entry): void }) {
  const { navigate } = useNav()
  const ref = useRef<HTMLButtonElement>(null)
  const { when, work, title } = entry
  const { own } = entry
  const drawn = useWorkCover(own?.series ?? NOBODY, ref)
  const cover = own?.series ? drawn : own?.thumbnail && webImageSrc(own.thumbnail, COVER.large)
  const art = useArt(own?.series ?? null, cover || (work?.cover ? webImageSrc(work.cover, COVER.large) : null))
  const day = when?.day ?? null
  const isToday = day === today
  const no = day ? String(Number(day.slice(8))) : null
  const ink = no ? inkOf(no) : 0
  const size = no ? Math.min(HIGH / 0.734, MOST_NUMBER / ink) : 0
  const way = when && wayTo(when, today)
  const focusKey = `own-${own?.key ?? entry.key}`
  const open = () => (own ? navigate(own.route, { focusKey }) : onOpen(entry))
  const text = when?.state === 'unasked' ? 'Its day is not known yet' : when?.text ?? ''
  return (
    <div className="own" data-testid="own-work" data-work={work?.id}>
      <div
        className={`own-in${no ? '' : ' has-no-number'}${isToday ? '' : ' is-ahead'}`}
        style={cssVars({ ...artVars(art), ...(isToday ? lightVars(art, no, { wide: 1, high: HIGH, size }, { zoom: 1, flip: false, x: art?.x ?? 50, y: art?.y ?? 50 }) : {}), '--high': HIGH, '--size': size.toFixed(4), '--em': ink.toFixed(4), '--turn': Math.min(turn, LAST_TURN) })}
      >
        <button ref={ref} type="button" className={`tile own-tile${no ? '' : ' has-no-number'}`} title={title} aria-label={`${title}. ${text}`} data-focus-key={focusKey} onClick={open}>
          <span className={`pic${art ? ' is-there' : ''}`} aria-hidden="true">
            <span className="pic-art">{art && <img src={art.url} alt="" draggable={false} />}</span>
            {no && <span className="pic-dark"><span className="pic-no">{no}</span></span>}
          </span>
        </button>
        <RemindButton entry={entry} corner />
        <div className="own-under">
          {day && <p className="own-way" aria-hidden="true">{way && <Strokes {...way} most={MOST_STROKES} />}{aheadWords(day, today)}</p>}
          <div className="own-words">
            <button type="button" className="own-name" tabIndex={-1} dir="auto" onClick={open}><span>{shortTitle(title)}</span></button>
            <p data-testid="own-when">
              {/* MangaUpdates asks for its name and a link to the work wherever its days are shown: the sentence is that link. */}
              {when?.updates && work?.updates?.url ? <button type="button" className="link-button own-credit" title="Open on MangaUpdates" onClick={() => window.mangaShelf.openCalendarPage(work.updates!.url!)}>{text}</button> : text}
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
