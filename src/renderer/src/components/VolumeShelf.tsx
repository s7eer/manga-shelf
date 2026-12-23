/** The series' shelf: printed spines, with the chosen volume pulled out so its cover shows. */
import { useLayoutEffect, useRef, type DragEvent } from 'react'
import type { Series } from '../../../shared/types'
import type { Volume } from '../../../shared/volumes'
import { isVolumeFinished, readSet, useLibrary } from '../state/library'
import { useVolumeCover } from '../pdf/thumbnails'
import { knownSpineStyle } from '../../../shared/known-series'
import { cssVars, pad, SeriesTitle } from './common'

/** The printed Tokyo Ghoul lettering, redrawn: a light "TOKYO", a heavy "GHOUL" whose O is a blood-red dot, and a thin ":re". */
function TokyoGhoulTitle({ title }: { title: string }) {
  const suffix = /:\s*re\s*$/i.test(title) ? ':re' : ''
  return (
    <>
      <span className="tg-light">TOKYO</span>{' '}
      <span className="tg-heavy">GH<span className="tg-dot" />UL</span>
      {suffix && <span className="tg-thin">{suffix}</span>}
    </>
  )
}

/** The author printed under the volume number, like "SUI / ISHIDA" on a VIZ spine (at most two words). */
function spineAuthor(series: Series): string[] | null {
  const staff = series.anilist?.staff ?? []
  const writer = staff.find((person) => /story/i.test(person.role)) ?? staff.find((person) => /art/i.test(person.role))
  if (!writer?.name.trim()) return null
  const words = writer.name.trim().toUpperCase().split(/\s+/)
  return words.length > 2 ? [words[0], words.slice(1).join(' ')] : words
}

interface SpineProps {
  series: Series
  volume: Volume
  light: boolean
  finished: boolean
  inProgress: boolean
  hasNew: boolean
  readCount: number
  out: boolean
  onChoose(): void
}

function Spine({ series, volume, light, finished, inProgress, hasNew, readCount, out, onChoose }: SpineProps) {
  const ref = useRef<HTMLButtonElement>(null)
  // Covers of the spines on screen are ready before one of them is pulled out.
  const coverUrl = useVolumeCover(series, volume, ref)
  // With a custom (official) cover, the spine is drawn like a real book: white, the number
  // in a circle and a strip of the cover art at the bottom.
  const hasArt = !!series.customCovers?.[String(volume.number)] && !!coverUrl
  const { number } = volume
  const author = spineAuthor(series)
  const total = volume.chapters.length
  const showRead = readCount > 0 && readCount < total
  const percent = total > 0 ? (readCount / total) * 100 : 0
  const classes = ['spine']
  if (hasArt) classes.push('has-art')
  else if (light && number % 3 !== 2) classes.push('is-light')
  else if (!light && number % 3 !== 1) classes.push('is-red')
  if (hasArt && author) classes.push('has-author')
  const spineStyle = hasArt ? knownSpineStyle(series.title, series.rootPath.split(/[\\/]/).pop() ?? '') : null
  if (spineStyle) classes.push(`style-${spineStyle}`)
  // Long titles shrink so the whole name fits above the number, like a printed spine.
  const titleRoom = 300 - 76 - (author ? 30 : 0) - 52
  const titleSize = Math.max(13, Math.min(23, titleRoom / (Math.max(1, series.title.length) * 0.56)))
  if (finished) classes.push('finished')
  if (hasNew) classes.push('has-new')
  if (out) classes.push('is-out')
  return (
    <button
      ref={ref}
      type="button"
      className={classes.join(' ')}
      aria-pressed={out}
      aria-label={`Volume ${number}${finished ? ', finished' : inProgress ? ', in progress' : ''}${hasNew ? ', new chapters' : ''}${showRead ? `, ${readCount} of ${total} chapters read` : ''}`}
      data-focus-key={`spine-${number}`}
      onClick={onChoose}
    >
      {hasArt ? (
        <>
          <span className="spine-title" aria-hidden="true" style={spineStyle ? undefined : cssVars({ '--spine-title-size': `${titleSize.toFixed(1)}px` })}>{spineStyle === 'tokyo-ghoul' ? <TokyoGhoulTitle title={series.title} /> : <SeriesTitle title={series.title} />}</span>
          <span className="spine-number" aria-hidden="true">{number}</span>
          {author && <span className="spine-author" aria-hidden="true">{author.map((word) => <span key={word}>{word}</span>)}</span>}
          <span className="spine-art" aria-hidden="true"><img src={coverUrl!} alt="" draggable={false} /></span>
        </>
      ) : (
        <>
          <span className="spine-number" aria-hidden="true">{pad(number)}</span>
          <span className="spine-title" aria-hidden="true"><SeriesTitle title={series.title} /></span>
        </>
      )}
      {/* Reading state, kept discreet: a hairline at the foot of the spine and a small check. */}
      {(finished || showRead) && (
        <span className={`spine-status${finished ? ' is-finished' : ''}`} aria-hidden="true">
          {finished
            ? <span className="spine-check">&#10003;</span>
            : <span className="spine-read" style={cssVars({ '--read': `${percent}%` })} />}
        </span>
      )}
      {inProgress && <span className="ribbon" />}
      {hasNew && <span className="spine-new" aria-hidden="true" />}
      {out && (
        <span className="detail-cover" aria-hidden="true">
          {coverUrl
            ? <img className="cover-art" src={coverUrl} alt="" draggable={false} />
            : <span className="detail-cover-blank"><SeriesTitle title={series.title} /><b>{number}</b></span>}
        </span>
      )}
    </button>
  )
}

interface ShelfProps {
  series: Series
  volumes: Volume[]
  chosen: number
  light: boolean
  onChoose(volume: number): void
  /** An image file dropped on the chosen volume becomes its cover. */
  onDropCover?(file: File): void
}

export function VolumeShelf({ series, volumes, chosen, light, onChoose, onDropCover }: ShelfProps) {
  const { library } = useLibrary()
  const scroller = useRef<HTMLDivElement>(null)
  const read = readSet(library, series.id)
  const newChapters = new Set(series.newChapters ?? [])
  const progress = library.progress[series.id]

  // Long series scroll sideways: start with the chosen volume in the middle.
  useLayoutEffect(() => {
    const box = scroller.current
    const book = box?.querySelector<HTMLElement>('.spine.is-out')
    if (box && book) box.scrollLeft = book.offsetLeft + book.offsetWidth / 2 - box.clientWidth / 2
    // Only on arrival: later choices are already on screen.
  }, [series.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const onDragOver = (event: DragEvent) => {
    if (!onDropCover || !event.dataTransfer.types.includes('Files') || !(event.target as Element).closest('.is-out')) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }
  const onDrop = (event: DragEvent) => {
    if (!onDropCover || !(event.target as Element).closest('.is-out')) return
    event.preventDefault()
    const file = event.dataTransfer.files[0]
    if (file) onDropCover(file)
  }

  return (
    <div className="shelf-scroll" tabIndex={0} aria-label="Volume shelf" ref={scroller} onDragOver={onDragOver} onDrop={onDrop}>
      <div className="shelf-books" id="shelf-books">
        {volumes.map((volume) => {
          const finished = isVolumeFinished(volume, read)
          return (
            <Spine
              key={volume.number} series={series} volume={volume} light={light} finished={finished}
              inProgress={!finished && !!progress && volume.chapters.some((chapter) => chapter.key === progress.chapterKey)}
              hasNew={volume.chapters.some((chapter) => newChapters.has(chapter.key))}
              readCount={volume.chapters.filter((chapter) => read.has(chapter.key)).length}
              out={volume.number === chosen} onChoose={() => onChoose(volume.number)}
            />
          )
        })}
      </div>
    </div>
  )
}
