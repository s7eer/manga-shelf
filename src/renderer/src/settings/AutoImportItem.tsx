import { useEffect, useState } from 'react'
import { isLoose } from '../../../shared/loose-files'
import type { AppSettings, Library } from '../../../shared/types'
import { FolderPath } from '../components/common'
import { showNotice } from '../components/Notices'
import { firstReading } from '../state/first-reading'
import { hasBackend, useLibrary } from '../state/library'
import { Item } from './parts'

/** So many names are read; more only counted. */
const NAMED = 6

const inside = (folder: string, path: string): boolean => `${path.replace(/[\\/]+/g, '\\').replace(/\\$/, '').toLowerCase()}\\`.startsWith(`${folder.replace(/[\\/]+/g, '\\').replace(/\\$/, '').toLowerCase()}\\`)

/** Works that lie in this folder and that nobody has opened: when it was the wrong one, they are what it left on the shelf. */
export const neverOpened = ({ series, progress, read, bookmarks }: Library, folder: string): string[] =>
  series.filter((work) => !work.web && !isLoose(work) && inside(folder, work.rootPath) && !progress[work.id] && !read[work.id]?.length && !bookmarks[work.id]?.length).map((work) => work.id)

/** The folder whose new series come in by themselves: which one, what it leaves out, and the way back when it was the wrong one. */
export function AutoImportItem({ settings, off, save, onSettings }: {
  settings: AppSettings | null; off: boolean; save(work: () => Promise<void>): Promise<void>; onSettings(settings: AppSettings): void
}) {
  const { library, removeSeries } = useLibrary()
  const [leftOut, setLeftOut] = useState<string[]>([])
  /** The folder it was until a moment ago. */
  const [before, setBefore] = useState<string | null>(null)
  const folder = settings?.autoImportFolder
  useEffect(() => {
    if (!hasBackend()) return
    const reading = firstReading(setLeftOut)
    void window.mangaShelf.getAutoImportLeftOut().then(reading.answered).catch(() => undefined)
    const off = window.mangaShelf.onAutoImportLeftOut(reading.heard)
    return () => { reading.stop(); off() }
  }, [])
  const change = (next: () => Promise<AppSettings | null>) => () => void save(async () => {
    const saved = await next()
    if (!saved || saved.autoImportFolder === folder) return
    setBefore(folder ?? null)
    onSettings(saved)
  })
  const unopened = before ? neverOpened(library, before) : []
  return (
    <Item title="Auto-import folder" text="New folders in it are added to your library automatically." testId="auto-import" side={<>
      {folder && <button type="button" className="reader-control" disabled={off} onClick={change(() => window.mangaShelf.setAutoImportFolder(null))}>Turn off</button>}
      <button type="button" className="reader-control" disabled={off} data-testid="choose-auto-import" onClick={change(() => window.mangaShelf.pickAutoImportFolder())}>Choose&#8230;</button>
    </>}>
      <p className="set-path" title={folder} data-testid="auto-import-path">{folder ? <FolderPath path={folder} /> : 'Off'}</p>
      {folder && leftOut.length > 0 && (
        <p className="micro" data-testid="auto-import-left-out">
          Left out as photos or documents: {leftOut.slice(0, NAMED).map((name, index) => <span key={name}>{index > 0 && ', '}<bdi>{name}</bdi></span>)}
          {leftOut.length > NAMED && ` and ${leftOut.length - NAMED} more`}
        </p>
      )}
      {before && unopened.length > 0 && (
        <div className="set-check" data-testid="auto-import-unopened">
          <p className="micro">{unopened.length} series from <bdi>{before.split(/[\\/]/).filter(Boolean).pop()}</bdi> {unopened.length === 1 ? 'was' : 'were'} never opened.</p>
          <button type="button" className="reader-control small" onClick={() => {
            for (const id of unopened) removeSeries(id)
            showNotice(`${unopened.length} series removed from your library. The files stay.`)
          }}>Remove {unopened.length === 1 ? 'it' : 'them'} from the library</button>
        </div>
      )}
    </Item>
  )
}
