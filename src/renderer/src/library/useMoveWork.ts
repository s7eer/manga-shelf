/** Another folder for a work: chosen, looked at, asked about when it does not look like the work's own, and taken with an Undo. */
import { useCallback, useState } from 'react'
import { presentError } from '../../../shared/errors'
import { moveDoubts, type MoveDoubts } from '../../../shared/moved-work'
import type { ScanResult, Series } from '../../../shared/types'
import { plural } from '../components/common'
import { showNotice } from '../components/Notices'
import { hasBackend, useLibrary } from '../state/library'
import { scanWork } from '../state/scan-work'

export interface MoveWork {
  busy: boolean
  error: string
  /** What came of it, for a dialog that covers the notice. */
  said: string
  /** A folder that does not look like the right one, until the person has said what to do with it. */
  asked: { scan: ScanResult; doubts: MoveDoubts } | null
  choose(): Promise<void>
  /** The folder that was asked about is the right one. */
  accept(): void
  /** Back to the start: a dialog is opened again. */
  forget(): void
}

export function useMoveWork(series: Series): MoveWork {
  const { library, relocateSeries } = useLibrary()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [said, setSaid] = useState('')
  const [asked, setAsked] = useState<MoveWork['asked']>(null)

  const forget = useCallback(() => {
    setError('')
    setSaid('')
    setAsked(null)
  }, [])
  const take = (scan: ScanResult) => {
    forget()
    const undo = relocateSeries(series.id, scan)
    setSaid(`Read from the new folder now: ${plural(scan.chapters.length, 'chapter')}.`)
    showNotice(`“${series.title}” is read from ${scan.rootPath} now.`, [{ label: 'Undo', run: undo }])
  }
  const choose = async () => {
    if (!hasBackend()) return
    forget()
    try {
      const path = await window.mangaShelf.pickFolder()
      if (!path) return
      setBusy(true)
      const scan = await scanWork(series, undefined, path)
      if (!scan.chapters.length) { setError('No chapters were found in that folder.'); return }
      const doubts = moveDoubts(series, scan, library.series)
      if (doubts) setAsked({ scan, doubts })
      else take(scan)
    } catch (cause) {
      setError(presentError(cause).message)
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, said, asked, choose, accept: () => { if (asked) take(asked.scan) }, forget }
}
