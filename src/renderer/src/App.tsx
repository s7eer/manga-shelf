import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLibrary, hasBackend } from './state/library'
import { useWebShelfUpdates } from './state/follow-checks'
import { useSavedDownloads } from './state/saved-downloads'
import { useListedSites } from './state/site-moves'
import { useReminderChecks } from './state/reminders'
import { useWeeklyBackup } from './state/backup'
import { useEarlierQuestion } from './library/chapter-marks'
import { useKinds } from './library/useKinds'
import { isReading, useNav } from './state/nav'
import { useOpened } from './opened/OpenedFiles'
import { SitesLeft } from './sites/SitesLeft'
import { OpenedReader } from './opened/OpenedReader'
import { clearMotion, DOOR, play, prefersReducedMotion, scrollBehavior } from './state/motion'
import { goBackTo, isInView } from './state/whole-page'
import { watchTab } from './state/tab-focus'
import { LibraryView } from './views/LibraryView'
import { CalendarView, fetchViews, NovelView, ReaderView, SeriesView, SettingsView, SourceMangaView, SourceReaderView, SourcesView } from './views/later'
import { AddDialog, OnlineReviewDialog, AniListPickerDialog } from './components/Dialogs'
import { BringBackDialog } from './components/BringBackDialog'
import { DownloadMatchDialog } from './components/DownloadMatchDialog'
import { Rail } from './components/Rail'
import { Notices } from './components/Notices'
import { TextMenu } from './components/TextMenu'
import { UpdateBanner, useUpdates } from './components/Updates'
import { RecoveryScreen } from './components/RecoveryScreen'
import { UpscaleJobsPanel } from './components/UpscaleJobs'
import { SourceDownloadsPanel } from './components/SourceDownloads'
import { onOpenOnlineReview } from './state/online-review'
import { onOpenAniListPicker } from './state/anilist-picker'
import { onRequestOpenSeries } from './state/open-series'
import { TranslationWindow } from './translation-files/TranslationWindow'
import { translationStore } from './translate/store'

/** How high the lasting notices are (`--notices` in styles/app.css): the page ends above them, and passing ones stand above them. */
function measureNotices(notices: HTMLDivElement | null): (() => void) | undefined {
  const shell = notices?.parentElement
  if (!shell) return
  const watch = new ResizeObserver(() => shell.style.setProperty('--notices', `${notices.offsetHeight}px`))
  watch.observe(notices)
  return () => { watch.disconnect(); shell.style.removeProperty('--notices') }
}

export function App() {
  const {
    ready, loadError, retryLoad, saveError, retrySave, storageNotice, dismissNotice, sitesLeft, dismissSites,
    recovery, startEmptyLibrary, useRecoveryBackup, keepEmptyLibrary, openLibraryFolder,
    downloadMatch, resolveDownloadMatch
  } = useLibrary()
  const { entry, stack, transition, back, home, navigate, replace } = useNav()
  const updates = useUpdates()
  const { opening } = useOpened()
  useWebShelfUpdates()
  useSavedDownloads()
  useListedSites()
  useReminderChecks()
  useWeeklyBackup()
  useKinds()
  useEarlierQuestion()
  const [adding, setAdding] = useState(false)
  const [reviewSeriesId, setReviewSeriesId] = useState<string | null>(null)
  const [aniListSeriesId, setAniListSeriesId] = useState<string | null>(null)
  const [fullscreen, setFullscreenState] = useState(false)
  const sectionRef = useRef<HTMLElement>(null)
  const firstRender = useRef(true)

  useEffect(() => onOpenOnlineReview(setReviewSeriesId), [])
  useEffect(() => onOpenAniListPicker(setAniListSeriesId), [])
  // A download notice's "Open" button asks for the series shelf from anywhere.
  useEffect(() => onRequestOpenSeries((seriesId) => navigate({ name: 'shelf', seriesId })), [navigate])

  useEffect(() => {
    if (!hasBackend()) return
    return window.mangaShelf.onFullscreenChange(setFullscreenState)
  }, [])

  const setFullscreen = useCallback((on: boolean) => {
    if (hasBackend()) void window.mangaShelf.setFullscreen(on).then(setFullscreenState)
    else setFullscreenState(on)
  }, [])

  useEffect(() => { if (ready) return fetchViews() }, [ready])

  // The language chosen in the settings, known before any translation or picture of it is shown.
  useEffect(() => { void translationStore.loadPrefs() }, [])

  // Restore scroll and focus, then play the view transition.
  useLayoutEffect(() => {
    if (!ready) return
    const run = () => {
      const section = sectionRef.current
      if (!section) return
      if (transition?.back) goBackTo(entry.scrollY)
      else window.scrollTo(0, 0)
      const focusTarget = entry.focusKey && transition?.back
        ? section.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(entry.focusKey)}"]`)
        : null
      // What was read moves to the front of the library: whoever comes back from it looks for it.
      if (focusTarget && !isInView(focusTarget)) focusTarget.scrollIntoView({ block: 'center' })
      ;(focusTarget ?? section).focus({ preventScroll: true })
      if (firstRender.current) { firstRender.current = false; return }
      if (prefersReducedMotion()) return
      // The reader is fixed to the window; a moving ancestor would drag it along.
      if (isReading(entry.route)) {
        play(section, [{ opacity: 0 }, { opacity: 1 }], { duration: 160 })
        return
      }
      const start = transition?.back
        ? 'perspective(1300px) translate3d(0,-6px,28px)'
        : 'perspective(1300px) translate3d(0,18px,-95px) rotateX(2deg)'
      play(section, [{ transform: start, opacity: 0.42 }, { transform: 'none', opacity: 1 }], DOOR)
    }
    run()
    // Cleanup runs before the next view's own layout effects (e.g. the book flight), so it
    // cancels only this view's motion.
    return clearMotion
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry.id, ready])

  // Esc goes back (the reader handles its own keys).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || isReading(entry.route)) return
      if (document.querySelector('dialog[open]')) return
      if (stack.length > 1) { event.preventDefault(); back() }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [entry.route.name, stack.length, back])

  useEffect(watchTab, [])

  // So does the back button of the mouse, on every page and in the reader.
  useEffect(() => {
    const onButton = (event: MouseEvent) => {
      if (event.button !== 3 || document.querySelector('dialog[open]')) return
      event.preventDefault()
      if (stack.length > 1) back()
    }
    window.addEventListener('mouseup', onButton)
    return () => window.removeEventListener('mouseup', onButton)
  }, [stack.length, back])

  const route = entry.route
  const viewName = route.name
  let view: React.ReactNode = null
  if (recovery) {
    return (
      <>
        <RecoveryScreen
          recovery={recovery}
          onOpenFolder={openLibraryFolder}
          onStartEmpty={startEmptyLibrary}
          onUseBackup={useRecoveryBackup}
          onKeepEmpty={keepEmptyLibrary}
          onCheckAgain={retryLoad}
        />
        <BringBackDialog />
      </>
    )
  }
  if (loadError) {
    return (
      <div className="fatal-screen" role="alert">
        <p className="eyebrow">Manga Shelf</p>
        <h1 className="section-title">We couldn’t open your library</h1>
        <p className="fatal-text">{loadError}</p>
        <div className="fatal-actions">
          <button type="button" className="button" id="retry-load" onClick={retryLoad}>Try again</button>
          <button type="button" className="reader-control" onClick={() => window.location.reload()}>Restart</button>
        </div>
      </div>
    )
  }
  if (!ready) view = <p className="boot-status" role="status" aria-live="polite">Opening your library…</p>
  else if (opening) view = <p className="boot-status" role="status" aria-live="polite">Opening <bdi dir="ltr">{opening}</bdi>…</p>
  else if (route.name === 'library') view = <LibraryView onAdd={() => setAdding(true)} />
  else if (route.name === 'shelf') view = <SeriesView seriesId={route.seriesId} volumeNumber={route.volume} nextThen={route.next} />
  else if (route.name === 'sources') view = <SourcesView initialSourceId={route.sourceId} find={route.find} openMissing={route.missing} />
  else if (route.name === 'calendar') view = <CalendarView />
  else if (route.name === 'settings') view = (
    <SettingsView section={route.section ?? 'translation'} updates={updates} onSection={(section) => { replace({ name: 'settings', section }); window.scrollTo(0, 0) }} />
  )
  else if (route.name === 'source-manga') view = <SourceMangaView key={route.url} sourceId={route.sourceId} url={route.url} others={route.others} listed={route.listed} />
  else if (route.name === 'source-reader') view = (
    // Another site, or another work: nothing of the last one stays, neither the page nor the strip.
    <SourceReaderView key={`${route.sourceId} ${route.mangaUrl}`}
      sourceId={route.sourceId} mangaUrl={route.mangaUrl} chapterUrl={route.chapterUrl} page={route.page} share={route.share}
      fullscreen={fullscreen} setFullscreen={setFullscreen}
    />
  )
  else if (route.name === 'novel') view = <NovelView key={entry.id} route={route} fullscreen={fullscreen} setFullscreen={setFullscreen} />
  else view = <ReaderView key={entry.id} route={route} fullscreen={fullscreen} setFullscreen={setFullscreen} />

  /** Where the back button leads: a work of a site is also opened from the library, the calendar, or another site's page of it. */
  const before = stack[stack.length - 2]?.route.name
  const backLabel = before === 'sources' ? 'Sites' : before === 'calendar' ? 'Calendar' : before === 'library' || before === 'shelf' ? 'Library' : 'Back'
  const inSources = route.name === 'sources' || route.name === 'source-manga' || route.name === 'source-reader'
  /** The Sites section: back to the sources list when it is already open underneath, otherwise open it. */
  const openBrowse = () => {
    if (route.name === 'sources') return
    if (stack.length > 1 && stack[stack.length - 2].route.name === 'sources') back()
    else navigate({ name: 'sources' })
  }
  const openSection = (name: 'settings' | 'calendar') => {
    if (route.name === name) return
    if (stack.length > 1 && stack[stack.length - 2].route.name === name) back()
    else navigate({ name })
  }
  const updateStatus = updates?.status
  const showUpdate = !fullscreen && updateStatus &&
    (updateStatus.kind === 'ready' || updateStatus.kind === 'available') && !updateStatus.dismissed
  const hasNotices = !!(saveError || storageNotice || sitesLeft || showUpdate)

  return (
    <div className={`shell${isReading(route) ? ' is-reading' : ''}${route.name === 'novel' ? ' is-novel' : ''}${fullscreen && isReading(route) ? ' is-fullscreen' : ''}${hasNotices ? ' has-notices' : ''}`}>
      <Rail
        section={inSources ? 'sources' : route.name === 'settings' || route.name === 'calendar' ? route.name : 'library'}
        covered={isReading(route)}
        onLogo={() => {
          if (stack.length > 1) home()
          else window.scrollTo({ top: 0, behavior: scrollBehavior() })
        }}
        onLibrary={() => { if (stack.length > 1) home() }}
        onBrowse={openBrowse}
        onCalendar={() => openSection('calendar')}
        onSettings={() => openSection('settings')}
      />
      <main id="scene">
        <section
          key={entry.id}
          ref={sectionRef}
          className="view"
          id={viewName}
          tabIndex={-1}
          aria-labelledby={ready ? `${viewName}-title` : undefined}
          aria-busy={!ready}
        >
          {/* The sources list needs no back button: it is a section of its own. */}
          {(route.name === 'shelf' || route.name === 'source-manga') && (
            <div className="nav-row">
              <button type="button" className="back" data-back onClick={back}>
                <span aria-hidden="true">&#8592;</span> {backLabel}
              </button>
            </div>
          )}
          <OpenedReader>{view}</OpenedReader>
        </section>
      </main>
      {hasNotices && (
        <div className="app-notices" ref={measureNotices}>
          {showUpdate && <UpdateBanner status={updateStatus} />}
          {saveError && (
            <div className="app-notice app-notice-error" role="status" aria-live="polite">
              <span>Your progress isn’t being saved. {saveError}</span>
              <button type="button" className="reader-control small" onClick={retrySave}>Try again</button>
            </div>
          )}
          {storageNotice && (
            <div className="app-notice" role="status" aria-live="polite">
              <span>{storageNotice}</span>
              <button type="button" className="icon-button" aria-label="Dismiss" onClick={dismissNotice}>&#215;</button>
            </div>
          )}
          {sitesLeft && <SitesLeft why={sitesLeft} onLeave={dismissSites} />}
        </div>
      )}
      <AddDialog open={adding} onOpen={() => setAdding(true)} onClose={() => setAdding(false)} />
      <UpscaleJobsPanel />
      <SourceDownloadsPanel />
      <OnlineReviewDialog seriesId={reviewSeriesId} open={!!reviewSeriesId} onClose={() => setReviewSeriesId(null)} />
      <AniListPickerDialog seriesId={aniListSeriesId} open={!!aniListSeriesId} onClose={() => setAniListSeriesId(null)} />
      <TranslationWindow adding={adding} />
      <DownloadMatchDialog request={downloadMatch} onChoose={resolveDownloadMatch} />
      <BringBackDialog />
      <Notices />
      <TextMenu />
    </div>
  )
}
