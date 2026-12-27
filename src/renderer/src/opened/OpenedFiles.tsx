import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { apart } from '../../../shared/apart'
import { presentError } from '../../../shared/errors'
import type { NextUp } from '../../../shared/next-up'
import { isLoose } from '../../../shared/loose-files'
import { chaptersIn, fileOfChapter, findInLibrary, openedKey, recall, type FoundFile, type GivenChapters, type GivenFiles, type GivenWork, type OpenedWork, type OpenProblem } from '../../../shared/opened'
import type { Chapter, Progress, Series } from '../../../shared/types'
import { showNotice } from '../components/Notices'
import { requestAdding } from '../state/files-to-add'
import { sayLastWords } from '../state/last-words'
import { hasBackend, useLibrary } from '../state/library'
import { isReading, useNav, type Route } from '../state/nav'
import { lookAtWork } from '../state/scan-work'
import { readRoute } from '../state/web-library'
import { wishFor } from '../translation-files/wishes'
import { keepWork } from './keep-work'
import { moveIn, sameChapters, type ChapterThere } from './move-in'
import { changed, givenChapters, givenName, grown, openedAt, openWith, startInLibrary, startOf, toOpened } from './opened-work'
import { OpenProblems } from './OpenProblems'

/** One of several things that were given together. */
export interface Beside {
  name: string
  /** It is the one on the screen. */
  isOpen: boolean
  open(): void
}

interface OpenedValue {
  /** The name of what was given at the start, while it is looked at: Home is not drawn for that moment. */
  opening: string | null
  works: ReadonlyMap<string, OpenedWork>
  /**
   * Something was read or changed in a work that is open. It is remembered with the file of this chapter (null: of the one that is
   * being read, undefined: not at all).
   */
  change(id: string, chapterKey: string | null | undefined, change: (work: OpenedWork) => OpenedWork): void
  /** This chapter is on the screen. The place of its work can be another one: whoever looks around keeps it. */
  see(id: string, chapterKey: string): void
  /** Goes up when another file takes the place of the one in the reader. */
  turn: number
  /** All that was given together with the work on the screen, when that is more than one. */
  beside: Beside[]
  /** The work on the screen is not in the library. */
  isOnlyOpen: boolean
  /** Puts it there; null when it cannot be kept. */
  keep: (() => void) | null
  /** It is on its way there, or has just come. */
  keeping: 'now' | 'done' | null
}

const OpenedContext = createContext<OpenedValue | null>(null)

/** The name of a file inside a line. Its ending stays at the right, also behind an Arabic name. */
const fileName = (name: string): string => `\u2066${name}\u2069`
const leftOut = ([first, ...others]: OpenProblem[]): string => {
  if (!others.length) return `${fileName(first.name)} could not be opened. ${first.message}`
  const more = others.length > 2 ? ` and ${others.length - 2} more` : ''
  return `${others.length + 1} files could not be opened: ${[first, ...others].slice(0, 3).map(({ name }) => fileName(name)).join(', ')}${more}.`
}

const sleep = (ms: number): Promise<void> => new Promise((done) => { window.setTimeout(done, ms) })
/** Opened a moment ago and not read yet: when an earlier file arrives late, the reader begins there. */
const JUST_NOW_MS = 5000
const DONE_MS = 5000
/** The library shows a work it was given at once. When it does not, the button comes back. */
const ARRIVED_MS = 2000
/** A drive that is asleep, or a book of many megabytes: after this long the person hears that something happens. */
const SLOW_MS = 1200
const BUSY_MS = 300
/** At the start the window waits for the file, but not until a drive on the network has given up. */
const START_MS = 4000

export function OpenedFiles({ children }: { children: ReactNode }) {
  const library = useLibrary()
  const nav = useNav()
  const [opening, setOpening] = useState<string | null>(() => (hasBackend() ? window.mangaShelf.givenName() : null))
  const { route } = nav.entry
  const { series: all, progress: places } = library.library
  /** The work on the screen, by its id in the library or here. */
  const shownId = 'seriesId' in route ? route.seriesId : route.name === 'source-reader' ? all.find(({ web }) => web?.url === route.mangaUrl)?.id ?? '' : ''
  const latest = useRef({ library, nav, opening, shownId })
  latest.current = { library, nav, opening, shownId }
  const [works, setWorks] = useState<ReadonlyMap<string, OpenedWork>>(new Map())
  /** The same as of this moment, ahead of what is drawn. */
  const now = useRef(works)
  const [given, setGiven] = useState<GivenFiles | null>(null)
  const [problems, setProblems] = useState<OpenProblem[]>([])
  const [turn, setTurn] = useState(0)
  const [keeping, setKeeping] = useState<{ id: string; state: 'now' | 'done' } | null>(null)
  /** What the last opening led to. */
  const last = useRef<{ id: string; key: string; at: number } | null>(null)
  /** The work each of the given files was opened as, by `openedKey`. */
  const openedAs = useRef(new Map<string, string>())
  /** Works that came into the library while they were open: the id there, and the one here. */
  const moved = useRef(new Map<string, { id: string; place?: Progress }>())
  /** Works somebody keeps that have not come there yet. */
  const onTheWay = useRef(new Set<string>())
  /** The chapter on the screen, as the reader tells it. */
  const onScreen = useRef({ id: '', key: '' })
  const see = useCallback((id: string, key: string): void => { onScreen.current = { id, key } }, [])

  const setWork = useCallback((work: OpenedWork): void => {
    now.current = new Map(now.current).set(work.series.id, work)
    setWorks(now.current)
  }, [])

  const change = useCallback((id: string, chapterKey: string | null | undefined, how: (work: OpenedWork) => OpenedWork): void => {
    const work = now.current.get(id)
    if (!work) return
    const { work: next, note } = changed(work, chapterKey === null ? work.progress?.chapterKey : chapterKey, how)
    if (next !== work) setWork(next)
    if (note) window.mangaShelf.rememberOpened(note)
  }, [setWork])

  /* ---------- opening ---------- */
  /** In place of the reader that is open: Back leads to where that one was opened from. */
  const show = useCallback((route: Route): void => {
    for (const dialog of document.querySelectorAll<HTMLDialogElement>('dialog[open]')) dialog.close()
    const { entry, replace, navigate } = latest.current.nav
    if (!isReading(entry.route)) { navigate(route); return }
    replace(route)
    setTurn((count) => count + 1)
  }, [])
  const showSpot = useCallback((series: Series, { chapter, page, share, variant }: Pick<NextUp, 'chapter' | 'page' | 'share' | 'variant'>): void => {
    show(readRoute(series, chapter.key, page, variant, share))
  }, [show])

  /** Is one of these chapters on the screen? The file was opened again while it is being read. */
  const isShown = useCallback((id: string, chapters: GivenChapters): boolean => {
    const { library: { library: { progress } }, nav: { entry: { route: at } }, shownId: shown } = latest.current
    const { id: seen, key } = onScreen.current
    if (!isReading(at) || shown !== id || seen !== id || !chapters.has(key)) return false
    const place = now.current.get(id)?.progress ?? progress[id]
    const edition = chapters.get(key)
    return edition === undefined || edition === (place?.chapterKey === key ? place.variant : null)
  }, [])

  /** The work of the library that has all of this. A file that came into its folder a moment ago is looked for there. */
  const inLibrary = useCallback(async ({ given, scan, page }: GivenWork): Promise<FoundFile | null> => {
    // A folder can hold chapters of a work without being its folder.
    const files = scan.loose ? given : [...new Set(scan.chapters.map((chapter) => fileOfChapter(scan, chapter).path))]
    const look = (): FoundFile | null => findInLibrary(latest.current.library.library, given, !page) ?? (files === given ? null : findInLibrary(latest.current.library.library, files, !page))
    const known = look()
    if (known) return known
    const wanted = openedKey(files[0])
    const [home] = latest.current.library.library.series.filter((series) => !series.web && !isLoose(series))
      .flatMap((series) => [series.rootPath, ...(series.folders ?? [])].map((folder) => ({ series, folder: `${openedKey(folder)}\\` })))
      .filter(({ folder }) => wanted.startsWith(folder)).sort((a, b) => b.folder.length - a.folder.length)
    const fresh = home && await lookAtWork(home.series).catch(() => null)
    if (!fresh || !chaptersIn(fresh.scan as Pick<Series, 'rootPath' | 'chapters'>, new Set([wanted])).size) return null
    const { scan: now, ...options } = fresh
    latest.current.library.rescanSeries(home.series.id, now, options)
    // The library has it once it was drawn.
    for (let tries = 0; tries < 40; tries++) {
      await sleep(25)
      const found = look()
      if (found) return found
    }
    return null
  }, [])

  const openWork = useCallback(async (work: GivenWork): Promise<void> => {
    const found = await inLibrary(work)
    const note = (id: string): void => { for (const file of work.given) openedAs.current.set(openedKey(file), id) }
    if (found) {
      const { library } = latest.current
      const { progress, read, bookmarks } = library.library
      const { series } = found
      const { id } = series
      note(id)
      const start = startInLibrary(found, work.places, progress[id], read[id] ?? [])
      if (!start || isShown(id, found.chapters)) return
      // It was read before it came there, and the library knows nothing of that yet.
      if (work.places.length && !progress[id] && !read[id]?.length && !bookmarks[id]?.length) moveIn(recall(series, work.places), series, sameChapters(series, series), library.library, library)
      const edition = found.chapters.get(start.chapter.key)
      showSpot(series, { ...start, ...(edition === undefined ? {} : { variant: edition }), ...(work.page ? { page: work.page, share: undefined } : {}) })
      return
    }
    const before = openWith(now.current.values(), work.given)
    const opened = before ? grown(before, work) : toOpened(work)
    const { id } = opened.series
    const start = startOf(opened, work)
    if (!start) return
    note(id)
    if (before && !work.page && isShown(id, givenChapters(opened.series, work.given))) { setWork(opened); return }
    setWork(openedAt(opened, start))
    if (start.step !== 'resume') last.current = { id, key: start.chapter.key, at: Date.now() }
    showSpot(opened.series, start)
  }, [inLibrary, isShown, setWork, showSpot])

  /** More of what was given together arrived later. */
  const takeMore = useCallback((batch: GivenFiles): void => {
    for (const work of batch.works) {
      const open = openWith(now.current.values(), work.given)
      if (!open) continue
      const more = grown(open, work)
      setWork(more)
      for (const file of work.given) openedAs.current.set(openedKey(file), open.series.id)
      const { id, key, at } = last.current ?? { id: '', key: '', at: 0 }
      const [[first, edition]] = givenChapters(more.series, work.given)
      const place = more.progress
      if (id !== open.series.id || first === key || Date.now() - at > JUST_NOW_MS || (place && (place.chapterKey !== key || place.page > 2))) continue
      const chapter = more.series.chapters.find((entry) => entry.key === first)!
      last.current = { id, key: first, at }
      setWork(openedAt(more, { chapter, page: 1, variant: null, step: 'start' }))
      showSpot(more.series, { chapter, page: 1, variant: edition ?? null })
    }
  }, [setWork, showSpot])

  const batches = useRef<GivenFiles | null>(null)
  const arrive = useCallback(async (batch: GivenFiles): Promise<void> => {
    const before = batches.current?.id === batch.id ? batches.current : null
    batches.current = batch
    setGiven(batch)
    const [first] = batch.works
    const opened = !!before && (before.works.length > 0 || before.shelves.length > 0)
    if (opened) takeMore(batch)
    else if (first) {
      last.current = null
      await openWork(first)
    } else if (batch.shelves.length) requestAdding(batch.shelves)
    for (const path of batch.translations) if (!before?.translations.includes(path)) wishFor({ path, withOthers: batch.works.length + batch.shelves.length > 0 })
    const said = new Set(before?.problems.map(({ name }) => name))
    const fresh = batch.problems.filter(({ name }) => !said.has(name))
    if (!first && !batch.shelves.length) setProblems(batch.problems)
    else {
      setProblems([])
      if (fresh.length) showNotice(leftOut(fresh))
    }
  }, [openWork, takeMore])

  const { ready, loadError, recovery } = library
  const usable = ready && !loadError && !recovery
  const taking = useRef<'no' | 'yes' | 'again'>('no')
  const take = useCallback(async (): Promise<void> => {
    if (taking.current !== 'no') { taking.current = 'again'; return }
    do {
      taking.current = 'yes'
      // While a backup is restored nobody closes its dialog. The window begins anew after it, and that one asks for the files.
      while (document.querySelector('dialog[open][closedby="none"]')) await sleep(BUSY_MS)
      const name = window.mangaShelf.givenName()
      const slow = name ? window.setTimeout(() => { setOpening(null); showNotice(`Opening ${fileName(name)}…`) }, latest.current.opening === null ? SLOW_MS : START_MS) : undefined
      try {
        const batch = await window.mangaShelf.takeGiven()
        if (batch) await arrive(batch)
      } catch (error) {
        showNotice(presentError(error).message)
      } finally { window.clearTimeout(slow) }
    } while ((taking.current as string) === 'again')
    taking.current = 'no'
    setOpening(null)
  }, [arrive])
  useEffect(() => {
    if (!usable || !hasBackend()) return
    void take()
    return window.mangaShelf.onGiven(() => void take())
  }, [usable, take])

  /* ---------- into the library, and out of it again ---------- */
  // Whoever takes the work out of the library again reads on where they are.
  useEffect(() => {
    const here = moved.current.get(shownId)
    if (here && places[shownId]) here.place = places[shownId]
  }, [places, shownId])
  /** The library has all that was opened of this work: its place, its marks and its look go there. Null while something is missing there. */
  const bring = useCallback((work: OpenedWork, chapter: Chapter): (ChapterThere & { there: Series }) | null => {
    const { library } = latest.current
    const there = findInLibrary(library.library, [fileOfChapter(work.series, chapter).path])?.series
    if (!there) return null
    const names = sameChapters(work.series, there)
    const to = names.get(chapter.key)
    const files = [...openedAs.current].flatMap(([file, id]) => (id === work.series.id ? [file] : []))
    if (!to || ![...givenChapters(work.series, files).keys()].every((key) => names.has(key))) return null
    onTheWay.current.delete(work.series.id)
    moveIn(work, there, names, library.library, library)
    moved.current.set(there.id, { id: work.series.id, place: work.progress })
    return { ...to, there }
  }, [])
  // Before anything is drawn: nobody sees a reader without its chapter.
  useLayoutEffect(() => {
    // Kept, and left before it had come: its place goes along all the same.
    for (const id of onTheWay.current) {
      const work = id === shownId ? undefined : now.current.get(id)
      if (work) bring(work, work.series.chapters.find(({ key }) => key === work.progress?.chapterKey) ?? work.series.chapters[0])
    }
    if (route.name !== 'reader' && route.name !== 'novel') return
    const back = moved.current.get(route.seriesId)
    const work = now.current.get(back?.id ?? route.seriesId)
    const chapter = work?.series.chapters.find(({ key }) => key === (work.progress?.chapterKey ?? route.chapterKey))
    if (!work || !chapter) return
    if (back) {
      const there = all.find(({ id }) => id === route.seriesId)
      const names = there && sameChapters(work.series, there)
      if (names?.has(chapter.key)) return
      moved.current.delete(route.seriesId)
      const place = back.place && work.series.chapters.some(({ key }) => key === back.place!.chapterKey) ? back.place : work.progress
      if (place) setWork({ ...work, progress: place })
      // For a moment the reader had no such chapter, so it opens anew.
      const at = place ?? { chapterKey: route.chapterKey, page: 1, variant: null }
      show(readRoute(work.series, at.chapterKey, at.page, at.variant, place?.share))
      return
    }
    const to = bring(work, chapter)
    if (!to) return
    const { there } = to
    setKeeping((old) => (old?.id === work.series.id ? { id: there.id, state: 'done' } : old))
    // The page stays as it is while its chapter has the same name there.
    if (to.key === chapter.key && !to.variant && !there.web) latest.current.nav.replace({ ...route, seriesId: there.id })
    else show(readRoute(there, to.key, work.progress?.page ?? 1, to.variant, work.progress?.share))
  }, [all, route, shownId, bring, setWork, show])

  const work = works.get(shownId)
  const isOnlyOpen = !!work
  const canKeep = !!work && work.around !== 'temporary'
  const keep = useCallback((): void => {
    // A strip and a text write their place down only now and then.
    sayLastWords()
    const open = now.current.get(shownId)
    if (!open) return
    setKeeping({ id: shownId, state: 'now' })
    onTheWay.current.add(shownId)
    void keepWork(open, () => latest.current.library).then(() => sleep(ARRIVED_MS), (error) => showNotice(presentError(error).message)).then(() => {
      onTheWay.current.delete(shownId)
      setKeeping((old) => (old?.id === shownId && old.state === 'now' ? null : old))
    })
  }, [shownId])
  useEffect(() => {
    if (keeping?.state !== 'done') return
    const timer = window.setTimeout(() => setKeeping(null), DONE_MS)
    return () => window.clearTimeout(timer)
  }, [keeping])

  const beside = useMemo((): Beside[] => {
    if (!given || given.works.length + given.shelves.length < 2) return []
    const shown = new Set([shownId, moved.current.get(shownId)?.id].filter(Boolean))
    const list = given.works.map((one): Beside => ({
      name: givenName(one).map(apart).join(' · '), isOpen: one.given.some((file) => shown.has(openedAs.current.get(openedKey(file)))), open: () => void openWork(one)
    }))
    return list.some(({ isOpen }) => isOpen) ? [...list, ...given.shelves.map((folder): Beside => ({ name: `${apart(folder.split('\\').filter(Boolean).pop() ?? folder)}…`, isOpen: false, open: () => requestAdding([folder]) }))] : []
  }, [given, shownId, openWork])

  const value = useMemo((): OpenedValue => ({
    opening, works, change, see, turn, beside, isOnlyOpen, keep: canKeep ? keep : null, keeping: keeping?.id === shownId ? keeping.state : null
  }), [opening, works, change, see, turn, beside, isOnlyOpen, canKeep, keep, keeping, shownId])
  return (
    <OpenedContext.Provider value={value}>
      {children}
      <OpenProblems problems={problems} onAgain={() => { setProblems([]); void window.mangaShelf.lookAgain() }} onClose={() => setProblems([])} />
    </OpenedContext.Provider>
  )
}

export function useOpened(): OpenedValue {
  const value = useContext(OpenedContext)
  if (!value) throw new Error('useOpened outside OpenedFiles')
  return value
}
