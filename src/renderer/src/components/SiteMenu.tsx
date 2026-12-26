/** What can be done with a site somebody added: rename it, give it a new address, open it, remove it. Built-in sites have no menu. */
import { useEffect, useState } from 'react'
import type { SiteInfo } from '../../../shared/sites'
import { DialogHead, Modal } from './Dialogs'
import { PopMenu, type MenuPlace } from './PopMenu'

/** `asked`: whose menu, and where it opens. The same object for as long as it stays there. */
export function SiteMenu({ asked, onClose, onMove, onRemoved }: { asked: { site: SiteInfo; at: MenuPlace } | null; onClose(): void; onMove(site: SiteInfo): void; onRemoved(site: SiteInfo): void }) {
  const [asking, setAsking] = useState<{ what: 'rename' | 'remove'; site: SiteInfo } | null>(null)
  const [name, setName] = useState('')
  useEffect(() => { if (asking) setName(asking.site.name) }, [asking])
  const site = asking?.site
  return (
    <>
      {asked && (
        <PopMenu label={`Options of ${asked.site.name}`} at={asked.at} onClose={onClose} items={[
          { label: 'Rename', run: () => setAsking({ what: 'rename', site: asked.site }) },
          { label: 'Change address', run: () => onMove(asked.site) },
          { label: 'Open in browser', run: () => { window.open(asked.site.baseUrl, '_blank', 'noreferrer') } },
          { testId: 'site-remove', label: 'Remove', danger: true, run: () => setAsking({ what: 'remove', site: asked.site }) }
        ]} />
      )}
      <Modal open={asking !== null} onClose={() => setAsking(null)} labelledBy="site-edit-title" id="site-edit-dialog">
        <DialogHead id="site-edit-title" title={asking?.what === 'remove' ? `Remove ${site!.name}?` : 'Rename site'} onClose={() => setAsking(null)} />
        {asking?.what === 'remove' ? (
          <>
            <p className="dialog-note">Chapters you downloaded stay in your library.</p>
            <div className="site-actions">
              <button type="button" className="button" data-testid="site-remove-confirm" onClick={() => { void window.mangaShelf.removeSite(site!.id).then(() => { setAsking(null); onRemoved(site!) }) }}>Remove site</button>
              <button type="button" className="reader-control" onClick={() => setAsking(null)}>Keep it</button>
            </div>
          </>
        ) : (
          <form onSubmit={(event) => { event.preventDefault(); void window.mangaShelf.renameSite(site!.id, name).then(() => setAsking(null)) }}>
            <label className="add-label">Name<input type="text" maxLength={60} dir="auto" autoFocus value={name} onChange={(event) => setName(event.target.value)} /></label>
            <div className="site-actions"><button type="submit" className="button" disabled={!name.trim()}>Save</button></div>
          </form>
        )}
      </Modal>
    </>
  )
}
