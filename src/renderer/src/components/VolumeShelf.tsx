/** The shelf of a work: the whole cover of every volume on one floor, the chosen one large, and the red line where its reader is. */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from 'react'
import { IMAGE_FILE } from '../../../shared/scan-rules'
import type { Series } from '../../../shared/types'
import type { Volume } from '../../../shared/volumes'
import { partName } from '../library/work-facts'
import { coverAddress, useVolumeCover } from '../pdf/thumbnails'
import { isVolumeFinished, readSet, useLibrary } from '../state/library'
import { scrollBehavior } from '../state/motion'
import { CutNumber } from '../strips/CutNumber'
import { RedLine } from '../strips/RedLine'
import type { Room } from '../strips/strip-rows'
import { digitsAmong, printedOn, type PrintedNumber } from '../volumes/printed-number'
import { isOnDisk, knownShape, learnLater, learnShapes, noteShape } from '../volumes/cover-shapes'
import { shelfHeight, shelfPage, shelfPlan, shelfStart, shelfWidth, usualShape, type PlannedBook } from '../volumes/shelf-plan'
import { outOf } from '../volumes/WorkHead'
import { cssVars } from './common'
import { useDragScroll } from './shelf-motion'

/** The name of a volume and the space under it, over its cover. */
const LABEL = 30
/** So many covers to each side can be in sight when the page opens, and so long it waits for their shapes. */
const SIDE = 14, PATIENCE_MS = 160

interface BookProps {
  series: Series
  volume: Volume
  place: PlannedBook
  finished: boolean
  isHere: boolean
  hasNew: boolean
  readCount: number
  chosen: boolean
  /** What stands on it where it has no cover of its own, and how large next to its width. */
  printed: PrintedNumber | null
  digits: number
  onChoose(volume: number): void
  /** A cover has come that was set by hand a moment ago. */
  onShape(volume: number): void
}

const Book = memo(function Book({ series, volume, place, finished, isHere, hasNew, readCount, chosen, printed, digits, onChoose, onShape }: BookProps) {
  const ref = useRef<HTMLButtonElement>(null)
  const address = useVolumeCover(series, volume, ref), [broken, setBroken] = useState<string | null>(null), coverUrl = address === broken ? null : address
  /** A picture that comes from a site and is not here yet: its number stands there meanwhile. */
  const [here, setHere] = useState<string | null>(null), isAway = !!coverUrl && !isOnDisk(coverUrl) && here !== coverUrl
  const { number } = volume
  const name = partName(series, volume), total = volume.chapters.length
  const isOwn = !!series.customCovers?.[String(number)] && !!coverUrl
  // A site has one picture for the whole work. It stands on the chosen part; the others show it through their number.
  const through = !isOwn && !!series.web && !chosen
  const plain = printed ? <PartNumber printed={printed} src={through ? coverUrl : null} size={place.wide * digits} /> : <span className="volume-blank" dir="auto">{volume.chapters[0].label}</span>
  const classes = ['book', 'volume']
  if (isOwn) classes.push('has-art')
  if (finished) classes.push('finished')
  if (hasNew) classes.push('has-new')
  if (chosen) classes.push('is-chosen')
  return (
    <button
      ref={ref} type="button" className={classes.join(' ')} data-focus-key={`volume-${number}`} tabIndex={chosen ? 0 : -1}
      style={{ left: place.left, width: place.wide }}
      aria-pressed={chosen}
      aria-label={`${name.long}${finished ? ', finished' : isHere ? ', in progress' : ''}${hasNew ? ', new chapters' : ''}${readCount && readCount < total ? `, ${readCount} of ${total} chapters read` : ''}`}
      onClick={() => onChoose(number)}
    >
      <span className="volume-label" aria-hidden="true">{name.short}{finished && <i className="volume-check">&#10003;</i>}{hasNew && <i className="volume-new" />}</span>
      <span className="volume-cover" aria-hidden="true" style={{ height: place.high }}>
        {through ? plain
          : <>
            {(!coverUrl || isAway) && <span className={`volume-under${coverUrl ? ' is-late' : ''}`}>{plain}</span>}
            {coverUrl && <img key={coverUrl} className="cover-art" src={coverUrl} alt="" draggable={false} decoding="async" loading={chosen ? 'eager' : 'lazy'}
              onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) => { noteShape(coverUrl, naturalWidth, naturalHeight); onShape(number); setHere(coverUrl) }} onError={() => setBroken(coverUrl)} />}
          </>}
      </span>
    </button>
  )
})

/** Where a part of the work has no cover of its own: one looks through its number into the picture of the work. */
const PartNumber = ({ printed: { large, small }, src, size }: { printed: PrintedNumber; src: string | null; size: number }) => (
  <span className="volume-part"><CutNumber text={large} size={size} src={src} />{small && <small>{small}</small>}</span>
)

interface ShelfProps {
  series: Series
  volumes: Volume[]
  chosen: number
  /** The index of the volume its reader is in; the number of volumes = behind all of them, null = nothing was read. */
  here: number | null
  room: Room
  /** How often a cover was set by hand since the page is open. Its place takes the shape of the new one then. */
  coversSet: number
  onChoose(volume: number): void
  /** An image file dropped on the chosen volume becomes its cover. */
  onDropCover?(file: File): void
}

export function VolumeShelf({ series, volumes, chosen, here, room, coversSet, onChoose, onDropCover }: ShelfProps) {
  const { library } = useLibrary()
  const scroller = useRef<HTMLDivElement>(null)
  const drag = useDragScroll(scroller)
  const read = readSet(library, series.id)
  const newChapters = new Set(series.newChapters ?? [])

  // Every place on the shelf is known before a picture is there, and stays while the page is open: only a cover that somebody sets changes it.
  const places = useRef(new Map<string, number>())
  const [turn, again] = useState(0)
  const waitsFor = useRef<number | null>(null)
  const addresses = useMemo(() => volumes.map((volume) => coverAddress(series, volume)), [series, volumes])
  const shapes = useMemo(() => {
    const seen = addresses.map(knownShape), usual = usualShape(seen)
    return volumes.map(({ number }, i) => {
      const key = `${series.id} ${number}`
      const shape = places.current.get(key) ?? seen[i] ?? usual
      places.current.set(key, shape)
      return shape
    })
  }, [addresses, turn]) // eslint-disable-line react-hooks/exhaustive-deps
  const onShape = useCallback((number: number) => {
    if (waitsFor.current !== number) return
    waitsFor.current = null
    places.current.delete(`${series.id} ${number}`)
    again((count) => count + 1)
  }, [series.id])
  useEffect(() => { if (coversSet) waitsFor.current = chosen }, [coversSet]) // eslint-disable-line react-hooks/exhaustive-deps

  const printed = useMemo(() => volumes.map((volume) => printedOn(series, volume)), [series, volumes]), digits = useMemo(() => digitsAmong(printed.flatMap((one) => one?.large ?? [])), [printed])

  const at = Math.max(0, volumes.findIndex((volume) => volume.number === chosen))
  // Covers that were never seen say their shape first. The shelf comes a moment later then, and stands still from there on.
  const inSight = addresses.slice(Math.max(0, at - SIDE), at + SIDE + 1)
  const [waits, setWaits] = useState(() => inSight.some((address) => isOnDisk(address) && knownShape(address) === null))
  useLayoutEffect(() => {
    if (!waits) return void learnLater(addresses)
    let gone = false
    const stand = () => { if (gone) return; gone = true; places.current.clear(); again((count) => count + 1); setWaits(false); void learnLater(addresses) }
    const late = window.setTimeout(stand, PATIENCE_MS)
    void learnShapes(inSight).then(stand)
    return () => { gone = true; window.clearTimeout(late) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const high = shelfHeight({ wide: window.innerWidth, high: room.high }), out = outOf(window.innerWidth), view = room.wide - out
  const plan = useMemo(() => shelfPlan(shapes, at, here, high), [shapes, at, here, high])

  /** Whether there are volumes beyond each edge. */
  const [more, setMore] = useState({ before: false, after: false })
  const look = useCallback(() => {
    const box = scroller.current
    if (!box) return
    const now = { before: box.scrollLeft > 4, after: box.scrollLeft + view < plan.wide - 4 }
    setMore((old) => (old.before === now.before && old.after === now.after ? old : now))
  }, [plan.wide, view])
  // The chosen volume stands a third of the way in: at once when the page opens or the window changes, gliding when another one is chosen.
  const stood = useRef('')
  useLayoutEffect(() => {
    const box = scroller.current
    if (!box) return
    const standing = `${series.id} ${at}`, glides = !!stood.current && stood.current !== standing && stood.current.startsWith(series.id)
    stood.current = standing
    box.scrollTo({ left: shelfStart(plan, at, view), behavior: glides ? scrollBehavior() : 'instant' })
    look()
  }, [series.id, at, high, view, waits]) // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(look, [look])

  const page = (direction: 1 | -1) => {
    const box = scroller.current
    box?.scrollTo({ left: shelfPage(plan, box.scrollLeft, view, direction), behavior: scrollBehavior() })
  }
  const onKeyDown = (event: KeyboardEvent) => {
    const all = [...(scroller.current?.querySelectorAll<HTMLElement>('.volume') ?? [])], now = all.indexOf(document.activeElement as HTMLElement)
    if (now < 0 || event.altKey || event.ctrlKey || event.metaKey) return
    const to = { ArrowRight: now + 1, ArrowLeft: now - 1, Home: 0, End: all.length - 1 }[event.key]
    if (to === undefined) return
    event.preventDefault()
    const next = all[to]
    next?.focus({ preventScroll: true })
    next?.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: scrollBehavior() })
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
    <div className={`shelf${waits ? ' is-waiting' : ''}`} style={cssVars({ '--tall': `${high}px` })}>
      <div className="shelf-scroll" role="toolbar" aria-label="Volumes" ref={scroller} onScroll={look} onKeyDown={onKeyDown} onDragOver={onDragOver} onDrop={onDrop} {...drag}>
        <div className="shelf-books" id="shelf-books" style={{ width: shelfWidth(plan, view) + out, height: high + LABEL }}>
          {volumes.map((volume, index) => {
            const finished = isVolumeFinished(volume, read)
            return (
              <Book
                key={volume.number} series={series} volume={volume} place={plan.books[index]} finished={finished}
                isHere={!finished && index === here}
                hasNew={volume.chapters.some((chapter) => newChapters.has(chapter.key))}
                readCount={volume.chapters.filter((chapter) => read.has(chapter.key)).length}
                chosen={volume.number === chosen} printed={printed[index]} digits={printed[index] ? digits(printed[index].large) : 0} onChoose={onChoose} onShape={onShape}
              />
            )
          })}
          {plan.line !== null && <span className="shelf-here" style={{ left: plan.line }}><RedLine high={high} /></span>}
        </div>
      </div>
      {more.before && <button type="button" className="shelf-arrow is-before" aria-label="Earlier volumes" tabIndex={-1} onClick={() => page(-1)}><span aria-hidden="true">&#8592;</span></button>}
      {more.after && <button type="button" className="shelf-arrow is-after" aria-label="Later volumes" tabIndex={-1} onClick={() => page(1)}><span aria-hidden="true">&#8594;</span></button>}
    </div>
  )
}
