/**
 * Looking for new chapters of everything that is followed or on the shelf: after
 * the start, every six hours while the app is open, and when "Check now" is
 * pressed. Gently: a site gets one request at a time with a pause between them,
 * and where its own list of newest chapters answers for a work, that work's page
 * is not asked for at all. Rules and limits are in shared/new-chapters.ts.
 */
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import { isDue, newsOf, newSince, seenMarks, settleByList, type WatchedWork } from '../../../shared/new-chapters'
import type { SourceId, SourceMangaDetails } from '../../../shared/sources'
import type { Library } from '../../../shared/types'
import { showNotice } from '../components/Notices'
import { hasBackend, useLibrary } from './library'
import { isReading, useNav } from './nav'

const START_MS = 8_000
/** How often it is looked whether a work is due. Each work is due every six hours. */
const LOOK_MS = 10 * 60_000
/** Between two requests to one site. */
const GAP_MS = 1_200
const SITES_AT_ONCE = 3
/** "Check now" leaves out what was looked at a moment ago. */
const JUST_NOW_MS = 60_000
/** A site that fails this often in a row is left alone until the next round. */
const PATIENCE = 2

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

/** Every work that is watched, once: followed ones, and works on the shelf that are read on a site. */
export function watchedWorks(library: Library): WatchedWork[] {
  const works = new Map<string, WatchedWork>()
  for (const entry of library.followed) {
    works.set(entry.url, { sourceId: entry.sourceId, url: entry.url, checkedAt: entry.checkedAt ?? 0, completed: entry.completed === true, touchedAt: entry.followedAt })
  }
  for (const series of library.series) {
    const known = series.web && works.get(series.web.url)
    if (!series.web || (!series.web.shelved && !known)) continue
    const read = library.progress[series.id]?.updatedAt ?? 0
    works.set(series.web.url, {
      sourceId: series.web.sourceId, url: series.web.url,
      // A followed work that is only read has a list of its own to compare with.
      checkedAt: series.web.shelved ? Math.min(series.web.checkedAt, known?.checkedAt ?? Infinity) : known!.checkedAt,
      completed: series.web.completed ?? known?.completed ?? false, touchedAt: Math.max(read, series.addedAt, known?.touchedAt ?? 0)
    })
  }
  return [...works.values()]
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
    // A work on the shelf notes its new chapters itself; one that is only followed is compared with what was there last time.
    const found = follow && !inLibrary?.web?.shelved ? newsOf(details, newSince(details.chapters, follow.seen, follow.followedAt, now), now) : []
    noteLooks([{ url: details.url, seen: seenMarks(details.chapters), completed: details.status === 'completed' }], found)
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

    /** One work's page. False when the site did not answer. */
    const look = async (work: WatchedWork): Promise<boolean> => {
      const answer = await window.mangaShelf.sourceManga(work.sourceId, work.url).catch(() => null)
      // "Not found" is an answer: the work is gone, and asking again every few minutes brings nothing.
      if (!answer || (!answer.ok && answer.error !== 'not-found')) return false
      if (answer.ok) change({ found: state.found + noteWork(answer.value) })
      else noteLooks([{ url: work.url }], [])
      return true
    }

    const site = async (sourceId: SourceId, works: WatchedWork[]): Promise<void> => {
      let ask = works
      if (works.length > 1) {
        const listing = await window.mangaShelf.newestOnSource(sourceId).catch(() => null)
        if (listing?.ok) {
          const settled = settleByList(works, listing.value.items)
          ask = settled.ask
          if (settled.quiet.length) { noteLooks(settled.quiet.map((work) => ({ url: work.url })), []); step(settled.quiet.length) }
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
  /** On the Sites page the list itself says it; in the middle of a chapter nobody wants to know. */
  const quiet = useRef(false)
  quiet.current = isReading(entry.route) || entry.route.name === 'sources'

  useEffect(() => {
    if (!ready || !hasBackend()) return
    const round = async (): Promise<void> => {
      const before = state.endedAt
      await run(false)
      if (state.endedAt === before || !state.found || quiet.current) return
      showNotice(`${state.found} new chapter${state.found === 1 ? '' : 's'} on your sites`, [{ label: 'Show', run: () => navigate({ name: 'sources' }) }])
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
