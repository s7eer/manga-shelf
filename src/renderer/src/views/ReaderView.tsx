import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type RefObject } from 'react'
import { buildSteps, stepCounter, stepIndexForPage, type Step } from '../../../shared/spreads'
import { variantLabel } from '../../../shared/scan-rules'
import { presentError } from '../../../shared/errors'
import type { ReaderMode, FitMode, Series, UpscalerStatus } from '../../../shared/types'
import { useLibrary, volumesOf, type ChapterMeta } from '../state/library'
import { useUpscaling } from '../state/upscaling'
import { useNav, type Route } from '../state/nav'
import { prefersReducedMotion } from '../state/motion'
import { closeAllSources, friendlyMessage, openSource } from '../pdf/sources'
import { onDocumentFailure } from '../pdf/documents'
import { RenderingCancelledException } from 'pdfjs-dist'
import { getPageSize, pageRenderer, peekPageSize } from '../pdf/renderer'
import { queueMetadataScan } from '../pdf/metadataScanner'
import { computeLayout, composeHalf, type Layout } from '../reader/layout'
import { PageCanvas, pixelWidth } from '../reader/PageCanvas'
import { FlipLeaf, type FlipSpec } from '../reader/FlipLeaf'
import { chapterSource, useChapterInfo, type ChapterInfo } from '../reader/useChapter'
import { VerticalPages, type VerticalApi } from '../reader/VerticalPages'
import { PageScrubber } from '../reader/PageScrubber'
import { useSwipe } from '../reader/useSwipe'
import { useAnchoredZoom } from '../reader/useAnchoredZoom'
import { useEnhance, type EnhanceChip } from '../reader/useEnhance'
import { EnhancedLayer } from '../reader/EnhancedLayer'
import { enhanceStore } from '../reader/enhance'
import { SeriesTitle } from '../components/common'
import { showNotice } from '../components/Notices'
import { ShortcutHelp } from '../components/ShortcutHelp'

type ReaderRoute = Extract<Route, { name: 'reader' }>

const MODES: { value: ReaderMode; label: string }[] = [
  { value: 'spread', label: 'Spread' },
  { value: 'single', label: 'Single page' },
  { value: 'vertical', label: 'Vertical scroll' }
]
const FITS: { value: FitMode; label: string }[] = [
  { value: 'height', label: 'Fit height' },
  { value: 'width', label: 'Fit width' },
  { value: 'original', label: 'Original' }
]

/** Distance from the top of the document to `element`, ignoring CSS transforms on the way. */
function documentTop(element: HTMLElement): number {
  let top = 0
  for (let node: HTMLElement | null = element; node; node = node.offsetParent as HTMLElement | null) top += node.offsetTop
  return top
}

/** The edition last chosen for a chapter, if that chapter still has it; null = main file. */
function preferredVariant(series: Series | undefined, chapterKey: string): string | null {
  const name = series?.preferredVariants?.[chapterKey]
  const chapter = series?.chapters.find((c) => c.key === chapterKey)
  return name && chapter?.variants.some((v) => v.name === name) ? name : null
}

interface Props {
  route: ReaderRoute
  fullscreen: boolean
  setFullscreen(on: boolean): void
}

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
  const [sizeTick, setSizeTick] = useState(0)
  const [flip, setFlip] = useState<FlipSpec | null>(null)
  const [pending, setPending] = useState(false)
  const [renderError, setRenderError] = useState<string | null>(null)
  const [renderEpoch, setRenderEpoch] = useState(0)
  const [available, setAvailable] = useState({ width: 900, height: 640 })
  const [helpOpen, setHelpOpen] = useState(false)
  const viewportRef = useRef<HTMLDivElement>(null)
  const headRef = useRef<HTMLDivElement>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const helpButtonRef = useRef<HTMLButtonElement>(null)
  const helpFocus = useRef<HTMLElement | null>(null)
  const verticalApi = useRef<VerticalApi>(null)
  const busy = useRef(false)
  const flipId = useRef(0)

  // Opening a chapter is seeing it: the "new" mark from the download folder goes away.
  useEffect(() => {
    if (series) markChapterSeen(series.id, chapterKey)
  }, [series, chapterKey, markChapterSeen])

  const chapters = series?.chapters ?? []
  const chapterIndex = chapters.findIndex((c) => c.key === chapterKey)
  const chapter = chapters[chapterIndex]
  const nextChapter = chapters[chapterIndex + 1]
  const prevChapter = chapterIndex > 0 ? chapters[chapterIndex - 1] : undefined
  // A remembered edition can disappear when its folder is disconnected and the
  // series is rescanned: fall back to the main file instead of a dead source.
  useEffect(() => {
    if (variant && chapter && !chapter.variants.some((item) => item.name === variant)) setVariant(null)
  }, [chapter, variant])
  const volumes = useMemo(() => (series ? volumesOf(series) : []), [series])
  const volume = volumes.find((v) => v.chapters.some((c) => c.key === chapterKey))
  const nextVolume = nextChapter ? volumes.find((v) => v.chapters.includes(nextChapter)) : undefined
  const { mode, fit, zoom } = library.readerPrefs
  const direction = series?.readingDirection ?? 'rtl'
  const rtl = direction === 'rtl'
  const offset = series?.spreadOffset ?? false

  const saveMeta = useCallback(
    (key: string, v: string | null, meta: ChapterMeta) => { if (series) setChapterMeta(series.id, key, v, meta) },
    [series?.id, setChapterMeta] // eslint-disable-line react-hooks/exhaustive-deps
  )
  const { info, error, retry } = useChapterInfo(series, chapter, variant, pos, saveMeta)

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

  // Resolve "last page" and clamp after the page count is known (e.g. variant switch).
  useEffect(() => {
    if (!info) return
    if (pos === -1) setPos(info.pageCount)
    else if (pos > info.pageCount + 1) setPos(info.pageCount)
  }, [info, pos])

  const steps = useMemo<Step[]>(
    () => (info ? buildSteps(info.pageCount, info.wide, { mode: mode === 'single' ? 'single' : 'spread', offset }) : []),
    [info, mode, offset]
  )
  const stepIndex = info && steps.length ? (pos > info.pageCount ? steps.length - 1 : stepIndexForPage(steps, Math.max(1, pos))) : 0
  const step = steps[stepIndex]

  /* ---------- bookmarks ---------- */
  const bookmarks = series ? (library.bookmarks[series.id] ?? []) : []
  // The page a bookmark applies to: the current page in vertical mode, otherwise the
  // highest page of the visible step (the last page on the end card).
  const bookmarkPage = mode === 'vertical'
    ? Math.min(info?.pageCount ?? 1, Math.max(1, pos))
    : step && step.pages.length
      ? Math.max(...step.pages)
      : Math.min(info?.pageCount ?? 1, Math.max(1, pos))
  const bookmarked = bookmarks.some((bookmark) => bookmark.chapterKey === chapterKey && bookmark.page === bookmarkPage)
  const chapterBookmarkPages = useMemo(
    () => bookmarks.filter((bookmark) => bookmark.chapterKey === chapterKey).map((bookmark) => bookmark.page),
    [bookmarks, chapterKey]
  )
  const toggleCurrentBookmark = useCallback(() => {
    if (!series || !info) return
    toggleBookmark(series.id, chapterKey, bookmarkPage, variant)
  }, [series, info, chapterKey, bookmarkPage, variant, toggleBookmark])

  /* ---------- measuring the space for pages ---------- */
  useLayoutEffect(() => {
    const measure = () => {
      const viewport = viewportRef.current
      if (!viewport) return
      // Layout position, not getBoundingClientRect(): the view's entrance animation moves the
      // reader with a transform, and a measure taken mid-animation would size the pages too small
      // (nothing resizes when the animation ends, so the wrong size would stick).
      const top = documentTop(viewport)
      const bottom = bottomRef.current?.offsetHeight ?? 40
      const height = Math.max(220, Math.floor(window.innerHeight - top - bottom - (fullscreen ? 14 : 30)))
      const width = Math.max(200, viewport.clientWidth)
      setAvailable((old) => (old.width === width && old.height === height ? old : { width, height }))
    }
    measure()
    const observer = new ResizeObserver(measure)
    if (headRef.current) observer.observe(headRef.current)
    if (bottomRef.current) observer.observe(bottomRef.current)
    window.addEventListener('resize', measure)
    return () => { observer.disconnect(); window.removeEventListener('resize', measure) }
  }, [fullscreen, mode])

  const sizeOf = useCallback((page: number) => (info ? peekPageSize(info.url, page) : undefined), [info, sizeTick]) // eslint-disable-line react-hooks/exhaustive-deps
  const layoutFor = useCallback(
    (s: Step): Layout => computeLayout({ step: s, sizeOf, available, fit, zoom, direction }),
    [sizeOf, available, fit, zoom, direction]
  )
  const layout = step ? layoutFor(step) : null

  const enhance = useEnhance({ info, active: !error, mode, steps, stepIndex, pos, layoutFor, available, fit, zoom, sizeTick })
  /** What a page shows right now: its enhanced copy when one is on screen. */
  const enhancedFor = useCallback(
    (url: string, page: number) => (enhance.on ? enhanceStore.readyImage(url, page) : undefined),
    [enhance.on]
  )

  /* ---------- page sizes for the visible and upcoming steps ---------- */
  useEffect(() => {
    if (!info || !steps.length) return
    let cancelled = false
    const wanted = mode === 'vertical'
      ? Array.from({ length: info.pageCount }, (_, i) => i + 1)
      : steps.slice(Math.max(0, stepIndex - 1), stepIndex + 3).flatMap((s) => s.pages)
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
  }, [info, steps, stepIndex, mode])

  /* ---------- pre-render the next two spreads (and the previous one) ---------- */
  useEffect(() => {
    if (!info || !step || mode === 'vertical') return
    let cancelled = false
    pageRenderer.dropPrefetch()
    const timer = window.setTimeout(async () => {
      for (const k of [1, 2, -1]) {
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
      // Near the end: open the next chapter and render its first page.
      if (series && nextChapter && stepIndex >= steps.length - 2 && !cancelled) {
        const source = chapterSource(series, nextChapter, preferredVariant(series, nextChapter.key))
        try {
          await openSource(source.url)
          const first = await getPageSize(source.url, 1)
          if (cancelled) return
          const s: Step = { pages: [1], end: false }
          const l = computeLayout({ step: s, sizeOf: () => first, available, fit, zoom, direction })
          pageRenderer.render(source.url, 1, pixelWidth(l.boxes[0].width), { prefetch: true, priority: 3 }).catch(() => {})
        } catch { /* best effort */ }
      }
    }, 60)
    return () => { cancelled = true; window.clearTimeout(timer) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info, stepIndex, steps, layoutFor, mode, nextChapter?.key])

  /* ---------- progress and read marks ---------- */
  useEffect(() => {
    // Never record progress for a chapter whose file has not actually opened:
    // a deleted/locked file must not replace "Chapter 4, page 40" with page 1.
    if (!series || !info || !info.opened || error || !step || mode === 'vertical') return
    const page = step.pages.length ? Math.max(...step.pages) : info.pageCount
    setProgress(series.id, { chapterKey, page, variant })
    if (step.end || step.pages.includes(info.pageCount)) markRead(series.id, chapterKey)
  }, [series?.id, info, step, chapterKey, variant, mode, error]) // eslint-disable-line react-hooks/exhaustive-deps

  const retryChapter = useCallback(() => {
    setRenderError(null)
    setFlip(null)
    setRenderEpoch((value) => value + 1)
    retry()
  }, [retry])

  const onVerticalPage = useCallback((page: number) => {
    if (!series || !info || !info.opened || error) return
    setPos(page)
    setProgress(series.id, { chapterKey, page: Math.min(page, info.pageCount), variant })
  }, [series?.id, info, chapterKey, variant, error]) // eslint-disable-line react-hooks/exhaustive-deps
  const onLastPageSeen = useCallback(() => {
    if (series && info?.opened && !error) markRead(series.id, chapterKey)
  }, [series?.id, info?.opened, chapterKey, error]) // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- navigation ---------- */
  const goChapter = useCallback((delta: 1 | -1, where: 'first' | 'last' = 'first') => {
    const target = chapters[chapterIndex + delta]
    if (!target) return
    pageRenderer.dropPrefetch()
    setFlip(null)
    setChapterKey(target.key)
    setVariant(preferredVariant(series, target.key))
    setPos(where === 'last' ? -1 : 1)
    viewportRef.current?.scrollTo({ top: 0, left: 0 })
  }, [chapters, chapterIndex, series])

  const canNext = error ? !!nextChapter : !!info && (stepIndex < steps.length - 1 || !!nextChapter)
  const canPrev = error ? !!prevChapter : !!info && (stepIndex > 0 || !!prevChapter)

  const turn = useCallback(async (delta: 1 | -1) => {
    if (busy.current || flip) return
    // A chapter that could not be opened still lets the reader move to a good one.
    if (error) { goChapter(delta); return }
    if (!info) return
    if (mode === 'vertical') { verticalApi.current?.go(delta); return }
    const target = stepIndex + delta
    if (target < 0) { goChapter(-1, 'last'); return }
    if (target >= steps.length) { goChapter(1); return }
    const nextStep = steps[target]
    const newPos = nextStep.pages.length ? nextStep.pages[0] : info.pageCount + 1
    busy.current = true
    const slow = window.setTimeout(() => setPending(true), 150)
    try {
      for (const page of nextStep.pages) await getPageSize(info.url, page)
      const newLayout = layoutFor(nextStep)
      const rendered = new Map<number, HTMLCanvasElement>()
      await Promise.all(newLayout.boxes.map(async (box) => {
        if (box.kind === 'page' && box.page) rendered.set(box.page, await pageRenderer.render(info.url, box.page, pixelWidth(box.width), { priority: -1 }))
      }))
      if (layout && !prefersReducedMotion()) {
        const side: 'left' | 'right' = (delta > 0) === rtl ? 'left' : 'right'
        const oldCanvas = (page: number) => {
          const box = layout.boxes.find((b) => b.page === page)
          return (box && pageRenderer.peek(info.url, page, pixelWidth(box.width))) || pageRenderer.peekAny(info.url, page)
        }
        const endLabel = 'End of chapter'
        // The leaf shows exactly what the page shows: the enhanced copy when there is one.
        const front = composeHalf(layout, (page) => enhancedFor(info.url, page) ?? oldCanvas(page), side, endLabel)
        const backFace = composeHalf(newLayout, (page) => enhancedFor(info.url, page) ?? rendered.get(page), side === 'left' ? 'right' : 'left', endLabel)
        const spine = newLayout.width / 2
        const width = layout.width / 2
        setFlip({
          id: ++flipId.current,
          side,
          front,
          back: backFace,
          left: side === 'left' ? spine - width : spine,
          top: (newLayout.height - layout.height) / 2,
          width,
          height: layout.height
        })
      }
      setPos(newPos)
      setRenderError(null)
    } catch (e) {
      if (!(e instanceof RenderingCancelledException)) setRenderError(presentError(e).message)
      setPos(newPos)
    } finally {
      window.clearTimeout(slow)
      setPending(false)
      busy.current = false
    }
  }, [info, error, flip, mode, stepIndex, steps, goChapter, layoutFor, layout, rtl, enhancedFor])

  const goToPage = useCallback((page: number) => {
    if (!info) return
    setFlip(null)
    if (mode === 'vertical') verticalApi.current?.goTo(page)
    else setPos(Math.min(info.pageCount, Math.max(1, page)))
  }, [info, mode])

  const setZoom = useCallback((value: number) => setReaderPrefs({ zoom: value }), [setReaderPrefs])
  const { zoomBy, zoomTo } = useAnchoredZoom({ viewport: viewportRef, zoom, setZoom })
  const resetZoom = useCallback(() => zoomTo(1), [zoomTo])

  /** Switch edition and remember it for this chapter (the main file clears the preference). */
  const chooseVariant = useCallback((value: string | null) => {
    setFlip(null)
    setVariant(value)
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
    if (!error || !variant) return
    chooseVariant(null)
  }, [error, variant, chooseVariant])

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

  useSwipe({ target: viewportRef, enabled: mode !== 'vertical', rtl, onTurn: (delta) => void turn(delta) })
  const toggleFullscreen = useCallback(() => setFullscreen(!fullscreen), [fullscreen, setFullscreen])

  /* ---------- keyboard shortcut help ---------- */
  const openHelp = useCallback(() => {
    const active = document.activeElement
    helpFocus.current = active instanceof HTMLElement && active !== document.body ? active : null
    setHelpOpen(true)
  }, [])
  const hideHelp = useCallback(() => setHelpOpen(false), [])
  const restoreHelpFocus = useCallback(() => {
    // Return to the visible toolbar trigger; while fullscreen the toolbar is hidden, so
    // fall back to whatever had focus when the sheet was opened (the reader itself).
    const button = helpButtonRef.current
    const visibleButton = button && button.getClientRects().length ? button : null
    const previous = helpFocus.current?.isConnected ? helpFocus.current : null
    helpFocus.current = null
    const target = visibleButton ?? previous ?? button
    // The browser restores focus to the pre-dialog element after the close event;
    // wait one task so our explicit target wins.
    window.setTimeout(() => { if (target?.isConnected) target.focus() }, 0)
  }, [])

  /* ---------- keyboard ---------- */
  const keyHandler = useRef<(event: KeyboardEvent) => void>(() => {})
  keyHandler.current = (event: KeyboardEvent) => {
    if (event.defaultPrevented || document.querySelector('dialog[open]')) return
    const target = event.target as HTMLElement | null
    if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return
    if (event.altKey || event.metaKey) return
    if (event.ctrlKey) {
      if (event.key === '=' || event.key === '+') { event.preventDefault(); zoomBy(1.1) }
      else if (event.key === '-') { event.preventDefault(); zoomBy(1 / 1.1) }
      else if (event.key === '0') { event.preventDefault(); resetZoom() }
      return
    }
    const next = () => { event.preventDefault(); void turn(1) }
    const prev = () => { event.preventDefault(); void turn(-1) }
    switch (event.key) {
      case 'ArrowLeft': return rtl ? next() : prev()
      case 'ArrowRight': return rtl ? prev() : next()
      case 'PageDown': return next()
      case 'PageUp': return prev()
      case ' ': return event.shiftKey ? prev() : next()
      case 'Home': event.preventDefault(); return goToPage(1)
      case 'End': event.preventDefault(); return goToPage(info?.pageCount ?? 1)
      case 'f': case 'F': event.preventDefault(); return toggleFullscreen()
      case 'b': case 'B': event.preventDefault(); return toggleCurrentBookmark()
      case 'e': case 'E': event.preventDefault(); return enhance.toggle()
      case '+': case '=': event.preventDefault(); return zoomBy(1.1)
      case '-': case '_': event.preventDefault(); return zoomBy(1 / 1.1)
      case '0': event.preventDefault(); return resetZoom()
      case '?': event.preventDefault(); return openHelp()
      case 'Escape':
        event.preventDefault()
        if (fullscreen) setFullscreen(false)
        else back()
        return
    }
  }
  useEffect(() => {
    const listener = (event: KeyboardEvent) => keyHandler.current(event)
    document.addEventListener('keydown', listener)
    return () => document.removeEventListener('keydown', listener)
  }, [])

  // Leaving the reader ends fullscreen and releases rendered pages, open PDFs and page lists.
  useEffect(() => () => setFullscreen(false), [setFullscreen])
  useEffect(() => () => {
    pageRenderer.clear()
    void closeAllSources()
  }, [])

  if (!series || !chapter) {
    return <p className="micro">This chapter is no longer in your library.</p>
  }

  const previousEntry = stack[stack.length - 2]?.route
  const backLabel = previousEntry?.name === 'detail' ? `Volume ${previousEntry.volume}`
    : previousEntry?.name === 'shelf' ? 'Bookshelf' : 'Library'
  const nextLabel = nextChapter ? nextChapter.label : null
  const hint = rtl ? 'Read right to left · ← next · → previous' : 'Read left to right → next · ← previous'
  const counter = error ? 'Could not open this chapter' : !info || !step ? 'Loading…'
    : mode === 'vertical' ? (pos > info.pageCount ? 'End of chapter' : `Page ${Math.max(1, pos)} of ${info.pageCount}`)
    : stepCounter(step, info.pageCount)

  const nextButton = (
    <button type="button" className="reader-control" id="next" disabled={!canNext} onClick={() => void turn(1)}>
      {rtl && <span aria-hidden="true">&#8592;</span>} Next {!rtl && <span aria-hidden="true">&#8594;</span>}
    </button>
  )
  const prevButton = (
    <button type="button" className="reader-control" id="previous" disabled={!canPrev} onClick={() => void turn(-1)}>
      {!rtl && <span aria-hidden="true">&#8592;</span>} Previous {rtl && <span aria-hidden="true">&#8594;</span>}
    </button>
  )

  const onBoxClick = (index: number, count: number) => (event: MouseEvent<HTMLButtonElement>) => {
    let leftSide = index === 0
    if (count === 1) {
      const box = event.currentTarget.getBoundingClientRect()
      leftSide = event.clientX < box.left + box.width / 2
    }
    const forward = leftSide === rtl
    void turn(forward ? 1 : -1)
  }

  return (
    <div className={`reader${fullscreen ? ' is-fullscreen' : ''}`}>
      <div className="reader-chrome" ref={headRef}>
        <div className="nav-row">
          <button type="button" className="back" id="reader-back" data-back onClick={back}>
            <span aria-hidden="true">&#8592;</span> {backLabel}
          </button>
        </div>
        <div className="reader-head">
          <div>
            <p className="eyebrow" id="reader-series"><SeriesTitle title={series.title} /></p>
            <h1 className="section-title" id="reader-title">
              {chapter.label}
              {variant && <span className="title-variant"> &#183; {variantLabel(variant)}</span>}
            </h1>
          </div>
          <p className="reader-hint" id="reader-hint">{hint}{volume ? ` · Volume ${volume.number}` : ''}</p>
        </div>
        <ReaderTools
          mode={mode} fit={fit} zoom={zoom} rtl={rtl} offset={offset} fullscreen={fullscreen}
          variants={chapter.variants.map((v) => v.name)} variant={variant}
          onMode={(value) => { setFlip(null); setReaderPrefs({ mode: value }) }}
          onFit={(value) => setReaderPrefs({ fit: value })}
          onZoom={zoomBy}
          onZoomReset={resetZoom}
          onDirection={() => updateSeries(series.id, { readingDirection: rtl ? 'ltr' : 'rtl' })}
          onOffset={() => updateSeries(series.id, { spreadOffset: !offset })}
          onVariant={chooseVariant}
          onFullscreen={toggleFullscreen}
          bookmarked={bookmarked}
          onBookmark={toggleCurrentBookmark}
          upscaling={upscalingChapter}
          onUpscale={() => void upscaleChapter()}
          enhanceOn={enhance.on}
          enhanceStatus={enhance.status}
          onEnhance={enhance.toggle}
          helpOpen={helpOpen}
          helpButtonRef={helpButtonRef}
          onHelp={openHelp}
        />
      </div>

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
        style={{ height: available.height, touchAction: mode !== 'vertical' && layout && layout.width <= available.width ? 'pan-y pinch-zoom' : undefined }}
        role="group"
        aria-label={mode === 'vertical' ? 'Manga pages' : 'Manga spread'}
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
        {!error && info && mode === 'vertical' && (
          <VerticalPages
            info={info} sizeTick={sizeTick} available={available} fit={fit} zoom={zoom}
            retryToken={renderEpoch}
            startPage={Math.min(info.pageCount, Math.max(1, pos === -1 ? info.pageCount : pos))}
            viewport={viewportRef} apiRef={verticalApi} nextLabel={nextLabel}
            onPage={onVerticalPage} onLastPageSeen={onLastPageSeen} onNextChapter={() => goChapter(1)}
            onPreviousChapter={() => goChapter(-1, 'last')}
            onPageError={(e) => setRenderError(presentError(e).message)}
            enhance={enhance.on}
          />
        )}
        {!error && mode !== 'vertical' && (
          info && layout && step ? (
            <div className="reader-stage" id="spread" style={{ width: layout.width, height: layout.height }} data-pages={step.pages.join(',')}>
              {layout.boxes.map((box, index) => {
                const count = layout.boxes.length
                const leftSide = index === 0
                const forward = count === 1 ? null : leftSide === rtl
                const solo = count === 1 ? ' is-solo' : ''
                const edge = count > 1 ? (index === 0 ? ' is-left' : ' is-right') : ''
                if (box.kind === 'end') {
                  return (
                    <button key="end" type="button" className={`page-button end-card${solo}${edge}`}
                      style={{ width: box.width, height: box.height }}
                      disabled={!nextChapter}
                      onClick={() => goChapter(1)}
                      aria-label={nextChapter ? `End of chapter. Continue to ${nextChapter.label}` : 'End of series'}>
                      <span className="end-inner">
                        <span className="eyebrow">End of chapter</span>
                        {nextChapter ? (
                          <>
                            <strong className="end-title">{nextChapter.label} <span aria-hidden="true">{rtl ? '←' : '→'}</span></strong>
                            <span className="micro">{nextVolume && nextVolume !== volume ? `Volume ${nextVolume.number} · ` : ''}Continue reading</span>
                          </>
                        ) : (
                          <strong className="end-title">End of series</strong>
                        )}
                      </span>
                    </button>
                  )
                }
                const label = `Page ${box.page}`
                const action = forward === null ? 'click a side to turn' : forward ? 'next spread' : 'previous spread'
                const disabled = forward === null ? false : forward ? !canNext : !canPrev
                return (
                  <button key={box.page} type="button" className={`page-button${solo}${edge}`}
                    style={{ width: box.width, height: box.height }}
                    disabled={disabled}
                    aria-label={`${label}, ${action}`}
                    onClick={onBoxClick(index, count)}>
                    <PageCanvas url={info.url} page={box.page!} width={box.width} retryToken={renderEpoch} onError={(e) => setRenderError(presentError(e).message)} />
                    <EnhancedLayer sourceUrl={info.url} page={box.page!} enabled={enhance.on} />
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

      <div className="reader-bottom" ref={bottomRef} style={{ maxWidth: mode === 'vertical' || !layout ? undefined : Math.max(520, Math.min(layout.width, available.width)) }}>
        {rtl ? nextButton : prevButton}
        <div className="reader-center">
          <p className="reader-counter" id="counter" aria-live="polite">
            {counter}{pending ? ' · loading' : ''}{renderError ? ' · render error' : ''}
          </p>
          {enhance.chip && <EnhanceStatusChip chip={enhance.chip} />}
          {info && !error && (
            <PageScrubber
              pageCount={info.pageCount}
              currentPage={bookmarkPage}
              rtl={rtl}
              bookmarkedPages={chapterBookmarkPages}
              onSeek={goToPage}
            />
          )}
        </div>
        {rtl ? prevButton : nextButton}
      </div>

      <ShortcutHelp
        open={helpOpen}
        rtl={rtl}
        onClose={hideHelp}
        returnFocus={restoreHelpFocus}
      />
    </div>
  )
}

interface ToolsProps {
  mode: ReaderMode
  fit: FitMode
  zoom: number
  rtl: boolean
  offset: boolean
  fullscreen: boolean
  variants: string[]
  variant: string | null
  onMode(mode: ReaderMode): void
  onFit(fit: FitMode): void
  onZoom(factor: number): void
  onZoomReset(): void
  onDirection(): void
  onOffset(): void
  onVariant(variant: string | null): void
  onFullscreen(): void
  bookmarked: boolean
  onBookmark(): void
  upscaling: boolean
  onUpscale(): void
  enhanceOn: boolean
  enhanceStatus: UpscalerStatus | null
  onEnhance(): void
  helpOpen: boolean
  helpButtonRef: RefObject<HTMLButtonElement | null>
  onHelp(): void
}

function ReaderTools(props: ToolsProps) {
  const { mode, fit, zoom, rtl, offset, fullscreen, variants, variant } = props
  const enhanceReady = props.enhanceStatus?.available === true
  const enhanceNote = !props.enhanceStatus
    ? 'Checking the upscaler…'
    : enhanceReady
      ? 'Sharpens the pages you read with AI when they are shown larger than their own size.'
      : props.enhanceStatus.reason ?? 'Enhance needs a Vulkan graphics card.'
  return (
    <div className="reader-tools" role="toolbar" aria-label="Reader options">
      <div className="seg" role="group" aria-label="Layout">
        {MODES.map((m) => (
          <button key={m.value} type="button" className="reader-control small" aria-pressed={mode === m.value} onClick={() => props.onMode(m.value)}>{m.label}</button>
        ))}
      </div>
      <div className="seg" role="group" aria-label="Fit">
        {FITS.map((f) => (
          <button key={f.value} type="button" className="reader-control small" aria-pressed={fit === f.value} onClick={() => props.onFit(f.value)}>{f.label}</button>
        ))}
      </div>
      <div className="seg" role="group" aria-label="Zoom">
        <button type="button" className="reader-control small" aria-label="Zoom out" onClick={() => props.onZoom(1 / 1.1)}>&#8722;</button>
        <button type="button" className="reader-control small zoom-value" aria-label="Reset zoom" onClick={props.onZoomReset}>{Math.round(zoom * 100)}%</button>
        <button type="button" className="reader-control small" aria-label="Zoom in" onClick={() => props.onZoom(1.1)}>+</button>
      </div>
      <button type="button" className="reader-control small" aria-pressed={!rtl} onClick={props.onDirection} title="Reading direction">
        {rtl ? 'Right to left' : 'Left to right'}
      </button>
      {mode === 'spread' && (
        <button type="button" className="reader-control small" aria-pressed={offset} onClick={props.onOffset}>Offset spreads by one</button>
      )}
      {variants.length > 0 && (
        <div className="seg" role="group" aria-label="Edition">
          <button type="button" className="reader-control small" aria-pressed={variant === null} onClick={() => props.onVariant(null)}>B&amp;W</button>
          {variants.map((name) => (
            <button key={name} type="button" className="reader-control small" aria-pressed={variant === name} onClick={() => props.onVariant(name)}>{variantLabel(name)}</button>
          ))}
        </div>
      )}
      <button type="button" className="reader-control small" id="bookmark" aria-pressed={props.bookmarked} onClick={props.onBookmark}>
        Bookmark <span className="key-hint" aria-hidden="true">B</span>
      </button>
      <button
        type="button"
        className="reader-control small enhance-toggle"
        id="enhance-toggle"
        aria-pressed={props.enhanceOn && enhanceReady}
        aria-describedby="enhance-toggle-note"
        disabled={!enhanceReady}
        title={enhanceNote}
        onClick={props.onEnhance}
      >
        Enhance <span className="key-hint" aria-hidden="true">E</span>
      </button>
      <span id="enhance-toggle-note" className="sr-only">{enhanceNote}</span>
      <button type="button" className="reader-control small" aria-pressed={fullscreen} onClick={props.onFullscreen}>
        {fullscreen ? 'Exit fullscreen' : 'Fullscreen'} <span className="key-hint" aria-hidden="true">F</span>
      </button>
      <details className="more-menu" id="reader-more">
        <summary className="reader-control small">More</summary>
        <div className="more-items">
          <button type="button" className="reader-control small" id="upscale-chapter" disabled={props.upscaling} onClick={props.onUpscale}
            title="Makes a separate upscaled copy of the whole chapter. This takes a few minutes.">
            {props.upscaling ? 'Upscaling…' : 'Upscale whole chapter (slow)'}
          </button>
        </div>
      </details>
      <button
        ref={props.helpButtonRef}
        type="button"
        className="reader-control small help-button"
        id="reader-help-button"
        aria-label="Keyboard shortcuts"
        aria-haspopup="dialog"
        aria-controls="reader-help"
        aria-expanded={props.helpOpen}
        onClick={props.onHelp}
      >
        <span aria-hidden="true">?</span>
      </button>
    </div>
  )
}

const CHIP_TEXT: Record<EnhanceChip, string> = {
  enhancing: 'Enhancing…',
  enhanced: 'Enhanced',
  native: 'Full detail',
  original: 'Not enhanced'
}

function EnhanceStatusChip({ chip }: { chip: EnhanceChip }) {
  return (
    <span className="enhance-chip" id="enhance-status" data-state={chip} role="status"
      title={chip === 'native' ? 'These pages are already shown at their full detail.' : undefined}>
      {CHIP_TEXT[chip]}
    </span>
  )
}

export type { ChapterInfo }
