import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { buildSteps, isWide, stepCounter, stepIndexForPage, type Step } from '../../../shared/spreads'
import { variantLabel } from '../../../shared/scan-rules'
import { presentError } from '../../../shared/errors'
import type { Series } from '../../../shared/types'
import { chapterPageCount, useLibrary, volumesOf, type ChapterMeta } from '../state/library'
import { useUpscaling } from '../state/upscaling'
import { useNav, type Route } from '../state/nav'
import { prefersReducedMotion } from '../state/motion'
import { closeAllSources, friendlyMessage, openSource } from '../pdf/sources'
import { onDocumentFailure } from '../pdf/documents'
import { RenderingCancelledException } from 'pdfjs-dist'
import { getPageSize, pageRenderer, peekPageSize } from '../pdf/renderer'
import { queueMetadataScan } from '../pdf/metadataScanner'
import { computeLayout, stageStyle, type Layout } from '../reader/layout'
import { PageCanvas, pixelWidth } from '../reader/PageCanvas'
import { FlipLeaf, makeFlip, type FlipSpec } from '../reader/FlipLeaf'
import { chapterSource, useChapterInfo, type ChapterInfo } from '../reader/useChapter'
import { VerticalPages, type VerticalApi } from '../reader/VerticalPages'
import { PageScrubber } from '../reader/PageScrubber'
import { useSwipe } from '../reader/useSwipe'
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
import { useTranslation } from '../translate/useTranslation'
import { useTranslationAhead } from '../translate/useTranslationAhead'
import { useReaderKeys } from '../reader/useReaderKeys'
import { useReaderSpace } from '../reader/useReaderSpace'
import { useShortcutHelp } from '../reader/useShortcutHelp'

type ReaderRoute = Extract<Route, { name: 'reader' }>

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
  const viewportRef = useRef<HTMLDivElement>(null)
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
  const endCard = endCardWords(rtl, nextChapter?.label ?? null, nextVolume && nextVolume !== volume ? `Volume ${nextVolume.number} · ` : '')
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
  const available = useReaderSpace(viewportRef)

  const sizeOf = useCallback((page: number) => (info ? peekPageSize(info.url, page) : undefined), [info, sizeTick]) // eslint-disable-line react-hooks/exhaustive-deps
  const layoutFor = useCallback(
    (s: Step): Layout => computeLayout({ step: s, sizeOf, available, fit, zoom, direction }),
    [sizeOf, available, fit, zoom, direction]
  )
  const layout = step ? layoutFor(step) : null

  const enhance = useEnhance({ info, active: !error, mode, steps, stepIndex, pos, layoutFor, available, fit, zoom, sizeTick })
  const pageReader = useMemo(() => (info ? { sourceUrl: info.url, pageCount: info.pageCount } : null), [info?.url, info?.pageCount]) // eslint-disable-line react-hooks/exhaustive-deps
  const translation = useTranslation(error ? null : pageReader, series?.title ?? '', chapter?.label ?? '',
    mode !== 'vertical' && step?.pages.length ? Math.min(...step.pages) : Math.max(1, pos))
  useTranslationAhead(error || mode === 'vertical' ? null : pageReader, [steps[stepIndex + 1], steps[stepIndex + 2], steps[stepIndex - 1]].flatMap((s) => s?.pages ?? []))
  const translatedFor = useCallback((url: string) => (page: number) => (translationStore.showing() ? translationStore.overlay(url, page) : undefined), [])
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
      // Near the end: open the next chapter and get its first spread ready, with its saved translation.
      if (series && nextChapter && stepIndex >= steps.length - 2 && !cancelled) {
        const edition = preferredVariant(series, nextChapter.key)
        const { url } = chapterSource(series, nextChapter, edition)
        try {
          await openSource(url)
          const pageCount = chapterPageCount(nextChapter, edition) ?? 2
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

  const chrome = useReaderChrome(!!error)
  const { hide: hideChrome } = chrome
  const turn = useCallback(async (delta: 1 | -1, keepControls = false) => {
    if (busy.current || flip) return
    if (!keepControls) hideChrome()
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
      await Promise.all([
        ...newLayout.boxes.map(async (box) => {
          if (box.kind === 'page' && box.page) rendered.set(box.page, await pageRenderer.render(info.url, box.page, pixelWidth(box.width), { priority: -1 }))
        }),
        pageReader && translationStore.ready(pageReader, nextStep.pages)
      ])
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
  }, [info, error, flip, mode, stepIndex, steps, goChapter, layoutFor, layout, rtl, enhancedFor, translatedFor, pageReader, hideChrome])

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
  const toggleFullscreen = useCallback(() => { hideChrome(); setFullscreen(!fullscreen) }, [fullscreen, setFullscreen, hideChrome])

  /* ---------- keyboard shortcut help and keys ---------- */
  const { helpOpen, helpButtonRef, openHelp, hideHelp, restoreHelpFocus } = useShortcutHelp()
  useReaderKeys({
    rtl, fullscreen, lastPage: info?.pageCount ?? 1,
    turn: (delta) => void turn(delta), goToPage, zoomBy, resetZoom, toggleFullscreen, setFullscreen,
    toggleEnhance: enhance.toggle, toggleTranslation: translation.press, toggleBookmark: toggleCurrentBookmark, openHelp, back
  })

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
  const backLabel = previousEntry?.name === 'shelf' ? series.title : 'Library'
  const nextLabel = nextChapter ? nextChapter.label : null
  const hint = rtl ? 'Read right to left · ← next · → previous' : 'Read left to right → next · ← previous'
  const counter = error ? 'Could not open this chapter' : !info || !step ? 'Loading…'
    : mode === 'vertical' ? (pos > info.pageCount ? 'End of chapter' : `Page ${Math.max(1, pos)} of ${info.pageCount}`)
    : stepCounter(step, info.pageCount)

  /** Outer thirds turn, the middle shows or hides the controls. Keyboard clicks have no place: they follow the page's side. */
  const onPageClick = (event: MouseEvent<HTMLElement>, side?: 'left' | 'right') => {
    const zone = event.detail === 0 && side ? side : clickZone(event.clientX, window.innerWidth)
    if (zone === 'middle' || mode === 'vertical') chrome.toggle()
    else void turn((zone === 'left') === rtl ? 1 : -1)
  }

  return (
    <div className={`reader${fullscreen ? ' is-fullscreen' : ''}${chrome.quiet ? ' is-quiet' : ''}`}>
      <ReaderBar
        backId="reader-back" backLabel={backLabel} onBack={back}
        titleId="reader-title"
        title={<>{chapter.label}{variant && <span className="title-variant"> &#183; {variantLabel(variant)}</span>}</>}
        detail={<><span id="reader-series"><SeriesTitle title={series.title} /></span>{volume ? ` · Volume ${volume.number}` : ''}</>}
        hintId="reader-hint" hint={hint}
        fullscreen={fullscreen} onFullscreen={toggleFullscreen}
        bookmarked={bookmarked} onBookmark={toggleCurrentBookmark}
        helpOpen={helpOpen} helpButtonRef={helpButtonRef} onHelp={openHelp}
      />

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
        onClick={(event) => { if (event.target === event.currentTarget || (mode === 'vertical' && !(event.target as Element).closest('button'))) onPageClick(event) }}
        style={{ touchAction: mode !== 'vertical' && layout && layout.width <= available.width ? 'pan-y pinch-zoom' : undefined }}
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
            overlay={(page) => pageReader && <TranslatedLayer reader={pageReader} page={page} />}
          />
        )}
        {!error && mode !== 'vertical' && (
          info && layout && step ? (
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
                  <button key={box.page} type="button" className={`page-button${solo}${edge}`}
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
        rtl={rtl} canNext={canNext} canPrev={canPrev} onTurn={(delta) => void turn(delta, true)}
        mode={mode} onMode={(value) => { setFlip(null); setReaderPrefs({ mode: value }) }}
        counter={`${counter}${pending ? ' · loading' : ''}${renderError ? ' · render error' : ''}`}
        scrubber={info && !error && (
          <PageScrubber pageCount={info.pageCount} currentPage={bookmarkPage} rtl={rtl} bookmarkedPages={chapterBookmarkPages} onSeek={goToPage} />
        )}
        chip={enhance.chip} enhanceOn={enhance.on} enhanceStatus={enhance.status} onEnhance={enhance.toggle} translation={translation}
        viewOpen={chrome.viewOpen} onView={chrome.setViewOpen}
      >
        <ReaderTools
          open={chrome.viewOpen} mode={mode} fit={fit} zoom={zoom} rtl={rtl} offset={offset}
          variants={chapter.variants.map((v) => v.name)} variant={variant} onVariant={chooseVariant}
          onFit={(value) => setReaderPrefs({ fit: value })} onZoom={zoomBy} onZoomReset={resetZoom}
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

      <ShortcutHelp
        open={helpOpen}
        rtl={rtl}
        onClose={hideHelp}
        returnFocus={restoreHelpFocus}
      />
    </div>
  )
}

export type { ChapterInfo }
