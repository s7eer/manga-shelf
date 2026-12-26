import { bringBackBackup } from '../state/backup'
import { hasBackend } from '../state/library'
import { useNav } from '../state/nav'

/** Home before the first work is there. */
export function Welcome({ onAdd }: { onAdd: () => void }) {
  const { navigate } = useNav()
  return (
    <div className="hero hero-welcome">
      <div className="hero-content">
        <h1 id="hero-title">Manga <span className="accent">Shelf</span></h1>
        <p className="hero-details">Pick the folder your chapters are in, or drop it here.</p>
        <div className="hero-actions">
          <button type="button" className="button" onClick={onAdd} data-focus-key="hero-add">
            Add your first manga <span aria-hidden="true">&#8594;</span>
          </button>
          {hasBackend() && <>
            <button type="button" className="reader-control" onClick={() => navigate({ name: 'sources' }, { focusKey: 'hero-sites' })} data-focus-key="hero-sites" data-testid="welcome-sites">Read from sites</button>
            <button type="button" className="reader-control" onClick={() => bringBackBackup()} data-focus-key="hero-backup" data-testid="welcome-backup">Restore a backup&#8230;</button>
          </>}
        </div>
      </div>
    </div>
  )
}
