import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { hasCutScans, stepCounter, stepIndexForPage, type Step } from '../../../shared/spreads'
import { withSides } from '../../../shared/page-sides'
import { isAcross, seenFacts, seenSides, seenWide, turnAt, turnSize } from '../../../shared/turned-pages'
import type { SourceChapter, SourceId } from '../../../shared/sources'
import { bookmarkAt } from '../../../shared/bookmarks'
import { pressMeans } from '../../../shared/gestures'
import type { ReaderMode, Spot } from '../../../shared/types'
import { AnimeLine, PageFlag } from '../anime/AnimeFlag'
import { animeInStrip, flagOnSpread, saidOf } from '../anime/anime-marks'
import { useAnimeMarks } from '../anime/useAnimeMarks'
import { partName } from '../library/work-facts'
import { hasBackend, useLibrary, volumesOf } from '../state/library'
import { useNav } from '../state/nav'
import { backLabelOf } from '../state/back-label'
import { libraryChapter } from '../state/web-library'
import { prefersReducedMotion } from '../state/motion'
import { boxStyle, computeLayout, DEFAULT_SIZE, stageStyle, type Layout } from '../reader/layout'
import { FlipLeaf, makeFlip, type FlipSpec } from '../reader/FlipLeaf'
import { ChapterStrip, type StripApi, type StripStart } from '../reader/ChapterStrip'
import { ChapterPanel, type PanelChapter } from '../reader/ChapterPanel'
import { SiteChapter } from '../reader/SiteChapter'
import { StripPercent } from '../reader/StripSlider'
import { Through } from '../reader/through'
import { roundShare, shareLeft, type Place } from '../reader/strip-math'
import { ReaderBar } from '../reader/ReaderBar'
import { ReaderDock } from '../reader/ReaderDock'
import { ReaderTools } from '../reader/ReaderTools'
import { useChapterPages } from '../reader/useChapterPages'
import { isBesidePages, isSecondClick, useReaderChrome } from '../reader/useReaderChrome'
import { EndCard, endCardWords } from '../reader/EndCard'
import { WebPageImage } from '../reader/WebPageImage'
import { enhanceStore } from '../reader/enhance'
import { useSwipe } from '../reader/useSwipe'
import { useWheelTurn } from '../reader/useWheelTurn'
import { usePageFocus } from '../reader/usePageFocus'
import { usePageMenu } from '../reader/usePageMenu'
import { usePairs } from '../reader/usePairs'
import { useSpreadWindow } from '../reader/useSpreadWindow'
import { useWaitingTurn } from '../reader/useWaitingTurn'
import { useStripPlace } from '../reader/useStripPlace'
import { mannerOf, useWhereabouts } from '../reader/useWhereabouts'
import { useWorkView, zoomOf } from '../reader/useWorkView'
import { useAnchoredZoom } from '../reader/useAnchoredZoom'
import { useReaderKeys } from '../reader/useReaderKeys'
import { leaveKeyboard, returnKeyboard } from '../reader/keyboard-place'
import { useReaderSpace } from '../reader/useReaderSpace'
import { useKeptTurns, usePageTurning } from '../reader/usePageTurning'
import { pageTurns, useTurned } from '../state/page-turns'
import { useShortcutHelp } from '../reader/useShortcutHelp'
import { useWebEnhance } from '../reader/useWebEnhance'
import { keptList, useWebChapter, useWebWork } from '../reader/useWebChapter'
import { useNovelInstead } from '../reader/useNovelInstead'
import { fetchChapterAhead } from '../reader/chapter-ahead'
import { useWebPageSizes } from '../reader/useWebPageSizes'
import { failedWords, useMissingPages } from '../reader/useMissingPages'
import { useWebWorkPrefs, type WebWorkPrefs } from '../reader/useWebWorkPrefs'
import { TranslatedLayer } from '../translate/TranslatedLayer'
import { translationStore } from '../translate/store'
import { useSourceList } from '../state/sources'
import { isThereAlready } from '../translate/already-there'
import { NextChapterSwitch } from '../translate/NextChapterSwitch'
import { nextOnSite } from '../translate/next-of'
import { asksSomething, useTranslation } from '../translate/useTranslation'
import { useTranslationAhead } from '../translate/useTranslationAhead'
import { SitePlates } from '../translation-files/menu'
import { chapterLabel, endsLocked, nextChapter, previousChapter } from '../reader/webChapters'
import { chapterName } from '../reader/chapter-name'
import { oldestFirst } from '../../../shared/web-series'
import { SeriesTitle } from '../components/common'
import { showNotice } from '../components/Notices'
import { OtherSites } from '../components/OtherSites'
import { ListOffer } from '../sites/ListOffer'
import { useSecondTry } from '../sites/missing'
import { ShortcutHelp } from '../components/ShortcutHelp'

interface SourceReaderProps {
  sourceId: SourceId
  mangaUrl: string
  chapterUrl: string
  /** Page to open at; -1 opens the last page (arriving backwards from the next chapter). */
  page: number
  /** How far down that page, for a bookmark in a chapter that is read downwards. */
  share?: number
  fullscreen: boolean
  setFullscreen(on: boolean): void
}

/** A turn waits this long for the next pages' images, then turns anyway and lets them load in place. */
const TURN_WAIT_MS = 4000
/** What was seen of a chapter's pages is written down once it has been quiet for so long. */
const KEEP_AFTER_MS = 1200
const NOT_SHIFTED: readonly number[] = []

/**
 * Read one chapter of a web source the way a library chapter is read: the same
 * toolbar, layouts (spread, single page, vertical scroll), fit and zoom, reading
 * direction, page scrubber, keyboard shortcuts, fullscreen, page-turn animation,
 * end-of-chapter card and Enhance. Pages are the site's images through the
 * manga://web/ proxy; their sizes are learned as they load. A strip opens as one
 * by itself, and its next chapter follows below.
 */
export function SourceReaderView({ sourceId, mangaUrl, chapterUrl, page, share, fullscreen, setFullscreen }: SourceReaderProps) {
  const { library, setReaderPrefs, saveWebWork, updateSeries, markRead, markChapterSeen, setChapterMeta, toggleBookmark } = useLibrary()
  /** The work as the library remembers it (from the first chapter that opened). */
  const series = library.series.find((entry) => entry.web?.url === mangaUrl)
  const { back, replace, stack } = useNav()
  const viewportRef = useRef<HTMLDivElement>(null)
  const available = useReaderSpace(viewportRef)
  const { view, change: changeView, unsure, judge, begin } = useWorkView(series)
  const { mode, fit } = view
  const where = useWhereabouts(series, mannerOf(view))
  const downwards = mode === 'vertical'
  const asStrip = downwards && view.strip
  const { zoom, most: mostZoom, patch: zoomPatch } = zoomOf(view, available.width)
  const [storedPrefs, storePrefs] = useWebWorkPrefs(mangaUrl)
  const direction = series?.readingDirection ?? storedPrefs.direction
  const rtl = direction === 'rtl'
  /** The side "on" is on, for the dock and the arrow keys. A strip has no direction: there it is the right one. */
  const onLeft = rtl && !asStrip
  const offset = series?.spreadOffset ?? storedPrefs.offset
  const setWorkPrefs = (patch: Partial<WebWorkPrefs>) => {
    storePrefs(patch)
    if (series) updateSeries(series.id, { readingDirection: patch.direction ?? direction, spreadOffset: patch.offset ?? offset })
  }

  const { sources } = useSourceList()
  const { images, error: trouble, isText, retry } = useWebChapter(sourceId, chapterUrl), again = useSecondTry(sourceId, retry)
  const work = useWebWork(sourceId, mangaUrl)
  const error = useNovelInstead(work, chapterUrl, isText) ? null : trouble
  const pageCount = images?.length ?? 0
  // A strip loads the pages of its chapters itself.
  const isOnSide = useCallback((p: number) => isAcross(pageTurns.at(chapterUrl, p)), [chapterUrl])
  const sizes = useWebPageSizes(downwards ? null : images, true, isOnSide)
  const turned = useTurned(chapterUrl, pageCount)
  /** The size of a page as it is seen. */
  const sizeOf = useCallback((p: number) => {
    const size = sizes.sizeOf(p), turn = turnAt(turned, p)
    return size ? turnSize(size, turn) : turn ? turnSize(DEFAULT_SIZE, turn) : undefined
  }, [sizes.sizeOf, turned]) // eslint-disable-line react-hooks/exhaustive-deps

  /** Anchor page. -1 = last page (resolved once the page count is known); pageCount + 1 = end card. */
  const [pos, setPos] = useState(page === -1 ? -1 : Math.max(1, page))
  /** Where a chapter that is read downwards opens: exactly where it was left. */
  const [stripStart, setStripStart] = useState<StripStart>(() => {
    const kept = series && library.progress[series.id]
    const left = [kept, kept?.other].find((spot) => spot && series?.chapters.find((entry) => entry.key === spot.chapterKey)?.file === chapterUrl)
    return { chapter: chapterUrl, page: page === -1 ? -1 : Math.max(1, page), share: share ?? shareLeft(left, page) }
  })
  /**
   * Chapters that are read from their start, or from where they were opened: their end makes them read. One that was
   * entered at its end, on the way back, was only looked into. AniList is told of it, and never takes a chapter back.
   */
  const [begun] = useState(() => new Set(page === -1 ? [] : [chapterUrl]))
  const [flip, setFlip] = useState<FlipSpec | null>(null)
  /** Pages whose picture did not load, by chapter: in a strip there are two of them at times. */
  const [failures, setFailures] = useState<{ chapter: string; page: number }[]>([])
  const [retryToken, setRetryToken] = useState(0)
  const strip = useRef<StripApi>(null)
  const [through] = useState(() => new Through())
  const elements = useRef(new Map<string, HTMLImageElement>())
  /** The last page has a number as soon as the chapter is open, and is no other place then. */
  const at = pos === -1 && images ? pageCount : pos
  const { busy, pending, startWaiting, keep, follow } = useWaitingTurn(`${chapterUrl}|${at}|${mode}`)
  const flipId = useRef(0)

  const chapters = work.chapters
  const currentChapter = chapters?.find((chapter) => chapter.url === chapterUrl)
  const next = useMemo(() => (chapters ? nextChapter(chapters, chapterUrl) : null), [chapters, chapterUrl])
  const previous = useMemo(() => (chapters ? previousChapter(chapters, chapterUrl) : null), [chapters, chapterUrl])
  const nextLabel = next ? chapterLabel(next) : null
  // An ongoing web work has no "end of series": the last chapter is just the newest one, or the newest its site gives away.
  const beforeLock = useMemo(() => !!chapters && endsLocked(chapters, chapterUrl), [chapters, chapterUrl])
  const endCard = endCardWords(rtl, nextLabel, '', beforeLock ? 'The next one is locked' : chapters ? 'Latest chapter' : 'End of chapter')

  // Resolve "last page" and clamp once the page count is known.
  useEffect(() => {
    if (!images) return
    if (pos === -1) setPos(pageCount)
    else if (pos > pageCount + 1) setPos(pageCount)
  }, [images, pos, pageCount])

  // A strip opens as one by itself, as soon as the first pictures show that it is one.
  useEffect(() => {
    if (unsure && images && !downwards) judge(sizes.certain().map((size, index) => size && turnSize(size, turnAt(turned, index + 1))))
  }, [unsure, images, downwards, judge, sizes, turned])

  /* ---------- which pages lie side by side ---------- */
  const saved = libraryChapter(series, currentChapter)
  useKeptTurns(series, { url: chapterUrl, chapter: saved })
  const seriesId = series?.id
  const savedKey = saved?.key
  useEffect(() => { if (error && savedKey) where.failed(savedKey) }, [error, savedKey, where])
  /** What is kept with the chapter belongs to the pages it had then. */
  const facts = saved && images && saved.pageCount === pageCount ? saved : undefined
  const wideThere = useMemo(() => {
    const certain = facts?.widePages?.length ? sizes.certain() : []
    const kept = (facts?.widePages ?? []).filter((entry) => !certain[entry - 1])
    return kept.length ? new Set([...sizes.wide, ...kept]) : sizes.wide
    // sizes.tick: what is certain grows over time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [facts?.widePages, sizes.wide, sizes.tick])
  // eslint-disable-next-line react-hooks/exhaustive-deps -- as above.
  const sides = useMemo(() => (images ? withSides(facts?.sides, pageCount, sizes.sides) : undefined), [images, facts?.sides, pageCount, sizes.sides, sizes.tick])
  /** The same as it is seen. What is kept of the chapter stays as the site has it. */
  const wide = useMemo(() => seenWide(wideThere, turned, sizes.sizeOf), [wideThere, turned, sizes.sizeOf, sizes.tick]) // eslint-disable-line react-hooks/exhaustive-deps
  const foldCut = useMemo(() => hasCutScans((series?.chapters ?? []).map(seenFacts), rtl), [series?.chapters, rtl])
  const keepPairs = useCallback((pairedFrom: number[]) => { if (seriesId && savedKey) setChapterMeta(seriesId, savedKey, null, { pairedFrom }) }, [seriesId, savedKey, setChapterMeta])
  const { steps, goBy, shift: shiftPairs } = usePairs({
    chapter: chapterUrl, pageCount: images ? pageCount : 0, wide, turned, page: Math.max(1, at), goTo: setPos, shown: sizes.asked,
    kept: facts && (facts.pairedFrom ?? NOT_SHIFTED), keep: keepPairs, mode: mode === 'single' ? 'single' : 'spread', offset, rtl, sides: seenSides(sides, turned), foldCut
  })
  const stepIndex = images && steps.length ? (pos > pageCount ? steps.length - 1 : stepIndexForPage(steps, Math.max(1, pos))) : 0
  const step = steps[stepIndex]
  const currentPage = Math.min(Math.max(1, pageCount), Math.max(1, pos))

  /* ---------- the library: progress, read marks and bookmarks ---------- */
  const opened = !!images && sizes.asked && !error
  const details = work.details
  useEffect(() => {
    if (opened && details) saveWebWork(details, { readingDirection: storedPrefs.direction, spreadOffset: storedPrefs.offset })
  }, [opened, details, saveWebWork]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!seriesId || !savedKey || !opened) return
    markChapterSeen(seriesId, savedKey)
    setChapterMeta(seriesId, savedKey, null, { pageCount })
  }, [seriesId, savedKey, opened, pageCount, markChapterSeen, setChapterMeta])
  // How its pages lie is known at once the next time, also when its pictures have to come from the site again.
  useEffect(() => {
    if (!seriesId || !savedKey || !facts || !sides || downwards) return
    const timer = window.setTimeout(() => {
      const widePages = sizes.certain().every(Boolean) ? [...sizes.wide].sort((a, b) => a - b) : undefined
      setChapterMeta(seriesId, savedKey, null, { pageCount, widePages, ...(/[LR-]/.test(sides) ? { sides } : {}) })
    }, KEEP_AFTER_MS)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seriesId, savedKey, !facts, sides, sizes.tick, downwards, pageCount, setChapterMeta])
  // The highest page on screen; the end card counts as the last page.
  const reachedPage = downwards ? currentPage : step?.pages.length ? Math.max(...step.pages) : currentPage
  const finished = opened && !downwards && !!step && (step.end || step.pages.includes(pageCount))
  const finish = (id: string, key: string) => {
    markRead(id, key)
    where.finished(key)
    where.keep()
  }
  useEffect(() => {
    if (!seriesId || !savedKey || !opened || pos === -1 || downwards) return
    where.at({ chapterKey: savedKey, page: reachedPage, variant: null })
    if (stepIndex === 0) begun.add(chapterUrl)
    if (finished && begun.has(chapterUrl)) finish(seriesId, savedKey)
    where.keep()
  }, [seriesId, savedKey, chapterUrl, opened, reachedPage, stepIndex, finished, pos, downwards, begun]) // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- the place in a strip ---------- */
  const keyOf = (url: string): string | undefined => libraryChapter(series, chapters?.find((entry) => entry.url === url))?.key
  const spotOn = (key: string, { page: at, share = 0 }: { page: number; share?: number }): Spot => ({ chapterKey: key, page: at, share: roundShare(share), variant: null })
  const place = useStripPlace({
    strip, downwards,
    save: (url, at) => {
      const key = keyOf(url)
      // The work's own page may still be on its way: the place is kept as soon as it is in the library.
      if (!seriesId || !key) return false
      where.at(spotOn(key, at))
      where.keep()
      return true
    }
  })
  /** Chapters read to their end before the work was in the library. */
  const ended = useRef(new Set<string>())
  const markEnded = (url: string) => {
    const key = keyOf(url)
    if (seriesId && key) finish(seriesId, key)
    else ended.current.add(url)
  }
  useEffect(() => {
    if (!seriesId || !chapters) return
    const waiting = [...ended.current]
    ended.current.clear()
    waiting.forEach(markEnded)
    place.keep()
  }, [seriesId, chapters]) // eslint-disable-line react-hooks/exhaustive-deps
  const onPlace = (at: Place, resting: boolean) => {
    if (at.chapter !== chapterUrl) replace({ name: 'source-reader', sourceId, mangaUrl, chapterUrl: at.chapter, page: at.page })
    setPos(at.page)
    const key = keyOf(at.chapter)
    if (key) where.at(spotOn(key, at), asStrip ? Math.round(through.get() * 100) : undefined)
    if (resting) setRested(strip.current?.here() ?? null)
    place.tell(at, resting)
  }
  const bookmarks = (seriesId && library.bookmarks[seriesId]) || []
  const bookmarkPages = bookmarks.filter((entry) => entry.chapterKey === savedKey).map((entry) => entry.page)
  /** Read downwards, where it came to rest last: a picture can be many windows long, and hold several bookmarks. */
  const [rested, setRested] = useState<ReturnType<StripApi['here']>>(null)
  const restedHere = downwards && rested?.place.chapter === chapterUrl ? rested : null
  /** Either page of a spread can have one; without any, it goes to the last. */
  const markPage = (!downwards && savedKey && step?.pages.find((p) => bookmarkAt(bookmarks, { chapterKey: savedKey, page: p }))) || reachedPage
  const bookmarked = !!savedKey && !!bookmarkAt(bookmarks, { chapterKey: savedKey, page: restedHere?.place.page ?? markPage, share: restedHere?.place.share }, restedHere?.reach)
  const toggleCurrentBookmark = seriesId && savedKey ? () => {
    const here = downwards ? strip.current?.here() : null
    const key = here && keyOf(here.place.chapter)
    if (!key) { toggleBookmark(seriesId, savedKey, markPage, null); return }
    setRested(here)
    toggleBookmark(seriesId, key, here.place.page, null, { share: roundShare(here.place.share), reach: here.reach })
  } : undefined

  /* ---------- layout ---------- */
  const layoutFor = useCallback(
    (s: Step): Layout => computeLayout({ step: s, sizeOf, available, fit, zoom, direction }),
    // sizes.tick: page sizes arrive over time (sizeOf reads them live).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sizeOf, sizes.tick, available, fit, zoom, direction]
  )
  const layout = step ? layoutFor(step) : null
  /** Where the anime stops: over a page, on the card behind the last one, between two chapters, and in the list of them. */
  const anime = useAnimeMarks({ series, site: details }), mark = anime.get(chapterUrl), note = mark && saidOf(mark), flag = flagOnSpread(mark, layout, pageCount, wide, available.height, rtl)
  const lastMark = useMemo(() => animeInStrip(anime, '', oldestFirst(chapters ?? []).findLast(({ locked }) => !locked)?.url, asStrip).above, [anime, chapters, asStrip])

  /* ---------- page images ---------- */
  const register = useCallback((chapter: string, p: number, element: HTMLImageElement | null) => {
    const key = `${chapter}#${p}`
    if (element) elements.current.set(key, element)
    else elements.current.delete(key)
  }, [])
  const imageFor = useCallback((p: number) => elements.current.get(`${chapterUrl}#${p}`) ?? null, [chapterUrl])
  const visiblePages = !images ? [] : downwards ? [currentPage, currentPage + 1].filter((p) => p <= pageCount) : step?.pages ?? []
  const enhance = useWebEnhance({
    chapterUrl, images, pages: visiblePages, imageFor,
    layoutKey: `${mode}:${fit}:${zoom}:${view.strip}:${available.width}x${available.height}:${sizes.tick}:${turned ?? ''}`
  })
  const onImageLoad = (chapter: string, p: number) => {
    setFailures((old) => (old.some((item) => item.chapter === chapter && item.page === p) ? old.filter((item) => item.chapter !== chapter || item.page !== p) : old))
    enhance.judge()
  }
  const onImageError = (chapter: string, p: number) =>
    setFailures((old) => (old.some((item) => item.chapter === chapter && item.page === p) ? old : [...old, { chapter, page: p }]))
  const failed = failures.filter((item) => item.chapter === chapterUrl).map((item) => item.page).sort((a, b) => a - b)
  const missing = useMissingPages(chapterUrl, failed.length > 0 ? images?.[failed[0] - 1] : undefined, retryToken)
  const retryPages = useCallback(() => {
    setFailures([])
    setRetryToken((value) => value + 1)
  }, [])
  const pageReader = useMemo(() => (images ? { sourceUrl: chapterUrl, pageCount: images.length, webImages: images } : null), [images, chapterUrl])
  /** The names of its translations are kept under the title it has in the library: a site may call it by another one. */
  const title = series?.title ?? work.title ?? ''
  const site = sources.find((source) => source.id === sourceId)
  const translation = useTranslation(error ? null : pageReader, title, currentChapter ? chapterLabel(currentChapter) : '', currentPage, (language) => isThereAlready(site, currentChapter, language))
  useTranslationAhead(error || downwards ? null : pageReader, [steps[stepIndex + 1], steps[stepIndex + 2], steps[stepIndex - 1]].flatMap((s) => s?.pages ?? []))
  const translatedFor = useCallback((p: number) => (translationStore.showing() ? translationStore.overlay(chapterUrl, p) : undefined), [chapterUrl])
  /** What a page shows right now: its enhanced copy when one is on screen. */
  const enhancedFor = useCallback(
    (p: number) => (enhance.on ? enhanceStore.readyImage(chapterUrl, p) : undefined),
    [enhance.on, chapterUrl]
  )

  // The pages on screen first, then the ones after them (so the next turn is instant) and the ones before. A strip asks for its own.
  const prefetch = sizes.prefetch
  useEffect(() => {
    if (images && steps.length && !downwards) prefetch([0, 1, 2, -1, 3, 4].flatMap((k) => steps[stepIndex + k]?.pages ?? []), steps[stepIndex]?.pages.length)
  }, [images, steps, stepIndex, downwards, prefetch])

  // The next chapter, once this one is nearly read. In a strip it opens below by itself.
  const nearEnd = opened && !downwards && stepIndex >= steps.length - 3
  const nextUrl = next?.url
  useEffect(() => { if (nearEnd && nextUrl) fetchChapterAhead(sourceId, nextUrl, title) }, [nearEnd, nextUrl, sourceId, title])

  /* ---------- navigation ---------- */
  /** Opens a chapter at a page (-1 = its end), and so far down it. */
  const show = useCallback((url: string, at = 1, share?: number) => {
    setFlip(null)
    setFailures([])
    setRetryToken(0)
    setPos(at)
    setStripStart({ chapter: url, page: at, share })
    begun.clear()
    if (at !== -1) begun.add(url)
    replace({ name: 'source-reader', sourceId, mangaUrl, chapterUrl: url, page: at })
  }, [begun, replace, sourceId, mangaUrl])
  /** Somebody goes to a chapter. One they had not finished opens where they were, if the way back leads there. */
  const openChapter = useCallback((url: string, at = 1) => {
    const key = keyOf(url)
    const left = key ? where.openAt(key) : null
    where.jump(key)
    if (error && url === chapterUrl) retry()
    show(url, left?.page ?? at, left?.share)
  }, [series, chapters, show, error, chapterUrl, retry]) // eslint-disable-line react-hooks/exhaustive-deps
  /** On into the chapter beside this one, by turning. */
  const goOn = useCallback((delta: 1 | -1, at: 'first' | 'last' = 'first') => {
    const target = delta > 0 ? next : previous
    if (!target) return
    where.turnedTo(keyOf(target.url))
    show(target.url, at === 'last' ? -1 : 1)
  }, [series, next, previous, show]) // eslint-disable-line react-hooks/exhaustive-deps
  const wayBack = () => {
    const to = where.back
    const left = to && series?.chapters.find((entry) => entry.key === to.chapterKey)
    if (!to || !left) return
    hideChrome()
    where.jump(to.chapterKey)
    show(left.file, to.page, to.share)
  }

  const canNext = error ? !!next : !!images && (downwards || stepIndex < steps.length - 1 || !!next)
  const canPrev = error ? !!previous : !!images && (downwards || stepIndex > 0 || !!previous)

  const chrome = useReaderChrome(!!error || asksSomething(translation))
  const { hide: hideChrome, stay: keepChrome, setPanel } = chrome
  const spreadWindow = useSpreadWindow({ viewport: viewportRef, layout: downwards ? null : layout, available, rtl, spread: `${chapterUrl}|${step?.pages.join()}|${mode}` })
  const leavePage = usePageFocus(pos, chapterUrl)
  const turn = useCallback(async (delta: 1 | -1, keepControls = false, atEnd = false) => {
    leavePage()
    if (busy()) { keep((now) => void now.turn(delta, keepControls, atEnd)); return }
    if (!keepControls) hideChrome()
    // A chapter that could not be opened still lets the reader move to a good one, or back to where they came from.
    if (error) { if (delta > 0) goOn(delta); else if (previous) openChapter(previous.url, -1); return }
    if (downwards) { if (keepControls) keepChrome(); strip.current?.step(delta); return }
    if (!images) return
    begin()
    const nextOpens = () => spreadWindow.openAt(atEnd ? 'end' : 'start')
    const wait = startWaiting()
    const nextStep = steps[stepIndex + delta]
    if (!nextStep) { nextOpens(); goOn(delta, delta < 0 ? 'last' : 'first'); wait.end(true); return }
    const newPos = nextStep.pages.length ? nextStep.pages[0] : pageCount + 1
    let made = false
    try {
      // Wait for the next pages' images, so the turn never lands on blank paper.
      const loaded = new Map<number, HTMLImageElement>()
      await Promise.all([
        ...nextStep.pages.map(async (p) => {
          const image = await sizes.load(p, TURN_WAIT_MS)
          if (image) loaded.set(p, image)
        }),
        pageReader && translationStore.ready(pageReader, nextStep.pages)
      ])
      // Whoever went somewhere else meanwhile stays there.
      if (!wait.still()) return
      if (layout && !prefersReducedMotion()) {
        const newLayout = layoutFor(nextStep)
        const side: 'left' | 'right' = (delta > 0) === rtl ? 'left' : 'right', turnOf = (p: number) => pageTurns.at(chapterUrl, p)
        // The turn shows exactly what the pages show: the enhanced copy when there is one, and the translation.
        setFlip(makeFlip(++flipId.current, side,
          { layout, overlayFor: translatedFor, turnOf, canvasFor: (p) => enhancedFor(p) ?? sizes.drawn(p) ?? imageFor(p) ?? undefined, end: endCard, note, flag: mark && flag && { left: flag.left, node: <PageFlag mark={mark} at={flag} /> } },
          { layout: newLayout, overlayFor: translatedFor, turnOf, canvasFor: (p) => enhancedFor(p) ?? sizes.drawn(p) ?? loaded.get(p), end: endCard, note }))
      }
      nextOpens()
      goBy(steps)
      setPos(newPos)
      made = true
    } finally {
      wait.end(made)
    }
  }, [busy, keep, startWaiting, leavePage, error, images, downwards, begin, spreadWindow, stepIndex, steps, goBy, pageCount, goOn, openChapter, previous, sizes, layout, layoutFor, rtl, enhancedFor, translatedFor, imageFor, pageReader, hideChrome, keepChrome, mark, flag, note])
  /** Space and the wheel: the rest of a spread larger than the window first, then the next one. */
  const advance = useCallback((delta: 1 | -1) => {
    if (busy()) { keep((now) => now.advance(delta)); return }
    if (!downwards && !error && spreadWindow.advance(delta)) { hideChrome(); return }
    void turn(delta, false, delta < 0)
  }, [busy, keep, downwards, error, spreadWindow, hideChrome, turn])
  follow({ turn, advance })

  const goToPage = useCallback((target: number) => {
    if (!images) return
    setFlip(null)
    if (downwards || !step?.pages.includes(target)) where.jump()
    if (downwards) { strip.current?.goTo(target); return }
    begin()
    spreadWindow.toStart()
    setPos(Math.min(pageCount, Math.max(1, target)))
  }, [images, downwards, begin, spreadWindow, pageCount, step]) // eslint-disable-line react-hooks/exhaustive-deps
  /** Read downwards, the end of a chapter is the foot of its last page and not the top of it. */
  const goToEnd = () => goToPage(downwards ? -1 : Math.max(1, pageCount))
  const shiftHere = () => { if (mode === 'spread') { setFlip(null); shiftPairs() } }

  const setZoom = (value: number) => {
    keepChrome()
    changeView(zoomPatch(value))
  }
  const { zoomBy, zoomTo } = useAnchoredZoom({ viewport: viewportRef, zoom, most: mostZoom, setZoom })
  const resetZoom = useCallback(() => zoomTo(1), [zoomTo])

  useSwipe({ target: viewportRef, enabled: !downwards, rtl, onTurn: (delta) => void turn(delta) })
  useWheelTurn({ viewport: viewportRef, turns: !downwards && !error, onTurn: advance })
  const toggleFullscreen = useCallback(() => { hideChrome(); setFullscreen(!fullscreen) }, [fullscreen, setFullscreen, hideChrome])

  const scrubberPage = downwards ? currentPage
    : step && step.pages.length ? Math.max(...step.pages) : currentPage

  /* ---------- keyboard shortcut help and keys ---------- */
  const { helpOpen, helpButtonRef, openHelp, hideHelp, restoreHelpFocus } = useShortcutHelp()
  const chaptersOpen = chrome.panel === 'chapters'
  const toggleChapters = useCallback((open: boolean) => {
    if (open) leaveKeyboard()
    else returnKeyboard()
    setPanel(open ? 'chapters' : null)
  }, [setPanel])
  const { slider, panel: allPages, button: pagesButton, toggle: togglePages } = useChapterPages({
    reader: error ? null : pageReader, steps, downwards, asStrip, current: !downwards && step?.pages.length ? step.pages : [currentPage], page: scrubberPage, rtl, bookmarked: bookmarkPages,
    sizeOf, strip, through, height: available.height, open: chrome.panel === 'pages', setOpen: (open) => setPanel(open ? 'pages' : null), onChosen: hideChrome,
    onPage: goToPage, onThrough: (value) => { where.jump(); strip.current?.goThrough(value) }
  })
  const readerOf = (url: string | null) => {
    const list = url === null || url === chapterUrl ? null : keptList(url)
    return list ? { sourceUrl: url!, pageCount: list.length, webImages: list } : pageReader
  }
  const turning = usePageTurning({
    viewport: viewportRef, readerOf, pages: error || !images ? [] : downwards ? [currentPage] : step?.pages ?? [], hasPlace: !!seriesId && !!savedKey,
    nameOf: (url) => url ?? chapterUrl,
    keep: (url, count, value) => {
      const key = url === chapterUrl ? savedKey : keyOf(url)
      if (!seriesId || !key) return null
      setChapterMeta(seriesId, key, null, { pageCount: count, turned: value })
      return seriesId
    },
    follow: ({ page: at }) => { setFlip(null); if (!downwards) { begin(); setPos(at) } }
  })
  useReaderKeys({
    rtl: onLeft, fullscreen,
    turn: (delta) => void turn(delta), busy, advance, scroll: downwards ? { hold: (delta) => strip.current?.hold(delta), release: () => strip.current?.release() } : spreadWindow,
    goChapter: (delta) => { const target = delta > 0 ? next : previous; if (target && error && delta > 0) goOn(delta); else if (target) openChapter(target.url); else if (chapters) showNotice(delta < 0 ? 'This is the first chapter.' : beforeLock ? 'The next chapter is locked on its site.' : 'This is the newest chapter.') }, toggleChapters: () => { if (chapters) toggleChapters(!chaptersOpen) }, togglePages, shiftPairs: shiftHere, rotate: turning.turnOpen, wayBack, goToPage, goToEnd, zoomBy, resetZoom, toggleFullscreen, setFullscreen,
    toggleEnhance: enhance.toggle, toggleTranslation: translation.press, toggleBookmark: toggleCurrentBookmark, openHelp,
    closeOpen: () => {
      if (chrome.panel) setPanel(null)
      else if (asksSomething(translation)) translation.dismiss()
      else return false
      return true
    },
    back
  })

  // Leaving the reader ends fullscreen.
  useEffect(() => () => setFullscreen(false), [setFullscreen])

  const label = currentChapter ? chapterLabel(currentChapter) : 'Chapter'
  const volumes = useMemo(() => (series ? volumesOf(series) : []), [series])
  const { menu, onContextMenu } = usePageMenu({
    viewport: viewportRef, strip: asStrip, enhanced: enhance.on, page: reachedPage,
    readerOf, turning,
    titleOf: (url) => { const entry = chapters?.find((item) => item.url === (url ?? chapterUrl)); return { work: title, chapter: entry ? chapterLabel(entry) : '' } },
    onTranslateAgain: translation.working ? undefined : translation.againPage,
    nameOf: (url) => {
      const entry = chapters?.find((item) => item.url === (url ?? chapterUrl))
      return `${work.title ?? ''}, ${entry ? chapterLabel(entry) : label}`
    },
    coverOf: (url) => {
      const key = keyOf(url ?? chapterUrl)
      const part = volumes.find((item) => item.chapters.some((entry) => entry.key === key))
      return series && part ? { seriesId: series.id, volume: part.number, called: partName(series, part).long } : null
    },
    isBookmarked: (p, url, at) => { const key = keyOf(url ?? chapterUrl); return !!key && !!bookmarkAt(bookmarks, { chapterKey: key, page: p, share: at?.share }, at?.reach) },
    onBookmark: seriesId && savedKey ? (p, url, at) => { const key = keyOf(url ?? chapterUrl); if (key) toggleBookmark(seriesId, key, p, null, at) } : undefined
  })
  const readKeys = seriesId ? library.read[seriesId] : undefined
  const known = series?.chapters
  const panelChapters = useMemo<PanelChapter[]>(() => {
    const done = new Set(readKeys)
    // By address: a number alone does not name a chapter (shared/chapter-order.ts).
    const read = new Set(known?.flatMap((chapter) => (done.has(chapter.key) ? [chapter.file] : [])))
    return oldestFirst(chapters ?? []).filter((entry) => !entry.locked || entry.url === chapterUrl).map((entry) => {
      const label = chapterLabel(entry)
      return { id: entry.url, label, detail: chapterName(entry, label) ?? undefined, read: read.has(entry.url) }
    })
  }, [chapters, known, readKeys, chapterUrl])

  if (!hasBackend()) return <p className="boot-status">Sites need the desktop app.</p>

  const leftIn = where.back?.inside ? known?.find((entry) => entry.key === where.back!.chapterKey) : undefined
  const previousEntry = stack[stack.length - 2]?.route
  const backLabel = previousEntry?.name === 'source-manga' ? 'Chapters' : backLabelOf(previousEntry, library.series)
  // The site's title adds something only when it is more than the chapter number.
  const siteTitle = currentChapter && chapterName(currentChapter, label)
  const hint = downwards ? 'Read downwards · Space goes on · Shift and Space go back' : rtl ? 'Read right to left · ← next · → previous' : 'Read left to right → next · ← previous'
  const counter = error ? 'Could not open this chapter' : !images || !sizes.asked || !step ? 'Loading…'
    : asStrip ? <StripPercent through={through} chapter={label} />
    : downwards ? `Page ${currentPage} of ${pageCount}`
    : stepCounter(step, pageCount)
  const { readerPrefs } = library
  const likeAll = readerPrefs.mode === mode && readerPrefs.fit === fit && readerPrefs.zoom === view.zoom
  const chooseMode = (value: ReaderMode) => {
    setFlip(null)
    if (value === 'vertical' && !downwards) setStripStart({ chapter: chapterUrl, page: currentPage, share: place.shareOf(chapterUrl, currentPage) })
    if (value !== 'vertical') place.keep()
    changeView({ mode: value })
  }
  /** What is open over the page is put away first. Keyboard clicks have no place: they follow the page's side. */
  const onPageClick = (event: MouseEvent<HTMLElement>, side?: 'left' | 'right') => {
    if (isSecondClick(event)) return
    const means = event.detail === 0 && side ? ((side === 'left') === rtl ? 1 : -1)
      : pressMeans(event.clientX, window.innerWidth, rtl, (event.nativeEvent as PointerEvent).pointerType === 'touch' || !!error)
    if (downwards || chrome.panel || means === 'controls') chrome.toggle()
    else void turn(means)
  }

  const picture = (chapter: string, p: number, imageUrl: string, learn: (page: number, image: HTMLImageElement) => void) => (
    <WebPageImage
      chapterUrl={chapter} page={p} imageUrl={imageUrl} enhance={enhance.on} retryToken={retryToken} missing={missing && chapter === chapterUrl}
      register={(at, element) => register(chapter, at, element)}
      onLoad={(at, image) => { learn(at, image); onImageLoad(chapter, at) }} onError={(at) => onImageError(chapter, at)}
    />
  )
  /** The way on from a chapter that does not open, or with `small` from one whose pictures are gone. */
  const elsewhere = (entry: SourceChapter | undefined, at: number, small = false) => work.title && (small || entry?.number != null)
    && <OtherSites key={entry?.url} sourceId={sourceId} url={mangaUrl} title={work.title} names={work.details?.names} chapter={entry?.number ?? null} small={small} wanted={entry && { chapterUrl: entry.url, page: at }} />
  const pageImage = (p: number) => images && pageReader && <>
    {picture(chapterUrl, p, images[p - 1], sizes.learn)}
    <TranslatedLayer reader={pageReader} page={p} />
  </>

  return (
    <div className={`reader source-reader${fullscreen ? ' is-fullscreen' : ''}${chrome.quiet ? ' is-quiet' : ''}`} onContextMenu={onContextMenu}>
      <ReaderBar
        backId="source-reader-back" backLabel={backLabel} onBack={back}
        titleId="source-reader-title" title={label}
        detail={<>
          {work.title && <span id="source-reader-work"><SeriesTitle title={work.title} /></span>}
          {/* The site's own chapter title (often Arabic), isolated from the line's direction. */}
          {siteTitle && <> &#183; <bdi>{siteTitle}</bdi></>}
        </>}
        hintId="source-reader-hint" hint={hint}
        chapters={chapters ? { open: chaptersOpen, onToggle: () => toggleChapters(!chaptersOpen) } : undefined}
        way={where.back && { words: where.back.words, onBack: wayBack }}
        fullscreen={fullscreen} onFullscreen={toggleFullscreen}
        bookmarked={bookmarked} onBookmark={toggleCurrentBookmark}
        helpOpen={helpOpen} helpButtonRef={helpButtonRef} onHelp={openHelp}
      />
      {chaptersOpen && (
        <ChapterPanel chapters={panelChapters} current={chapterUrl} previous={previous?.url ?? null} next={next?.url ?? null}
          left={leftIn ? { id: leftIn.file, words: where.back!.inside } : null} anime={anime}
          onOpen={(url) => { hideChrome(); openChapter(url) }} onClose={() => toggleChapters(false)} />
      )}

      {!error && failed.length > 0 && (
        <div className="reader-warning" data-testid="reader-render-error">
          <span role="alert">{failedWords(failed, missing)}</span>
          <button type="button" className="reader-control small" id="reader-retry-render" onClick={retryPages}>Try again</button>
          <button type="button" className="reader-control small" onClick={() => setFailures([])}>Dismiss</button>
          {elsewhere(currentChapter, currentPage, true)}
        </div>
      )}

      <div
        className={`reader-viewport source-reader-stage mode-${mode}`}
        ref={viewportRef}
        onClick={(event) => { if (isBesidePages(event) || (downwards && !(event.target as Element).closest('button'))) onPageClick(event) }}
        style={{ touchAction: !downwards && layout && layout.width <= available.width ? 'pan-y pinch-zoom' : undefined }}
        role="group"
        aria-label={downwards ? 'Manga pages' : 'Manga double page'}
        aria-describedby="source-reader-hint"
      >
        {error && (
          <div className="reader-error" role="alert" data-testid="reader-error">
            <p className="reader-error-text">{error}</p>
            <p className="micro">Could not open this chapter from the site.</p>
            <div className="reader-error-actions">
              <button type="button" className="button" id="reader-retry" onClick={again.run}>{again.label}</button>
              <button type="button" className="reader-control" onClick={back}>Back</button>
            </div>
            <ListOffer site={sourceId} />
            {elsewhere(currentChapter, Math.max(1, pos))}
          </div>
        )}
        {!error && downwards && (
          <ChapterStrip
            start={stripStart} viewport={viewportRef} apiRef={strip} available={available} view={view}
            nextOf={(url) => (chapters && nextChapter(chapters, url)?.url) ?? null}
            previousOf={(url) => (chapters && previousChapter(chapters, url)?.url) ?? null}
            onPlace={onPlace} onThrough={through.set} begun={begun} onRead={markEnded}
            onScrolled={(by) => { chrome.scrolled(by); where.scrolled(by / available.height) }}
            onBefore={() => goOn(-1, 'last')}
            end={<>{lastMark && <AnimeLine mark={lastMark} row="div" />}<p className="eyebrow">End of chapter</p><p className="micro">{beforeLock ? 'The next chapter is locked on its site. It may open later.' : chapters ? 'This is the newest chapter on the site.' : 'End of chapter.'}</p></>}
            renderChapter={(slot) => {
              const entry = chapters?.find((item) => item.url === slot.id)
              const number = entry ? chapterLabel(entry) : 'Chapter'
              const name = entry && chapterName(entry, number)
              return <SiteChapter key={slot.id} slot={slot} sourceId={sourceId} work={title} label={name ? `${number} · ${name}` : number} elsewhere={<><ListOffer site={sourceId} />{elsewhere(entry, 1)}</>} anime={animeInStrip(anime, slot.id, (chapters && previousChapter(chapters, slot.id)?.url) ?? undefined, asStrip)} rtl={rtl} onSizes={judge} picture={picture} />
            }}
          />
        )}
        {!error && !downwards && (
          images && sizes.asked && layout && step ? (
            <div className="reader-stage" id="spread" style={stageStyle(layout)} data-pages={step.pages.join(',')}>
              {layout.boxes.map((box, index) => {
                const count = layout.boxes.length
                const forward = count === 1 ? null : (index === 0) === rtl
                const solo = count === 1 ? ' is-solo' : ''
                const edge = count > 1 ? (index === 0 ? ' is-left' : ' is-right') : ''
                if (box.kind === 'end') {
                  return (
                    <EndCard key="end" placement={`${solo}${edge}`} width={box.width} height={box.height}
                      words={endCard} nextLabel={nextLabel} mark={mark} onNext={() => goOn(1)} />
                  )
                }
                const label = `Page ${box.page}`
                const action = forward === null ? 'click a side to turn' : forward ? 'next spread' : 'previous spread'
                return (
                  <button key={box.page} type="button" data-page={box.page} className={`page-button source-reader-page${solo}${edge}`}
                    style={boxStyle(box)}
                    aria-label={`${label}, ${action}`}
                    onClick={(event) => onPageClick(event, (count > 1 ? index === 0 : rtl) ? 'left' : 'right')}>
                    {pageImage(box.page!)}
                    <span className="folio" aria-hidden="true">{label}</span>
                  </button>
                )
              })}
              {mark && flag && <PageFlag mark={mark} at={flag} />}
              {flip && <FlipLeaf key={flip.id} spec={flip} onDone={() => setFlip((f) => (f?.id === flip.id ? null : f))} />}
            </div>
          ) : (
            <div className="reader-stage is-loading" style={{ width: Math.round(available.height * 1.38), height: available.height }} aria-busy="true">
              <span className="page-button is-left" /><span className="page-button is-right" />
            </div>
          )
        )}
      </div>

      {allPages}
      <ReaderDock
        rtl={onLeft} canNext={canNext} canPrev={canPrev} onTurn={(delta) => void turn(delta, true)}
        mode={mode} onMode={chooseMode}
        counter={<>{counter}{pending && ' · loading'}{failed.length > 0 && ' · page error'}</>} counting={asStrip}
        scrubber={slider} pages={pagesButton}
        chip={enhance.chip} enhanceOn={enhance.on} enhanceStatus={enhance.status} onEnhance={enhance.toggle} enhanceId="web-enhance-toggle" translation={translation}
        viewOpen={chrome.panel === 'view'} onView={(open) => setPanel(open ? 'view' : null)}
      >
        <ReaderTools
          open={chrome.panel === 'view'} view={{ ...view, stripWidth: Math.min(view.stripWidth, available.width) }} zoom={zoom} rtl={rtl} offset={offset}
          onFit={(value) => changeView({ fit: value })} onZoom={zoomBy} onZoomReset={resetZoom} onStrip={(value) => changeView({ strip: value, mode })}
          onUseForAll={likeAll || asStrip ? undefined : () => { setReaderPrefs({ mode, fit, zoom: view.zoom }); showNotice('Other series open like this now.') }}
          onDirection={(value) => setWorkPrefs({ direction: value ? 'rtl' : 'ltr' })} onOffset={() => setWorkPrefs({ offset: !offset })} onShift={shiftHere}
          more={<>{translation.donePages > 0 && !translation.working && <button type="button" className="reader-control small" id="translate-again" onClick={() => { setPanel(null); translation.again() }} title="Replaces this chapter's translation with a new one.">Translate this chapter again</button>}<SitePlates series={series} details={work.details} chapterUrl={chapterUrl} reader={error ? null : pageReader} translation={translation} /><a className="reader-control small" id="source-reader-open-site" href={chapterUrl} target="_blank" rel="noreferrer">Open this chapter on the site</a></>}
        >
          <NextChapterSwitch isOpen={chrome.panel === 'view'} reader={error ? null : pageReader} title={{ work: title, chapter: currentChapter ? chapterLabel(currentChapter) : '' }} page={currentPage} translation={translation}
            next={next ? nextOnSite(sourceId, site, next, title, translation.language) : chapters ? null : undefined} />
        </ReaderTools>
      </ReaderDock>

      {menu}
      <ShortcutHelp open={helpOpen} rtl={onLeft} downwards={downwards} pairs={mode === 'spread'} onClose={hideHelp} returnFocus={restoreHelpFocus} />
    </div>
  )
}
