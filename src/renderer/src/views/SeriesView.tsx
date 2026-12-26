import { useEffect, useState } from 'react'
import { isNovel } from '../../../shared/kinds'
import { newCount } from '../../../shared/news'
import { isOfText } from '../../../shared/novel'
import { inSentence, nextUp, nextUpWords, type NextUp } from '../../../shared/next-up'
import { chapterRangeLabel, type Volume } from '../../../shared/volumes'
import type { Series } from '../../../shared/types'
import { UPSCALED_VARIANT_NAME } from '../../../shared/variants'
import { wayBack } from '../../../shared/way-back'
import { presentError } from '../../../shared/errors'
import { useMarking } from '../library/chapter-marks'
import { KindPicker } from '../library/KindPicker'
import { partName, sizeOfWork } from '../library/work-facts'
import { hasBackend, isVolumeFinished, readSet, useLibrary, volumesOf } from '../state/library'
import { useUpscaling } from '../state/upscaling'
import { useNav } from '../state/nav'
import { sourceName, useSourceList } from '../state/sources'
import { useSharpCovers } from '../state/sharp-covers'
import { readRoute, useWebRefresh } from '../state/web-library'
import { useVolumeCover } from '../pdf/thumbnails'
import { friendlyMessage } from '../pdf/sources'
import { queueMetadataScan } from '../pdf/metadataScanner'
import { SeriesTitle } from '../components/common'
import { Glow } from '../components/Glow'
import { SeriesSettingsDialog } from '../components/Dialogs'
import type { MenuItem } from '../components/menu-item'
import { MenuButton } from '../components/MenuButton'
import { MissingFolder } from '../components/MissingFolder'
import { NamesBook } from '../components/NamesBook'
import { showNotice } from '../components/Notices'
import { SeriesAbout } from '../components/SeriesAbout'
import { VolumeChapters } from '../components/VolumeChapters'
import { VolumeShelf } from '../components/VolumeShelf'
import { NovelWork } from '../novel/NovelWork'
import { WayBackButton } from '../reader/WayBackButton'

/** The volume to choose on arrival: where reading goes on, else the first unfinished one. */
function startVolume(volumes: Volume[], next: NextUp | null, read: Set<string>): Volume | undefined {
  return volumes.find((volume) => next && next.step !== 'start' && volume.chapters.includes(next.chapter))
    ?? volumes.find((volume) => !isVolumeFinished(volume, read)) ?? volumes[0]
}

/** What the white button does: go on where reading stopped, or begin with the part of the shelf that was chosen. */
function readAction(series: Series, volume: Volume, here: NextUp | null, read: ReadonlySet<string>): NextUp & { words: string } {
  if (here) return { ...here, words: here.step === 'resume' ? 'Resume' : nextUpWords(here) }
  const chapter = volume.chapters.find(({ key }) => !read.has(key)) ?? volume.chapters[0]
  const start: NextUp = { chapter, page: 1, variant: null, step: 'start' }
  const { long } = partName(series, volume)
  const whole = chapter === volume.chapters[0] && long.startsWith('Volume')
  return { ...start, words: whole ? `Read ${long.toLowerCase()}` : chapter === series.chapters[0] ? 'Start reading' : nextUpWords(start) }
}

/** One series: its shelf, and the chapters of the chosen volume. */
export function SeriesView({ seriesId, volumeNumber, nextThen }: { seriesId: string; volumeNumber?: number; nextThen?: string }) {
  const { library, checkFiles } = useLibrary()
  const series = library.series.find((entry) => entry.id === seriesId)
  const folders = series && !series.web && hasBackend() ? [series.rootPath, ...(series.folders ?? [])].join('|') : ''
  useEffect(() => {
    if (!folders) return
    void checkFiles(seriesId)
    for (const folder of folders.split('|')) window.mangaShelf.lookIntoFolder(folder)
  }, [folders, seriesId, checkFiles])
  if (!series) return <p className="micro">This series is no longer in your library.</p>
  // A work made of text has a page of its own.
  if (isOfText(series)) return <NovelWork seriesId={series.id} />
  return <SeriesPage series={series} volumeNumber={volumeNumber} nextThen={nextThen} />
}

function SeriesPage({ series, volumeNumber, nextThen }: { series: Series; volumeNumber?: number; nextThen?: string }) {
  const { library, setChapterMeta, setCustomCover, missingSeries } = useLibrary()
  const { startChapter, startMany } = useUpscaling()
  const { navigate, replace, home } = useNav()
  const [settings, setSettings] = useState(false)
  const [error, setError] = useState('')
  const volumes = volumesOf(series)
  const read = readSet(library, series.id)
  const place = library.progress[series.id]
  const next = nextUp(series, place, read)
  /** Another place where they have read. */
  const other = place?.other ? wayBack(series, place.other, read) : null
  const hasMoved = nextThen !== undefined && !!next && next.chapter.key !== nextThen
  const volume = volumes.find((entry) => entry.number === volumeNumber && (!hasMoved || entry.chapters.includes(next.chapter))) ?? startVolume(volumes, next, read)
  const cover = useVolumeCover(series, volume)
  const mark = useMarking(series.id)
  /** A novel scanned as pictures is read like any other book of pages, but nothing made for manga is offered for it. */
  const novel = isNovel(series)

  // Fill in page counts and wide pages for this volume in the background (deduped, pauses while pages render).
  useEffect(() => {
    if (volume) queueMetadataScan(series, volume.chapters, (chapterKey, variant, meta) => setChapterMeta(series.id, chapterKey, variant, meta))
  }, [series, volume?.number, setChapterMeta]) // eslint-disable-line react-hooks/exhaustive-deps

  // A work read from a site: see whether it has new chapters.
  const refreshWeb = useWebRefresh()
  useEffect(() => { void refreshWeb(series) }, [series.id, refreshWeb]) // eslint-disable-line react-hooks/exhaustive-deps
  const { sources } = useSourceList()

  const sharpening = useSharpCovers(series, volume?.number ?? 1)
  const fresh = newCount(series)
  /** What comes next, when that is in the chosen volume. */
  const here = next && next.step !== 'start' && volume?.chapters.includes(next.chapter) ? next : null
  /** The white button leads to where reading stopped, unless another volume is chosen: then this one does. */
  const back = here || !place ? other : wayBack(series, place, read)
  const action = volume && readAction(series, volume, here, read)
  const part = volume && partName(series, volume)
  const partRead = !!volume && isVolumeFinished(volume, read)

  /** Remember the volume on this history entry, so Back from the reader lands on it, unless reading has gone on into another one. */
  const choose = (number: number) => { setError(''); replace({ name: 'shelf', seriesId: series.id, volume: number }) }
  const openChapter = (chapterKey: string, page: number, variant: string | null, focusKey: string, share?: number) => {
    if (volume) replace({ name: 'shelf', seriesId: series.id, volume: volume.number, next: next?.chapter.key })
    navigate(readRoute(series, chapterKey, page, variant, share), { focusKey })
  }

  const guard = async (work: () => Promise<void>, describe: (cause: unknown) => string) => {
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
    else showNotice('Every chapter here already has an upscaled edition.')
  }, friendlyMessage)
  const upscales = !series.web && !novel
  /** What can be done with the chosen part of the shelf. */
  const partEntries = ({ number, chapters }: Volume): MenuItem[] => [
    { label: 'Choose cover image…', run: () => void chooseCover() },
    ...(series.customCovers?.[String(number)] ? [{ label: series.web ? 'Use the site’s cover' : 'Use page 1', run: () => setCustomCover(series.id, number, null) }] : []),
    { testId: 'mark-volume', label: `Mark ${inSentence(part!.long)} as ${partRead ? 'unread' : 'read'}`, run: () => mark(chapters.map((chapter) => chapter.key), !partRead) },
    ...(upscales ? [{ testId: 'upscale-volume', label: part!.long.startsWith('Volume') ? 'Upscale whole volume (slow)' : 'Upscale these chapters (slow)', run: () => void upscaleVolume() }] : [])
  ]

  return (
    <div className="series-page">
      <Glow image={cover} />
      <div className="series-head">
        <div className="series-name">
          <h1 className="section-title" id="shelf-title"><SeriesTitle title={series.title} /></h1>
          <div className="series-facts">
            <KindPicker series={series} />
            <p className="series-meta" id="shelf-count">
              {sizeOfWork(series)}
              {fresh > 0 && <span className="shelf-new-count" data-testid="shelf-new-count"> &#183; {fresh} new</span>}
              {series.web && sources.length > 0 && <span data-testid="series-site"> &#183; read from <bdi>{sourceName(sources, series.web.sourceId)}</bdi></span>}
              {sharpening && <span role="status" data-testid="sharpening"> &#183; getting full-size covers, {sharpening.done} of {sharpening.total}</span>}
            </p>
          </div>
        </div>
        <div className="detail-actions">
          {action && (
            <button type="button" className="button" id="read" data-focus-key="read" onClick={() => openChapter(action.chapter.key, action.page, action.variant, 'read')}>
              {action.words} <span aria-hidden="true">&#8594;</span>
            </button>
          )}
          {back && <WayBackButton words={back.words} className="reader-control" onBack={() => openChapter(back.chapterKey, back.page, back.variant, 'way-back', back.share)} />}
          {series.web && (
            <button type="button" className="reader-control" data-focus-key="site-page" onClick={() => navigate({ name: 'source-manga', sourceId: series.web!.sourceId, url: series.web!.url })}>Site page</button>
          )}
          <button type="button" className="reader-control" onClick={() => setSettings(true)} data-focus-key="series-settings">Series settings</button>
          {hasBackend() && volume && (
            <MenuButton
              id="detail-more" focusKey="detail-more" label={part!.long} items={partEntries(volume)}
            >{part!.long}</MenuButton>
          )}
        </div>
      </div>
      {missingSeries.has(series.id) && <MissingFolder series={series} />}
      {volume ? (
        <>
          <VolumeShelf
            series={series} volumes={volumes} chosen={volume.number} onChoose={choose}
            here={next && next.step !== 'start' && next.step !== 'done' ? volumes.find((entry) => entry.chapters.includes(next.chapter))?.number ?? null : null}
            onDropCover={hasBackend() ? (file) => void applyCover(window.mangaShelf.pathForFile(file)) : undefined}
          />
          {error && <p className="dialog-error" role="alert" data-testid="upscale-error">{error}</p>}
          <div className="volume-head">
            <h2 id="detail-title">{part!.long}</h2>
            {part!.long !== chapterRangeLabel(volume) && <span id="detail-sub">{chapterRangeLabel(volume)}</span>}
            <span className="volume-read">{volume.chapters.filter((chapter) => read.has(chapter.key)).length} of {volume.chapters.length} read</span>
          </div>
          <VolumeChapters series={series} volume={volume} next={here?.step === 'done' ? null : here} left={other} upscaling={!novel} openChapter={openChapter} upscaleChapter={upscaleChapter} />
        </>
      ) : <p className="micro">This series has no chapters yet.</p>}
      {series.anilist && !novel && <SeriesAbout info={series.anilist} />}
      <NamesBook work={series.title} />
      <SeriesSettingsDialog series={series} open={settings} onClose={() => setSettings(false)} onRemoved={home} />
    </div>
  )
}
