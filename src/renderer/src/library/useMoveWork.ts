/** Another folder for a work: chosen, looked at, asked about when it does not look like the work's own, and taken with an Undo. */
import { useCallback, useState } from 'react'
import { presentError } from '../../../shared/errors'
import { NOTHING_LOST } from '../../../shared/found-again'
import { isLoose } from '../../../shared/loose-files'
import { moveDoubts, placesInside, type MoveDoubts } from '../../../shared/moved-work'
import type { ScanResult, Series } from '../../../shared/types'
import { plural } from '../components/common'
import { lostFilesOf, takeAgain, tellMoved } from '../state/found-again'
import { hasBackend, useLibrary } from '../state/library'
import { scanWork } from '../state/scan-work'
import { moveOthers } from './move-others'

export interface MoveWork {
  busy: boolean
  error: string
  /** What came of it, for a dialog that covers the notice. */
  said: string
  /** A folder that does not look like the right one, until the person has said what to do with it. */
  asked: { scan: ScanResult; doubts: MoveDoubts } | null
  choose(): Promise<void>
  /** The same for a folder that is known already. */
  readFrom(path: string): Promise<void>
  /** The folder that was asked about is the right one. */
  accept(): void
  /** Back to the start: a dialog is opened again. */
  forget(): void
}

/** Many show the folder around all works, and not the one of this work: then it is looked for in there. */
async function lookInside(series: Series, folder: string, works: readonly Series[]): Promise<ScanResult | null> {
  if (isLoose(series)) return null
  const places = placesInside(series, folder)
  const states = await window.mangaShelf.fileStates(places, true)
  for (const place of places.filter((_, index) => states[index] === 'there')) {
    const scan = await scanWork(series, undefined, place).catch(() => null)
    if (scan?.chapters.length && !moveDoubts(series, scan, works)) return scan
  }
  return null
}

export function useMoveWork(series: Series): MoveWork {
  const { library, ...actions } = useLibrary()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [said, setSaid] = useState('')
  const [asked, setAsked] = useState<MoveWork['asked']>(null)

  const forget = useCallback(() => {
    setError('')
    setSaid('')
    setAsked(null)
  }, [])
  const take = async (scan: ScanResult) => {
    forget()
    setBusy(true)
    const lost = (await lostFilesOf([series], true)).get(series.id) ?? NOTHING_LOST
    tellMoved([takeAgain(actions, scan, { series, whole: true, lost })])
    const words = `Read from the new folder now: ${plural(scan.chapters.length, 'chapter')}.`
    setSaid(words)
    // Whoever moved the whole shelf shows one folder, and not forty.
    const others = await moveOthers(actions, library.series.filter((work) => work.id !== series.id), series.rootPath, scan.rootPath)
    if (!others.length) return
    tellMoved(others, true)
    setSaid(`${words} ${others.length === 1 ? 'One more series moved with it.' : `${others.length} more series moved with it.`}`)
  }
  const readFrom = async (path: string) => {
    forget()
    setBusy(true)
    try {
      const scan = await scanWork(series, undefined, path)
      const doubts = scan.chapters.length ? moveDoubts(series, scan, library.series) : {}
      const right = doubts ? await lookInside(series, path, library.series) : scan
      if (right) await take(right)
      else if (!scan.chapters.length) setError(`Nothing of “${series.title}” was found in that folder.`)
      else setAsked({ scan, doubts: doubts! })
    } catch (cause) {
      setError(presentError(cause).message)
    } finally {
      setBusy(false)
    }
  }
  const choose = async () => {
    if (!hasBackend()) return
    forget()
    const path = await window.mangaShelf.pickFolder().catch((cause: unknown) => { setError(presentError(cause).message); return null })
    if (path) await readFrom(path)
  }
  return { busy, error, said, asked, choose, readFrom, accept: () => { if (asked) void take(asked.scan).finally(() => setBusy(false)) }, forget }
}
