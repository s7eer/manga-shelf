import { useCallback, useEffect, useRef, useState } from 'react'
import type { BackupFolder, BackupHolds, BackupPlaces, BackupSummary } from '../../../shared/backup'
import { presentError } from '../../../shared/errors'
import { onBringBack, useBackup, useBackupProgress } from '../state/backup'
import { dayOf, manyOf, timeOf } from '../settings/words'
import { DialogHead, Modal } from './Modal'

const contents = ({ works, chapters, bookmarks, followed, sites, reminders, covers }: BackupHolds): string => [
  `${works.toLocaleString('en-US')} series`, manyOf(chapters, 'chapter'), ...[bookmarks ? manyOf(bookmarks, 'bookmark') : '', followed ? `${followed.toLocaleString('en-US')} followed series` : '', sites ? manyOf(sites, 'site') : '', reminders ? manyOf(reminders, 'reminder') : '', covers ? manyOf(covers, 'cover') : ''].filter(Boolean)
].join(' · ')

/** What is not as it should be with this file, before anybody decides. */
function doubts({ newer, version, cut, missingCovers }: BackupSummary): string | null {
  if (newer) return `Made by Manga Shelf ${version}, a newer version than this one. Update Manga Shelf in Settings › Updates first; this version leaves out what it does not know.`
  if (cut) return `The end of this file is missing${missingCovers ? `, and with it ${manyOf(missingCovers, 'cover')}` : ''}. The rest can be restored.`
  return null
}

/** Works that lay side by side, and what became of their folder. */
function Folder({ path, works, here }: BackupFolder) {
  const names = works.length > 4 ? [...works.slice(0, 3), `${works.length - 3} more`] : works
  return (
    <li data-testid="backup-folder" data-found={here !== null}>
      <p className="back-works">{names.map((name, index) => <span key={name}>{index > 0 && (index === names.length - 1 ? ' and ' : ', ')}<bdi>{name}</bdi></span>)}</p>
      <p className="micro">{here === null ? <><span className="edition-missing">Not found.</span> Was in <span className="back-path">{path}</span></> : <>Now in <span className="back-path">{here}</span></>}</p>
    </li>
  )
}

/** Brings back a backup: what is in the file, where its manga lies on this PC, and then everything at once. */
export function BringBackDialog() {
  const { bringBack } = useBackup()
  const [open, setOpen] = useState(false)
  const [backup, setBackup] = useState<BackupSummary | null>(null)
  const [places, setPlaces] = useState<BackupPlaces | null>(null)
  const [doing, setDoing] = useState<'reading' | 'looking' | 'bringing' | null>(null)
  const [error, setError] = useState('')
  /** Nothing of what is still missing was in the folder that was shown. */
  const [inVain, setInVain] = useState(false)
  const percent = useBackupProgress(doing === 'bringing')
  /** Only the last file counts: a slow one can answer after the dialog was closed. */
  const turn = useRef(0)

  const start = useCallback(async (given?: string) => {
    const mine = ++turn.current
    const isMine = (): boolean => mine === turn.current
    try {
      const path = given ?? await window.mangaShelf.pickBackup()
      if (!path || !isMine()) return
      setBackup(null); setPlaces(null); setError(''); setInVain(false)
      setDoing('reading')
      setOpen(true)
      const summary = await window.mangaShelf.openBackup(path)
      if (!isMine()) return
      setBackup(summary)
      setDoing('looking')
      const found = await window.mangaShelf.findBackupFolders()
      if (isMine()) setPlaces(found)
    } catch (cause) {
      if (!isMine()) return
      setError(presentError(cause).message)
      setOpen(true)
    }
    if (isMine()) setDoing(null)
  }, [])
  useEffect(() => onBringBack((path) => void start(path)), [start])

  /** Until the window begins anew nothing that is done in it is kept, so nobody goes on behind the dialog. */
  const busy = doing === 'bringing'
  const close = () => {
    setOpen(false)
    turn.current++
    setDoing(null)
    window.mangaShelf.closeBackup()
  }
  const show = async () => {
    const mine = turn.current
    const path = await window.mangaShelf.pickFolder('moved').catch(() => null)
    if (!path || mine !== turn.current) return
    const lost = (list: BackupPlaces | null): number => list?.folders.filter(({ here }) => here === null).reduce((sum, { works }) => sum + works.length, 0) ?? 0
    const before = lost(places)
    setDoing('looking')
    setInVain(false)
    try {
      const found = await window.mangaShelf.findBackupFolders(path)
      if (mine !== turn.current) return
      setPlaces(found)
      setInVain(lost(found) === before)
    } catch (cause) {
      if (mine === turn.current) setError(presentError(cause).message)
    }
    if (mine === turn.current) setDoing(null)
  }
  const bring = async () => {
    setError('')
    setDoing('bringing')
    try {
      await bringBack()
    } catch (cause) {
      setDoing(null)
      setError(presentError(cause).message)
      setOpen(true)
    }
  }

  const doubt = backup && doubts(backup)
  const folders = places?.folders ?? []
  const lost = folders.filter(({ here }) => here === null)
  const elsewhere = folders.filter(({ here }) => here !== null)
  return (
    <Modal open={open} onClose={close} labelledBy="bring-back-title" id="bring-back-dialog" busy={busy}>
      <DialogHead id="bring-back-title" title="Restore a backup" onClose={close} busy={busy} />
      {doing === 'reading' && <p className="review-status" role="status"><span className="spinner" aria-hidden="true" />Reading the file&#8230;</p>}
      {backup && (
        <>
          <div className="back-made">
            {backup.savedAt !== null && <p className="set-copy-day" data-testid="backup-day">{dayOf(backup.savedAt)}, {timeOf(backup.savedAt)}</p>}
            <p className="micro" data-testid="backup-holds">{contents(backup.holds)}</p>
          </div>
          {doubt && <p className="dialog-note back-doubt" data-testid="backup-doubt">{doubt}</p>}
          {!backup.isFresh && (
            <p className="dialog-note" data-testid="backup-what">
              It is added to what you have, and nothing is removed.{places?.known ? ' In series you already have, the later reading progress is kept.' : ''}
            </p>
          )}
          {doing === 'looking' && <p className="review-status" role="status"><span className="spinner" aria-hidden="true" />Looking for your series on this PC&#8230;</p>}
          {folders.length > 0 && doing !== 'looking' && (
            <div className="back-folders" data-testid="backup-folders">
              <ul>{[...lost, ...elsewhere].map((folder) => <Folder key={`${folder.path}|${folder.here}`} {...folder} />)}</ul>
              {lost.length > 0 && (
                <div className="back-show">
                  <button type="button" className="reader-control" disabled={doing !== null} data-testid="backup-show-folder" onClick={() => void show()}>Choose folder&#8230;</button>
                  <p className="micro" role="status">
                    {inVain ? 'None of them is in that folder.' : 'Show where your series are now. One folder is enough, and you can do it later too.'}
                  </p>
                </div>
              )}
            </div>
          )}
        </>
      )}
      {error && <p className="dialog-error" role="alert">{error}</p>}
      {(backup || error) && (
        <div className="settings-actions">
          {backup
            ? <button type="button" className="button" disabled={doing !== null} data-testid="backup-bring" onClick={() => void bring()}>{busy ? `Restoring…${percent === null ? '' : ` ${percent}%`}` : 'Restore'}</button>
            : <button type="button" className="button" data-testid="backup-other" onClick={() => void start()}>Choose another file&#8230;</button>}
        </div>
      )}
    </Modal>
  )
}
