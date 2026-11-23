import { useLayoutEffect, useRef, useState } from 'react'
import type { Series } from '../../../shared/types'
import type { Volume } from '../../../shared/volumes'
import { isVolumeFinished, readSet, useLibrary, volumesOf } from '../state/library'
import { useNav } from '../state/nav'
import { useVolumeCover } from '../pdf/thumbnails'
import { cssVars, pad, plural, SeriesTitle } from '../components/common'
import { SeriesSettingsDialog } from '../components/Dialogs'
import { MissingFolder } from '../components/MissingFolder'
import { knownSpineStyle } from '../../../shared/known-series'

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

function Spine({ series, volume, light, finished, inProgress, hasNew, readCount }: { series: Series; volume: Volume; light: boolean; finished: boolean; inProgress: boolean; hasNew: boolean; readCount: number }) {
  const { navigate } = useNav()
  const ref = useRef<HTMLButtonElement>(null)
  // Prefetch the volume cover while the spine is visible, so the detail view opens with it.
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
  return (
    <button
      ref={ref}
      type="button"
      className={classes.join(' ')}
      aria-label={`Volume ${number}${finished ? ', finished' : inProgress ? ', in progress' : ''}${hasNew ? ', new chapters' : ''}${showRead ? `, ${readCount} of ${total} chapters read` : ''}`}
      data-focus-key={`spine-${number}`}
      onClick={(event) => navigate(
        { name: 'detail', seriesId: series.id, volume: number },
        { source: event.currentTarget.getBoundingClientRect(), focusKey: `spine-${number}` }
      )}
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
    </button>
  )
}

export function ShelfView({ seriesId, shelfX }: { seriesId: string; shelfX?: number }) {
  const { library, missingSeries } = useLibrary()
  const { home } = useNav()
  const [settings, setSettings] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const index = library.series.findIndex((s) => s.id === seriesId)
  const series = library.series[index]

  useLayoutEffect(() => {
    if (scrollRef.current && shelfX) scrollRef.current.scrollLeft = shelfX
  }, [shelfX])

  if (!series) return <p className="micro">This series is no longer in your library.</p>

  const volumes = volumesOf(series)
  const read = readSet(library, series.id)
  const newChapters = new Set(series.newChapters ?? [])
  const progress = library.progress[series.id]
  const light = index % 2 === 0
  const missing = missingSeries.has(series.id)

  return (
    <>
      <div className="shelf-head">
        <p className="eyebrow">Bookshelf</p>
        <h1 className="section-title" id="shelf-title"><SeriesTitle title={series.title} /></h1>
        <div className="shelf-toolbar">
          <span id="shelf-count">
            {plural(volumes.length, 'volume')} &#183; {plural(series.chapters.length, 'chapter')}
            {newChapters.size > 0 && <span className="shelf-new-count" data-testid="shelf-new-count"> &#183; {newChapters.size} new</span>}
          </span>
          <div className="shelf-tools">
            <div className="legend">
              <span><b aria-hidden="true">&#10003;</b> Finished</span>
              <span><b className="accent" aria-hidden="true">&#9873;</b> In progress</span>
            </div>
            <button type="button" className="reader-control small" onClick={() => setSettings(true)} data-focus-key="series-settings">
              Series settings
            </button>
          </div>
        </div>
      </div>
      {missing && <MissingFolder series={series} />}
      <div className="shelf-frame">
        <div className="shelf-scroll" tabIndex={0} aria-label="Volume shelf" ref={scrollRef}>
          <div className="shelf-room">
            <div className="shelf-books" id="shelf-books">
              {volumes.map((volume) => {
                const finished = isVolumeFinished(volume, read)
                const inProgress = !finished && !!progress && volume.chapters.some((c) => c.key === progress.chapterKey)
                const readCount = volume.chapters.filter((c) => read.has(c.key)).length
                const hasNew = volume.chapters.some((c) => newChapters.has(c.key))
                return <Spine key={volume.number} series={series} volume={volume} light={light} finished={finished} inProgress={inProgress} hasNew={hasNew} readCount={readCount} />
              })}
            </div>
            <div className="shelf-plank" />
          </div>
        </div>
      </div>
      <SeriesSettingsDialog series={series} open={settings} onClose={() => setSettings(false)} onRemoved={home} />
    </>
  )
}
