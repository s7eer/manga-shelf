import { useEffect, useRef, useState, type RefObject } from 'react'
import type { SavedBackup, WeeklyBackup } from '../../../shared/backup'
import { presentError } from '../../../shared/errors'
import { showNotice } from '../components/Notices'
import { bringBackBackup, useBackup, useBackupProgress } from '../state/backup'
import { hasBackend } from '../state/library'
import { scrollBehavior } from '../state/motion'
import { Item, SaveError, useSaving } from './parts'
import { dayOf, manyOf, timeOf } from './words'

const megabytes = (bytes: number): string => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(0.1, bytes / 1e6).toFixed(bytes >= 1e7 ? 0 : 1)} MB`)

/** What came of it stands below the buttons, and these may be the last thing in the window. */
function useInSight(outcome: unknown): RefObject<HTMLDivElement | null> {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { if (outcome) ref.current?.scrollIntoView({ block: 'nearest', behavior: scrollBehavior() }) }, [outcome])
  return ref
}

/** Runs one that takes a while. Whoever has left the page meanwhile is told how it went (`work` answers with the words) all the same. */
function useTelling(): (work: () => Promise<string | null>) => () => Promise<void> {
  const isHere = useRef(true)
  useEffect(() => { isHere.current = true; return () => { isHere.current = false } }, [])
  return (work) => async () => {
    try {
      const words = await work()
      if (words && !isHere.current) showNotice(words)
    } catch (cause) {
      if (!isHere.current) showNotice(`No backup was made. ${presentError(cause).message}`)
      throw cause
    }
  }
}

/** One file for a new PC: saved by hand, made by itself every week, and brought back. */
export function Backup() {
  const { save, startWeekly } = useBackup()
  const [saved, setSaved] = useState<SavedBackup | null>(null)
  const [weekly, setWeekly] = useState<WeeklyBackup | null>(null)
  /** A folder was chosen while the page is open, and the first one lies in it. */
  const [started, setStarted] = useState(false)
  const mine = useSaving()
  const theirs = useSaving()
  const written = useBackupProgress(mine.saving || theirs.saving)
  useEffect(() => {
    if (hasBackend()) void window.mangaShelf.getWeeklyBackup().then(setWeekly).catch(() => {})
  }, [])
  const off = !hasBackend() || mine.saving || theirs.saving
  const telling = useTelling()
  const saveOne = telling(async () => {
    const answer = await save()
    if (answer) setSaved(answer)
    return answer && `Your backup is saved: ${megabytes(answer.bytes)}.`
  })
  const chooseWeekly = telling(async () => {
    const folder = await window.mangaShelf.pickFolder('backups')
    if (!folder) return null
    setWeekly(await startWeekly(folder))
    setStarted(true)
    return 'Your first weekly backup is saved.'
  })
  const outcome = useInSight(!mine.saving && (mine.error || saved))
  const weeklyOutcome = useInSight(!theirs.saving && (theirs.error || started))
  /** Windows may still be asking where: then nothing is written yet. */
  const label = (usual: string, isWriting: boolean): string => (isWriting && written !== null ? `Saving… ${written}%` : usual)

  return (
    <>
      <Item title="Backup" testId="backup"
        text="One file for a new PC: series, reading progress, bookmarks, covers, your sites, settings. Not the manga files, and no account sign-ins."
        side={<>
          <button type="button" className="reader-control" disabled={off} data-testid="bring-backup" onClick={() => bringBackBackup()}>Restore&#8230;</button>
          <button type="button" className="reader-control" disabled={off} data-testid="save-backup"
            onClick={() => void mine.save(saveOne)}>{label('Save…', mine.saving)}</button>
        </>}>
        <div className="set-outcome" ref={outcome}>
          {!mine.saving && !mine.error && saved && (
            <>
              <p className="set-path" data-testid="backup-saved">{saved.path}</p>
              <p className="micro">{megabytes(saved.bytes)}{saved.left ? `. ${manyOf(saved.left, 'file')} could not be read and ${saved.left === 1 ? 'is' : 'are'} not in it.` : ''}</p>
            </>
          )}
          <SaveError error={mine.error} />
        </div>
      </Item>
      <Item title="Weekly backup" testId="weekly-backup"
        text="Every seven days, into a folder of your choice. The last three stay."
        side={<>
          {weekly?.folder && <button type="button" className="reader-control" disabled={off} onClick={() => void theirs.save(async () => { setWeekly(await window.mangaShelf.stopWeeklyBackup()) })}>Turn off</button>}
          <button type="button" className="reader-control" disabled={off} data-testid="choose-weekly-backup"
            onClick={() => void theirs.save(chooseWeekly)}>{label('Choose…', theirs.saving)}</button>
        </>}>
        <div className="set-outcome" ref={weeklyOutcome}>
          <p className="set-path" title={weekly?.folder ?? undefined} data-testid="weekly-backup-path">{weekly?.folder ?? 'Off'}</p>
          {weekly?.folder && (
            <p className="micro" data-testid="weekly-backup-last">
              {weekly.last ? `Last one: ${dayOf(weekly.last.at)}, ${timeOf(weekly.last.at)} · ${megabytes(weekly.last.bytes)}` : 'None has been made yet.'}
              {weekly.problem && <><br /><span className="edition-missing">The next one could not be made. {weekly.problem} It is tried again every hour.</span></>}
            </p>
          )}
          <SaveError error={theirs.error} />
        </div>
      </Item>
    </>
  )
}
