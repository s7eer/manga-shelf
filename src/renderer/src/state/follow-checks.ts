/**
 * Looking for new chapters of everything that is followed or on the shelf: after
 * the start, every six hours while the app is open, and when "Check now" is
 * pressed. Gently: a site gets one request at a time with a pause between them,
 * and where its own list of newest chapters answers for a work, that work's page
 * is only asked for once a week. Rules and limits are in shared/new-chapters.ts.
 */
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import { currentNews, isDue, newsOf, newSince, seenMarks, settleByList, watchedWorks, type WatchedWork } from '../../../shared/new-chapters'
import type { SourceId, SourceMangaDetails } from '../../../shared/sources'
import { showNotice } from '../components/Notices'
import { hasBackend, useLibrary } from './library'
import { isReading, useNav } from './nav'
import { isReminded } from './reminders'

const START_MS = 8_000
/** How often it is looked whether a work is due. Each work is due every six hours. */
const LOOK_MS = 10 * 60_000
/** Between two requests to one site. */
const GAP_MS = 1_200
const SITES_AT_ONCE = 3
/** "Check now" leaves out what was looked at a moment ago (the main process keeps a work's page as long). */
const JUST_NOW_MS = 5 * 60_000
/** A site that fails this often in a row is left alone until the next round. */
const PATIENCE = 2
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
}

let state: FollowChecks = { running: false, done: 0, total: 0, endedAt: null, found: 0, silent: [] }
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
    // A work on the shelf notes its new chapters itself; one that is only followed is compared with what was there last time.
    const found = follow && !inLibrary?.web?.shelved ? newsOf(details, newSince(details.chapters, follow.seen, follow.followedAt, now), now) : []
    const locked = details.chapters.flatMap((chapter) => (chapter.locked ? [chapter.url] : []))
    noteLooks([{ url: details.url, seen: seenMarks(details.chapters), completed: details.status === 'completed', kind: details.kind, locked }], found)
    return inLibrary?.web?.shelved ? added : found.length
  }, [saveWebWork, noteLooks])
}

/** One round: every work that is due, or with `force` every one that was not looked at just now. */
function useCheckRound(): (force: boolean) => Promise<void> {
  const { library, noteLooks } = useLibrary()
  const noteWork = useNoteWork()
  const latest = useRef(library)
  latest.current = library

  return useCallback(async (force: boolean): Promise<void> => {
    if (state.running || !hasBackend()) return
    const now = Date.now()
    const due = watchedWorks(latest.current).filter((work) => (force ? now - work.checkedAt > JUST_NOW_MS : isDue(work, now)))
    if (!due.length) {
      if (force) change({ endedAt: now, found: 0, silent: [] })
      return
    }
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

    /** One work's page. False when the site did not answer. */
    const look = async (work: WatchedWork): Promise<boolean> => {
      const answer = await window.mangaShelf.sourceManga(work.sourceId, work.url).catch(() => null)
      // "Not found" is an answer: the work is gone, or its site was removed, and asking again every few minutes brings nothing.
      if (!answer || (!answer.ok && answer.error !== 'not-found' && answer.error !== 'no-site')) return false
      if (answer.ok) answers.push(answer.value)
      else quiet.push(work.url)
      if (Date.now() - notedAt >= TOGETHER_MS) note()
      return true
    }

    const site = async (sourceId: SourceId, works: WatchedWork[]): Promise<void> => {
      let ask = works
      if (works.length > 1) {
        const listing = await window.mangaShelf.newestOnSource(sourceId).catch(() => null)
        if (listing?.ok) {
          const settled = settleByList(works, listing.value.items, (url) => pages().get(url) ?? 0)
          ask = settled.ask
          quiet.push(...settled.quiet.map((work) => work.url))
          step(settled.quiet.length)
          if (ask.length) await sleep(GAP_MS)
        }
      }
      let failed = 0
      for (const [index, work] of ask.entries()) {
        if (index) await sleep(GAP_MS)
        failed = (await look(work)) ? 0 : failed + 1
        if (failed >= PATIENCE) { step(ask.length - index); break }
        step()
      }
      if (failed) change({ silent: [...state.silent, sourceId] })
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
  return { ...checks, checkNow: () => void run(true) }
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
    const round = async (): Promise<void> => {
      const before = state.endedAt
      const started = Date.now()
      await run(false)
      if (state.endedAt === before || !state.found) return
      // The library has what was found a moment later. Works with a reminder are told by their name (state/reminders.ts).
      await sleep(100)
      const told = currentNews(latest.current).filter((entry) => entry.seenAt >= started && isReminded(entry.work, latest.current)).length
      const found = state.found - told
      if (found > 0 && !quiet.current) showNotice(`${found} new chapter${found === 1 ? '' : 's'} on your sites`, [{ label: 'Show', run: () => navigate({ name: 'sources' }) }])
    }
    const first = window.setTimeout(() => void round(), START_MS)
    const timer = window.setInterval(() => void round(), LOOK_MS)
    return () => { window.clearTimeout(first); window.clearInterval(timer) }
  }, [ready, run, navigate])

  // Opening a chapter, from wherever, is what makes it no longer new.
  const { route } = entry
  const opened = route.name === 'source-reader' ? route.chapterUrl
    : route.name === 'novel' ? library.series.find((series) => series.id === route.seriesId)?.chapters.find((chapter) => chapter.key === route.chapterKey)?.file
    : undefined
  useEffect(() => { if (opened) openNews([opened]) }, [opened, openNews])
}
