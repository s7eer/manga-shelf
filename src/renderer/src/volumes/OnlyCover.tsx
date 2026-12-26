/** The cover of a work that is one volume, or that no book holds yet: whole, at the end of the line of its name. */
import { useRef, type DragEvent } from 'react'
import { IMAGE_FILE } from '../../../shared/scan-rules'
import type { Series } from '../../../shared/types'
import type { Volume } from '../../../shared/volumes'
import { useVolumeCover } from '../pdf/thumbnails'
import { WholeCover } from './WholeCover'

export function OnlyCover({ series, volume, onDropCover }: { series: Series; volume: Volume; onDropCover?(file: File): void }) {
  const ref = useRef<HTMLDivElement>(null), src = useVolumeCover(series, volume, ref), isOwn = !!series.customCovers?.[String(volume.number)] && !!src
  const onDragOver = (event: DragEvent) => {
    if (!onDropCover || ![...event.dataTransfer.items].some(({ type }) => type.startsWith('image/'))) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }
  const onDrop = (event: DragEvent) => {
    const file = event.dataTransfer.files[0]
    if (!onDropCover || !file || (!file.type.startsWith('image/') && !IMAGE_FILE.test(file.name))) return
    event.preventDefault()
    onDropCover(file)
  }
  return (
    <div ref={ref} className="work-whole" aria-hidden="true" onDragOver={onDragOver} onDrop={onDrop}>
      <div className={`book is-chosen${isOwn ? ' has-art' : ''}${volume.chapters.some(({ key }) => series.newChapters?.includes(key)) ? ' has-new' : ''}`} data-focus-key={`volume-${volume.number}`}>
        <WholeCover src={src} title={series.title} />
      </div>
    </div>
  )
}
