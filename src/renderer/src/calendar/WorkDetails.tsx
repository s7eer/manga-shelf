/**
 * Everything the calendar has to say of one work: the sentence, where it is known from, the reminder, and the way to read
 * it. It stands large over the other works of a search, and in a dialog when a cover is pressed.
 */
import { clockHere, dayHere, startInTokyo, weekdayName, monthName, type Day } from '../../../shared/calendar/days'
import type { When } from '../../../shared/calendar/when'
import { KIND_WORD, kindFromCountry } from '../../../shared/kinds'
import { Modal } from '../components/Modal'
import { WorkCover } from '../components/WorkCard'
import { useCalendarSnapshot } from '../state/calendar'
import { useNav } from '../state/nav'
import type { Entry } from './calendar-days'
import { DateNumber } from './DateNumber'
import { RemindButton, remindWords } from './RemindButton'

const isAniList = (url: string): boolean => /^https:\/\/anilist\.co\//.test(url)

/** The end of a sentence behind a name: "Jump SQ." has its own. */
const stop = (name: string): string => (name.endsWith('.') ? '' : '.')

/** Where the day is known from: the page it stands on, with a link, whoever that is. */
function Origin({ when, page }: { when: When; page: string | null }) {
  const { sure, place, source, there, at } = when
  const link = (url: string, name: string) => <button type="button" className="link-button" onClick={() => window.mangaShelf.openCalendarPage(url)}>{name}</button>
  const from = source && link(source.url, source.name)
  const itsPage = place?.url ? link(place.url, `the page of ${place.name}`) : null
  return (
    <div className="cal-origin">
      {there && at && <p>In Japan that is {weekdayName(there)} {Number(there.slice(8))} {monthName(there)}, from {clockHere(at)} by your clock.</p>}
      {(sure === 'printed' || sure === 'own') && from && <p>The day stands on {from}{stop(source!.name)}{sure === 'own' && ' Now and then a picture or an extra comes on such a day instead of a chapter.'}</p>}
      {sure === 'shop' && from && <p>The day is from {from}: {itsPage ? <>no next day was found on {itsPage}{stop(place!.name)}</> : <>the app reads no page of {place?.name} itself.</>}</p>}
      {sure === 'usual' && <p>A guess from how often {place?.name} comes out{place?.url && <>: no next day was found on {link(place.url, 'its page')}</>}.</p>}
      {sure === 'weekday' && from && <p>Its weekday stands on {from}{stop(source!.name)}</p>}
      {sure === null && from && <p>Read from {from}{stop(source!.name)}</p>}
      {when.updates && page && <p>Past chapters are noted by {link(page, 'MangaUpdates')}, on the day their translation came out.</p>}
    </div>
  )
}

/** `apart`: what tells it from another work of the same name. */
export function WorkDetails({ entry, today, titleId, apart, onLeave }: { entry: Entry; today: Day; titleId: string; apart?: string; onLeave?(): void }) {
  const { navigate } = useNav()
  const { work, when, own, title } = entry
  const snapshot = useCalendarSnapshot()
  const looking = !!snapshot?.asking
  const kind = kindFromCountry(work?.country)
  const go = (route: Parameters<typeof navigate>[0]) => { onLeave?.(); navigate(route, { focusKey: `cal-${entry.key}` }) }
  const over = when?.state === 'finished' || when?.state === 'stopped'
  return (
    <>
      <WorkCover title={title} thumbnail={work?.cover ?? own?.thumbnail ?? null} />
      <div className="cal-words">
        <span className="marks">{(apart ?? kind) && <span className="mark">{apart ?? KIND_WORD[kind!]}</span>}{own && <span className="mark">In your library</span>}</span>
        <h3 id={titleId} dir="auto">{title}</h3>
        <p className="cal-when" data-testid="cal-when">{!when ? 'AniList does not know this work, so there is no day for it' : when.state === 'unasked' && looking ? 'Looking for its day' : when.text}</p>
        {when && when.state !== 'unasked' && <Origin when={when} page={work?.updates?.url ?? null} />}
        <div className="cal-actions">
          {own
            ? <button type="button" className="button" data-first-focus data-focus-key={`cal-open-${entry.key}`} onClick={() => go(own.route)}>Open <span aria-hidden="true">&#8594;</span></button>
            : <button type="button" className="button" data-first-focus data-testid="find-on-sites" data-focus-key={`cal-find-${entry.key}`} onClick={() => go({ name: 'sources', find: title })}>Find on your sites <span aria-hidden="true">&#8594;</span></button>}
          <RemindButton entry={entry} />
          {work && isAniList(work.page) && <button type="button" className="link-button" onClick={() => window.mangaShelf.openExternal(work.page)}>Open on AniList</button>}
        </div>
        {!over && work && <p className="micro">{remindWords(entry, snapshot?.allowed ?? true)}</p>}
      </div>
      {when?.day && <DateNumber day={when.day} today={today} />}
    </>
  )
}

/** The same in a dialog, for a cover that was pressed. */
export function WorkSheet({ entry, today, onClose }: { entry: Entry | null; today: Day; onClose(): void }) {
  return (
    <Modal open={!!entry} onClose={onClose} labelledBy="cal-sheet-title" id="calendar-work">
      {entry && (
        <div className="best cal-best">
          <WorkDetails entry={entry} today={today} titleId="cal-sheet-title" onLeave={onClose} />
          <button type="button" className="icon-button cal-close" aria-label="Close" onClick={onClose}>&#215;</button>
        </div>
      )}
    </Modal>
  )
}

/** When a day in Japan begins here, for the line over the days. Null where it begins as the same day. */
export function japanHour(now: number): string | null {
  const day = dayHere(now)
  const at = startInTokyo(day)
  return dayHere(at) === day ? null : clockHere(at)
}
