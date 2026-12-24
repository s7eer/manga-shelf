import { useEffect, useState } from 'react'
import { hasBackend } from '../state/library'

/** Where files are not taken: over a page that is being read, or behind another dialog. */
const busyElsewhere = (): boolean => !!document.querySelector('#scene > #reader, #scene > #source-reader, #scene > #novel, dialog[open]:not(#add-dialog)')

/** Files and folders can be dropped anywhere on the window. A cover that takes pictures itself keeps them. */
export function DropToAdd({ onDrop }: { onDrop(paths: string[]): void }) {
  const [over, setOver] = useState(false)
  useEffect(() => {
    if (!hasBackend()) return
    const mine = (event: DragEvent): boolean => !!event.dataTransfer?.types.includes('Files') && !event.defaultPrevented
    const drag = (event: DragEvent) => {
      if (!mine(event)) { setOver(false); return }
      // Without this Windows would open the file in place of the app.
      event.preventDefault()
      const taken = !busyElsewhere()
      event.dataTransfer!.dropEffect = taken ? 'copy' : 'none'
      setOver(taken)
    }
    const leave = (event: DragEvent) => { if (!event.relatedTarget) setOver(false) }
    const drop = (event: DragEvent) => {
      setOver(false)
      if (!mine(event)) return
      event.preventDefault()
      if (busyElsewhere()) return
      const paths = [...event.dataTransfer!.files].map((file) => window.mangaShelf.pathForFile(file)).filter(Boolean)
      if (paths.length) onDrop(paths)
    }
    window.addEventListener('dragover', drag)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragover', drag)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
    }
  }, [onDrop])
  if (!over) return null
  return (
    <div className="drop-here" data-testid="drop-here" aria-hidden="true">
      <div className="source-state">
        <p className="source-state-title">Drop to add</p>
        <p className="source-state-text">Folders, comics and books. Your files stay where they are.</p>
      </div>
    </div>
  )
}
