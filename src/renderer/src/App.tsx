import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLibrary, hasBackend } from './state/library'
import { useNav } from './state/nav'
import { clearMotion, DOOR, play, prefersReducedMotion } from './state/motion'
import { LibraryView } from './views/LibraryView'
import { ShelfView } from './views/ShelfView'
import { DetailView } from './views/DetailView'
import { ReaderView } from './views/ReaderView'
import { AddDialog, AppSettingsDialog, OnlineReviewDialog } from './components/Dialogs'
import { BooksIcon } from './components/common'
import { Notices } from './components/Notices'
import { onOpenOnlineReview } from './state/online-review'

export function App() {
  const { ready } = useLibrary()
  const { entry, stack, transition, back, home } = useNav()
  const [adding, setAdding] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [reviewSeriesId, setReviewSeriesId] = useState<string | null>(null)
  const [fullscreen, setFullscreenState] = useState(false)
  const sectionRef = useRef<HTMLElement>(null)
  const firstRender = useRef(true)

  useEffect(() => onOpenOnlineReview(setReviewSeriesId), [])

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
      if (event.key !== 'Escape' || event.defaultPrevented || entry.route.name === 'reader') return
      if (document.querySelector('dialog[open]')) return
      if (stack.length > 1) { event.preventDefault(); back() }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [entry.route.name, stack.length, back])

  const route = entry.route
  const viewName = route.name
  let view: React.ReactNode = null
  if (!ready) view = null
  else if (route.name === 'library') view = <LibraryView onAdd={() => setAdding(true)} />
  else if (route.name === 'shelf') view = <ShelfView seriesId={route.seriesId} shelfX={transition?.back ? entry.shelfX : undefined} />
  else if (route.name === 'detail') view = <DetailView seriesId={route.seriesId} volumeNumber={route.volume} />
  else view = <ReaderView key={entry.id} route={route} fullscreen={fullscreen} setFullscreen={setFullscreen} />

  const backLabel = route.name === 'detail' ? 'Bookshelf' : 'Library'

  return (
    <div className={`shell${fullscreen && route.name === 'reader' ? ' is-fullscreen' : ''}`}>
      <header className="topbar">
        <button type="button" className="brand" id="home" onClick={() => stack.length > 1 && home()}>
          <span className="brand-mark" aria-hidden="true" />Manga Shelf
        </button>
        <button type="button" className="reader-control small topbar-settings" onClick={() => setSettingsOpen(true)}>Settings</button>
        <span className="topbar-label">Personal library</span>
      </header>
      <main id="scene">
        <section
          key={entry.id}
          ref={sectionRef}
          className="view"
          id={viewName}
          tabIndex={-1}
          aria-labelledby={`${viewName}-title`}
        >
          {(route.name === 'shelf' || route.name === 'detail') && (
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
      <AddDialog open={adding} onClose={() => setAdding(false)} />
      <AppSettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <OnlineReviewDialog seriesId={reviewSeriesId} open={!!reviewSeriesId} onClose={() => setReviewSeriesId(null)} />
      <Notices />
    </div>
  )
}
