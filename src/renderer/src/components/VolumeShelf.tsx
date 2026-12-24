/** The series' shelf: every volume's front cover, standing on a board, with the chosen one larger. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type DragEvent } from 'react'
import { IMAGE_FILE } from '../../../shared/scan-rules'
import type { Series } from '../../../shared/types'
import type { Volume } from '../../../shared/volumes'
import { partName } from '../library/work-facts'
import { isVolumeFinished, readSet, useLibrary } from '../state/library'
import { useVolumeCover } from '../pdf/thumbnails'
import { scrollBehavior } from '../state/motion'
import { cssVars, SeriesTitle } from './common'
import { tiltBook, useDragScroll } from './shelf-motion'

interface BookProps {
  series: Series
  volume: Volume
  finished: boolean
  inProgress: boolean
  hasNew: boolean
  readCount: number
  chosen: boolean
  /** Its turn when the covers rise onto the shelf. */
  turn: number
  onChoose(): void
}

function Book({ series, volume, finished, inProgress, hasNew, readCount, chosen, turn, onChoose }: BookProps) {
  const ref = useRef<HTMLButtonElement>(null)
  const coverUrl = useVolumeCover(series, volume, ref)
  const { number } = volume
  const name = partName(series, volume)
  const total = volume.chapters.length
  const showRead = readCount > 0 && readCount < total
  const classes = ['book']
  if (series.customCovers?.[String(number)] && coverUrl) classes.push('has-art')
  if (finished) classes.push('finished')
  if (hasNew) classes.push('has-new')
  if (chosen) classes.push('is-chosen')
  return (
    <button
      ref={ref}
      type="button"
      className={classes.join(' ')}
      style={cssVars({ '--turn': String(turn) })}
      aria-pressed={chosen}
      aria-label={`${name.long}${finished ? ', finished' : inProgress ? ', in progress' : ''}${hasNew ? ', new chapters' : ''}${showRead ? `, ${readCount} of ${total} chapters read` : ''}`}
      data-focus-key={`volume-${number}`}
      onClick={onChoose}
    >
      <span className="book-body" aria-hidden="true">
        <span className="book-label">
          {name.short}
          {finished && <span className="book-check">&#10003;</span>}
          {hasNew && <span className="book-new" />}
        </span>
        {/* Printed manga is bound at the right, so the pages show at the left. */}
        <span className="book-pages" />
        <span className="book-spine" style={coverUrl ? { backgroundImage: `url("${coverUrl}")` } : undefined} />
        <span className="book-cover">
          {coverUrl
            ? <img className="cover-art" src={coverUrl} alt="" draggable={false} decoding="async" loading={chosen ? 'eager' : 'lazy'} />
            : <span className="book-blank"><SeriesTitle title={series.title} /><b>{name.short}</b></span>}
          <span className="book-glare" />
          {showRead && <span className="book-read" style={cssVars({ '--read': `${(readCount / total) * 100}%` })} />}
        </span>
        {inProgress && <span className="ribbon" />}
      </span>
    </button>
  )
}

interface ShelfProps {
  series: Series
  volumes: Volume[]
  chosen: number
  /** The volume with the ribbon: reading goes on there. */
  here: number | null
  onChoose(volume: number): void
  /** An image file dropped on the chosen volume becomes its cover. */
  onDropCover?(file: File): void
}

export function VolumeShelf({ series, volumes, chosen, here, onChoose, onDropCover }: ShelfProps) {
  const { library } = useLibrary()
  const scroller = useRef<HTMLDivElement>(null)
  const drag = useDragScroll(scroller)
  /** Whether there are volumes beyond each edge. */
  const [more, setMore] = useState({ before: false, after: false })
  // The covers nearest to the volume the page opened on rise first; later choices do not replay it.
  const [opened] = useState(() => Math.max(0, volumes.findIndex((volume) => volume.number === chosen)))
  const read = readSet(library, series.id)
  const newChapters = new Set(series.newChapters ?? [])

  const measure = useCallback(() => {
    const box = scroller.current
    if (!box) return
    const before = box.scrollLeft > 4
    const after = box.scrollLeft + box.clientWidth < box.scrollWidth - 4
    setMore((old) => old.before === before && old.after === after ? old : { before, after })
  }, [])

  // A long series opens with the chosen volume in the middle.
  useLayoutEffect(() => {
    const box = scroller.current
    const book = box?.querySelector<HTMLElement>('.book.is-chosen')
    if (box && book) box.scrollLeft = book.offsetLeft + book.offsetWidth / 2 - box.clientWidth / 2
  }, [series.id])

  useEffect(() => {
    const box = scroller.current
    if (!box) return
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    return () => observer.disconnect()
  }, [measure, volumes.length])

  /** Choosing a cover that is cut off by an edge brings it in. */
  const choose = (volume: number, book: HTMLElement | null) => {
    onChoose(volume)
    const box = scroller.current?.getBoundingClientRect()
    const at = book?.getBoundingClientRect()
    if (box && at && (at.left < box.left + 140 || at.right > box.right - 90)) book?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: scrollBehavior() })
  }
  const page = (direction: 1 | -1) => {
    const box = scroller.current
    box?.scrollBy({ left: direction * box.clientWidth * 0.75, behavior: scrollBehavior() })
  }

  /** Pictures dropped on the chosen cover replace it. Anything else is for the window, which adds it to the library (DropToAdd). */
  const onDragOver = (event: DragEvent) => {
    const picture = [...event.dataTransfer.items].some((item) => item.type.startsWith('image/'))
    if (!onDropCover || !picture || !(event.target as Element).closest('.is-chosen')) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }
  const onDrop = (event: DragEvent) => {
    const file = event.dataTransfer.files[0]
    if (!onDropCover || !file || !(event.target as Element).closest('.is-chosen')) return
    if (!file.type.startsWith('image/') && !IMAGE_FILE.test(file.name)) return
    event.preventDefault()
    onDropCover(file)
  }

  return (
    <div className="shelf">
      <div
        className="shelf-scroll" tabIndex={0} aria-label="Volume shelf" ref={scroller}
        onScroll={measure} onDragOver={onDragOver} onDrop={onDrop} {...drag}
      >
        <div className="shelf-books" id="shelf-books" onPointerMove={tiltBook}>
          {volumes.map((volume, index) => {
            const finished = isVolumeFinished(volume, read)
            return (
              <Book
                key={volume.number} series={series} volume={volume} finished={finished}
                inProgress={!finished && volume.number === here}
                hasNew={volume.chapters.some((chapter) => newChapters.has(chapter.key))}
                readCount={volume.chapters.filter((chapter) => read.has(chapter.key)).length}
                chosen={volume.number === chosen} turn={Math.min(12, Math.abs(index - opened))}
                onChoose={() => choose(volume.number, scroller.current?.querySelector(`[data-focus-key="volume-${volume.number}"]`) ?? null)}
              />
            )
          })}
        </div>
      </div>
      {more.before && <button type="button" className="shelf-arrow is-before" aria-label="Earlier volumes" onClick={() => page(-1)}><span aria-hidden="true">&#8592;</span></button>}
      {more.after && <button type="button" className="shelf-arrow is-after" aria-label="Later volumes" onClick={() => page(1)}><span aria-hidden="true">&#8594;</span></button>}
    </div>
  )
}
