/**
 * Works somebody wants to be reminded of. The list is kept by the main process (reminders.json); the window looks once a
 * minute whether something is due (shared/calendar/reminders.ts says what and when) and tells it, in the app and through
 * Windows. That works while the app is open; what came while it was closed is told at the next start.
 */
import { useEffect, useRef, useSyncExternalStore } from 'react'
import type { Arrival } from '../../../shared/calendar/arrivals'
import { dayHere } from '../../../shared/calendar/days'
import { announcements, checkReminder, saidOn, type Due, type Reminder, type RemindOf } from '../../../shared/calendar/reminders'
import { whenOf } from '../../../shared/calendar/when'
import { nextUp } from '../../../shared/next-up'
import type { Library } from '../../../shared/types'
import { placesOf, type OwnWork } from '../calendar/own-works'
import { ownWorksNow } from '../calendar/useOwnWorks'
import { showNotice } from '../components/Notices'
import { shortName } from '../sites/names'
import { calendarNow, lookAtCalendar, onCalendarNews, readCalendar } from './calendar'
import { hasBackend, readSet, useLibrary } from './library'
import { isReading, useNav, type Route } from './nav'
import { isInSight, onSight } from './sight'
import { followSourceList, sourceName, sourcesNow } from './sources'
import { readRoute } from './web-library'

/** After the start, when Home stands. */
const FIRST_MS = 6_000
const EVERY_MS = 60_000
/** The days of these works are looked up again after the start, and every hour. The main process asks only for what is due. */
const LOOK_MS = 25_000
const LOOK_AGAIN_MS = 60 * 60_000
/** So long after the start the answers to that are waited for. */
const ANSWERS_MS = 3 * 60_000
/** The window comes up again. If it was the notification of Windows that somebody pressed, the work itself opens in this time, and needs no note. */
const SIGHT_MS = 400

let list: Reminder[] = []
let loaded: Promise<void> | null = null
const listeners = new Set<() => void>()
const put = (next: Reminder[]): void => { list = next; for (const listener of listeners) listener() }
/** Looks whether something is due. Set by the app. */
let checkNow = (): void => {}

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
    // The day that is expected is noted at once: the app may be closed before the next minute.
    set: (work, on) => void window.mangaShelf.setReminder(work, on).then((next) => { put(next); checkNow() }, () => showNotice('The reminder could not be kept. Try it once more.'))
  }
}

type Shelf = Pick<Library, 'series' | 'followed' | 'progress'>
/** Where the chapters of a work with a bell are waited for, the page it was read on last first. */
function pagesFor({ id, site }: Reminder, own: readonly OwnWork[], { progress }: Shelf): OwnWork[] {
  const readAt = ({ series }: OwnWork): number => (series && progress[series.id]?.updatedAt) || 0
  return placesOf(own, id, site).sort((a, b) => readAt(b) - readAt(a) || Number(b.site!.url === site) - Number(a.site!.url === site))
}

/** The pages of works with a bell. What is new there is told by it, so that nobody has to hear of it twice, and they are looked at more often. */
export async function pagesWithBell(library: Shelf): Promise<ReadonlySet<string>> {
  await load()
  const own = list.length ? ownWorksNow(library) : []
  return new Set(list.flatMap((reminder) => pagesFor(reminder, own, library).map(({ site }) => site!.url)))
}

/** Used once, by the app. */
export function useReminderChecks(): void {
  const { library, ready } = useLibrary()
  const { entry, navigate } = useNav()
  const latest = useRef({ library, route: entry.route })
  latest.current = { library, route: entry.route }
  const showUnseen = useRef(() => {})

  useEffect(() => {
    if (!ready || !hasBackend()) return
    const startedAt = Date.now()
    /** Whoever knows more was asked after the start, and has answered. */
    let isAnswered = false
    let wasAsked = false
    /** In the middle of a chapter the note of Windows is enough, and in a minimised window nobody sees one. These are shown afterwards. */
    let unseen: Due[] = []

    const workOf = (id: number, page?: string): OwnWork | null => {
      const { library: now } = latest.current
      const own = ownWorksNow(now)
      const reminder = list.find((one) => one.id === id)
      const pages = reminder ? pagesFor(reminder, own, now) : []
      return pages.find(({ site }) => site!.url === page) ?? pages[0] ?? own.find((one) => one.id === id) ?? null
    }
    /** Where the button of a notice leads: into the chapter when it is the one its reader opens next. To anybody who is not that far it would tell the end. */
    const wayTo = (ids: readonly number[], due?: Due): { reads: boolean; route: Route } => {
      const { library: now } = latest.current
      // Several at once: new chapters of works on sites stand there.
      if (ids.length > 1) return { reads: false, route: ids.every((id) => workOf(id)?.watched) ? { name: 'sources' } : { name: 'calendar' } }
      const work = workOf(ids[0], due?.page)
      const next = work?.series && nextUp(work.series, now.progress[work.series.id], readSet(now, work.series.id))
      if (work?.series && next && next.step === 'next' && due?.chapter && next.chapter.file === due.chapter) return { reads: true, route: readRoute(work.series, next.chapter.key, next.page, next.variant) }
      return { reads: false, route: work?.route ?? { name: 'calendar' } }
    }

    showUnseen.current = () => {
      if (!unseen.length || isReading(latest.current.route) || !isInSight()) return
      const today = dayHere(Date.now())
      const due = unseen.map((one) => saidOn(one, today))
      unseen = []
      for (const { title, text, ids } of announcements(due)) {
        const { reads, route } = wayTo(ids, due.find(({ id }) => id === ids[0]))
        showNotice(`${title}: ${text}`, [{ label: reads ? 'Read' : 'Show', run: () => navigate(route) }])
      }
    }

    /** Does something wait for an answer? */
    const check = (): boolean => {
      if (!list.length) return false
      const snapshot = calendarNow()
      const { library: now } = latest.current
      const own = ownWorksNow(now)
      const moment = Date.now()
      const isAsking = !isAnswered && moment - startedAt < ANSWERS_MS && (!snapshot || (snapshot.allowed && !snapshot.offline))
      const due: Due[] = []
      const changed: Reminder[] = []
      let waits = false
      for (const old of list) {
        const work = snapshot?.works.find(({ id }) => id === old.id)
        const pages = pagesFor(old, own, now)
        const site = pages[0]?.site!.url ?? old.site
        // A work that was given another name is told by that one. Its page may only have been found after the bell was switched on.
        const title = (own.find(({ id, kept }) => kept && id === old.id) ?? pages[0])?.title ?? old.title
        const reminder = title === old.title && site === old.site ? old : { ...old, title, ...(site ? { site } : {}) }
        const at = new Set(pages.map((page) => page.site!.url))
        const arrivals = now.news.flatMap(({ work: page, url, title: chapter, seenAt, sourceId }): Arrival[] =>
          (at.has(page) ? [{ page, url, title: chapter, seenAt, site: shortName(sourceName([...sourcesNow()], sourceId)) }] : []))
        const answer = checkReminder(reminder, {
          whenAt: work && snapshot ? (time) => whenOf(work, snapshot.pages, time) : null, noted: work?.updates?.days ?? [], askedAt: work?.updates?.askedAt ?? 0, isAsking,
          arrivals: at.size ? arrivals : null, pages: [...at]
        }, moment)
        if (answer.due) due.push(answer.due)
        if (answer.kept !== old) changed.push(answer.kept)
        waits ||= !!answer.waits
      }
      if (changed.length) {
        // Noted first: whatever happens to the notification, nothing is told a second time.
        const news = new Map(changed.map((reminder) => [reminder.id, reminder]))
        put(list.map((old) => news.get(old.id) ?? old))
        void window.mangaShelf.keepReminders(changed).catch((error) => console.error('The reminders could not be kept', error))
      }
      for (const { title, text, ids } of announcements(due)) window.mangaShelf.tellReminder({ title, text, ids })
      unseen = [...unseen.filter(({ id }) => !due.some((one) => one.id === id)), ...due]
      showUnseen.current()
      return waits
    }
    checkNow = check
    const look = (): void => {
      const { library: now } = latest.current
      const own = ownWorksNow(now)
      // Of a work on a site the arrival counts, and the app looks for that anyway.
      const works = list.filter((reminder) => !pagesFor(reminder, own, now).length).map(({ id }) => id)
      if (works.length) void lookAtCalendar({ works, famous: false })
      else isAnswered = true
    }
    const timers: number[] = []
    const first = window.setTimeout(() => void (async () => {
      await load()
      if (list.length) await readCalendar(list.map(({ id }) => id))
      // A day has come while the app was closed: whether a chapter came on it is asked at once.
      timers.push(window.setTimeout(look, check() ? 0 : LOOK_MS - FIRST_MS))
    })(), FIRST_MS)
    timers.push(first, window.setInterval(check, EVERY_MS), window.setInterval(look, LOOK_AGAIN_MS))
    const offs = [
      followSourceList(check),
      onCalendarNews(() => {
        const isAsked = !!calendarNow()?.asking
        // What was asked for is there: whatever it says is told now, and not in a minute.
        if (wasAsked && !isAsked) { isAnswered = true; wasAsked = false; check() }
        wasAsked = isAsked
      }),
      window.mangaShelf.onReminderOpened((ids) => { unseen = unseen.filter(({ id }) => !ids.includes(id)); navigate(wayTo(ids).route) }),
      onSight(() => { timers.push(window.setTimeout(() => showUnseen.current(), SIGHT_MS)) })
    ]
    return () => {
      checkNow = () => {}
      for (const timer of timers) window.clearTimeout(timer)
      for (const off of offs) off()
    }
  }, [ready, navigate])

  // A chapter that was just found is told at once.
  useEffect(() => { if (ready) checkNow() }, [ready, library.news])
  // The chapter was closed.
  useEffect(() => { showUnseen.current() }, [entry.route])
}
