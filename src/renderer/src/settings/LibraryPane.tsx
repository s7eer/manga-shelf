import { useCallback, useEffect, useState } from 'react'
import { wasRemoved, type DownloadFolderStatus } from '../../../shared/download-folders'
import type { AppSettings } from '../../../shared/types'
import { FolderPath } from '../components/common'
import { isFolderGone } from '../state/download-place'
import { hasBackend, useLibrary } from '../state/library'
import { AutoImportItem } from './AutoImportItem'
import { Backup } from './Backup'
import { LibraryCopies } from './LibraryCopies'
import { Item, SaveError, SwitchItem, useSaving } from './parts'

/** Where manga comes from: watched folders, and looking series up online. */
export function LibraryPane() {
  const { library, bulkLookup, findOnlineInfoForAll } = useLibrary()
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [folders, setFolders] = useState<DownloadFolderStatus[]>([])
  const { saving, error, save } = useSaving()
  const refresh = useCallback(async () => {
    // The folders may be offline; the section then shows what it knows.
    if (hasBackend()) await window.mangaShelf.getDownloadFolders().then(setFolders).catch(() => {})
  }, [])
  useEffect(() => {
    if (!hasBackend()) return
    void save(async () => { setSettings(await window.mangaShelf.getSettings()) })
    void refresh()
  }, [save, refresh])

  const off = !settings || saving
  const saved = settings?.webDownloadFolder
  // Of the one downloads from sites go to only their own chapters count, and it stands above.
  const added = folders.filter((folder) => !folder.own)
  const learned = Object.keys(settings?.downloadMappings ?? {}).filter((name) => !wasRemoved(name, settings?.downloadMappings)).length
  return (
    <div>
      <h2>Library</h2>
      <p className="set-lead">Your files are only read, never moved or changed.</p>
      <SaveError error={error} />
      <AutoImportItem settings={settings} off={off} save={save} onSettings={setSettings} />
      <Item title="Downloads from sites" testId="web-downloads"
        text={saved ? 'New chapters are saved here. The ones you have stay where they are.' : 'You are asked with your first download.'}
        side={
          <button type="button" className="reader-control" disabled={off} data-testid="choose-web-downloads"
            onClick={() => void save(async () => { setSettings(await window.mangaShelf.pickWebDownloadFolder()); await refresh() })}>Choose&#8230;</button>
        }>
        {saved && <p className="set-path" title={saved} data-testid="web-downloads-path">
          <FolderPath path={saved} />
          {isFolderGone(saved, folders) && <> <span className="edition-missing">Folder not found</span></>}
        </p>}
      </Item>
      <Item title="Download folders" testId="download-folders"
        text="Folders from Mihon, HakuNeko or another downloader. New chapters are added automatically."
        side={
          <button type="button" className="reader-control" disabled={off} data-testid="choose-download-folder"
            onClick={() => void save(async () => {
              const next = await window.mangaShelf.pickDownloadFolder()
              if (!next) return
              setSettings(next)
              await refresh()
            })}>Add folder&#8230;</button>
        }>
        {added.length === 0 && <p className="set-path">No download folder added yet.</p>}
        {added.map((folder) => (
          <div className="set-folder" key={folder.path} data-testid="download-folder-row" data-layout={folder.layout}>
            <div>
              <p className="set-path" title={folder.path} data-testid="download-folder-path"><FolderPath path={folder.path} /></p>
              <p className="micro">
                {folder.exists
                  ? <span data-testid="download-folder-count">{folder.chapterCount} chapter{folder.chapterCount === 1 ? '' : 's'} in {folder.seriesCount} series</span>
                  : <span className="edition-missing" data-testid="download-folder-missing">Folder not found</span>}
              </p>
            </div>
            <button type="button" className="icon-button" aria-label={`Remove download folder ${folder.path}`} data-testid="remove-download-folder" disabled={saving}
              onClick={() => void save(async () => { await window.mangaShelf.removeDownloadFolder(folder.path); await refresh() })}>&#215;</button>
          </div>
        ))}
        {(added.length > 0 || learned > 0) && <div className="set-check">
          {added.length > 0 && <button type="button" className="reader-control small" disabled={saving || !hasBackend()} onClick={() => void refresh()} data-testid="refresh-download-folders">Check again</button>}
          {learned > 0 && (
            <button type="button" className="reader-control small" disabled={off} data-testid="forget-download-mappings"
              title="The app asks again when a download could belong to more than one series"
              onClick={() => void save(async () => { setSettings(await window.mangaShelf.clearDownloadMappings()) })}>Reset learned matches</button>
          )}
        </div>}
      </Item>
      <SwitchItem title="Look up new series online" text="Covers, volumes and release dates in Calendar." testId="auto-lookup-online"
        checked={settings?.autoLookupOnline !== false} disabled={off}
        onChange={(on) => save(async () => { setSettings(await window.mangaShelf.setAutoLookupOnline(on)) })} />
      <Item title="Missing covers and volumes" testId="find-online-all" text="Looks up series that need covers or volumes." side={
        <button type="button" className="reader-control" disabled={!settings || !!bulkLookup?.running || !library.series.length} onClick={findOnlineInfoForAll} data-testid="find-online-all-button">Find online info</button>
      }>
        {bulkLookup && (
          <p className="micro" aria-live="polite" data-testid="find-online-progress">
            {bulkLookup.running
              ? `Looking up ${Math.min(bulkLookup.done + 1, bulkLookup.total)} of ${bulkLookup.total}…`
              : `${bulkLookup.updated} got new info · ${bulkLookup.review} ${bulkLookup.review === 1 ? 'needs' : 'need'} review`}
          </p>
        )}
      </Item>
      <Backup />
      <LibraryCopies />
    </div>
  )
}
