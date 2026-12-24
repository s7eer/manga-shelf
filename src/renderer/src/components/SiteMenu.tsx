/** Rename, move or remove the site on screen. Built-in sites have no menu. */
import { useState } from 'react'
import type { SiteInfo } from '../../../shared/sites'
import { DialogHead, Modal } from './Dialogs'
import { MenuButton } from './MenuButton'

export function SiteMenu({ site, onMove, onRemoved }: { site: SiteInfo; onMove(): void; onRemoved(): void }) {
  const [asking, setAsking] = useState<'rename' | 'remove' | null>(null)
  const [name, setName] = useState(site.name)
  return (
    <>
      <MenuButton testId="site-menu" focusKey="site-menu" label="Site options" items={[
        { label: 'Rename', run: () => { setName(site.name); setAsking('rename') } },
        { label: 'Change address', run: onMove },
        { label: 'Open in browser', run: () => { window.open(site.baseUrl, '_blank', 'noreferrer') } },
        { testId: 'site-remove', label: 'Remove', danger: true, run: () => setAsking('remove') }
      ]}>Site options</MenuButton>
      <Modal open={asking !== null} onClose={() => setAsking(null)} labelledBy="site-edit-title" id="site-edit-dialog">
        <DialogHead id="site-edit-title" title={asking === 'remove' ? `Remove ${site.name}?` : 'Rename site'} onClose={() => setAsking(null)} />
        {asking === 'remove' ? (
          <>
            <p className="dialog-note">Chapters you downloaded stay in your library. You can add the site again later.</p>
            <div className="site-actions">
              <button type="button" className="button" data-testid="site-remove-confirm" onClick={() => { void window.mangaShelf.removeSite(site.id).then(() => { setAsking(null); onRemoved() }) }}>Remove site</button>
              <button type="button" className="reader-control" onClick={() => setAsking(null)}>Keep it</button>
            </div>
          </>
        ) : (
          <form onSubmit={(event) => { event.preventDefault(); void window.mangaShelf.renameSite(site.id, name).then(() => setAsking(null)) }}>
            <label className="add-label">Name<input type="text" maxLength={60} dir="auto" autoFocus value={name} onChange={(event) => setName(event.target.value)} /></label>
            <div className="site-actions"><button type="submit" className="button" disabled={!name.trim()}>Save</button></div>
          </form>
        )}
      </Modal>
    </>
  )
}
