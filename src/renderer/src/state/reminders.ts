/**
 * Works somebody wants to be reminded of. The list is kept by the main process (reminders.json); the window looks once a
 * minute whether something is due (shared/calendar/reminders.ts says what and when) and tells it, in the app and through
 * Windows. That works while the app is open; what came while it was closed is told at the next start.
 */
import { useEffect, useRef, useSyncExternalStore } from 'react'
import { announcements, checkReminder, type Arrival, type Due, type Reminder, type RemindOf } from '../../../shared/calendar/reminders'
import { whenOf } from '../../../shared/calendar/when'
import type { NewChapter } from '../../../shared/new-chapters'
import { nextUp } from '../../../shared/next-up'
import type { Library } from '../../../shared/types'
import type { OwnWork } from '../calendar/own-works'
import { ownWorksNow } from '../calendar/useOwnWorks'
import { showNotice } from '../components/Notices'
import { shortName } from '../sites/names'
import { calendarNow, lookAtCalendar, readCalendar } from './calendar'
import { hasBackend, readSet, useLibrary } from './library'
import { isReading, useNav, type Route } from './nav'
import { readRoute } from './web-library'

/** After the start, when Home stands. */
const FIRST_MS = 6_000
const EVERY_MS = 60_000
/** The days of these works are looked up again after the start, and every hour. The main process asks only for what is due. */
const LOOK_MS = 25_000
const LOOK_AGAIN_MS = 60 * 60_000
/** So long after the start the answers to that are waited for. */
const ANSWERS_MS = 3 * 60_000

let list: Reminder[] = []
let loaded: Promise<void> | null = null
const listeners = new Set<() => void>()
const put = (next: Reminder[]): void => { list = next; for (const listener of listeners) listener() }

function load(): Promise<void> {
  if (!hasBackend()) return Promise.resolve()
  return (loaded ??= (async () => {
    window.mangaShelf.onReminders(put)
    put(await window.mangaShelf.getReminders().catch(() => []))
  })())
}

export function useReminders(): { reminders: readonly Reminder[]; isOn(id: number): boolean; set(work: RemindOf, on: boolean): void } {
  const reminders = useSyncExternalStore((listener) => { void load(); listeners.add(listener); return () => { listeners.delete(listener) } }, () => list)
  return {
    reminders,
    isOn: (id) => reminders.some((reminder) => reminder.id === id),
    set: (work, on) => void window.mangaShelf.setReminder(work, on).then(put, () => showNotice('The reminder could not be kept. Try it once more.'))
  }
}

/** The page on a site this work is read on. Only of a work on the shelf or a followed one: the app looks for new chapters of no other. */
export const readsOnSite = (own: OwnWork | null): boolean => !!own?.kept && !!own.site
function siteOf(reminder: Reminder, own: readonly OwnWork[]): OwnWork | null {
  const there = own.filter(readsOnSite)
  return there.find(({ site }) => site!.url === reminder.site) ?? there.find(({ id }) => id === reminder.id) ?? null
}

const arrivalsOf = (work: OwnWork, news: readonly NewChapter[], nameOf: (id: string) => string): Arrival[] =>
  news.filter((entry) => entry.work === work.site!.url).map(({ url, title, seenAt, sourceId }) => ({ url, title, seenAt, site: nameOf(sourceId) }))

/** Are the new chapters of the work on this page told by a reminder? Then nobody has to hear of them twice. */
export function isReminded(page: string, library: Pick<Library, 'series' | 'followed'>): boolean {
  if (!list.length) return false
  const own = ownWorksNow(library)
  return list.some((reminder) => siteOf(reminder, own)?.site?.url === page)
}

/** Used once, by the app. */
export function useReminderChecks(): void {
  const { library, ready } = useLibrary()
  const { entry, navigate } = useNav()
  const latest = useRef({ library, route: entry.route })
  latest.current = { library, route: entry.route }
  const check = useRef(() => {})

  useEffect(() => {
    if (!ready || !hasBackend()) return
    const startedAt = Date.now()
    const names = new Map<string, string>()
    const nameOf = (id: string): string => names.get(id) ?? 'your site'

    const workOf = (ids: readonly number[]): OwnWork | null => {
      const own = ownWorksNow(latest.current.library)
      const reminder = ids.length === 1 ? list.find(({ id }) => id === ids[0]) : undefined
      return reminder ? siteOf(reminder, own) ?? own.find(({ id }) => id === reminder.id) ?? null : null
    }
    /** Where the button of a notice leads: into the chapter when it is the one its reader opens next. To anybody who is not that far it would tell the end. */
    const wayTo = (ids: readonly number[], chapter?: string): { reads: boolean; route: Route } => {
      const { library: now } = latest.current
      // Several at once: new chapters of works on sites stand there.
      if (ids.length > 1 && ids.every((id) => readsOnSite(workOf([id])))) return { reads: false, route: { name: 'sources' } }
      const work = workOf(ids)
      const next = work?.series && nextUp(work.series, now.progress[work.series.id], readSet(now, work.series.id))
      if (work?.series && next && next.step === 'next' && chapter && next.chapter.file === chapter) return { reads: true, route: readRoute(work.series, next.chapter.key, next.page, next.variant) }
      return { reads: false, route: work?.route ?? { name: 'calendar' } }
    }

    check.current = () => {
      if (!list.length) return
      const snapshot = calendarNow()
      const own = ownWorksNow(latest.current.library)
      const now = Date.now()
      const due: Due[] = []
      const changed: Reminder[] = []
      for (const reminder of list) {
        const work = snapshot?.works.find(({ id }) => id === reminder.id)
        const site = siteOf(reminder, own)
        // A work that was given another name is told by that one.
        const title = (site ?? own.find(({ id, kept }) => kept && id === reminder.id))?.title ?? reminder.title
        const answer = checkReminder(title === reminder.title ? reminder : { ...reminder, title }, {
          whenAt: work && snapshot ? (moment) => whenOf(work, snapshot.pages, moment) : null, askedAt: work?.updates?.askedAt ?? 0,
          isAsking: !!snapshot?.allowed && !snapshot.offline && now - startedAt < ANSWERS_MS,
          arrivals: site && arrivalsOf(site, latest.current.library.news, nameOf)
        }, now)
        if (answer.due) due.push(answer.due)
        if (answer.kept !== reminder) changed.push(answer.kept)
      }
      if (changed.length) {
        // Noted first: whatever happens to the notification, nothing is told a second time.
        const news = new Map(changed.map((reminder) => [reminder.id, reminder]))
        put(list.map((old) => news.get(old.id) ?? old))
        void window.mangaShelf.keepReminders(changed).catch((error) => console.error('The reminders could not be kept', error))
      }
      for (const { title, text, ids } of announcements(due)) {
        window.mangaShelf.tellReminder({ title, text, ids })
        // In the middle of a chapter the note of Windows is enough.
        if (isReading(latest.current.route)) continue
        const { reads, route } = wayTo(ids, ids.length === 1 ? due.find(({ id }) => id === ids[0])?.chapter : undefined)
        showNotice(`${title}: ${text}`, [{ label: reads ? 'Read' : 'Show', run: () => navigate(route) }])
      }
    }
    const look = (): void => {
      const own = ownWorksNow(latest.current.library)
      // Of a work on a site the arrival counts, and the app looks for that anyway.
      const works = list.filter((reminder) => !siteOf(reminder, own)).map(({ id }) => id)
      if (works.length) void lookAtCalendar({ works, famous: false })
    }
    const first = window.setTimeout(() => void (async () => {
      for (const { id, name } of await window.mangaShelf.listSources().catch(() => [])) names.set(id, shortName(name))
      await load()
      if (!list.length) return
      await readCalendar(list.map(({ id }) => id))
      check.current()
    })(), FIRST_MS)
    const timers = [window.setInterval(() => check.current(), EVERY_MS), window.setTimeout(look, LOOK_MS), window.setInterval(look, LOOK_AGAIN_MS)]
    const off = window.mangaShelf.onReminderOpened((ids) => navigate(wayTo(ids).route))
    return () => { window.clearTimeout(first); for (const timer of timers) window.clearInterval(timer); off() }
  }, [ready, navigate])

  // A chapter that was just found is told at once.
  useEffect(() => { if (ready) check.current() }, [ready, library.news])
}
