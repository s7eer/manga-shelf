import { useEffect, useState } from 'react'
import { apart, shortPath } from '../../../shared/apart'
import { partIn, withoutFolder } from '../../../shared/more-folders'
import type { Series } from '../../../shared/types'
import { hasBackend, useLibrary } from '../state/library'
import { plural } from './common'
import { showNotice } from './Notices'

/** The other folders whose chapters belong to a work: whether each is there, and the way to take it out again. Its files stay on the disk. */
export function MoreFolders({ series }: { series: Series }) {
  const { changeSeries, updateSeries } = useLibrary()
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set())
  const folders = series.folders ?? []
  const asked = folders.join('|')
  useEffect(() => {
    if (!asked || !hasBackend()) return
    let open = true
    const paths = asked.split('|')
    void window.mangaShelf.fileStates(paths).then((states) => { if (open) setGone(new Set(paths.filter((_, index) => states[index] !== 'there'))) }, () => undefined)
    return () => { open = false }
  }, [asked])

  const takeOut = (folder: string) => {
    const { chapters, away, folders: before } = series
    changeSeries(series.id, (now) => withoutFolder(now, folder))
    showNotice(`${shortPath(folder)} is no longer part of “${apart(series.title)}”.`, [{ label: 'Undo', run: () => updateSeries(series.id, { chapters, away, folders: before }) }])
  }

  return folders.map((folder) => (
    <div className="edition-row more-folder" key={folder} data-testid="more-folder">
      <span className="micro">Also from</span>
      <span className="folder-path edition-path" title={folder}>{folder}</span>
      {gone.has(folder) ? <span className="edition-missing">Folder not found</span> : <span className="micro">{plural(partIn(series, folder).chapters.length, 'file')}</span>}
      <button type="button" className="reader-control small" aria-label={`Take the files in ${folder} out of this work`} data-testid="take-out-folder" onClick={() => takeOut(folder)}>Take out</button>
    </div>
  ))
}
