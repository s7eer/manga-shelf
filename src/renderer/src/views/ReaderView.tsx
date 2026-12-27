import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { buildSteps, hasCutScans, isWide, stepCounter, stepIndexForPage, type Step } from '../../../shared/spreads'
import { wasSeen } from '../../../shared/page-sides'
import type { ReaderMode, Spot } from '../../../shared/types'
import { besideChapter } from '../../../shared/next-up'
import { pairFacts } from '../../../shared/page-facts'
import { seenFacts, seenSides, seenWide, turnAt, turnSize } from '../../../shared/turned-pages'
import { stripFromShapes } from '../../../shared/work-view'
import { variantLabel } from '../../../shared/scan-rules'
import { bookmarkAt } from '../../../shared/bookmarks'
import { isOnlyOpened } from '../../../shared/opened'
import { chapterPageCount } from '../../../shared/variants'
import { presentError } from '../../../shared/errors'
import { pressMeans } from '../../../shared/gestures'
import { AnimeLine, PageFlag } from '../anime/AnimeFlag'
import { animeInStrip, flagOnSpread, saidOf } from '../anime/anime-marks'
import { useAnimeMarks } from '../anime/useAnimeMarks'
import { useLibrary, volumesOf, type ChapterMeta } from '../state/library'
import { partName, volumeWords } from '../library/work-facts'
import { useUpscaling } from '../state/upscaling'
import { useNav, type Route } from '../state/nav'
import { backLabelOf } from '../state/back-label'
import { isLight } from '../state/light'
import { prefersReducedMotion } from '../state/motion'
import { closeAllSources, forgetPageLists, friendlyMessage, isImageSource, openSource } from '../pdf/sources'
import { onDocumentFailure } from '../pdf/documents'
import { RenderingCancelledException } from 'pdfjs-dist'
import { getPageSize, pageRenderer, peekFileSize, peekPageSize } from '../pdf/renderer'
import { queueMetadataScan } from '../pdf/metadataScanner'
import { boxStyle, computeLayout, DEFAULT_SIZE, inDots, stageStyle, type Layout } from '../reader/layout'
import { PageCanvas } from '../reader/PageCanvas'
import { FlipLeaf, makeFlip, type FlipSpec } from '../reader/FlipLeaf'
import { chapterSource, forgetOpened, preferredVariant, useChapterInfo, whenWhole, type ChapterInfo } from '../reader/useChapter'
import { ChapterStrip, type StripApi, type StripStart } from '../reader/ChapterStrip'
import { ChapterPanel, type PanelChapter } from '../reader/ChapterPanel'
import { FileChapter } from '../reader/FileChapter'
import { StripPercent } from '../reader/StripSlider'
import { Through } from '../reader/through'
import { roundShare, shareLeft, type Place } from '../reader/strip-math'
import { useChapterPages } from '../reader/useChapterPages'
import { useSwipe } from '../reader/useSwipe'
import { useWheelTurn } from '../reader/useWheelTurn'
import { usePageFocus } from '../reader/usePageFocus'
import { usePageMenu } from '../reader/usePageMenu'
import { useKeptTurns, usePageTurning } from '../reader/usePageTurning'
import { pageTurns, useTurned } from '../state/page-turns'
import { useSpreadWindow } from '../reader/useSpreadWindow'
import { useWaitingTurn } from '../reader/useWaitingTurn'
import { useStripPlace } from '../reader/useStripPlace'
import { mannerOf, useWhereabouts } from '../reader/useWhereabouts'
import { useWorkView, zoomOf } from '../reader/useWorkView'
import { useAnchoredZoom } from '../reader/useAnchoredZoom'
import { usePairs } from '../reader/usePairs'
import { useFileSides } from '../reader/useFileSides'
import { useEnhance } from '../reader/useEnhance'
import { EnhancedLayer } from '../reader/EnhancedLayer'
import { enhanceStore } from '../reader/enhance'
import { SeriesTitle } from '../components/common'
import { showNotice } from '../components/Notices'
import { ShortcutHelp } from '../components/ShortcutHelp'
import { ReaderBar } from '../reader/ReaderBar'
import { ReaderDock } from '../reader/ReaderDock'
import { ReaderTools } from '../reader/ReaderTools'
import { isBesidePages, isSecondClick, useReaderChrome } from '../reader/useReaderChrome'
import { EndCard, endCardWords } from '../reader/EndCard'
import { TranslatedLayer } from '../translate/TranslatedLayer'
import { translationStore } from '../translate/store'
import { useAwayDrive } from '../library/away'
import { isFileAlready } from '../translate/already-there'
import { NextChapterSwitch } from '../translate/NextChapterSwitch'
import { nextFile } from '../translate/next-of'
import { asksSomething, useTranslation } from '../translate/useTranslation'
import { useTranslationAhead } from '../translate/useTranslationAhead'
import { TranslationPlates } from '../translation-files/menu'
import { useReaderKeys } from '../reader/useReaderKeys'
import { leaveKeyboard, returnKeyboard } from '../reader/keyboard-place'
import { useReaderSpace } from '../reader/useReaderSpace'
import { useShortcutHelp } from '../reader/useShortcutHelp'

type ReaderRoute = Extract<Route, { name: 'reader' }>

interface Props {
  route: ReaderRoute
  fullscreen: boolean
  setFullscreen(on: boolean): void
}

/** At most so many pages of a PDF have their size read to tell a strip from a book. Pictures tell theirs all at once. */
const PDF_LOOK = 6
const NO_PAGES: ReadonlySet<number> = new Set()
const NOT_SHIFTED: readonly number[] = []

export function ReaderView({ route, fullscreen, setFullscreen }: Props) {
  const { library, missingSeries, checkFiles, markRead, setChapterMeta, setReaderPrefs, updateSeries, toggleBookmark, markChapterSeen } = useLibrary()
  const { startChapter, busyFor } = useUpscaling()
  const { back, stack } = useNav()
  const series = library.series.find((s) => s.id === route.seriesId)
  useKeptTurns(series)
  const [chapterKey, setChapterKey] = useState(route.chapterKey)
  // No explicit edition in the route: use the edition last chosen for this chapter.
  const [variant, setVariant] = useState<string | null>(
    () => route.variant ?? preferredVariant(series, route.chapterKey)
  )
  /** Anchor page. -1 = last page (resolved once the page count is known); pageCount + 1 = end card. */
  const [pos, setPos] = useState(Math.max(1, route.page))
  /** Where a chapter that is read downwards opens: exactly where it was left. */
  const [stripStart, setStripStart] = useState<StripStart>(() => {
    const kept = library.progress[route.seriesId]
    const left = [kept, kept?.other].find((spot) => spot?.chapterKey === route.chapterKey && spot.variant === variant)
    return { chapter: route.chapterKey, page: Math.max(1, route.page), share: route.share ?? shareLeft(left, route.page) }
  })
  /**
   * Chapters that are read from their start, or from where they were opened: their end makes them read. One that was
   * entered at its end, on the way back, was only looked into. AniList is told of it, and never takes a chapter back.
   */
  const [begun] = useState(() => new Set([route.chapterKey]))
  const [sizeTick, setSizeTick] = useState(0)
  const [flip, setFlip] = useState<FlipSpec | null>(null)
  const [renderError, setRenderError] = useState<string | null>(null)
  const [renderEpoch, setRenderEpoch] = useState(0)
  const viewportRef = useRef<HTMLDivElement>(null)
  const strip = useRef<StripApi>(null)
  const [through] = useState(() => new Through())
  const flipId = useRef(0)
  // Home or a translation may have listed pages since the reader was left: each time it opens, files are looked at anew.
  useState(forgetPageLists)

  // Opening a chapter is seeing it: the "new" mark from the download folder goes away.
  useEffect(() => {
    if (series) markChapterSeen(series.id, chapterKey)
  }, [series, chapterKey, markChapterSeen])

  const chapters = series?.chapters ?? []
  const chapter = chapters.find((c) => c.key === chapterKey)
  /** Its file was deleted or moved while it was open. What the library knows of it waits, and so does the place in it. */
  const gone = chapter ? undefined : series?.away?.find((c) => c.key === chapterKey)
  const beside = (key: string, delta: 1 | -1) => series && besideChapter(series, key, delta)
  const nextChapter = beside(chapterKey, 1)
  const prevChapter = beside(chapterKey, -1)
  // A remembered edition can disappear when its folder is disconnected and the
  // series is rescanned: fall back to the main file instead of a dead source.
  useEffect(() => {
    if (variant && chapter && !chapter.variants.some((item) => item.name === variant)) setVariant(null)
  }, [chapter, variant])
  const volumes = useMemo(() => (series ? volumesOf(series) : []), [series])
  const volume = volumes.find((v) => v.chapters.some((c) => c.key === chapterKey))
  const nextVolume = nextChapter ? volumes.find((v) => v.chapters.includes(nextChapter)) : undefined
  const available = useReaderSpace(viewportRef)
  const { view, change: changeView, unsure, judge, begin } = useWorkView(series)
  const { mode, fit } = view
  const where = useWhereabouts(series, mannerOf(view))
  const downwards = mode === 'vertical'
  const asStrip = downwards && view.strip
  const { zoom, most: mostZoom, patch: zoomPatch } = zoomOf(view, available.width)
  const direction = series?.readingDirection ?? 'rtl'
  const rtl = direction === 'rtl'
  /** The side "on" is on, for the dock and the arrow keys. A strip has no direction: there it is the right one. */
  const onLeft = rtl && !asStrip
  const endCard = endCardWords(rtl, nextChapter?.label ?? null, series && nextVolume && nextVolume !== volume && volumeWords(series, nextVolume) ? `${volumeWords(series, nextVolume)} · ` : '', series && isOnlyOpened(series) ? 'No more files here' : undefined)
  const offset = series?.spreadOffset ?? false

  const saveMeta = useCallback(
    (key: string, v: string | null, meta: ChapterMeta) => { if (series) setChapterMeta(series.id, key, v, meta) },
    [series?.id, setChapterMeta] // eslint-disable-line react-hooks/exhaustive-deps
  )
  const { info, error: broken, retry } = useChapterInfo(series, chapter, variant, pos, saveMeta)
  const drive = useAwayDrive(series, !!broken)
  const error = gone ? 'This chapter can no longer be found. Was it moved or deleted?' : broken && drive ? `${drive} is not connected. The chapter opens by itself when it is.` : broken
  useEffect(() => { if (error) where.failed(chapterKey) }, [error, chapterKey, where])
  // The drive is back.
  const isBack = !!broken && !!series && !missingSeries.has(series.id)
  const wasAway = useRef(false)
  useEffect(() => {
    if (drive) wasAway.current = true
    else if (wasAway.current && isBack) { wasAway.current = false; retry() }
  }, [drive, isBack, retry])
  // It may be more than this chapter: the page of the work says so then, and how to show where it is.
  useEffect(() => { if (error && series) void checkFiles(series.id) }, [error, series?.id, checkFiles]) // eslint-disable-line react-hooks/exhaustive-deps
  /** The last page has a number as soon as the chapter is open, and is no other place then. */
  const at = pos === -1 && info ? info.pageCount : pos
  const { busy, pending, startWaiting, keep, follow } = useWaitingTurn(`${chapterKey}|${variant}|${at}|${mode}`)

  // A strip opens as one by itself. Until the shapes of the pictures have told, no page is shown: for files that is a moment.
  useEffect(() => {
    if (!unsure || !info?.opened) return
    let gone = false
    const count = isImageSource(info.url) ? info.pageCount : Math.min(PDF_LOOK, info.pageCount)
    const pages = Array.from({ length: count }, (_, index) => index + 1)
    void (async () => {
      const shapes = () => pages.map((page) => peekPageSize(info.url, page))
      for (const page of pages) {
        await getPageSize(info.url, page)
        if (stripFromShapes(shapes()) !== null) break
      }
      if (gone) return
      // A picture that cannot be read has no shape. When too few are known after all of them were looked at, these are pages.
      if (stripFromShapes(shapes()) === null) begin()
      else judge(shapes())
    })().catch(() => { if (!gone) begin() })
    return () => { gone = true }
  }, [unsure, info?.url, info?.opened]) // eslint-disable-line react-hooks/exhaustive-deps
  const deciding = unsure && !downwards

  // A range request that fails after the chapter opened must surface immediately,
  // even if the page render was cancelled while the document was being destroyed.
  useEffect(() => {
    if (!info) return
    const url = info.url
    return onDocumentFailure((failedUrl, failure) => {
      if (failedUrl === url) setRenderError(presentError(failure).message)
    })
  }, [info?.url]) // eslint-disable-line react-hooks/exhaustive-deps

  // Background metadata for the rest of this volume, then the next volume's first chapter
  // (deduped; pauses while pages render). The open chapter is left to useChapterInfo.
  const hasInfo = !!info
  useEffect(() => {
    if (!series || !hasInfo || !volume) return
    const here = volume.chapters.findIndex((c) => c.key === chapterKey)
    const following = volumes.find((v) => v.number === volume.number + 1)?.chapters[0]
    // What is read next is wanted first.
    queueMetadataScan(series, [...volume.chapters.slice(here + 1), ...(following ? [following] : []), ...volume.chapters.slice(0, Math.max(0, here))], saveMeta, mode === 'spread')
  }, [series?.id, hasInfo, volume?.number, chapterKey, saveMeta, mode === 'spread']) // eslint-disable-line react-hooks/exhaustive-deps

  // Resolve "last page" and clamp once the file has said how many pages it has: the library may have counted others.
  const openedUrl = useRef('')
  useEffect(() => {
    if (!info?.opened) return
    const justOpened = openedUrl.current !== info.url
    openedUrl.current = info.url
    // The card behind the last page is reached by turning, and never opened: there the file has lost pages.
    if (pos === -1 || pos > info.pageCount + (justOpened ? 0 : 1)) setPos(info.pageCount)
  }, [info, pos])
  // "Page 5 does not exist" was said while the reader still went by what the library had counted.
  useLayoutEffect(() => setRenderError(null), [info?.pageCount])

  /* ---------- which pages lie side by side ---------- */
  const paged = mode === 'single' ? 'single' : 'spread'
  const openFile = chapter && variant ? chapter.variants.find((item) => item.name === variant) ?? chapter : chapter
  /** What is kept with the chapter belongs to the pages it had then. */
  const facts = openFile && openFile.pageCount === info?.pageCount ? openFile : undefined
  /** The chapter whose first pages are on the screen. Until its file has opened they are only empty sheets, and the file has the last word. */
  const [shownUrl, setShownUrl] = useState('')
  const isShown = !!info?.opened && shownUrl === info.url
  const keepSides = useCallback((value: string) => saveMeta(chapterKey, variant, { sides: value }), [saveMeta, chapterKey, variant])
  const keepPairs = useCallback((pairedFrom: number[]) => saveMeta(chapterKey, variant, { pairedFrom }), [saveMeta, chapterKey, variant])
  const sides = useFileSides({ info, kept: facts?.sides, pairs: mode === 'spread', shown: isShown && !error, page: at, keep: keepSides })
  const foldCut = useMemo(() => hasCutScans((series?.chapters ?? []).map(seenFacts), rtl), [series?.chapters, rtl])
  const turned = useTurned(info?.url, info?.pageCount)
  /** The wide pages as they are seen. What is kept of the chapter stays as its file has it. */
  const wide = useMemo(() => (info ? seenWide(info.wide, turned, (page) => peekFileSize(info.url, page)) : NO_PAGES), [info, turned, sizeTick]) // eslint-disable-line react-hooks/exhaustive-deps
  const { steps, goBy, shift: shiftPairs } = usePairs({
    chapter: `${info?.url}`, pageCount: info?.pageCount ?? 0, wide, turned, page: Math.max(1, at), goTo: setPos, shown: isShown,
    kept: facts && (facts.pairedFrom ?? NOT_SHIFTED), keep: keepPairs, mode: paged, offset, rtl, sides: seenSides(sides, turned), foldCut
  })
  const stepIndex = info && steps.length ? (pos > info.pageCount ? steps.length - 1 : stepIndexForPage(steps, pos === -1 ? info.pageCount : Math.max(1, pos))) : 0
  const step = steps[stepIndex]

  /* ---------- bookmarks ---------- */
  const bookmarks = series ? (library.bookmarks[series.id] ?? []) : []
  // The page a bookmark applies to: the current page in vertical mode, otherwise the
  // highest page of the visible step (the last page on the end card).
  const bookmarkPage = downwards
    ? Math.min(info?.pageCount ?? 1, Math.max(1, pos))
    : step && step.pages.length
      ? Math.max(...step.pages)
      : Math.min(info?.pageCount ?? 1, Math.max(1, pos))
  /** Read downwards, where it came to rest last: a picture can be many windows long, and hold several bookmarks. */
  const [rested, setRested] = useState<ReturnType<StripApi['here']>>(null)
  const restedHere = downwards && rested?.place.chapter === chapterKey ? rested : null
  /** Either page of a spread can have one; without any, it goes to the last. */
  const markPage = (!downwards && step?.pages.find((page) => bookmarkAt(bookmarks, { chapterKey, page }))) || bookmarkPage
  const bookmarked = !!bookmarkAt(bookmarks, { chapterKey, page: restedHere?.place.page ?? markPage, share: restedHere?.place.share }, restedHere?.reach)
  const chapterBookmarkPages = useMemo(
    () => bookmarks.filter((bookmark) => bookmark.chapterKey === chapterKey).map((bookmark) => bookmark.page),
    [bookmarks, chapterKey]
  )
  const toggleCurrentBookmark = useCallback(() => {
    if (!series || !info) return
    const here = downwards ? strip.current?.here() : null
    if (!here) { toggleBookmark(series.id, chapterKey, markPage, variant); return }
    setRested(here)
    toggleBookmark(series.id, here.place.chapter, here.place.page, here.place.chapter === chapterKey ? variant : editionOf(here.place.chapter), { share: roundShare(here.place.share), reach: here.reach })
  }, [series, info, chapterKey, markPage, variant, downwards, toggleBookmark]) // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- pages on screen ---------- */
  const sizeOf = useCallback((page: number) => {
    if (!info) return undefined
    const size = peekPageSize(info.url, page), turn = turnAt(info.url, page)
    return size ?? (turn ? turnSize(DEFAULT_SIZE, turn) : undefined)
  }, [info, turned, sizeTick]) // eslint-disable-line react-hooks/exhaustive-deps
  const layoutFor = useCallback(
    (s: Step): Layout => computeLayout({ step: s, sizeOf, available, fit, zoom, direction }),
    [sizeOf, available, fit, zoom, direction]
  )
  const layout = step ? layoutFor(step) : null
  /** Where the anime stops: over a page, on the card behind the last one, between two chapters, and in the list of them. */
  const anime = useAnimeMarks({ series }), mark = anime.get(chapterKey), note = mark && saidOf(mark), flag = flagOnSpread(mark, layout, info?.pageCount ?? 0, wide, available.height, rtl)

  // Nothing tells yet how the pages lie: the first two are drawn before they are shown, and tell it.
  const asks = mode === 'spread' && !deciding && !!info && !isShown && !!step && !wide.size && !step.pages.every((page) => wasSeen(sides, page))
  useEffect(() => {
    if (!info || !step || deciding || downwards || isShown) return
    if (!asks) { if (info.opened) setShownUrl(info.url); return }
    let gone = false
    void (async () => {
      for (const page of step.pages) await getPageSize(info.url, page)
      await Promise.allSettled(layoutFor(step).boxes.map((box) => box.page && pageRenderer.render(info.url, box.page, inDots(box), { priority: -1 })))
    })().catch(() => { /* The page itself says what is wrong with it. */ }).then(() => { if (!gone) setShownUrl(info.url) })
    return () => { gone = true }
  }, [asks, info?.url, info?.opened, !step, deciding, downwards, isShown]) // eslint-disable-line react-hooks/exhaustive-deps

  const enhance = useEnhance({ info, active: !error, view, steps, stepIndex, pos, layoutFor, available, sizeTick })
  const pageReader = useMemo(() => (info ? { sourceUrl: info.url, pageCount: info.pageCount } : null), [info?.url, info?.pageCount]) // eslint-disable-line react-hooks/exhaustive-deps
  const readingPage = !downwards && step?.pages.length ? Math.min(...step.pages) : Math.max(1, pos)
  const translation = useTranslation(error ? null : pageReader, series?.title ?? '', chapter?.label ?? '', readingPage, (language) => !!series && !!chapter && isFileAlready(series, chapter, variant, language))
  useTranslationAhead(error || downwards ? null : pageReader, [steps[stepIndex + 1], steps[stepIndex + 2], steps[stepIndex - 1]].flatMap((s) => s?.pages ?? []))
  const translatedFor = useCallback((url: string) => (page: number) => (translationStore.showing() ? translationStore.overlay(url, page) : undefined), [])
  /** What a page shows right now: its enhanced copy when one is on screen. */
  const enhancedFor = useCallback(
    (url: string, page: number) => (enhance.on ? enhanceStore.readyImage(url, page) : undefined),
    [enhance.on]
  )

  /* ---------- page sizes for the visible and upcoming steps (a strip reads its own) ---------- */
  useEffect(() => {
    if (!info || !steps.length || downwards) return
    let cancelled = false
    const wanted = steps.slice(Math.max(0, stepIndex - 1), stepIndex + 3).flatMap((s) => s.pages)
    const missing = wanted.filter((page) => !peekPageSize(info.url, page))
    if (!missing.length) return
    ;(async () => {
      let count = 0
      for (const page of missing) {
        await getPageSize(info.url, page)
        if (cancelled) return
        if (++count % 4 === 0) setSizeTick((t) => t + 1)
      }
      setSizeTick((t) => t + 1)
    })().catch(() => {})
    return () => { cancelled = true }
  }, [info, steps, stepIndex, downwards])

  /* ---------- pre-render the next two spreads (and the previous one) ---------- */
  useEffect(() => {
    if (!info || !step || downwards || deciding || asks) return
    let cancelled = false
    pageRenderer.dropPrefetch()
    const timer = window.setTimeout(async () => {
      for (const k of isLight() ? [1] : [1, 2, -1]) {
        const s = steps[stepIndex + k]
        if (!s || cancelled) continue
        try {
          for (const page of s.pages) await getPageSize(info.url, page)
        } catch { return }
        if (cancelled) return
        for (const box of layoutFor(s).boxes) {
          if (box.kind === 'page' && box.page) {
            pageRenderer.render(info.url, box.page, inDots(box), { prefetch: true, priority: k }).catch(() => {})
          }
        }
      }
      // Near the end: open the next chapter and get its first spread ready, with its saved translation.
      if (series && nextChapter && stepIndex >= steps.length - 2 && !cancelled) {
        const edition = preferredVariant(series, nextChapter.key)
        const { url } = chapterSource(series, nextChapter, edition)
        try {
          const { pageCount } = await openSource(url)
          const first = await Promise.all(Array.from({ length: Math.min(2, pageCount) }, (_, i) => getPageSize(url, i + 1)))
          if (cancelled) return
          const known = seenFacts(chapterSource(series, nextChapter, edition))
          const wide = known.pageCount === pageCount && known.widePages ? known.widePages : first.flatMap((size, i) => (isWide(size.width, size.height) ? [i + 1] : []))
          const [s] = buildSteps(pageCount, wide, { mode: paged, offset, rtl, foldCut, ...(known.pageCount === pageCount ? pairFacts(known) : {}) })
          for (const box of computeLayout({ step: s, sizeOf: (page) => first[page - 1], available, fit, zoom, direction }).boxes) {
            if (box.page) pageRenderer.render(url, box.page, inDots(box), { prefetch: true, priority: 3 }).catch(() => {})
          }
          await translationStore.open({ sourceUrl: url, pageCount }, series.title)
          if (!cancelled) for (const page of s.pages) translationStore.prepare({ sourceUrl: url, pageCount }, page)
        } catch { /* best effort */ }
      }
    }, 60)
    return () => { cancelled = true; window.clearTimeout(timer) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info, stepIndex, steps, layoutFor, mode, deciding, asks, nextChapter?.key])

  /* ---------- progress and read marks ---------- */
  /** On the way to the last page: which one that is, is known in a moment. */
  const toItsEnd = pos === -1
  const finish = (key: string) => {
    if (series) markRead(series.id, key)
    where.finished(key)
    where.keep()
  }
  useEffect(() => {
    // Never record progress for a chapter whose file has not actually opened:
    // a deleted/locked file must not replace "Chapter 4, page 40" with page 1.
    if (!series || !info || !info.opened || error || !step || downwards || deciding || asks || toItsEnd) return
    const page = step.pages.length ? Math.max(...step.pages) : info.pageCount
    where.at({ chapterKey, page, variant })
    if (step === steps[0]) begun.add(chapterKey)
    if (begun.has(chapterKey) && (step.end || step.pages.includes(info.pageCount))) void whenWhole(info.url, () => finish(chapterKey))
    where.keep()
  }, [series?.id, info, step, chapterKey, variant, downwards, deciding, asks, error, toItsEnd]) // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- the place in a strip ---------- */
  /** Editions picked in this sitting; another chapter shows the one last chosen for it. */
  const editions = useRef(new Map([[route.chapterKey, variant]]))
  const editionOf = (key: string): string | null => editions.current.get(key) ?? (editions.current.has(key) ? null : preferredVariant(series, key))
  /** The end of a chapter in the strip: it was read, unless its folder has got more pages. */
  const readInStrip = (key: string) => {
    const entry = chapters.find((item) => item.key === key)
    if (series && entry) return whenWhole(chapterSource(series, entry, editionOf(key)).url, () => finish(key))
  }
  const spotOn = (key: string, { page, share = 0 }: { page: number; share?: number }): Spot => ({ chapterKey: key, page, share: roundShare(share), variant: editionOf(key) })
  const place = useStripPlace({
    strip, downwards,
    // A strip tells places only of chapters that have opened, so nothing false is written here.
    save: (key, at) => {
      where.at(spotOn(key, at))
      where.keep()
      return !!series
    }
  })
  const onPlace = (at: Place, resting: boolean) => {
    if (at.chapter !== chapterKey) {
      setChapterKey(at.chapter)
      setVariant(editionOf(at.chapter))
      setRenderError(null)
    }
    setPos(at.page)
    where.at(spotOn(at.chapter, at), asStrip ? Math.round(through.get() * 100) : undefined)
    if (resting) setRested(strip.current?.here() ?? null)
    place.tell(at, resting)
  }
  // The strip goes away while its chapter cannot be opened. It comes back where reading stopped, not where it was opened.
  useEffect(() => {
    const share = error && downwards ? place.shareOf(chapterKey, pos) : undefined
    if (share !== undefined) setStripStart({ chapter: chapterKey, page: pos, share })
  }, [error]) // eslint-disable-line react-hooks/exhaustive-deps

  const retryChapter = useCallback(() => {
    setRenderError(null)
    setFlip(null)
    setRenderEpoch((value) => value + 1)
    retry()
  }, [retry])

  /* ---------- navigation ---------- */
  /** Opens a chapter at a page (-1 = its end), and so far down it. */
  const show = useCallback(({ chapterKey: key, page, share, variant: edition }: Spot) => {
    pageRenderer.dropPrefetch()
    setFlip(null)
    setRenderError(null)
    setChapterKey(key)
    setVariant(edition)
    editions.current.set(key, edition)
    setPos(page)
    setStripStart({ chapter: key, page, share })
    begun.clear()
    if (page !== -1) begun.add(key)
  }, [begun])
  /** Somebody goes to a chapter. One they had not finished opens where they were, if the way back leads there. */
  const openChapter = useCallback((key: string, page = 1) => {
    const left = where.openAt(key)
    where.jump(key)
    if (error && key === chapterKey) retry()
    show(left ?? { chapterKey: key, page, variant: editionOf(key) })
  }, [series, show, error, chapterKey, retry]) // eslint-disable-line react-hooks/exhaustive-deps
  /** On into the chapter beside this one, by turning. */
  const goOn = useCallback((delta: 1 | -1, at: 'first' | 'last' = 'first') => {
    const target = delta > 0 ? nextChapter : prevChapter
    if (!target) return
    where.turnedTo(target.key)
    show({ chapterKey: target.key, page: at === 'last' ? -1 : 1, variant: editionOf(target.key) })
  }, [nextChapter, prevChapter, show]) // eslint-disable-line react-hooks/exhaustive-deps
  const wayBack = () => {
    const to = where.back
    if (!to) return
    hideChrome()
    where.jump(to.chapterKey)
    show(to)
  }

  const canNext = error ? !!nextChapter : !!info && (downwards || stepIndex < steps.length - 1 || !!nextChapter)
  const canPrev = error ? !!prevChapter : !!info && (downwards || stepIndex > 0 || !!prevChapter)

  const chrome = useReaderChrome(!!error || asksSomething(translation))
  const { hide: hideChrome, stay: keepChrome, setPanel } = chrome
  const spreadWindow = useSpreadWindow({ viewport: viewportRef, layout: downwards || deciding || asks ? null : layout, available, rtl, spread: `${info?.url}|${step?.pages.join()}|${mode}` })
  const leavePage = usePageFocus(pos, chapterKey, mode)
  const turn = useCallback(async (delta: 1 | -1, keepControls = false, atEnd = false) => {
    leavePage()
    if (busy()) { keep((now) => void now.turn(delta, keepControls, atEnd)); return }
    if (!keepControls) hideChrome()
    // A chapter that could not be opened still lets the reader move to a good one, or back to where they came from.
    if (error) { if (delta > 0) goOn(delta); else if (prevChapter) openChapter(prevChapter.key, -1); return }
    if (downwards) { if (keepControls) keepChrome(); strip.current?.step(delta); return }
    if (!info || deciding || asks) return
    begin()
    const nextOpens = () => spreadWindow.openAt(atEnd ? 'end' : 'start')
    const wait = startWaiting()
    const nextStep = steps[stepIndex + delta]
    if (!nextStep) { nextOpens(); goOn(delta, delta < 0 ? 'last' : 'first'); wait.end(true); return }
    const newPos = nextStep.pages.length ? nextStep.pages[0] : info.pageCount + 1
    let made = false
    try {
      for (const page of nextStep.pages) await getPageSize(info.url, page)
      const newLayout = layoutFor(nextStep)
      const rendered = new Map<number, HTMLCanvasElement>()
      await Promise.all([
        ...newLayout.boxes.map(async (box) => {
          if (box.kind === 'page' && box.page) rendered.set(box.page, await pageRenderer.render(info.url, box.page, inDots(box), { priority: -1 }))
        }),
        pageReader && translationStore.ready(pageReader, nextStep.pages)
      ])
      // Whoever went somewhere else meanwhile stays there.
      if (!wait.still()) return
      if (layout && !prefersReducedMotion()) {
        const side: 'left' | 'right' = (delta > 0) === rtl ? 'left' : 'right'
        const oldCanvas = (page: number) => {
          const box = layout.boxes.find((b) => b.page === page)
          return (box && pageRenderer.peek(info.url, page, inDots(box))) || pageRenderer.peekAny(info.url, page)
        }
        // The turn shows exactly what the pages show: the enhanced copy when there is one, and the translation.
        const overlayFor = translatedFor(info.url), turnOf = (page: number) => pageTurns.at(info.url, page)
        setFlip(makeFlip(++flipId.current, side,
          { layout, overlayFor, turnOf, canvasFor: (page) => enhancedFor(info.url, page) ?? oldCanvas(page), end: endCard, note, flag: mark && flag && { left: flag.left, node: <PageFlag mark={mark} at={flag} /> } },
          { layout: newLayout, overlayFor, turnOf, canvasFor: (page) => enhancedFor(info.url, page) ?? rendered.get(page), end: endCard, note }))
      }
      nextOpens()
      goBy(steps)
      setPos(newPos)
      setRenderError(null)
      made = true
    } catch (e) {
      if (!wait.still()) return
      if (!(e instanceof RenderingCancelledException)) setRenderError(presentError(e).message)
      nextOpens()
      goBy(steps)
      setPos(newPos)
      made = true
    } finally {
      wait.end(made)
    }
  }, [busy, keep, startWaiting, leavePage, info, error, downwards, deciding, asks, begin, spreadWindow, stepIndex, steps, goBy, goOn, openChapter, prevChapter, layoutFor, layout, rtl, enhancedFor, translatedFor, pageReader, hideChrome, keepChrome, mark, flag, note])
  /** Space and the wheel: the rest of a spread larger than the window first, then the next one. */
  const advance = useCallback((delta: 1 | -1) => {
    if (busy()) { keep((now) => now.advance(delta)); return }
    if (!downwards && !error && spreadWindow.advance(delta)) { hideChrome(); return }
    void turn(delta, false, delta < 0)
  }, [busy, keep, downwards, error, spreadWindow, hideChrome, turn])
  follow({ turn, advance })

  const goToPage = useCallback((page: number) => {
    if (!info) return
    setFlip(null)
    if (downwards || !step?.pages.includes(page)) where.jump()
    if (downwards) { strip.current?.goTo(page); return }
    begin()
    spreadWindow.toStart()
    setPos(Math.min(info.pageCount, Math.max(1, page)))
  }, [info, downwards, begin, spreadWindow, step]) // eslint-disable-line react-hooks/exhaustive-deps
  /** Read downwards, the end of a chapter is the foot of its last page and not the top of it. */
  const goToEnd = () => goToPage(downwards ? -1 : info?.pageCount ?? 1)
  const shiftHere = () => { if (mode === 'spread') { setFlip(null); shiftPairs() } }

  const setZoom = (value: number) => {
    keepChrome()
    changeView(zoomPatch(value))
  }
  const { zoomBy, zoomTo } = useAnchoredZoom({ viewport: viewportRef, zoom, most: mostZoom, setZoom })
  const resetZoom = useCallback(() => zoomTo(1), [zoomTo])

  /** Switch edition and remember it for this chapter (the main file clears the preference). */
  const chooseVariant = useCallback((value: string | null) => {
    setFlip(null)
    setVariant(value)
    editions.current.set(chapterKey, value)
    if (!series) return
    const preferred = { ...(series.preferredVariants ?? {}) }
    if (value) preferred[chapterKey] = value
    else delete preferred[chapterKey]
    updateSeries(series.id, { preferredVariants: preferred })
  }, [series, chapterKey, updateSeries])

  // A remembered edition may live on a drive that is now disconnected. Opening
  // it failed, so keep the chapter readable by falling back to the main file
  // instead of leaving the reader on an error panel.
  useEffect(() => {
    if (!broken || !variant) return
    chooseVariant(null)
  }, [broken, variant, chooseVariant])

  const upscalingChapter = series ? busyFor(series.id, chapterKey) : false
  const upscaleChapter = useCallback(async () => {
    if (!series) return
    try {
      const job = await startChapter(series.id, chapterKey)
      showNotice(`Upscaling queued: ${job.chapterLabel}`)
    } catch (error) {
      showNotice(friendlyMessage(error))
    }
  }, [series, chapterKey, startChapter])

  useSwipe({ target: viewportRef, enabled: !downwards, rtl, onTurn: (delta) => void turn(delta) })
  useWheelTurn({ viewport: viewportRef, turns: !downwards && !error, onTurn: advance })
  const toggleFullscreen = useCallback(() => { hideChrome(); setFullscreen(!fullscreen) }, [fullscreen, setFullscreen, hideChrome])

  /* ---------- keyboard shortcut help and keys ---------- */
  const { helpOpen, helpButtonRef, openHelp, hideHelp, restoreHelpFocus } = useShortcutHelp()
  const chaptersOpen = chrome.panel === 'chapters'
  const toggleChapters = useCallback((open: boolean) => {
    if (open) leaveKeyboard()
    else returnKeyboard()
    setPanel(open ? 'chapters' : null)
  }, [setPanel])
  const { slider, panel: allPages, button: pagesButton, toggle: togglePages } = useChapterPages({
    reader: error ? null : pageReader, steps, downwards, asStrip, current: !downwards && step?.pages.length ? step.pages : [bookmarkPage], page: bookmarkPage, rtl, bookmarked: chapterBookmarkPages,
    sizeOf, strip, through, height: available.height, open: chrome.panel === 'pages', setOpen: (open) => setPanel(open ? 'pages' : null), onChosen: hideChrome,
    onPage: goToPage, onThrough: (value) => { where.jump(); strip.current?.goThrough(value) }
  })
  /** In a strip the page under the mouse may be of the chapter after the one that is open. */
  const readerOf = (key: string | null) => {
    const entry = key === null || key === chapterKey ? undefined : chapters.find((item) => item.key === key)
    if (!series || !entry) return pageReader
    const edition = editionOf(entry.key)
    return { sourceUrl: chapterSource(series, entry, edition).url, pageCount: chapterPageCount(entry, edition) ?? 1 }
  }
  const turning = usePageTurning({
    viewport: viewportRef, readerOf, pages: error || !info ? [] : downwards ? [bookmarkPage] : step?.pages ?? [], hasPlace: !!series,
    nameOf: (key) => JSON.stringify([series?.id, key ?? chapterKey, key === null || key === chapterKey ? variant : editionOf(key)]),
    keep: (name, pageCount, value) => {
      if (!series) return null
      const [work, key, edition] = JSON.parse(name) as [string, string, string | null]
      setChapterMeta(work, key, edition, { pageCount, turned: value })
      return work
    },
    follow: ({ page }) => { setFlip(null); if (!downwards) { begin(); setPos(page) } }
  })
  useReaderKeys({
    rtl: onLeft, fullscreen,
    turn: (delta) => void turn(delta), busy, advance, scroll: downwards ? { hold: (delta) => strip.current?.hold(delta), release: () => strip.current?.release() } : spreadWindow,
    goChapter: (delta) => { const target = delta > 0 ? nextChapter : prevChapter; if (target && error && delta > 0) goOn(delta); else if (target) openChapter(target.key); else showNotice(delta > 0 ? 'This is the last chapter.' : 'This is the first chapter.') }, toggleChapters: () => toggleChapters(!chaptersOpen),
    togglePages, shiftPairs: shiftHere, rotate: turning.turnOpen, wayBack, goToPage, goToEnd, zoomBy, resetZoom, toggleFullscreen, setFullscreen,
    toggleEnhance: enhance.toggle, toggleTranslation: translation.press, toggleBookmark: toggleCurrentBookmark, openHelp,
    closeOpen: () => {
      if (chrome.panel) setPanel(null)
      else if (asksSomething(translation)) translation.dismiss()
      else return false
      return true
    },
    back
  })

  // Leaving the reader ends fullscreen and releases rendered pages, open PDFs and page lists.
  useEffect(() => () => setFullscreen(false), [setFullscreen])
  useEffect(() => () => {
    pageRenderer.clear()
    forgetOpened()
    void closeAllSources()
  }, [])

  const { menu, onContextMenu } = usePageMenu({
    viewport: viewportRef, strip: asStrip, enhanced: enhance.on, page: bookmarkPage,
    readerOf, turning,
    titleOf: (key) => ({ work: series?.title ?? '', chapter: chapters.find((item) => item.key === (key ?? chapterKey))?.label ?? '' }),
    onTranslateAgain: translation.working ? undefined : translation.againPage,
    nameOf: (key) => `${series?.title ?? ''}, ${chapters.find((item) => item.key === (key ?? chapterKey))?.label ?? ''}`,
    coverOf: (key) => {
      const part = volumes.find((item) => item.chapters.some((entry) => entry.key === (key ?? chapterKey)))
      return series && part ? { seriesId: series.id, volume: part.number, called: partName(series, part).long } : null
    },
    isBookmarked: (page, key, at) => !!bookmarkAt(bookmarks, { chapterKey: key ?? chapterKey, page, share: at?.share }, at?.reach),
    onBookmark: series && info ? (page, key, at) => toggleBookmark(series.id, key ?? chapterKey, page, key === null || key === chapterKey ? variant : editionOf(key), at) : undefined
  })
  const read = series ? library.read[series.id] : undefined
  const panelChapters = useMemo<PanelChapter[]>(() => {
    const done = new Set(read)
    return volumes.flatMap((part) => {
      const group = series && volumes.length > 1 ? partName(series, part).long : undefined
      return part.chapters.map(({ key, label }) => ({ id: key, label, read: done.has(key), group }))
    })
  }, [volumes, read]) // eslint-disable-line react-hooks/exhaustive-deps

  const shownChapter = chapter ?? gone
  // A one-shot is called like its work: once is enough.
  const named = series?.title !== shownChapter?.label
  if (!series || !shownChapter) {
    return (
      <div className="reader-error" role="alert">
        <p className="reader-error-text">This chapter is no longer in your library.</p>
        <button type="button" className="reader-control" onClick={back}>Back</button>
      </div>
    )
  }

  const backLabel = backLabelOf(stack[stack.length - 2]?.route, library.series)
  const lastMark = animeInStrip(anime, '', chapters[chapters.length - 1]?.key, asStrip).above
  const nextLabel = nextChapter ? nextChapter.label : null
  const hint = downwards ? 'Read downwards · Space goes on · Shift and Space go back' : rtl ? 'Read right to left · ← next · → previous' : 'Read left to right → next · ← previous'
  const counter = error ? 'Could not open this chapter' : !info || !step || deciding || asks ? 'Loading…'
    : asStrip ? <StripPercent through={through} chapter={shownChapter.label} />
    : downwards ? `Page ${Math.min(info.pageCount, Math.max(1, pos))} of ${info.pageCount}`
    : stepCounter(step, info.pageCount)
  const { readerPrefs } = library
  const likeAll = readerPrefs.mode === mode && readerPrefs.fit === fit && readerPrefs.zoom === view.zoom
  const chooseMode = (value: ReaderMode) => {
    setFlip(null)
    if (value === 'vertical' && !downwards) {
      const page = Math.min(info?.pageCount ?? 1, Math.max(1, pos))
      setStripStart({ chapter: chapterKey, page, share: place.shareOf(chapterKey, page) })
    }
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

  return (
    <div className={`reader${fullscreen ? ' is-fullscreen' : ''}${chrome.quiet ? ' is-quiet' : ''}`} onContextMenu={onContextMenu}>
      <ReaderBar
        backId="reader-back" backLabel={backLabel} onBack={back}
        titleId="reader-title"
        title={<>{shownChapter.label}{variant && <span className="title-variant"> &#183; {variantLabel(variant)}</span>}</>}
        detail={<><span id="reader-series">{named && <SeriesTitle title={series.title} />}</span>{named && volumeWords(series, volume) && ` · ${volumeWords(series, volume)}`}</>}
        hintId="reader-hint" hint={hint}
        chapters={{ open: chaptersOpen, onToggle: () => toggleChapters(!chaptersOpen) }}
        way={where.back && { words: where.back.words, onBack: wayBack }}
        fullscreen={fullscreen} onFullscreen={toggleFullscreen}
        bookmarked={bookmarked} onBookmark={toggleCurrentBookmark}
        helpOpen={helpOpen} helpButtonRef={helpButtonRef} onHelp={openHelp}
      />
      {chaptersOpen && (
        <ChapterPanel chapters={panelChapters} current={chapterKey} previous={prevChapter?.key ?? null} next={nextChapter?.key ?? null}
          left={where.back?.inside ? { id: where.back.chapterKey, words: where.back.inside } : null} anime={anime}
          onOpen={(key) => { hideChrome(); openChapter(key) }} onClose={() => toggleChapters(false)} />
      )}

      {!error && renderError && (
        <div className="reader-warning" role="alert" data-testid="reader-render-error">
          <span>{renderError}</span>
          <button type="button" className="reader-control small" id="reader-retry-render" onClick={retryChapter}>Try again</button>
          <button type="button" className="reader-control small" onClick={() => setRenderError(null)}>Dismiss</button>
        </div>
      )}

      <div
        className={`reader-viewport mode-${mode}`}
        ref={viewportRef}
        onClick={(event) => { if (isBesidePages(event) || (downwards && !(event.target as Element).closest('button'))) onPageClick(event) }}
        style={{ touchAction: !downwards && layout && layout.width <= available.width ? 'pan-y pinch-zoom' : undefined }}
        role="group"
        aria-label={downwards ? 'Manga pages' : 'Manga double page'}
        aria-describedby="reader-hint"
      >
        {error ? (
          <div className="reader-error" role="alert" data-testid="reader-error">
            <p className="reader-error-text">{presentError(error).message}</p>
            <p className="micro">Could not open this chapter. Your reading progress is unchanged.</p>
            <div className="reader-error-actions">
              <button type="button" className="button" id="reader-retry" onClick={retryChapter}>Try again</button>
              <button type="button" className="reader-control" onClick={back}>Back</button>
            </div>
          </div>
        ) : null}
        {!error && downwards && (
          <ChapterStrip
            start={stripStart} viewport={viewportRef} apiRef={strip} available={available} view={view}
            nextOf={(key) => beside(key, 1)?.key ?? null}
            previousOf={(key) => beside(key, -1)?.key ?? null}
            onPlace={onPlace} onThrough={through.set} begun={begun} onRead={readInStrip}
            onScrolled={(by) => { chrome.scrolled(by); where.scrolled(by / available.height) }}
            onBefore={() => goOn(-1, 'last')}
            end={<>{lastMark && <AnimeLine mark={lastMark} row="div" />}<p className="eyebrow">End of chapter</p><p className="micro">{isOnlyOpened(series) ? 'No more files here.' : 'You reached the end of the series.'}</p></>}
            renderChapter={(slot) => (
              <FileChapter key={slot.id} slot={slot} series={series} variant={editionOf(slot.id)} reading={slot.id === chapterKey ? pos : null}
                enhance={enhance.on} retryToken={renderEpoch} anime={animeInStrip(anime, slot.id, beside(slot.id, -1)?.key, asStrip)} saveMeta={saveMeta} onPageError={(e) => setRenderError(presentError(e).message)} />
            )}
          />
        )}
        {!error && !downwards && (
          info && layout && step && !deciding && !asks ? (
            <div className="reader-stage" id="spread" style={stageStyle(layout)} data-pages={step.pages.join(',')}>
              {layout.boxes.map((box, index) => {
                const count = layout.boxes.length
                const leftSide = index === 0
                const forward = count === 1 ? null : leftSide === rtl
                const solo = count === 1 ? ' is-solo' : ''
                const edge = count > 1 ? (index === 0 ? ' is-left' : ' is-right') : ''
                if (box.kind === 'end') {
                  return (
                    <EndCard key="end" placement={`${solo}${edge}`} width={box.width} height={box.height}
                      words={endCard} nextLabel={nextLabel} mark={mark}
                      onNext={() => goOn(1)} />
                  )
                }
                const label = `Page ${box.page}`
                const action = forward === null ? 'click a side to turn' : forward ? 'next spread' : 'previous spread'
                return (
                  <button key={box.page} type="button" data-page={box.page} className={`page-button${solo}${edge}`}
                    style={boxStyle(box)}
                    aria-label={`${label}, ${action}`}
                    onClick={(event) => onPageClick(event, (count > 1 ? leftSide : rtl) ? 'left' : 'right')}>
                    <PageCanvas url={info.url} page={box.page!} width={box.width} height={box.height} retryToken={renderEpoch} onError={(e) => setRenderError(presentError(e).message)}
                      onMended={() => { void getPageSize(info.url, box.page!).then(() => setSizeTick((tick) => tick + 1)) }} />
                    <EnhancedLayer sourceUrl={info.url} page={box.page!} enabled={enhance.on} />
                    {pageReader && <TranslatedLayer reader={pageReader} page={box.page!} />}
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
        counter={<>{counter}{pending && ' · loading'}{renderError && ' · page error'}</>} counting={asStrip}
        scrubber={slider} pages={pagesButton}
        chip={enhance.chip} enhanceOn={enhance.on} enhanceStatus={enhance.status} onEnhance={enhance.toggle} translation={translation}
        viewOpen={chrome.panel === 'view'} onView={(open) => setPanel(open ? 'view' : null)}
      >
        <ReaderTools
          open={chrome.panel === 'view'} view={{ ...view, stripWidth: Math.min(view.stripWidth, available.width) }} zoom={zoom} rtl={rtl} offset={offset}
          variants={shownChapter.variants.map((v) => v.name)} variant={variant} onVariant={chooseVariant}
          onFit={(value) => changeView({ fit: value })} onZoom={zoomBy} onZoomReset={resetZoom} onStrip={(value) => changeView({ strip: value, mode })}
          onUseForAll={likeAll || asStrip ? undefined : () => { setReaderPrefs({ mode, fit, zoom: view.zoom }); showNotice('Other series open like this now.') }}
          onDirection={(value) => updateSeries(series.id, { readingDirection: value ? 'rtl' : 'ltr' })}
          onOffset={() => updateSeries(series.id, { spreadOffset: !offset })}
          onShift={shiftHere}
          more={<>
            {translation.donePages > 0 && !translation.working && <button type="button" className="reader-control small" id="translate-again" onClick={() => { setPanel(null); translation.again() }} title="Replaces this chapter's translation with a new one.">Translate this chapter again</button>}
            <TranslationPlates work={series} chapter={shownChapter} variant={variant} reader={error ? null : pageReader} translation={translation} />
            <button type="button" className="reader-control small" id="upscale-chapter" disabled={upscalingChapter} onClick={() => void upscaleChapter()}>
              {upscalingChapter ? 'Upscaling…' : 'Upscale whole chapter (slow)'}
            </button>
          </>}
        >
          <NextChapterSwitch isOpen={chrome.panel === 'view'} reader={error ? null : pageReader} title={{ work: series.title, chapter: shownChapter.label }} page={readingPage} translation={translation}
            next={nextChapter && nextChapter.kind !== 'text' ? nextFile(series, nextChapter, editionOf(nextChapter.key), translation.language) : null} />
        </ReaderTools>
      </ReaderDock>

      {menu}

      <ShortcutHelp
        open={helpOpen}
        rtl={onLeft}
        downwards={downwards}
        pairs={mode === 'spread'}
        onClose={hideHelp}
        returnFocus={restoreHelpFocus}
      />
    </div>
  )
}

export type { ChapterInfo }
