import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { buildSteps, stepCounter, stepIndexForPage, type Step } from '../../../shared/spreads'
import type { SourceId } from '../../../shared/sources'
import { hasBackend, useLibrary } from '../state/library'
import { useNav } from '../state/nav'
import { libraryChapter } from '../state/web-library'
import { prefersReducedMotion } from '../state/motion'
import { computeLayout, stageStyle, type Layout } from '../reader/layout'
import { FlipLeaf, makeFlip, type FlipSpec } from '../reader/FlipLeaf'
import { VerticalPages, type VerticalApi } from '../reader/VerticalPages'
import { PageScrubber } from '../reader/PageScrubber'
import { ReaderBar } from '../reader/ReaderBar'
import { ReaderDock } from '../reader/ReaderDock'
import { Option, ReaderTools } from '../reader/ReaderTools'
import { clickZone, useReaderChrome } from '../reader/useReaderChrome'
import { EndCard, endCardWords } from '../reader/EndCard'
import { WebPageImage } from '../reader/WebPageImage'
import { enhanceStore } from '../reader/enhance'
import { useSwipe } from '../reader/useSwipe'
import { useAnchoredZoom } from '../reader/useAnchoredZoom'
import { useReaderKeys } from '../reader/useReaderKeys'
import { useReaderSpace } from '../reader/useReaderSpace'
import { useShortcutHelp } from '../reader/useShortcutHelp'
import { useWebEnhance } from '../reader/useWebEnhance'
import { useWebChapter, useWebWork } from '../reader/useWebChapter'
import { fetchChapterAhead } from '../reader/chapter-ahead'
import { useWebPageSizes } from '../reader/useWebPageSizes'
import { useWebWorkPrefs, type WebWorkPrefs } from '../reader/useWebWorkPrefs'
import { TranslatedLayer } from '../translate/TranslatedLayer'
import { translationStore } from '../translate/store'
import { useTranslation } from '../translate/useTranslation'
import { useTranslationAhead } from '../translate/useTranslationAhead'
import { chapterLabel, nextChapter, previousChapter } from '../reader/webChapters'
import { SeriesTitle } from '../components/common'
import { OtherSites } from '../components/OtherSites'
import { ShortcutHelp } from '../components/ShortcutHelp'

interface SourceReaderProps {
  sourceId: SourceId
  mangaUrl: string
  chapterUrl: string
  /** Page to open at; -1 opens the last page (arriving backwards from the next chapter). */
  page: number
  fullscreen: boolean
  setFullscreen(on: boolean): void
}

/** A turn waits this long for the next pages' images, then turns anyway and lets them load in place. */
const TURN_WAIT_MS = 4000
/** Pages fetched ahead in a long strip. They come onto the disk; the window opens only the nearest. */
const STRIP_AHEAD = 8

const range = (from: number, to: number): number[] => {
  const pages: number[] = []
  if (from <= to) for (let page = from; page <= to; page++) pages.push(page)
  else for (let page = from; page >= to; page--) pages.push(page)
  return pages
}

/**
 * Read one chapter of a web source the way a library chapter is read: the same
 * toolbar, layouts (spread, single page, vertical scroll), fit and zoom, reading
 * direction, page scrubber, keyboard shortcuts, fullscreen, page-turn animation,
 * end-of-chapter card and Enhance. Pages are the site's images through the
 * manga://web/ proxy; their sizes are learned as they load.
 */
export function SourceReaderView({ sourceId, mangaUrl, chapterUrl, page, fullscreen, setFullscreen }: SourceReaderProps) {
  const { library, setReaderPrefs, saveWebWork, updateSeries, setProgress, markRead, markChapterSeen, setChapterMeta, toggleBookmark } = useLibrary()
  /** The work as the library remembers it (from the first chapter that opened). */
  const series = library.series.find((entry) => entry.web?.url === mangaUrl)
  const { back, replace, stack } = useNav()
  const { mode, fit, zoom } = library.readerPrefs
  const [storedPrefs, storePrefs] = useWebWorkPrefs(mangaUrl)
  const direction = series?.readingDirection ?? storedPrefs.direction
  const rtl = direction === 'rtl'
  const offset = series?.spreadOffset ?? storedPrefs.offset
  const setWorkPrefs = (patch: Partial<WebWorkPrefs>) => {
    storePrefs(patch)
    if (series) updateSeries(series.id, { readingDirection: patch.direction ?? direction, spreadOffset: patch.offset ?? offset })
  }

  const { images, error, retry } = useWebChapter(sourceId, chapterUrl)
  const work = useWebWork(sourceId, mangaUrl)
  const pageCount = images?.length ?? 0
  const sizes = useWebPageSizes(images)

  /** Anchor page. -1 = last page (resolved once the page count is known); pageCount + 1 = end card. */
  const [pos, setPos] = useState(page === -1 ? -1 : Math.max(1, page))
  const [flip, setFlip] = useState<FlipSpec | null>(null)
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState<number[]>([])
  const [retryToken, setRetryToken] = useState(0)
  const viewportRef = useRef<HTMLDivElement>(null)
  const verticalApi = useRef<VerticalApi>(null)
  const elements = useRef(new Map<number, HTMLImageElement>())
  const busy = useRef(false)
  const flipId = useRef(0)

  const chapters = work.chapters
  const currentChapter = chapters?.find((chapter) => chapter.url === chapterUrl)
  const next = useMemo(() => (chapters ? nextChapter(chapters, chapterUrl) : null), [chapters, chapterUrl])
  const previous = useMemo(() => (chapters ? previousChapter(chapters, chapterUrl) : null), [chapters, chapterUrl])
  const nextLabel = next ? chapterLabel(next) : null
  // An ongoing web work has no "end of series": the last chapter is just the newest one.
  const endCard = endCardWords(rtl, nextLabel, '', chapters ? 'Latest chapter' : 'End of chapter')

  // Resolve "last page" and clamp once the page count is known.
  useEffect(() => {
    if (!images) return
    if (pos === -1) setPos(pageCount)
    else if (pos > pageCount + 1) setPos(pageCount)
  }, [images, pos, pageCount])

  const steps = useMemo<Step[]>(
    () => (images ? buildSteps(pageCount, sizes.wide, { mode: mode === 'single' ? 'single' : 'spread', offset }) : []),
    [images, pageCount, sizes.wide, mode, offset]
  )
  const stepIndex = images && steps.length ? (pos > pageCount ? steps.length - 1 : stepIndexForPage(steps, Math.max(1, pos))) : 0
  const step = steps[stepIndex]
  const currentPage = Math.min(Math.max(1, pageCount), Math.max(1, pos))

  /* ---------- the library: progress, read marks and bookmarks ---------- */
  const saved = libraryChapter(series, currentChapter)
  const opened = !!images && !error
  const details = work.details
  useEffect(() => {
    if (opened && details) saveWebWork(details, { readingDirection: storedPrefs.direction, spreadOffset: storedPrefs.offset })
  }, [opened, details, saveWebWork]) // eslint-disable-line react-hooks/exhaustive-deps
  const seriesId = series?.id
  const savedKey = saved?.key
  useEffect(() => {
    if (!seriesId || !savedKey || !opened) return
    markChapterSeen(seriesId, savedKey)
    setChapterMeta(seriesId, savedKey, null, { pageCount })
  }, [seriesId, savedKey, opened, pageCount, markChapterSeen, setChapterMeta])
  // The highest page on screen; the end card counts as the last page.
  const reachedPage = mode === 'vertical' ? currentPage : step?.pages.length ? Math.max(...step.pages) : currentPage
  const finished = opened && mode !== 'vertical' && !!step && (step.end || step.pages.includes(pageCount))
  useEffect(() => {
    if (!seriesId || !savedKey || !opened || pos === -1) return
    setProgress(seriesId, { chapterKey: savedKey, page: reachedPage, variant: null })
    if (finished) markRead(seriesId, savedKey)
  }, [seriesId, savedKey, opened, reachedPage, finished, pos, setProgress, markRead])
  const bookmarks = (seriesId && library.bookmarks[seriesId]) || []
  const bookmarkPages = bookmarks.filter((entry) => entry.chapterKey === savedKey).map((entry) => entry.page)
  const toggleCurrentBookmark = seriesId && savedKey ? () => toggleBookmark(seriesId, savedKey, reachedPage, null) : undefined

  /* ---------- space and layout ---------- */
  const available = useReaderSpace(viewportRef)
  const layoutFor = useCallback(
    (s: Step): Layout => computeLayout({ step: s, sizeOf: sizes.sizeOf, available, fit, zoom, direction }),
    // sizes.tick: page sizes arrive over time (sizeOf reads them live).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sizes.sizeOf, sizes.tick, available, fit, zoom, direction]
  )
  const layout = step ? layoutFor(step) : null

  /* ---------- page images ---------- */
  const register = useCallback((p: number, element: HTMLImageElement | null) => {
    if (element) elements.current.set(p, element)
    else if (elements.current.get(p)?.isConnected === false) elements.current.delete(p)
  }, [])
  const imageFor = useCallback((p: number) => elements.current.get(p) ?? null, [])
  const visiblePages = !images ? [] : mode === 'vertical' ? [currentPage] : step?.pages ?? []
  const enhance = useWebEnhance({
    chapterUrl, images, pages: visiblePages, imageFor,
    layoutKey: `${mode}:${fit}:${zoom}:${available.width}x${available.height}:${sizes.tick}`
  })
  const onImageLoad = useCallback((p: number, image: HTMLImageElement) => {
    sizes.learn(p, image)
    setFailed((old) => (old.includes(p) ? old.filter((item) => item !== p) : old))
    enhance.judge()
  }, [sizes, enhance])
  const onImageError = useCallback((p: number) => {
    setFailed((old) => (old.includes(p) ? old : [...old, p].sort((a, b) => a - b)))
  }, [])
  const retryPages = useCallback(() => {
    setFailed([])
    setRetryToken((value) => value + 1)
  }, [])
  const pageReader = useMemo(() => (images ? { sourceUrl: chapterUrl, pageCount: images.length, webImages: images } : null), [images, chapterUrl])
  const translation = useTranslation(error ? null : pageReader, work.title ?? '', currentChapter ? chapterLabel(currentChapter) : '', currentPage)
  useTranslationAhead(error || mode === 'vertical' ? null : pageReader, [steps[stepIndex + 1], steps[stepIndex + 2], steps[stepIndex - 1]].flatMap((s) => s?.pages ?? []))
  const translatedFor = useCallback((p: number) => (translationStore.showing() ? translationStore.overlay(chapterUrl, p) : undefined), [chapterUrl])
  /** What a page shows right now: its enhanced copy when one is on screen. */
  const enhancedFor = useCallback(
    (p: number) => (enhance.on ? enhanceStore.readyImage(chapterUrl, p) : undefined),
    [enhance.on, chapterUrl]
  )

  // The pages on screen first, then the ones after them (so the next turn is instant) and the ones before.
  const prefetch = sizes.prefetch
  useEffect(() => {
    if (!images || !steps.length) return
    if (mode === 'vertical') prefetch([...range(currentPage, Math.min(pageCount, currentPage + STRIP_AHEAD)), ...(currentPage > 1 ? [currentPage - 1] : [])])
    else prefetch([0, 1, 2, -1, 3, 4].flatMap((k) => steps[stepIndex + k]?.pages ?? []), steps[stepIndex]?.pages.length, true)
  }, [images, steps, stepIndex, mode, currentPage, pageCount, prefetch])

  // The next chapter, once this one is nearly read.
  const nearEnd = opened && (mode === 'vertical' ? currentPage >= pageCount - 2 : stepIndex >= steps.length - 3)
  const nextUrl = next?.url
  useEffect(() => { if (nearEnd && nextUrl) fetchChapterAhead(sourceId, nextUrl) }, [nearEnd, nextUrl, sourceId])

  /* ---------- navigation ---------- */
  const goChapter = useCallback((delta: 1 | -1, where: 'first' | 'last' = 'first') => {
    const target = delta > 0 ? next : previous
    if (!target) return
    setFlip(null)
    setFailed([])
    setRetryToken(0)
    setPos(where === 'last' ? -1 : 1)
    replace({ name: 'source-reader', sourceId, mangaUrl, chapterUrl: target.url, page: where === 'last' ? -1 : 1 })
    viewportRef.current?.scrollTo({ top: 0, left: 0 })
  }, [next, previous, replace, sourceId, mangaUrl])

  const canNext = error ? !!next : !!images && (stepIndex < steps.length - 1 || !!next)
  const canPrev = error ? !!previous : !!images && (stepIndex > 0 || !!previous)

  const chrome = useReaderChrome(!!error)
  const { hide: hideChrome } = chrome
  const turn = useCallback(async (delta: 1 | -1, keepControls = false) => {
    if (busy.current || flip) return
    if (!keepControls) hideChrome()
    // A chapter that could not be opened still lets the reader move to a good one.
    if (error) { goChapter(delta); return }
    if (!images) return
    if (mode === 'vertical') { verticalApi.current?.go(delta); return }
    const target = stepIndex + delta
    if (target < 0) { goChapter(-1, 'last'); return }
    if (target >= steps.length) { goChapter(1); return }
    const nextStep = steps[target]
    const newPos = nextStep.pages.length ? nextStep.pages[0] : pageCount + 1
    busy.current = true
    const slow = window.setTimeout(() => setPending(true), 150)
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
      if (layout && !prefersReducedMotion()) {
        const newLayout = layoutFor(nextStep)
        const side: 'left' | 'right' = (delta > 0) === rtl ? 'left' : 'right'
        // The turn shows exactly what the pages show: the enhanced copy when there is one, and the translation.
        setFlip(makeFlip(++flipId.current, side,
          { layout, overlayFor: translatedFor, canvasFor: (p) => enhancedFor(p) ?? sizes.drawn(p) ?? elements.current.get(p), end: endCard },
          { layout: newLayout, overlayFor: translatedFor, canvasFor: (p) => enhancedFor(p) ?? sizes.drawn(p) ?? loaded.get(p), end: endCard }))
      }
      setPos(newPos)
    } finally {
      window.clearTimeout(slow)
      setPending(false)
      busy.current = false
    }
  }, [error, images, flip, mode, stepIndex, steps, pageCount, goChapter, sizes, layout, layoutFor, rtl, enhancedFor, translatedFor, pageReader, hideChrome])

  const goToPage = useCallback((target: number) => {
    if (!images) return
    setFlip(null)
    if (mode === 'vertical') verticalApi.current?.goTo(target)
    else setPos(Math.min(pageCount, Math.max(1, target)))
  }, [images, mode, pageCount])

  const onVerticalPage = useCallback((p: number) => setPos(p), [])
  const onLastPageSeen = useCallback(() => { if (seriesId && savedKey && opened) markRead(seriesId, savedKey) }, [seriesId, savedKey, opened, markRead])
  const setZoom = useCallback((value: number) => setReaderPrefs({ zoom: value }), [setReaderPrefs])
  const { zoomBy, zoomTo } = useAnchoredZoom({ viewport: viewportRef, zoom, setZoom })
  const resetZoom = useCallback(() => zoomTo(1), [zoomTo])

  useSwipe({ target: viewportRef, enabled: mode !== 'vertical', rtl, onTurn: (delta) => void turn(delta) })
  const toggleFullscreen = useCallback(() => { hideChrome(); setFullscreen(!fullscreen) }, [fullscreen, setFullscreen, hideChrome])

  /* ---------- keyboard shortcut help and keys ---------- */
  const { helpOpen, helpButtonRef, openHelp, hideHelp, restoreHelpFocus } = useShortcutHelp()
  useReaderKeys({
    rtl, fullscreen, lastPage: Math.max(1, pageCount),
    turn: (delta) => void turn(delta), goToPage, zoomBy, resetZoom, toggleFullscreen, setFullscreen,
    toggleEnhance: enhance.toggle, toggleTranslation: translation.press, toggleBookmark: toggleCurrentBookmark, openHelp, back
  })

  // Leaving the reader ends fullscreen.
  useEffect(() => () => setFullscreen(false), [setFullscreen])

  if (!hasBackend()) return <p className="boot-status">Sources need the desktop app.</p>

  const previousEntry = stack[stack.length - 2]?.route
  const backLabel = previousEntry?.name === 'source-manga' ? 'Chapters'
    : previousEntry?.name === 'shelf' && series ? series.title
    : previousEntry?.name === 'library' ? 'Library' : 'Back'
  // The site's title adds something only when it is more than the chapter number.
  const siteTitle = currentChapter && currentChapter.number != null && /[^\d\s.:\-–]/.test(currentChapter.title)
    ? currentChapter.title.trim() : ''
  const hint = rtl ? 'Read right to left · ← next · → previous' : 'Read left to right → next · ← previous'
  const counter = error ? 'Could not open this chapter' : !images || !step ? 'Loading…'
    : mode === 'vertical' ? (pos > pageCount ? 'End of chapter' : `Page ${currentPage} of ${pageCount}`)
    : stepCounter(step, pageCount)
  const scrubberPage = mode === 'vertical' ? currentPage
    : step && step.pages.length ? Math.max(...step.pages) : currentPage

  /** Outer thirds turn, the middle shows or hides the controls. Keyboard clicks have no place: they follow the page's side. */
  const onPageClick = (event: MouseEvent<HTMLElement>, side?: 'left' | 'right') => {
    const zone = event.detail === 0 && side ? side : clickZone(event.clientX, window.innerWidth)
    if (zone === 'middle' || mode === 'vertical') chrome.toggle()
    else void turn((zone === 'left') === rtl ? 1 : -1)
  }

  const pageImage = (p: number) => images && pageReader && <>
    <WebPageImage
      chapterUrl={chapterUrl} page={p} imageUrl={images[p - 1]} enhance={enhance.on} retryToken={retryToken}
      register={register} onLoad={onImageLoad} onError={onImageError}
    />
    <TranslatedLayer reader={pageReader} page={p} />
  </>

  return (
    <div className={`reader source-reader${fullscreen ? ' is-fullscreen' : ''}${chrome.quiet ? ' is-quiet' : ''}`}>
      <ReaderBar
        backId="source-reader-back" backLabel={backLabel} onBack={back}
        titleId="source-reader-title" title={currentChapter ? chapterLabel(currentChapter) : 'Chapter'}
        detail={<>
          {work.title && <span id="source-reader-work"><SeriesTitle title={work.title} /></span>}
          {/* The site's own chapter title (often Arabic), isolated from the line's direction. */}
          {siteTitle && <> &#183; <bdi>{siteTitle}</bdi></>}
        </>}
        hintId="source-reader-hint" hint={hint}
        fullscreen={fullscreen} onFullscreen={toggleFullscreen}
        bookmarked={bookmarkPages.includes(reachedPage)} onBookmark={toggleCurrentBookmark}
        helpOpen={helpOpen} helpButtonRef={helpButtonRef} onHelp={openHelp}
      />

      {!error && failed.length > 0 && (
        <div className="reader-warning" role="alert" data-testid="reader-render-error">
          <span>{failed.length === 1 ? `Page ${failed[0]} did not load.` : `${failed.length} pages did not load.`}</span>
          <button type="button" className="reader-control small" id="reader-retry-render" onClick={retryPages}>Try again</button>
          <button type="button" className="reader-control small" onClick={() => setFailed([])}>Dismiss</button>
        </div>
      )}

      <div
        className={`reader-viewport source-reader-stage mode-${mode}`}
        ref={viewportRef}
        onClick={(event) => { if (event.target === event.currentTarget || (mode === 'vertical' && !(event.target as Element).closest('button'))) onPageClick(event) }}
        style={{ touchAction: mode !== 'vertical' && layout && layout.width <= available.width ? 'pan-y pinch-zoom' : undefined }}
        role="group"
        aria-label={mode === 'vertical' ? 'Manga pages' : 'Manga spread'}
        aria-describedby="source-reader-hint"
      >
        {error && (
          <div className="reader-error" role="alert" data-testid="reader-error">
            <p className="reader-error-text">{error}</p>
            <p className="micro">Could not open this chapter from the site.</p>
            <div className="reader-error-actions">
              <button type="button" className="button" id="reader-retry" onClick={retry}>Try again</button>
              <button type="button" className="reader-control" onClick={back}>Back</button>
            </div>
            {work.title && currentChapter?.number != null && <OtherSites sourceId={sourceId} title={work.title} chapter={currentChapter.number} />}
          </div>
        )}
        {!error && images && mode === 'vertical' && (
          <VerticalPages
            info={{ url: chapterUrl, pageCount, wide: sizes.wide }}
            sizeOf={sizes.sizeOf} sizeTick={sizes.tick} available={available} fit={fit} zoom={zoom}
            retryToken={retryToken}
            startPage={Math.min(pageCount, Math.max(1, pos === -1 ? pageCount : pos))}
            viewport={viewportRef} apiRef={verticalApi} nextLabel={nextLabel}
            lastNote={chapters ? 'This is the newest chapter on the site.' : 'End of chapter.'}
            onPage={onVerticalPage} onLastPageSeen={onLastPageSeen} onNextChapter={() => goChapter(1)}
            onPreviousChapter={() => goChapter(-1, 'last')}
            onPageError={() => {}}
            renderPage={(p) => pageImage(p)}
          />
        )}
        {!error && mode !== 'vertical' && (
          images && layout && step ? (
            <div className="reader-stage" id="spread" style={stageStyle(layout)} data-pages={step.pages.join(',')}>
              {layout.boxes.map((box, index) => {
                const count = layout.boxes.length
                const forward = count === 1 ? null : (index === 0) === rtl
                const solo = count === 1 ? ' is-solo' : ''
                const edge = count > 1 ? (index === 0 ? ' is-left' : ' is-right') : ''
                if (box.kind === 'end') {
                  return (
                    <EndCard key="end" placement={`${solo}${edge}`} width={box.width} height={box.height}
                      words={endCard} nextLabel={nextLabel} onNext={() => goChapter(1)} />
                  )
                }
                const label = `Page ${box.page}`
                const action = forward === null ? 'click a side to turn' : forward ? 'next spread' : 'previous spread'
                return (
                  <button key={box.page} type="button" className={`page-button source-reader-page${solo}${edge}`}
                    style={{ width: box.width, height: box.height }}
                    aria-label={`${label}, ${action}`}
                    onClick={(event) => onPageClick(event, count > 1 && index > 0 ? 'right' : 'left')}>
                    {pageImage(box.page!)}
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
        counter={`${counter}${pending ? ' · loading' : ''}${failed.length ? ' · page error' : ''}`}
        scrubber={images && !error && (
          <PageScrubber pageCount={pageCount} currentPage={scrubberPage} rtl={rtl} bookmarkedPages={bookmarkPages} onSeek={goToPage} />
        )}
        chip={enhance.chip} enhanceOn={enhance.on} enhanceStatus={enhance.status} onEnhance={enhance.toggle} enhanceId="web-enhance-toggle" translation={translation}
        viewOpen={chrome.viewOpen} onView={chrome.setViewOpen}
      >
        <ReaderTools
          open={chrome.viewOpen} mode={mode} fit={fit} zoom={zoom} rtl={rtl} offset={offset}
          onFit={(value) => setReaderPrefs({ fit: value })} onZoom={zoomBy} onZoomReset={resetZoom}
          onDirection={(value) => setWorkPrefs({ direction: value ? 'rtl' : 'ltr' })} onOffset={() => setWorkPrefs({ offset: !offset })}
          more={<>{translation.donePages > 0 && !translation.working && <button type="button" className="reader-control small" id="translate-again" onClick={translation.again} title="Throws this chapter's translation away and makes a new one.">Translate this chapter again</button>}<a className="reader-control small" id="source-reader-open-site" href={chapterUrl} target="_blank" rel="noreferrer">Open this chapter on the site</a></>}
        >
          <Option label="Chapter">
            <button type="button" id="source-prev-chapter" disabled={!previous} title={previous ? chapterLabel(previous) : 'This is the first chapter'} onClick={() => goChapter(-1)}>Previous chapter</button>
            <button type="button" id="source-next-chapter" disabled={!next} title={next ? chapterLabel(next) : 'This is the latest chapter'} onClick={() => goChapter(1)}>Next chapter</button>
          </Option>
        </ReaderTools>
      </ReaderDock>

      <ShortcutHelp open={helpOpen} rtl={rtl} onClose={hideHelp} returnFocus={restoreHelpFocus} />
    </div>
  )
}
