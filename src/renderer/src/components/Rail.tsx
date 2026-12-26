import { useMemo } from 'react'
import { currentNews, waitingNews } from '../../../shared/new-chapters'
import { useLibrary } from '../state/library'
import { Icon } from './icons'
import { newsBadge } from './rail-badges'
import { RailItem } from './RailItem'
import { SourceDownloadsItem } from './SourceDownloads'
import { UpscaleItem } from './UpscaleJobs'

interface RailProps {
  section: 'library' | 'sources' | 'calendar' | 'settings'
  /** A reader lies over it: nobody sees it, so Tab must not lead there. */
  covered: boolean
  onLogo(): void
  onLibrary(): void
  onBrowse(): void
  onCalendar(): void
  onSettings(): void
}

/** The app's side rail: sections at the top, running work and settings at the foot. */
export function Rail({ section, covered, onLogo, onLibrary, onBrowse, onCalendar, onSettings }: RailProps) {
  const { library } = useLibrary()
  // Not worked out anew for every page that is turned.
  const waiting = useMemo(() => waitingNews(currentNews(library), Date.now()), [library.news, library.followed, library.series]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <header className="rail" inert={covered}>
      <button type="button" className="rail-logo" id="home" aria-label="Manga Shelf, go to the library" onClick={onLogo}>
        <Icon name="books" />
      </button>
      <nav className="rail-nav" aria-label="Sections">
        <RailItem icon="home" label="Home" current={section === 'library'} onClick={onLibrary} />
        <RailItem
          icon="globe" label="Sites" current={section === 'sources'} onClick={onBrowse} testId="topbar-browse"
          badge={newsBadge(waiting)} badgeTestId="news-badge" title={waiting ? `${waiting} new chapter${waiting === 1 ? '' : 's'}` : undefined}
        />
        <RailItem icon="calendar" label="Calendar" current={section === 'calendar'} onClick={onCalendar} testId="topbar-calendar" />
        <SourceDownloadsItem />
      </nav>
      <div className="rail-foot">
        <UpscaleItem />
        <RailItem icon="settings" label="Settings" current={section === 'settings'} onClick={onSettings} testId="topbar-settings" />
      </div>
    </header>
  )
}
