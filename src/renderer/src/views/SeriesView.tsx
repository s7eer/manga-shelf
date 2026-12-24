import { useEffect, useRef, useState } from 'react'
import { chapterRangeLabel, type Volume } from '../../../shared/volumes'
import type { Progress, Series } from '../../../shared/types'
import { UPSCALED_VARIANT_NAME } from '../../../shared/variants'
import { presentError } from '../../../shared/errors'
import { hasBackend, isVolumeFinished, readSet, useLibrary, volumesOf } from '../state/library'
import { useUpscaling } from '../state/upscaling'
import { useNav } from '../state/nav'
import { sourceName, useSourceList } from '../state/sources'
import { useSharpCovers } from '../state/sharp-covers'
import { readRoute, useWebRefresh } from '../state/web-library'
import { useVolumeCover } from '../pdf/thumbnails'
import { friendlyMessage } from '../pdf/sources'
import { queueMetadataScan } from '../pdf/metadataScanner'
import { plural, SeriesTitle } from '../components/common'
import { Glow } from '../components/Glow'
import { SeriesSettingsDialog } from '../components/Dialogs'
import { MissingFolder } from '../components/MissingFolder'
import { showNotice } from '../components/Notices'
import { SeriesAbout } from '../components/SeriesAbout'
import { VolumeChapters } from '../components/VolumeChapters'
import { VolumeShelf } from '../components/VolumeShelf'
import { NovelWork } from '../novel/NovelWork'

/** The volume to choose on arrival: where reading stopped, else the first unfinished one. */
function startVolume(volumes: Volume[], progress: Progress | undefined, read: Set<string>): Volume | undefined {
  return volumes.find((volume) => progress && volume.chapters.some((chapter) => chapter.key === progress.chapterKey))
    ?? volumes.find((volume) => !isVolumeFinished(volume, read)) ?? volumes[0]
}

/** One series: its shelf, and the chapters of the chosen volume. */
export function SeriesView({ seriesId, volumeNumber }: { seriesId: string; volumeNumber?: number }) {
  const { library } = useLibrary()
  const series = library.series.find((entry) => entry.id === seriesId)
  if (!series) return <p className="micro">This series is no longer in your library.</p>
  // A work made of text has a page of its own.
  if (series.chapters.some((chapter) => chapter.kind === 'text')) return <NovelWork seriesId={series.id} />
  return <SeriesPage series={series} volumeNumber={volumeNumber} />
}

function SeriesPage({ series, volumeNumber }: { series: Series; volumeNumber?: number }) {
  const { library, setChapterMeta, setCustomCover, missingSeries } = useLibrary()
  const { startChapter, startMany } = useUpscaling()
  const { navigate, replace, home } = useNav()
  const [settings, setSettings] = useState(false)
  const [error, setError] = useState('')
  const menu = useRef<HTMLDetailsElement>(null)
  const volumes = volumesOf(series)
  const read = readSet(library, series.id)
  const progress = library.progress[series.id]
  const volume = volumes.find((entry) => entry.number === volumeNumber) ?? startVolume(volumes, progress, read)
  const cover = useVolumeCover(series, volume)

  // Fill in page counts and wide pages for this volume in the background (deduped, pauses while pages render).
  useEffect(() => {
    if (volume) queueMetadataScan(series, volume.chapters, (chapterKey, variant, meta) => setChapterMeta(series.id, chapterKey, variant, meta))
  }, [series, volume?.number, setChapterMeta]) // eslint-disable-line react-hooks/exhaustive-deps

  // A work read from a site: see whether it has new chapters.
  const refreshWeb = useWebRefresh()
  useEffect(() => { void refreshWeb(series) }, [series.id, refreshWeb]) // eslint-disable-line react-hooks/exhaustive-deps
  const { sources } = useSourceList()

  const sharpening = useSharpCovers(series, volume?.number ?? 1)
  const newCount = series.newChapters?.length ?? 0
  const bookmark = volume && progress && volume.chapters.some((chapter) => chapter.key === progress.chapterKey) ? progress : null

  /** Remember the volume on this history entry, so Back from the reader lands on it. */
  const choose = (number: number) => { setError(''); replace({ name: 'shelf', seriesId: series.id, volume: number }) }
  const openChapter = (chapterKey: string, page: number, variant: string | null, focusKey: string) => {
    if (volume) replace({ name: 'shelf', seriesId: series.id, volume: volume.number })
    navigate(readRoute(series, chapterKey, page, variant), { focusKey })
  }

  const guard = async (work: () => Promise<void>, describe: (cause: unknown) => string) => {
    menu.current?.removeAttribute('open')
    setError('')
    try { await work() } catch (cause) { setError(describe(cause)) }
  }
  const coverMessage = (cause: unknown) => presentError(cause).message
  const applyCover = (path: string) => guard(async () => {
    if (volume) setCustomCover(series.id, volume.number, await window.mangaShelf.importCover(series.id, volume.number, path))
  }, coverMessage)
  const chooseCover = () => guard(async () => {
    const path = await window.mangaShelf.pickCoverImage()
    if (path) await applyCover(path)
  }, coverMessage)
  const upscaleChapter = (chapterKey: string) => guard(async () => {
    const job = await startChapter(series.id, chapterKey)
    showNotice(`Upscaling queued: ${job.chapterLabel}`)
  }, friendlyMessage)
  const upscaleVolume = () => guard(async () => {
    const todo = (volume?.chapters ?? [])
      .filter((chapter) => !chapter.variants.some((variant) => variant.name === UPSCALED_VARIANT_NAME))
      .map((chapter) => chapter.key)
    if (todo.length) await startMany(series.id, todo)
    else showNotice('Every chapter in this volume already has an upscaled edition.')
  }, friendlyMessage)

  return (
    <div className="series-page">
      <Glow image={cover} />
      <div className="series-head">
        <div className="series-name">
          <h1 className="section-title" id="shelf-title"><SeriesTitle title={series.title} /></h1>
          <p className="series-meta" id="shelf-count">
            {plural(volumes.length, 'volume')} &#183; {plural(series.chapters.length, 'chapter')}
            {newCount > 0 && <span className="shelf-new-count" data-testid="shelf-new-count"> &#183; {newCount} new</span>}
            {series.web && sources.length > 0 && <span data-testid="series-site"> &#183; read from <bdi>{sourceName(sources, series.web.sourceId)}</bdi></span>}
            {sharpening && <span role="status" data-testid="sharpening"> &#183; getting full-size covers, {sharpening.done} of {sharpening.total}</span>}
          </p>
        </div>
        <div className="detail-actions">
          {volume && (
            <button
              type="button" className="button" id="read" data-focus-key="read"
              onClick={() => bookmark
                ? openChapter(bookmark.chapterKey, bookmark.page, bookmark.variant, 'read')
                : openChapter(volume.chapters[0].key, 1, null, 'read')}
            >
              {bookmark ? 'Resume' : `Read volume ${volume.number}`} <span aria-hidden="true">&#8594;</span>
            </button>
          )}
          {series.web && (
            <button type="button" className="reader-control" data-focus-key="site-page" onClick={() => navigate({ name: 'source-manga', sourceId: series.web!.sourceId, url: series.web!.url })}>Site page</button>
          )}
          <button type="button" className="reader-control" onClick={() => setSettings(true)} data-focus-key="series-settings">Series settings</button>
          {hasBackend() && volume && (
            <details className="more-menu" id="detail-more" ref={menu}>
              <summary className="reader-control" data-focus-key="detail-more">Volume {volume.number}</summary>
              <div className="more-items">
                <button type="button" className="reader-control" onClick={() => void chooseCover()}>Choose cover image&#8230;</button>
                {series.customCovers?.[String(volume.number)] && (
                  <button type="button" className="reader-control" onClick={() => { menu.current?.removeAttribute('open'); setCustomCover(series.id, volume.number, null) }}>{series.web ? 'Use the site’s cover' : 'Use page 1'}</button>
                )}
                {!series.web && <>
                <button type="button" className="reader-control" id="upscale-volume" onClick={() => void upscaleVolume()} title="Upscale every chapter in this volume into a separate edition">
                  Upscale whole volume (slow)
                </button>
                <p className="more-note">Makes a separate upscaled copy that takes minutes per chapter. For sharper pages right away, turn on Enhance in the reader.</p>
                </>}
              </div>
            </details>
          )}
        </div>
      </div>
      {missingSeries.has(series.id) && <MissingFolder series={series} />}
      {volume ? (
        <>
          <VolumeShelf
            series={series} volumes={volumes} chosen={volume.number} onChoose={choose}
            onDropCover={hasBackend() ? (file) => void applyCover(window.mangaShelf.pathForFile(file)) : undefined}
          />
          {error && <p className="dialog-error" role="alert" data-testid="upscale-error">{error}</p>}
          <div className="volume-head">
            <h2 id="detail-title">Volume {volume.number}</h2>
            <span id="detail-sub">{chapterRangeLabel(volume)}</span>
            <span className="volume-read">{volume.chapters.filter((chapter) => read.has(chapter.key)).length} of {volume.chapters.length} read</span>
          </div>
          <VolumeChapters series={series} volume={volume} bookmark={bookmark} openChapter={openChapter} upscaleChapter={upscaleChapter} />
        </>
      ) : <p className="micro">This series has no chapters yet.</p>}
      {series.anilist && <SeriesAbout info={series.anilist} />}
      <SeriesSettingsDialog series={series} open={settings} onClose={() => setSettings(false)} onRemoved={home} />
    </div>
  )
}
