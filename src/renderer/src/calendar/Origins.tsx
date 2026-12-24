/** At the foot of the calendar: where its days come from, how fresh they are, and who did not answer. */
import type { CalendarSnapshot } from '../../../shared/calendar/api'
import { PAGES } from '../../../shared/calendar/pages'
import { agoText } from '../../../shared/new-chapters'

/** Places named before "and 4 more". */
const NAMED = 3
const magazines = new Set(Object.values(PAGES).map(({ name }) => name))

export function Origins({ snapshot, now, onLook }: { snapshot: CalendarSnapshot; now: number; onLook(): void }) {
  const { asking, silent, offline, lookedAt, allowed } = snapshot
  const pages = snapshot.read.filter(({ isShop }) => !isShop)
  const shop = snapshot.read.find(({ isShop }) => isShop)
  const link = ({ url, name }: { url: string; name: string }) => <button type="button" className="link-button" onClick={() => window.mangaShelf.openCalendarPage(url)}>{name}</button>
  const state = asking ? `Reading, ${asking.done} of ${asking.total}`
    : offline ? `You seem to be offline.${lookedAt ? ` What stands here was read ${agoText(lookedAt, now)}.` : ''}`
    : !allowed ? '“Look up new series online” is switched off, so nothing is asked by itself.'
    : lookedAt ? `Looked ${agoText(lookedAt, now)}.` : ''
  return (
    <section className="cal-origins" aria-label="Where the days come from">
      <p className="micro" role="status" data-testid="cal-status">
        {state}
        {!asking && silent.length > 0 && !offline && <> <span title={silent.join(', ')} data-testid="cal-silent">No answer from {silent.slice(0, NAMED).join(', ')}{silent.length > NAMED && ` and ${silent.length - NAMED} more`}.</span>{silent.some((name) => magazines.has(name)) && ' The days of these magazines are from the shop or a guess until they do.'}</>}
        {!asking && (offline || !allowed || silent.length > 0) && <> <button type="button" className="link-button" onClick={onLook}>{allowed ? 'Try again' : 'Look now'}</button></>}
      </p>
      <p className="micro">
        Names and covers are from AniList, past chapters from MangaUpdates
        {pages.length > 0 && <>, the days of the magazines from their own pages: {pages.map((page, index) => <span key={page.url}>{index ? ', ' : ''}{link(page)}</span>)}</>}.
        {shop && <> Where a magazine prints no next day, it is from the magazine shop {link(shop)}.</>}
      </p>
    </section>
  )
}
