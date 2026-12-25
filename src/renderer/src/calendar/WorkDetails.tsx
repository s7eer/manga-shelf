/**
 * Everything the calendar has to say of one work: the sentence, the reminder, and the way to read it. It stands large over
 * the other works of a search, and in a dialog when a cover is pressed.
 */
import type { Day } from '../../../shared/calendar/days'
import { KIND_WORD, kindFromCountry } from '../../../shared/kinds'
import { Modal } from '../components/Modal'
import { WorkCover } from '../components/WorkCard'
import { useCalendarSnapshot } from '../state/calendar'
import { useNav } from '../state/nav'
import type { Entry } from './calendar-days'
import { DateNumber } from './DateNumber'
import { isDeaf, RemindButton, remindWords } from './RemindButton'

const isAniList = (url: string): boolean => /^https:\/\/anilist\.co\//.test(url)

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
        <p className="cal-when" data-testid="cal-when">{!when ? 'No day is known' : when.state === 'unasked' && looking ? 'Looking for its day' : when.text}</p>
        <div className="cal-actions">
          {own
            ? <button type="button" className="button" data-first-focus data-focus-key={`cal-open-${entry.key}`} onClick={() => go(own.route)}>Open <span aria-hidden="true">&#8594;</span></button>
            : <button type="button" className="button" data-first-focus data-testid="find-on-sites" data-focus-key={`cal-find-${entry.key}`} onClick={() => go({ name: 'sources', find: title })}>Find on your sites <span aria-hidden="true">&#8594;</span></button>}
          <RemindButton entry={entry} />
          {work && isAniList(work.page) && <button type="button" className="link-button" onClick={() => window.mangaShelf.openExternal(work.page)}>Open on AniList</button>}
          {/* MangaUpdates asks for its name and a link to the work wherever its days are shown. */}
          {when?.updates && work?.updates?.url && <button type="button" className="link-button" onClick={() => window.mangaShelf.openCalendarPage(work.updates!.url!)}>Open on MangaUpdates</button>}
        </div>
        {!over && work && isDeaf(entry, snapshot?.allowed ?? true) && <p className="micro">{remindWords(entry, false)}</p>}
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
