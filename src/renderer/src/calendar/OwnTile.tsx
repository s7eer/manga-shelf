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

/** The days from the last chapter to the next, and how many of them are over. */
function wayTo(when: When, today: Day): { part: number; total: number } | null {
  if (!when.day || !when.last) return null
  const from = dayHere(morningInAmerica(when.last))
  const [total, gone] = [daysBetween(from, when.day), daysBetween(from, today)]
  return total > 1 && total <= MOST_STROKES && gone >= 0 && gone <= total ? { part: (gone + 0.5) / (total + 1), total: total + 1 } : null
}

/** MangaUpdates asks for its name and a link to the work wherever its days are shown: in the sentence, or behind it. */
function Credited({ text, page }: { text: string; page: string }) {
  const [before, after] = text.split('MangaUpdates')
  const link = <button type="button" className="link-button own-credit" onClick={() => window.mangaShelf.openCalendarPage(page)}>MangaUpdates</button>
  return after === undefined ? <>{text} {link}</> : <>{before}{link}{after}</>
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
        style={cssVars({ ...(art ? { '--art': `url("${art.url}")`, '--ar': art.ratio, '--fx': art.x / 100, '--fy': art.y / 100, '--own': art.own, '--dodge': '0%' } : { '--ar': 4.75, '--fx': 0.5, '--fy': 0.5, '--own': 'var(--soft)', '--dodge': '0%' }), '--high': HIGH, '--size': size.toFixed(4), '--em': ink.toFixed(4), '--turn': turn })}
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
            <button type="button" className="own-name" tabIndex={-1} dir="auto" onClick={open}>{shortTitle(title)}</button>
            <p data-testid="own-when">{when?.updates && work?.updates?.url ? <Credited text={text} page={work.updates.url} /> : text}</p>
          </div>
        </div>
      </div>
    </div>
  )
}
