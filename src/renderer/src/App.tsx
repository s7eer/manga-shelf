import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLibrary, hasBackend } from './state/library'
import { useNav } from './state/nav'
import { clearMotion, DOOR, play, prefersReducedMotion } from './state/motion'
import { LibraryView } from './views/LibraryView'
import { ShelfView } from './views/ShelfView'
import { DetailView } from './views/DetailView'
import { ReaderView } from './views/ReaderView'
import { SourcesView } from './views/SourcesView'
import { SourceMangaView } from './views/SourceMangaView'
import { SourceReaderView } from './views/SourceReaderView'
import { AddDialog, AppSettingsDialog, OnlineReviewDialog, AniListPickerDialog } from './components/Dialogs'
import { BooksIcon } from './components/common'
import { DownloadMatchDialog } from './components/DownloadMatchDialog'
import { Notices } from './components/Notices'
import { UpdateBanner, useUpdates } from './components/Updates'
import { RecoveryScreen } from './components/RecoveryScreen'
import { UpscaleIndicator, UpscaleJobsPanel } from './components/UpscaleJobs'
import { SourceDownloadsIndicator, SourceDownloadsPanel } from './components/SourceDownloads'
import { onOpenOnlineReview } from './state/online-review'
import { onOpenAniListPicker } from './state/anilist-picker'
import { onRequestOpenSeries } from './state/open-series'

export function App() {
  const {
    ready, loadError, retryLoad, saveError, retrySave, storageNotice, dismissNotice,
    recovery, startEmptyLibrary, useRecoveryBackup, keepEmptyLibrary, openLibraryFolder,
    downloadMatch, resolveDownloadMatch
  } = useLibrary()
  const { entry, stack, transition, back, home, navigate } = useNav()
  const updates = useUpdates()
  const [adding, setAdding] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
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

  // Restore scroll and focus, then play the view transition.
  useLayoutEffect(() => {
    if (!ready) return
    const run = () => {
      const section = sectionRef.current
      if (!section) return
      window.scrollTo(0, transition?.back ? entry.scrollY : 0)
      const focusTarget = entry.focusKey && transition?.back
        ? section.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(entry.focusKey)}"]`)
        : null
      ;(focusTarget ?? section).focus({ preventScroll: true })
      if (firstRender.current) { firstRender.current = false; return }
      if (prefersReducedMotion()) return
      if (!transition?.back && transition?.source && entry.route.name === 'detail') return // book flight instead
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
      if (event.key !== 'Escape' || event.defaultPrevented || entry.route.name === 'reader' || entry.route.name === 'source-reader') return
      if (document.querySelector('dialog[open]')) return
      if (stack.length > 1) { event.preventDefault(); back() }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [entry.route.name, stack.length, back])

  const route = entry.route
  const viewName = route.name
  let view: React.ReactNode = null
  if (recovery) {
    return (
      <RecoveryScreen
        recovery={recovery}
        onOpenFolder={openLibraryFolder}
        onStartEmpty={startEmptyLibrary}
        onUseBackup={useRecoveryBackup}
        onKeepEmpty={keepEmptyLibrary}
        onCheckAgain={retryLoad}
      />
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
          <button type="button" className="reader-control" onClick={() => window.location.reload()}>Reload</button>
        </div>
      </div>
    )
  }
  if (!ready) view = <p className="boot-status" role="status" aria-live="polite">Opening your library…</p>
  else if (route.name === 'library') view = <LibraryView onAdd={() => setAdding(true)} />
  else if (route.name === 'shelf') view = <ShelfView seriesId={route.seriesId} shelfX={transition?.back ? entry.shelfX : undefined} />
  else if (route.name === 'detail') view = <DetailView seriesId={route.seriesId} volumeNumber={route.volume} />
  else if (route.name === 'sources') view = <SourcesView initialSourceId={route.sourceId} />
  else if (route.name === 'source-manga') view = <SourceMangaView sourceId={route.sourceId} url={route.url} />
  else if (route.name === 'source-reader') view = (
    <SourceReaderView
      sourceId={route.sourceId} mangaUrl={route.mangaUrl} chapterUrl={route.chapterUrl} page={route.page}
      fullscreen={fullscreen} setFullscreen={setFullscreen}
    />
  )
  else view = <ReaderView key={entry.id} route={route} fullscreen={fullscreen} setFullscreen={setFullscreen} />

  const backLabel = route.name === 'detail' ? 'Bookshelf' : route.name === 'source-manga' ? 'Sources' : 'Library'
  const inSources = route.name === 'sources' || route.name === 'source-manga' || route.name === 'source-reader'
  /** The Browse tab: back to the sources list when it is already open underneath, otherwise open it. */
  const openBrowse = () => {
    if (route.name === 'sources') return
    if (stack.length > 1 && stack[stack.length - 2].route.name === 'sources') back()
    else navigate({ name: 'sources' })
  }
  const updateStatus = updates?.status
  const showUpdate = !fullscreen && updateStatus &&
    (updateStatus.kind === 'ready' || updateStatus.kind === 'available') && !updateStatus.dismissed

  return (
    <div className={`shell${fullscreen && (route.name === 'reader' || route.name === 'source-reader') ? ' is-fullscreen' : ''}`}>
      <header className="topbar">
        <button
          type="button"
          className="brand"
          id="home"
          onClick={() => {
            if (stack.length > 1) home()
            else window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
          }}
        >
          <span className="brand-mark" aria-hidden="true" />Manga Shelf
        </button>
        <nav className="topbar-nav" aria-label="Sections">
          <button
            type="button"
            className="topbar-tab"
            aria-current={inSources ? undefined : 'page'}
            onClick={() => { if (stack.length > 1) home() }}
          >
            Library
          </button>
          <button
            type="button"
            className="topbar-tab"
            data-testid="topbar-browse"
            aria-current={inSources ? 'page' : undefined}
            onClick={openBrowse}
          >
            Browse
          </button>
        </nav>
        <div className="topbar-actions">
          <UpscaleIndicator />
          <SourceDownloadsIndicator />
          <button type="button" className="reader-control small topbar-settings" data-testid="topbar-settings" onClick={() => setSettingsOpen(true)}>Settings</button>
        </div>
      </header>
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
          {/* The sources list needs no back button: it is a top-bar section of its own. */}
          {(route.name === 'shelf' || route.name === 'detail' || route.name === 'source-manga') && (
            <div className="nav-row">
              <button type="button" className="back" data-back onClick={back}>
                <span aria-hidden="true">&#8592;</span> {backLabel}
              </button>
            </div>
          )}
          {view}
        </section>
      </main>
      <footer className="footer">
        <BooksIcon />
        Reading straight from your folders &#8212; your files are never changed.
      </footer>
      {(saveError || storageNotice || showUpdate) && (
        <div className="app-notices">
          {showUpdate && <UpdateBanner status={updateStatus} />}
          {saveError && (
            <div className="app-notice app-notice-error" role="status" aria-live="polite">
              <span>Your progress isn’t being saved. {saveError}</span>
              <button type="button" className="reader-control small" onClick={retrySave}>Retry</button>
            </div>
          )}
          {storageNotice && (
            <div className="app-notice" role="status" aria-live="polite">
              <span>{storageNotice}</span>
              <button type="button" className="icon-button" aria-label="Dismiss" onClick={dismissNotice}>&#215;</button>
            </div>
          )}
        </div>
      )}
      <AddDialog open={adding} onClose={() => setAdding(false)} />
      <AppSettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} updates={updates} />
      <UpscaleJobsPanel />
      <SourceDownloadsPanel />
      <OnlineReviewDialog seriesId={reviewSeriesId} open={!!reviewSeriesId} onClose={() => setReviewSeriesId(null)} />
      <AniListPickerDialog seriesId={aniListSeriesId} open={!!aniListSeriesId} onClose={() => setAniListSeriesId(null)} />
      <DownloadMatchDialog request={downloadMatch} onChoose={resolveDownloadMatch} />
      <Notices />
    </div>
  )
}
