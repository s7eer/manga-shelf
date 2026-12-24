import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { buildSteps, isWide, stepCounter, stepIndexForPage, type Step } from '../../../shared/spreads'
import type { ReaderMode } from '../../../shared/types'
import { besideChapter } from '../../../shared/next-up'
import { stripFromShapes } from '../../../shared/work-view'
import { variantLabel } from '../../../shared/scan-rules'
import { bookmarkAt } from '../../../shared/bookmarks'
import { chapterPageCount } from '../../../shared/variants'
import { presentError } from '../../../shared/errors'
import { useLibrary, volumesOf, type ChapterMeta } from '../state/library'
import { partName, volumeWords } from '../library/work-facts'
import { useUpscaling } from '../state/upscaling'
import { useNav, type Route } from '../state/nav'
import { isLight } from '../state/light'
import { prefersReducedMotion } from '../state/motion'
import { closeAllSources, forgetPageLists, friendlyMessage, isImageSource, openSource } from '../pdf/sources'
import { onDocumentFailure } from '../pdf/documents'
import { RenderingCancelledException } from 'pdfjs-dist'
import { getPageSize, pageRenderer, peekPageSize } from '../pdf/renderer'
import { queueMetadataScan } from '../pdf/metadataScanner'
import { computeLayout, stageStyle, type Layout } from '../reader/layout'
import { PageCanvas, pixelWidth } from '../reader/PageCanvas'
import { FlipLeaf, makeFlip, type FlipSpec } from '../reader/FlipLeaf'
import { chapterSource, forgetOpened, preferredVariant, useChapterInfo, whenWhole, type ChapterInfo } from '../reader/useChapter'
import { ChapterStrip, type StripApi, type StripStart } from '../reader/ChapterStrip'
import { ChapterPanel, type PanelChapter } from '../reader/ChapterPanel'
import { FileChapter } from '../reader/FileChapter'
import { StripPercent, StripSlider } from '../reader/StripSlider'
import { Through } from '../reader/through'
import { roundShare, shareLeft, type Place } from '../reader/strip-math'
import { PageScrubber } from '../reader/PageScrubber'
import { useSwipe } from '../reader/useSwipe'
import { useWheelTurn } from '../reader/useWheelTurn'
import { usePageMenu } from '../reader/usePageMenu'
import { useSpreadWindow } from '../reader/useSpreadWindow'
import { useWaitingTurn } from '../reader/useWaitingTurn'
import { useStripPlace } from '../reader/useStripPlace'
import { useWorkView, zoomOf } from '../reader/useWorkView'
import { useAnchoredZoom } from '../reader/useAnchoredZoom'
import { useEnhance } from '../reader/useEnhance'
import { EnhancedLayer } from '../reader/EnhancedLayer'
import { enhanceStore } from '../reader/enhance'
import { SeriesTitle } from '../components/common'
import { showNotice } from '../components/Notices'
import { ShortcutHelp } from '../components/ShortcutHelp'
import { ReaderBar } from '../reader/ReaderBar'
import { ReaderDock } from '../reader/ReaderDock'
import { ReaderTools } from '../reader/ReaderTools'
import { clickZone, useReaderChrome } from '../reader/useReaderChrome'
import { EndCard, endCardWords } from '../reader/EndCard'
import { TranslatedLayer } from '../translate/TranslatedLayer'
import { translationStore } from '../translate/store'
import { asksSomething, useTranslation } from '../translate/useTranslation'
import { useTranslationAhead } from '../translate/useTranslationAhead'
import { useReaderKeys } from '../reader/useReaderKeys'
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

export function ReaderView({ route, fullscreen, setFullscreen }: Props) {
  const { library, setProgress, markRead, setChapterMeta, setReaderPrefs, updateSeries, toggleBookmark, markChapterSeen } = useLibrary()
  const { startChapter, busyFor } = useUpscaling()
  const { back, stack } = useNav()
  const series = library.series.find((s) => s.id === route.seriesId)
  const [chapterKey, setChapterKey] = useState(route.chapterKey)
  // No explicit edition in the route: use the edition last chosen for this chapter.
  const [variant, setVariant] = useState<string | null>(
    () => route.variant ?? preferredVariant(series, route.chapterKey)
  )
  /** Anchor page. -1 = last page (resolved once the page count is known); pageCount + 1 = end card. */
  const [pos, setPos] = useState(Math.max(1, route.page))
  /** Where a chapter that is read downwards opens: exactly where it was left. */
  const [stripStart, setStripStart] = useState<StripStart>(() => {
    const left = library.progress[route.seriesId]
    const same = left?.chapterKey === route.chapterKey && left.variant === variant
    return { chapter: route.chapterKey, page: Math.max(1, route.page), share: route.share ?? (same ? shareLeft(left, route.page) : undefined) }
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
  const { busy, pending, startWaiting } = useWaitingTurn(`${chapterKey}|${variant}|${pos}|${mode}`)
  const downwards = mode === 'vertical'
  const asStrip = downwards && view.strip
  const { zoom, most: mostZoom, patch: zoomPatch } = zoomOf(view, available.width)
  const direction = series?.readingDirection ?? 'rtl'
  const rtl = direction === 'rtl'
  /** The side "on" is on, for the dock and the arrow keys. A strip has no direction: there it is the right one. */
  const onLeft = rtl && !asStrip
  const endCard = endCardWords(rtl, nextChapter?.label ?? null, series && nextVolume && nextVolume !== volume && volumeWords(series, nextVolume) ? `${volumeWords(series, nextVolume)} · ` : '')
  const offset = series?.spreadOffset ?? false

  const saveMeta = useCallback(
    (key: string, v: string | null, meta: ChapterMeta) => { if (series) setChapterMeta(series.id, key, v, meta) },
    [series?.id, setChapterMeta] // eslint-disable-line react-hooks/exhaustive-deps
  )
  const { info, error: broken, retry } = useChapterInfo(series, chapter, variant, pos, saveMeta)
  const error = gone ? 'This chapter can no longer be found. Was it moved or deleted?' : broken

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
      if (!gone) judge(shapes())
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
    const rest = volume.chapters.filter((c) => c.key !== chapterKey)
    const following = volumes.find((v) => v.number === volume.number + 1)?.chapters[0]
    queueMetadataScan(series, following ? [...rest, following] : rest, saveMeta)
  }, [series?.id, hasInfo, volume?.number, chapterKey, saveMeta]) // eslint-disable-line react-hooks/exhaustive-deps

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

  const steps = useMemo<Step[]>(
    () => (info ? buildSteps(info.pageCount, info.wide, { mode: mode === 'single' ? 'single' : 'spread', offset }) : []),
    [info, mode, offset]
  )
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
  const bookmarked = !!bookmarkAt(bookmarks, { chapterKey, page: restedHere?.place.page ?? bookmarkPage, share: restedHere?.place.share }, restedHere?.reach)
  const chapterBookmarkPages = useMemo(
    () => bookmarks.filter((bookmark) => bookmark.chapterKey === chapterKey).map((bookmark) => bookmark.page),
    [bookmarks, chapterKey]
  )
  const toggleCurrentBookmark = useCallback(() => {
    if (!series || !info) return
    const here = downwards ? strip.current?.here() : null
    if (!here) { toggleBookmark(series.id, chapterKey, bookmarkPage, variant); return }
    setRested(here)
    toggleBookmark(series.id, here.place.chapter, here.place.page, here.place.chapter === chapterKey ? variant : editionOf(here.place.chapter), { share: roundShare(here.place.share), reach: here.reach })
  }, [series, info, chapterKey, bookmarkPage, variant, downwards, toggleBookmark]) // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- pages on screen ---------- */
  const sizeOf = useCallback((page: number) => (info ? peekPageSize(info.url, page) : undefined), [info, sizeTick]) // eslint-disable-line react-hooks/exhaustive-deps
  const layoutFor = useCallback(
    (s: Step): Layout => computeLayout({ step: s, sizeOf, available, fit, zoom, direction }),
    [sizeOf, available, fit, zoom, direction]
  )
  const layout = step ? layoutFor(step) : null

  const enhance = useEnhance({ info, active: !error, view, steps, stepIndex, pos, layoutFor, available, sizeTick })
  const pageReader = useMemo(() => (info ? { sourceUrl: info.url, pageCount: info.pageCount } : null), [info?.url, info?.pageCount]) // eslint-disable-line react-hooks/exhaustive-deps
  const translation = useTranslation(error ? null : pageReader, series?.title ?? '', chapter?.label ?? '',
    !downwards && step?.pages.length ? Math.min(...step.pages) : Math.max(1, pos))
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
    if (!info || !step || downwards || deciding) return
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
            pageRenderer.render(info.url, box.page, pixelWidth(box.width), { prefetch: true, priority: k }).catch(() => {})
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
          const wide = first.flatMap((size, i) => (isWide(size.width, size.height) ? [i + 1] : []))
          const [s] = buildSteps(pageCount, wide, { mode: mode === 'single' ? 'single' : 'spread', offset })
          for (const box of computeLayout({ step: s, sizeOf: (page) => first[page - 1], available, fit, zoom, direction }).boxes) {
            if (box.page) pageRenderer.render(url, box.page, pixelWidth(box.width), { prefetch: true, priority: 3 }).catch(() => {})
          }
          await translationStore.open({ sourceUrl: url, pageCount })
          if (!cancelled) for (const page of s.pages) translationStore.prepare({ sourceUrl: url, pageCount }, page)
        } catch { /* best effort */ }
      }
    }, 60)
    return () => { cancelled = true; window.clearTimeout(timer) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info, stepIndex, steps, layoutFor, mode, deciding, nextChapter?.key])

  /* ---------- progress and read marks ---------- */
  /** On the way to the last page: which one that is, is known in a moment. */
  const toItsEnd = pos === -1
  useEffect(() => {
    // Never record progress for a chapter whose file has not actually opened:
    // a deleted/locked file must not replace "Chapter 4, page 40" with page 1.
    if (!series || !info || !info.opened || error || !step || downwards || deciding || toItsEnd) return
    const page = step.pages.length ? Math.max(...step.pages) : info.pageCount
    setProgress(series.id, { chapterKey, page, variant })
    if (step === steps[0]) begun.add(chapterKey)
    if (begun.has(chapterKey) && (step.end || step.pages.includes(info.pageCount))) void whenWhole(info.url, () => markRead(series.id, chapterKey))
  }, [series?.id, info, step, chapterKey, variant, downwards, deciding, error, toItsEnd]) // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- the place in a strip ---------- */
  /** Editions picked in this sitting; another chapter shows the one last chosen for it. */
  const editions = useRef(new Map([[route.chapterKey, variant]]))
  const editionOf = (key: string): string | null => editions.current.get(key) ?? (editions.current.has(key) ? null : preferredVariant(series, key))
  /** The end of a chapter in the strip: it was read, unless its folder has got more pages. */
  const readInStrip = (key: string) => {
    const entry = chapters.find((item) => item.key === key)
    if (series && entry) return whenWhole(chapterSource(series, entry, editionOf(key)).url, () => markRead(series.id, key))
  }
  const place = useStripPlace({
    strip, downwards,
    // A strip tells places only of chapters that have opened, so nothing false is written here.
    save: (key, at) => {
      if (series) setProgress(series.id, { chapterKey: key, variant: editionOf(key), ...at })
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
  const openChapter = useCallback((key: string, page = 1) => {
    pageRenderer.dropPrefetch()
    setFlip(null)
    setRenderError(null)
    setChapterKey(key)
    setVariant(editionOf(key))
    setPos(page)
    setStripStart({ chapter: key, page })
    begun.clear()
    if (page !== -1) begun.add(key)
  }, [series]) // eslint-disable-line react-hooks/exhaustive-deps
  const goChapter = useCallback((delta: 1 | -1, where: 'first' | 'last' = 'first') => {
    const target = delta > 0 ? nextChapter : prevChapter
    if (target) openChapter(target.key, where === 'last' ? -1 : 1)
  }, [nextChapter, prevChapter, openChapter])

  const canNext = error ? !!nextChapter : !!info && (downwards || stepIndex < steps.length - 1 || !!nextChapter)
  const canPrev = error ? !!prevChapter : !!info && (downwards || stepIndex > 0 || !!prevChapter)

  const chrome = useReaderChrome(!!error)
  const { hide: hideChrome, stay: keepChrome, setPanel } = chrome
  const spreadWindow = useSpreadWindow({ viewport: viewportRef, layout: downwards || deciding ? null : layout, available, rtl, spread: `${info?.url}|${stepIndex}|${mode}` })
  const turn = useCallback(async (delta: 1 | -1, keepControls = false, atEnd = false) => {
    if (busy() || flip) return
    if (!keepControls) hideChrome()
    // A chapter that could not be opened still lets the reader move to a good one.
    if (error) { goChapter(delta); return }
    if (downwards) { if (keepControls) keepChrome(); strip.current?.step(delta); return }
    if (!info || deciding) return
    begin()
    const nextOpens = () => spreadWindow.openAt(atEnd ? 'end' : 'start')
    const target = stepIndex + delta
    if (target < 0 || target >= steps.length) { nextOpens(); goChapter(delta, delta < 0 ? 'last' : 'first'); return }
    const nextStep = steps[target]
    const newPos = nextStep.pages.length ? nextStep.pages[0] : info.pageCount + 1
    const wait = startWaiting()
    try {
      for (const page of nextStep.pages) await getPageSize(info.url, page)
      const newLayout = layoutFor(nextStep)
      const rendered = new Map<number, HTMLCanvasElement>()
      await Promise.all([
        ...newLayout.boxes.map(async (box) => {
          if (box.kind === 'page' && box.page) rendered.set(box.page, await pageRenderer.render(info.url, box.page, pixelWidth(box.width), { priority: -1 }))
        }),
        pageReader && translationStore.ready(pageReader, nextStep.pages)
      ])
      // Whoever went somewhere else meanwhile stays there.
      if (!wait.still()) return
      if (layout && !prefersReducedMotion()) {
        const side: 'left' | 'right' = (delta > 0) === rtl ? 'left' : 'right'
        const oldCanvas = (page: number) => {
          const box = layout.boxes.find((b) => b.page === page)
          return (box && pageRenderer.peek(info.url, page, pixelWidth(box.width))) || pageRenderer.peekAny(info.url, page)
        }
        // The turn shows exactly what the pages show: the enhanced copy when there is one, and the translation.
        const overlayFor = translatedFor(info.url)
        setFlip(makeFlip(++flipId.current, side,
          { layout, overlayFor, canvasFor: (page) => enhancedFor(info.url, page) ?? oldCanvas(page), end: endCard },
          { layout: newLayout, overlayFor, canvasFor: (page) => enhancedFor(info.url, page) ?? rendered.get(page), end: endCard }))
      }
      nextOpens()
      setPos(newPos)
      setRenderError(null)
    } catch (e) {
      if (!wait.still()) return
      if (!(e instanceof RenderingCancelledException)) setRenderError(presentError(e).message)
      nextOpens()
      setPos(newPos)
    } finally {
      wait.end()
    }
  }, [busy, startWaiting, info, error, flip, downwards, deciding, begin, spreadWindow, stepIndex, steps, goChapter, layoutFor, layout, rtl, enhancedFor, translatedFor, pageReader, hideChrome, keepChrome])
  /** Space and the wheel: the rest of a spread larger than the window first, then the next one. */
  const advance = useCallback((delta: 1 | -1) => {
    if (!downwards && !error && !flip && spreadWindow.advance(delta)) { hideChrome(); return }
    void turn(delta, false, delta < 0)
  }, [downwards, error, flip, spreadWindow, hideChrome, turn])

  const goToPage = useCallback((page: number) => {
    if (!info) return
    setFlip(null)
    if (downwards) { strip.current?.goTo(page); return }
    begin()
    spreadWindow.toStart()
    setPos(Math.min(info.pageCount, Math.max(1, page)))
  }, [info, downwards, begin, spreadWindow])
  /** Read downwards, the end of a chapter is the foot of its last page and not the top of it. */
  const goToEnd = () => { if (downwards) strip.current?.goTo(-1); else goToPage(info?.pageCount ?? 1) }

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
  const chaptersButton = useRef<HTMLButtonElement>(null)
  const chaptersOpen = chrome.panel === 'chapters'
  const toggleChapters = useCallback((open: boolean) => {
    setPanel(open ? 'chapters' : null)
    if (!open) chaptersButton.current?.focus({ preventScroll: true })
  }, [setPanel])
  useReaderKeys({
    rtl: onLeft, fullscreen,
    turn: (delta) => void turn(delta), advance, scroll: downwards ? { hold: (delta) => strip.current?.hold(delta), release: () => strip.current?.release() } : spreadWindow,
    goChapter: (delta) => { if (delta > 0 ? nextChapter : prevChapter) goChapter(delta); else showNotice(delta > 0 ? 'This is the last chapter.' : 'This is the first chapter.') }, toggleChapters: () => toggleChapters(!chaptersOpen),
    goToPage, goToEnd, zoomBy, resetZoom, toggleFullscreen, setFullscreen,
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
    readerOf: (key) => {
      const entry = key === null || key === chapterKey ? undefined : chapters.find((item) => item.key === key)
      if (!series || !entry) return pageReader
      const edition = editionOf(entry.key)
      return { sourceUrl: chapterSource(series, entry, edition).url, pageCount: chapterPageCount(entry, edition) ?? 1 }
    },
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
  if (!series || !shownChapter) {
    return (
      <div className="reader-error" role="alert">
        <p className="reader-error-text">This chapter is no longer in your library.</p>
        <button type="button" className="reader-control" onClick={back}>Back</button>
      </div>
    )
  }

  const previousEntry = stack[stack.length - 2]?.route
  const backLabel = previousEntry?.name === 'shelf' ? series.title : 'Library'
  const nextLabel = nextChapter ? nextChapter.label : null
  const hint = downwards ? 'Read downwards · Space goes on · Shift and Space go back' : rtl ? 'Read right to left · ← next · → previous' : 'Read left to right → next · ← previous'
  const counter = error ? 'Could not open this chapter' : !info || !step || deciding ? 'Loading…'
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

  /** Outer thirds turn, the middle shows or hides the controls. Keyboard clicks have no place: they follow the page's side. */
  const onPageClick = (event: MouseEvent<HTMLElement>, side?: 'left' | 'right') => {
    const zone = event.detail === 0 && side ? side : clickZone(event.clientX, window.innerWidth)
    if (zone === 'middle' || downwards) chrome.toggle()
    else void turn((zone === 'left') === rtl ? 1 : -1)
  }

  return (
    <div className={`reader${fullscreen ? ' is-fullscreen' : ''}${chrome.quiet ? ' is-quiet' : ''}`} onContextMenu={onContextMenu}>
      <ReaderBar
        backId="reader-back" backLabel={backLabel} onBack={back}
        titleId="reader-title"
        title={<>{shownChapter.label}{variant && <span className="title-variant"> &#183; {variantLabel(variant)}</span>}</>}
        detail={<><span id="reader-series"><SeriesTitle title={series.title} /></span>{volumeWords(series, volume) && ` · ${volumeWords(series, volume)}`}</>}
        hintId="reader-hint" hint={hint}
        chapters={{ open: chaptersOpen, buttonRef: chaptersButton, onToggle: () => toggleChapters(!chaptersOpen) }}
        fullscreen={fullscreen} onFullscreen={toggleFullscreen}
        bookmarked={bookmarked} onBookmark={toggleCurrentBookmark}
        helpOpen={helpOpen} helpButtonRef={helpButtonRef} onHelp={openHelp}
      />
      {chaptersOpen && (
        <ChapterPanel chapters={panelChapters} current={chapterKey} previous={prevChapter?.key ?? null} next={nextChapter?.key ?? null}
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
        onClick={(event) => { if (event.target === event.currentTarget || (downwards && !(event.target as Element).closest('button'))) onPageClick(event) }}
        style={{ touchAction: !downwards && layout && layout.width <= available.width ? 'pan-y pinch-zoom' : undefined }}
        role="group"
        aria-label={downwards ? 'Manga pages' : 'Manga spread'}
        aria-describedby="reader-hint"
      >
        {error ? (
          <div className="reader-error" role="alert" data-testid="reader-error">
            <p className="reader-error-text">{presentError(error).message}</p>
            <p className="micro">Could not open this chapter. Your saved place is unchanged.</p>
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
            onScrolled={chrome.scrolled}
            onBefore={() => goChapter(-1, 'last')}
            end={<><p className="eyebrow">End of chapter</p><p className="micro">You reached the end of the series.</p></>}
            renderChapter={(slot) => (
              <FileChapter key={slot.id} slot={slot} series={series} variant={editionOf(slot.id)} reading={slot.id === chapterKey ? pos : null}
                enhance={enhance.on} retryToken={renderEpoch} saveMeta={saveMeta} onPageError={(e) => setRenderError(presentError(e).message)} />
            )}
          />
        )}
        {!error && !downwards && (
          info && layout && step && !deciding ? (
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
                      words={endCard} nextLabel={nextLabel}
                      onNext={() => goChapter(1)} />
                  )
                }
                const label = `Page ${box.page}`
                const action = forward === null ? 'click a side to turn' : forward ? 'next spread' : 'previous spread'
                return (
                  <button key={box.page} type="button" data-page={box.page} className={`page-button${solo}${edge}`}
                    style={{ width: box.width, height: box.height }}
                    aria-label={`${label}, ${action}`}
                    onClick={(event) => onPageClick(event, count > 1 && !leftSide ? 'right' : 'left')}>
                    <PageCanvas url={info.url} page={box.page!} width={box.width} retryToken={renderEpoch} onError={(e) => setRenderError(presentError(e).message)} />
                    <EnhancedLayer sourceUrl={info.url} page={box.page!} enabled={enhance.on} />
                    {pageReader && <TranslatedLayer reader={pageReader} page={box.page!} />}
                    <span className="folio" aria-hidden="true">{label}</span>
                  </button>
                )
              })}
              {flip && <FlipLeaf key={flip.id} spec={flip} onDone={() => setFlip((f) => (f?.id === flip.id ? null : f))} />}
            </div>
          ) : (
            <div className="reader-stage is-loading" style={{ width: Math.round(available.height * 1.38), height: available.height }} aria-busy="true">
              <span className="page-button is-left" /><span className="page-button is-right" />
            </div>
          )
        )}
      </div>

      <ReaderDock
        rtl={onLeft} canNext={canNext} canPrev={canPrev} onTurn={(delta) => void turn(delta, true)}
        mode={mode} onMode={chooseMode}
        counter={<>{counter}{pending && ' · loading'}{renderError && ' · render error'}</>} counting={asStrip}
        scrubber={info && !error && (asStrip
          ? <StripSlider through={through} onSeek={(value) => strip.current?.goThrough(value)} />
          : <PageScrubber pageCount={info.pageCount} currentPage={bookmarkPage} rtl={rtl} bookmarkedPages={chapterBookmarkPages} onSeek={goToPage} />
        )}
        chip={enhance.chip} enhanceOn={enhance.on} enhanceStatus={enhance.status} onEnhance={enhance.toggle} translation={translation}
        viewOpen={chrome.panel === 'view'} onView={(open) => setPanel(open ? 'view' : null)}
      >
        <ReaderTools
          open={chrome.panel === 'view'} view={{ ...view, stripWidth: Math.min(view.stripWidth, available.width) }} zoom={zoom} rtl={rtl} offset={offset}
          variants={shownChapter.variants.map((v) => v.name)} variant={variant} onVariant={chooseVariant}
          onFit={(value) => changeView({ fit: value })} onZoom={zoomBy} onZoomReset={resetZoom} onStrip={(value) => changeView({ strip: value, mode })}
          onUseForAll={likeAll || asStrip ? undefined : () => { setReaderPrefs({ mode, fit, zoom: view.zoom }); showNotice('From now on other works open like this, except those you changed yourself.') }}
          onDirection={(value) => updateSeries(series.id, { readingDirection: value ? 'rtl' : 'ltr' })}
          onOffset={() => updateSeries(series.id, { spreadOffset: !offset })}
          more={<>
            {translation.donePages > 0 && !translation.working && <button type="button" className="reader-control small" id="translate-again" onClick={translation.again} title="Throws this chapter's translation away and makes a new one.">Translate this chapter again</button>}
            <button type="button" className="reader-control small" id="upscale-chapter" disabled={upscalingChapter} onClick={() => void upscaleChapter()}
              title="Makes a separate upscaled copy of the whole chapter. This takes a few minutes.">
              {upscalingChapter ? 'Upscaling…' : 'Upscale whole chapter (slow)'}
            </button>
          </>}
        />
      </ReaderDock>

      {menu}

      <ShortcutHelp
        open={helpOpen}
        rtl={onLeft}
        downwards={downwards}
        onClose={hideHelp}
        returnFocus={restoreHelpFocus}
      />
    </div>
  )
}

export type { ChapterInfo }
