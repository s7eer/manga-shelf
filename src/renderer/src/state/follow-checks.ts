/**
 * Looking for new chapters of everything that is followed or on the shelf: after
 * the start, every six hours while the app is open (a work with a bell every hour),
 * and when "Check now" is pressed. Gently: a site gets one request at a time with a
 * pause between them, and where its own list of newest chapters answers for a work,
 * that work's page is only asked for once a week. Rules and limits are in
 * shared/new-chapters.ts.
 */
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import { currentNews, isDue, JUST_NOW_MS, newsAbout, newsOf, newSince, seenMarks, settleByList, watchedWorks, type WatchedWork } from '../../../shared/new-chapters'
import type { SourceId, SourceMangaDetails } from '../../../shared/sources'
import { showNotice } from '../components/Notices'
import { notePageThere } from './gone-pages'
import { hasBackend, useLibrary } from './library'
import { isReading, useNav } from './nav'
import { pagesWithBell } from './reminders'
import { goThrough, meaningOf, unheardLast, type NoPage } from './site-round'

const START_MS = 8_000
/** How often it is looked whether a work is due (checkEvery in shared/new-chapters.ts). */
const LOOK_MS = 10 * 60_000
/** Between two requests to one site. */
const GAP_MS = 1_200
const SITES_AT_ONCE = 3
/** A page that refused although its site was there is not asked for again before this, by itself. */
const REFUSED_MS = 6 * 60 * 60_000
/** What a round finds is gathered this long: noting it writes the whole library, which a weak PC feels. */
const TOGETHER_MS = 8_000
/** When the page of each work was read last. Lost with the window's own storage, which only costs one more look. */
const PAGES_KEY = 'manga-shelf.work-pages'
const MAX_PAGES = 1000

export interface FollowChecks {
  running: boolean
  done: number
  total: number
  /** When the last round ended, and how many new chapters it brought. */
  endedAt: number | null
  found: number
  /** Sites that did not answer in the last round. */
  silent: SourceId[]
  /** Addresses of works whose page refuses, and when it did last: nobody can say what is new in them. */
  refused: ReadonlyMap<string, number>
}

let state: FollowChecks = { running: false, done: 0, total: 0, endedAt: null, found: 0, silent: [], refused: new Map() }
/** Works that did not answer lately, and how often in a row: they are asked last. */
const unheard = new Map<string, number>()
const listeners = new Set<() => void>()
const change = (next: Partial<FollowChecks>): void => {
  state = { ...state, ...next }
  for (const listener of listeners) listener()
}

const sleep = (ms: number): Promise<void> => new Promise((done) => { window.setTimeout(done, ms) })

let pagesRead: Map<string, number> | null = null
function pages(): Map<string, number> {
  if (pagesRead) return pagesRead
  pagesRead = new Map()
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(PAGES_KEY) ?? '[]')
    for (const entry of Array.isArray(raw) ? raw : []) if (Array.isArray(entry) && typeof entry[0] === 'string' && typeof entry[1] === 'number') pagesRead.set(entry[0], entry[1])
  } catch { /* It is only asked for sooner. */ }
  return pagesRead
}
function notePage(url: string): void {
  pages().delete(url)
  pages().set(url, Date.now())
  try { window.localStorage.setItem(PAGES_KEY, JSON.stringify([...pages()].slice(-MAX_PAGES))) } catch { /* the same */ }
}

/**
 * Keeps what a work's page says, when the work is in the library or followed: its
 * chapters, what is new among them, and that it was looked at. Answers how many were new.
 */
export function useNoteWork(): (details: SourceMangaDetails) => number {
  const { library, saveWebWork, noteLooks } = useLibrary()
  const latest = useRef(library)
  latest.current = library
  return useCallback((details) => {
    const { series, followed } = latest.current
    const inLibrary = series.find((entry) => entry.web?.url === details.url)
    const follow = followed.find((entry) => entry.url === details.url)
    if (!inLibrary && !follow) return 0
    const added = inLibrary ? saveWebWork(details).added : 0
    const now = Date.now()
    notePage(details.url)
    notePageThere(details.url, true)
    // A work on the shelf notes its new chapters itself; one that is only followed is compared with what was there last time.
    const found = follow && !inLibrary?.web?.shelved ? newsOf(details, newSince(details.chapters, follow.seen, follow.followedAt, now), now) : []
    const locked = details.chapters.flatMap((chapter) => (chapter.locked ? [chapter.url] : []))
    noteLooks([{ url: details.url, seen: seenMarks(details.chapters), completed: details.status === 'completed', kind: details.kind, locked }], found)
    return inLibrary?.web?.shelved ? added : found.length
  }, [saveWebWork, noteLooks])
}

/** The rounds of the app itself, the first one after its start, and "Check now": that one leaves out only what was looked at a moment ago. */
type Reason = 'start' | 'again' | 'pressed'

/** One round over every work that is due. */
function useCheckRound(): (reason: Reason) => Promise<void> {
  const { library, noteLooks } = useLibrary()
  const noteWork = useNoteWork()
  const latest = useRef(library)
  latest.current = library

  return useCallback(async (reason): Promise<void> => {
    if (state.running || !hasBackend()) return
    const bells = await pagesWithBell(latest.current)
    const now = Date.now()
    const due = watchedWorks(latest.current, bells).filter((work) => (reason === 'pressed' ? now - work.checkedAt > JUST_NOW_MS : isDue(work, now, reason === 'start') && now - (state.refused.get(work.url) ?? 0) > REFUSED_MS))
    if (!due.length) {
      if (reason === 'pressed') change({ endedAt: now, found: 0, silent: [] })
      return
    }
    // Another round may have begun while the bells were read.
    if (state.running) return
    change({ running: true, done: 0, total: due.length, found: 0, silent: [] })
    const bySite = new Map<SourceId, WatchedWork[]>()
    for (const work of due) bySite.set(work.sourceId, [...(bySite.get(work.sourceId) ?? []), work])
    const step = (count = 1): void => change({ done: state.done + count })

    /** Pages that were read, and works that have nothing new, since the library was written last. */
    let answers: SourceMangaDetails[] = []
    let quiet: string[] = []
    let notedAt = now
    const note = (): void => {
      const found = answers.reduce((sum, details) => sum + noteWork(details), 0)
      if (quiet.length) noteLooks(quiet.map((url) => ({ url })), [])
      if (found) change({ found: state.found + found })
      answers = []
      quiet = []
      notedAt = Date.now()
    }

    /** One work's page, or why it did not come. */
    const look = async (work: WatchedWork): Promise<NoPage | null> => {
      const answer = await window.mangaShelf.sourceManga(work.sourceId, work.url).catch(() => null)
      const why = answer?.ok ? null : answer ? meaningOf(answer.error) : 'silent'
      if (answer?.ok) answers.push(answer.value)
      // Gone is an answer: asking again every few minutes brings nothing.
      else if (why === 'gone') quiet.push(work.url)
      if (answer && !answer.ok && answer.error === 'not-found') notePageThere(work.url, false)
      if (!why || why === 'gone') unheard.delete(work.url)
      if (Date.now() - notedAt >= TOGETHER_MS) note()
      return why
    }

    const site = async (sourceId: SourceId, works: WatchedWork[]): Promise<void> => {
      let ask = works
      let listed = false
      if (works.length > 1) {
        const listing = await window.mangaShelf.newestOnSource(sourceId).catch(() => null)
        if (listing?.ok) {
          listed = true
          const settled = settleByList(works, listing.value.items, (url) => pages().get(url) ?? 0)
          ask = settled.ask
          quiet.push(...settled.quiet.map((work) => work.url))
          step(settled.quiet.length)
          if (ask.length) await sleep(GAP_MS)
        } else if (listing?.error === 'closed') {
          quiet.push(...works.map((work) => work.url))
          step(works.length)
          return
        }
      }
      if (!ask.length) return
      const end = await goThrough(unheardLast(ask, unheard), { listed, look, rest: () => sleep(GAP_MS), done: step })
      for (const { url } of end.unheard) unheard.set(url, (unheard.get(url) ?? 0) + 1)
      const refused = new Map([...state.refused].filter(([url]) => !ask.some((work) => work.url === url)))
      for (const { url } of end.refused) {
        refused.set(url, Date.now())
        // Nothing new is found there meanwhile, so its bell goes by the day of the calendar.
        notePageThere(url, false)
      }
      change({ refused, ...(end.silent ? { silent: [...state.silent, sourceId] } : {}) })
    }

    const queue = [...bySite]
    const worker = async (): Promise<void> => {
      for (let next = queue.shift(); next; next = queue.shift()) await site(...next)
    }
    try {
      await Promise.all(Array.from({ length: SITES_AT_ONCE }, worker))
    } finally {
      note()
      change({ running: false, endedAt: Date.now() })
    }
  }, [noteWork, noteLooks])
}

/** The state of the checks, and the button. */
export function useFollowChecks(): FollowChecks & { checkNow(): void } {
  const run = useCheckRound()
  const checks = useSyncExternalStore((listener) => { listeners.add(listener); return () => { listeners.delete(listener) } }, () => state)
  return { ...checks, checkNow: () => void run('pressed') }
}

/** Runs the checks by themselves, and notes which new chapters were opened. Used once, by the app. */
export function useWebShelfUpdates(): void {
  const { library, ready, openNews } = useLibrary()
  const { entry, navigate } = useNav()
  const run = useCheckRound()
  const latest = useRef(library)
  latest.current = library
  /** On the Sites page the list itself says it; in the middle of a chapter nobody wants to know. */
  const quiet = useRef(false)
  quiet.current = isReading(entry.route) || entry.route.name === 'sources'

  useEffect(() => {
    if (!ready || !hasBackend()) return
    const round = async (reason: Reason): Promise<void> => {
      const before = state.endedAt
      const started = Date.now()
      await run(reason)
      if (state.endedAt === before || !state.found) return
      // The library has what was found a moment later. Works with a reminder are told by their name (state/reminders.ts).
      await sleep(100)
      const bells = await pagesWithBell(latest.current)
      const told = currentNews(latest.current).filter((entry) => entry.seenAt >= started && bells.has(entry.work)).length
      const found = state.found - told
      if (found > 0 && !quiet.current) showNotice(`${found} new chapter${found === 1 ? '' : 's'} on your sites`, [{ label: 'Show', run: () => navigate({ name: 'sources' }) }])
    }
    const first = window.setTimeout(() => void round('start'), START_MS)
    const timer = window.setInterval(() => void round('again'), LOOK_MS)
    return () => { window.clearTimeout(first); window.clearInterval(timer) }
  }, [ready, run, navigate])

  // Opening a chapter, from wherever, is what makes it no longer new.
  const { route } = entry
  const open = route.name === 'novel' || route.name === 'reader' ? library.series.find((series) => series.id === route.seriesId) : undefined
  const chapter = open && (route.name === 'novel' || route.name === 'reader') ? open.chapters.find((one) => one.key === route.chapterKey) : undefined
  // A work that lies in a folder here can be followed on its site as well.
  const opened = route.name === 'source-reader' ? route.chapterUrl : route.name === 'novel' ? chapter?.file : open && chapter ? newsAbout(library.news, open, [chapter]).join('\n') : undefined
  useEffect(() => { if (opened) openNews(opened.split('\n')) }, [opened, openNews])
}
