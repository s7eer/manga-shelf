import { useCallback, useEffect, useState } from 'react'
import { wasRemoved, type DownloadFolderStatus } from '../../../shared/download-folders'
import type { AppSettings } from '../../../shared/types'
import { FolderPath } from '../components/common'
import { isFolderGone } from '../state/download-place'
import { hasBackend, useLibrary } from '../state/library'
import { Backup } from './Backup'
import { LibraryCopies } from './LibraryCopies'
import { Item, SaveError, SwitchItem, useSaving } from './parts'

/** Where manga comes from: watched folders, and looking series up online. */
export function LibraryPane() {
  const { bulkLookup, findOnlineInfoForAll } = useLibrary()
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
      <Item title="Auto-import folder" text="New folders in it join your library by themselves." testId="auto-import" side={<>
        {settings?.autoImportFolder && (
          <button type="button" className="reader-control" disabled={off}
            onClick={() => void save(async () => { setSettings(await window.mangaShelf.setAutoImportFolder(null)) })}>Turn off</button>
        )}
        <button type="button" className="reader-control" disabled={off} data-testid="choose-auto-import"
          onClick={() => void save(async () => {
            const saved = await window.mangaShelf.pickAutoImportFolder()
            if (saved) setSettings(saved)
          })}>Choose&#8230;</button>
      </>}>
        <p className="set-path" title={settings?.autoImportFolder} data-testid="auto-import-path">{settings?.autoImportFolder ?? 'Off'}</p>
      </Item>
      <Item title="Downloads from Sites" testId="web-downloads"
        text={saved ? 'New chapters are saved here. The ones you have stay where they are.' : 'You are asked with your first download.'}
        side={
          <button type="button" className="reader-control" disabled={off} data-testid="choose-web-downloads"
            onClick={() => void save(async () => { setSettings(await window.mangaShelf.pickWebDownloadFolder()); await refresh() })}>Choose&#8230;</button>
        }>
        <p className="set-path" title={saved} data-testid="web-downloads-path">
          {saved ? <FolderPath path={saved} /> : 'Not chosen yet'}
          {isFolderGone(saved, folders) && <> <span className="edition-missing">Folder not found</span></>}
        </p>
      </Item>
      <Item title="Download folders" testId="download-folders"
        text="Of Mihon, HakuNeko or another downloader. New chapters join your library by themselves."
        side={
          <button type="button" className="reader-control" disabled={off} data-testid="choose-download-folder"
            onClick={() => void save(async () => {
              const next = await window.mangaShelf.pickDownloadFolder()
              if (!next) return
              setSettings(next)
              await refresh()
            })}>Add folder&#8230;</button>
        }>
        {added.length === 0 && <p className="set-path">No download folder linked yet.</p>}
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
        <div className="set-check">
          <button type="button" className="reader-control small" disabled={saving || !hasBackend()} onClick={() => void refresh()} data-testid="refresh-download-folders">Check again</button>
          {learned > 0 && (
            <button type="button" className="reader-control small" disabled={off} data-testid="forget-download-mappings"
              title="The next ambiguous download will ask which series it belongs to"
              onClick={() => void save(async () => { setSettings(await window.mangaShelf.clearDownloadMappings()) })}>Forget learned matches</button>
          )}
        </div>
      </Item>
      <SwitchItem title="Look up new series online" text="Covers, volumes, and the days in Calendar." testId="auto-lookup-online"
        checked={settings?.autoLookupOnline !== false} disabled={off}
        onChange={(on) => save(async () => { setSettings(await window.mangaShelf.setAutoLookupOnline(on)) })} />
      <Item title="Series without covers" testId="find-online-all" text="Looks up the series you already have." side={
        <button type="button" className="reader-control" disabled={!settings || !!bulkLookup?.running} onClick={findOnlineInfoForAll} data-testid="find-online-all-button">Find online info</button>
      }>
        {bulkLookup && (
          <p className="micro" aria-live="polite" data-testid="find-online-progress">
            {bulkLookup.running
              ? `Looking up ${Math.min(bulkLookup.done + 1, bulkLookup.total)} of ${bulkLookup.total}…`
              : `${bulkLookup.updated} updated · ${bulkLookup.review} need review`}
          </p>
        )}
      </Item>
      <Backup />
      <LibraryCopies />
    </div>
  )
}
