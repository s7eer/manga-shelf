import { useCallback, useEffect, useMemo, useState } from 'react'
import { isNovel, readsAsStrip } from '../../../shared/kinds'
import { isOfText } from '../../../shared/novel'
import { inSentence, nextUp, nextUpWords, pageWords, type NextUp } from '../../../shared/next-up'
import { chapterRangeLabel, isVolumeFile, type Volume } from '../../../shared/volumes'
import type { Series } from '../../../shared/types'
import { UPSCALED_VARIANT_NAME } from '../../../shared/variants'
import { wayBack } from '../../../shared/way-back'
import { lookupTitle } from '../../../shared/web-series'
import { pageView } from '../../../shared/work-view'
import { presentError } from '../../../shared/errors'
import { AfterAnime } from '../anime/AfterAnime'
import { afterAnime, flagsFor, pictureOf } from '../anime/anime-marks'
import { useAnimeMarks, useFromTheStart } from '../anime/useAnimeMarks'
import { clamp, shortNumber } from '../home/day-page'
import { useMarking } from '../library/chapter-marks'
import { partName } from '../library/work-facts'
import { hasBackend, isVolumeFinished, readSet, useLibrary, volumesOf } from '../state/library'
import { useUpscaling } from '../state/upscaling'
import { useNav } from '../state/nav'
import { useSiteStory } from '../state/site-stories'
import { readRoute } from '../state/web-library'
import { friendlyMessage } from '../pdf/sources'
import { queueMetadataScan } from '../pdf/metadataScanner'
import { SeriesSettingsDialog } from '../components/Dialogs'
import { plural } from '../components/common'
import type { MenuItem } from '../components/menu-item'
import { MenuButton } from '../components/MenuButton'
import { MissingFolder } from '../components/MissingFolder'
import { NamesBook } from '../components/NamesBook'
import { showNotice } from '../components/Notices'
import { SeriesAbout } from '../components/SeriesAbout'
import { VolumeBookmarks } from '../components/VolumeBookmarks'
import { VolumeChapters } from '../components/VolumeChapters'
import { VolumeShelf } from '../components/VolumeShelf'
import { NovelWork } from '../novel/NovelWork'
import { WayBackButton } from '../reader/WayBackButton'
import { ChapterRuler } from '../strips/ChapterRuler'
import type { Room } from '../strips/strip-rows'
import { useRoom } from '../strips/useRoom'
import { arabicWords, chapterEntries, useSeriesEntries } from '../translation-files/menu'
import { DownloadMenu } from '../volumes/DownloadMenu'
import { Elsewhere } from '../volumes/Elsewhere'
import { OnlyCover } from '../volumes/OnlyCover'
import { RemindMe } from '../volumes/RemindMe'
import { rulerOf } from '../volumes/ruler-of'
import { cameWords } from '../volumes/work-facts-line'
import { WorkFacts } from '../volumes/WorkFacts'
import { WorkHead } from '../volumes/WorkHead'

/** The volume to choose on arrival: where reading goes on, else the first unfinished one. */
function startVolume(volumes: Volume[], next: NextUp | null, read: Set<string>): Volume | undefined {
  return volumes.find((volume) => next && next.step !== 'start' && volume.chapters.includes(next.chapter))
    ?? volumes.find((volume) => !isVolumeFinished(volume, read)) ?? volumes[0]
}

/** What the white button does: go on where reading stopped. Before the first page, and after the last one, it begins with the part of the shelf that is chosen. */
function readAction(series: Series, volume: Volume, next: NextUp | null, read: ReadonlySet<string>): NextUp & { words: string } {
  if (next && (next.step === 'resume' || next.step === 'next' || (next.step === 'done' && volume.chapters.includes(next.chapter)))) return { ...next, words: nextUpWords(next) }
  return beginning(series, volume, read)
}
/** The first chapter of a volume that was not read yet, or else its first one. */
function beginning(series: Series, volume: Volume, read: ReadonlySet<string>): NextUp & { words: string } {
  const chapter = volume.chapters.find(({ key }) => !read.has(key)) ?? volume.chapters[0]
  const start: NextUp = { chapter, page: 1, variant: null, step: 'start' }
  const { long } = partName(series, volume)
  const whole = chapter === volume.chapters[0] && long.startsWith('Volume') && (volume.chapters.length > 1 || isVolumeFile(chapter))
  return { ...start, words: whole ? `Read ${long.toLowerCase()}` : chapter === series.chapters[0] ? 'Start reading' : nextUpWords(start) }
}

/** Which volume the reader is in, for the red line: its index, the number of volumes once everything is read, null before the first page. */
function hereAt(volumes: readonly Volume[], next: NextUp | null): number | null {
  if (!next || next.step === 'start') return null
  return next.step === 'done' ? volumes.length : volumes.findIndex((volume) => volume.chapters.includes(next.chapter))
}

/** The one cover of a work stands as high as a shelf and more. */
const tallCover = ({ high }: Room): number => Math.round(clamp(300, high * 0.56, 640))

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
  // A work made of text has a page of its own. Another work is another page: nothing of the last one stays.
  if (isOfText(series)) return <NovelWork key={series.id} seriesId={series.id} />
  return <SeriesPage key={series.id} series={series} volumeNumber={volumeNumber} nextThen={nextThen} />
}

function SeriesPage({ series, volumeNumber, nextThen }: { series: Series; volumeNumber?: number; nextThen?: string }) {
  const { library, setChapterMeta, setCustomCover, missingSeries } = useLibrary()
  const { startChapter, startMany, busyFor } = useUpscaling()
  const { navigate, replace, home } = useNav()
  const [ref, room] = useRoom<HTMLDivElement>()
  const [settings, setSettings] = useState(false)
  const [error, setError] = useState('')
  const [coversSet, setCoversSet] = useState(0)
  const volumes = useMemo(() => volumesOf(series), [series])
  const read = useMemo(() => readSet(library, series.id), [library.read[series.id]]) // eslint-disable-line react-hooks/exhaustive-deps
  const place = library.progress[series.id]
  const next = useMemo(() => nextUp(series, place, read), [series, place, read])
  /** Another place where they have read. */
  const back = place?.other ? wayBack(series, place.other, read) : null
  const hasMoved = nextThen !== undefined && !!next && next.chapter.key !== nextThen
  const volume = volumes.find((entry) => entry.number === volumeNumber && (!hasMoved || entry.chapters.includes(next.chapter))) ?? startVolume(volumes, next, read)
  const mark = useMarking(series.id)
  /** A novel scanned as pictures is read like any other book of pages, but nothing made for manga is offered for it. */
  const novel = isNovel(series)
  const inSpreads = pageView(series.view, library.readerPrefs, readsAsStrip(series)).mode === 'spread'

  // Fill in page counts and wide pages for this volume in the background (deduped, pauses while pages render).
  useEffect(() => {
    if (!volume) return
    // The chapter that is read next is wanted first.
    const at = Math.max(0, next ? volume.chapters.indexOf(next.chapter) : 0)
    queueMetadataScan(series, [...volume.chapters.slice(at), ...volume.chapters.slice(0, at)], (chapterKey, variant, meta) => setChapterMeta(series.id, chapterKey, variant, meta), inSpreads)
  }, [series, volume?.number, inSpreads, setChapterMeta]) // eslint-disable-line react-hooks/exhaustive-deps

  // A work read from a site: see whether it has new chapters, and what its site says of it where AniList says nothing.
  const own = novel ? undefined : series.anilist, { story, waits } = useSiteStory(series, !own?.description)

  /** What comes next, when that is in the chosen volume. */
  const here = next && next.step !== 'start' && volume?.chapters.includes(next.chapter) ? next : null
  const action = volume && readAction(series, volume, next, read)
  const part = volume && partName(series, volume)
  const partRead = !!volume && isVolumeFinished(volume, read)
  const ruler = useMemo(() => rulerOf(series, volumes, next, read), [series, volumes, next, read])
  const anime = useAnimeMarks({ series }), flags = useMemo(() => flagsFor(ruler.keys, anime), [ruler, anime])
  /** Whoever has seen the anime goes on behind it. */
  const behind = useMemo(() => {
    const to = afterAnime(series.chapters.map(({ key: id, number }) => ({ id, number: Number.isFinite(number) ? number : null })), anime, !next || next.step === 'start' ? null : series.chapters.indexOf(next.chapter) - Number(next.step === 'next'))
    const chapter = to && series.chapters.find(({ key }) => key === to.id), number = chapter && shortNumber(chapter)
    return number ? { key: chapter.key, where: `chapter ${number}`, page: pictureOf(to!.page, chapter.pageCount ?? to!.page, new Set(chapter.widePages)) ?? 1 } : null
  }, [series, anime, next])
  const after = useFromTheStart(behind)

  /** Remember the volume on this history entry, so Back from the reader lands on it, unless reading has gone on into another one. */
  const choose = useCallback((number: number) => { setError(''); replace({ name: 'shelf', seriesId: series.id, volume: number }) }, [replace, series.id])
  const pick = useCallback((index: number) => choose(volumes[ruler.volumeAt(index)].number), [choose, volumes, ruler])
  const openChapter = (chapterKey: string, page: number, variant: string | null, focusKey: string, share?: number) => {
    if (volume) replace({ name: 'shelf', seriesId: series.id, volume: volume.number, next: next?.chapter.key })
    navigate(readRoute(series, chapterKey, page, variant, share), { focusKey })
  }

  const guard = async (work: () => Promise<void>, describe: (cause: unknown) => string) => {
    setError('')
    try { await work() } catch (cause) { setError(describe(cause)) }
  }
  const coverMessage = (cause: unknown) => presentError(cause).message
  const setCover = (number: number, name: string | null) => { setCustomCover(series.id, number, name); setCoversSet((count) => count + 1) }
  const applyCover = (path: string) => guard(async () => {
    if (volume) setCover(volume.number, await window.mangaShelf.importCover(series.id, volume.number, path))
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
  /** One part is no shelf: its cover stands beside the name. One file is no list of chapters either: the white button and the dots have all there is to it. */
  const [only] = volumes.length === 1 ? volumes : [], lone = only?.chapters.length === 1 && !only.chapters[0].variants.length ? only.chapters[0] : null
  const translations = useSeriesEntries(series)
  /** What can be done with the chosen part of the shelf. */
  const partEntries = (chosen: Volume): MenuItem[] => {
    const { number, chapters } = chosen, start = beginning(series, chosen, read)
    return [
      ...(start.chapter.key === action?.chapter.key ? [] : [{ testId: 'read-volume', label: start.words, run: () => openChapter(start.chapter.key, 1, null, 'detail-more') }]),
      { label: 'Choose cover image…', run: () => void chooseCover() },
      ...(series.customCovers?.[String(number)] ? [{ label: series.web ? 'Use the site’s cover' : 'Use page 1', run: () => setCover(number, null) }] : []),
      { testId: 'mark-volume', label: `Mark ${lone ? '' : `${inSentence(part!.long)} `}as ${partRead ? 'unread' : 'read'}`, run: () => mark(chapters.map((chapter) => chapter.key), !partRead) },
      ...(upscales ? [{ testId: 'upscale-volume', label: lone ? 'Upscale (slow)' : part!.long.startsWith('Volume') ? 'Upscale whole volume (slow)' : 'Upscale these chapters (slow)', run: () => void upscaleVolume() }] : [])
    ]
  }
  /** What can be done with the work, and is not needed every day. */
  const workEntries: MenuItem[] = [
    ...(series.web ? [{ testId: 'site-page', label: 'Site page', run: () => navigate({ name: 'source-manga', sourceId: series.web!.sourceId, url: series.web!.url }, { focusKey: 'work-more' }) }] : []),
    ...(!series.web && hasBackend() ? [{ testId: 'find-on-sites', label: 'Find on sites', run: () => navigate({ name: 'sources', find: lookupTitle(series) }, { focusKey: 'work-more' }) }] : []),
    ...translations, ...(lone ? chapterEntries(series, lone).filter(({ danger }) => danger) : []),
    { testId: 'series-settings', label: 'Series settings', run: () => setSettings(true) }
  ]
  const onDropCover = hasBackend() ? (file: File) => void applyCover(window.mangaShelf.pathForFile(file)) : undefined
  const pagesIn = ({ chapters }: Volume): string | null => (chapters.length === 1 && isVolumeFile(chapters[0]) && chapters[0].pageCount ? plural(chapters[0].pageCount, 'page') : null)
  /** What is in the chosen part, where its name does not say so. */
  const range = volume && (volume.chapters.every(isVolumeFile) ? pagesIn(volume) : part!.long === chapterRangeLabel(volume) ? null : chapterRangeLabel(volume))
  const lonePlace = lone && (busyFor(series.id, lone.key) ? 'Upscaling…' : here?.step === 'resume' ? pageWords(here) : lone.pageCount ? plural(lone.pageCount, 'page') : null)

  return (
    <div className="series-page">
      <div ref={ref} className="page-room" aria-hidden="true" />
      <WorkHead title={series.title} room={room} cover={only && <OnlyCover series={series} volume={only} onDropCover={onDropCover} />} tall={only && tallCover(room)}>
        <SeriesAbout text={own?.description ?? (story?.text || null)} info={own} waits={waits} wide={room.wide} />
        <WorkFacts series={series} near={volume?.number ?? 1} author={story?.author} place={lone && ([lonePlace, arabicWords(series, lone)].filter(Boolean).join(' · ') || null)} />
        <div className="work-does">
          {action && (
            <button type="button" className="button" id="read" data-focus-key="read" data-chapter={lone?.key} onClick={() => openChapter(action.chapter.key, action.page, action.variant, 'read')}>
              {action.words} <span aria-hidden="true">&#8594;</span>
            </button>
          )}
          {after && <AfterAnime where={after.where} wide={room.wide} onGo={() => openChapter(after.key, after.page, null, 'after-anime')} />}
          {back && <WayBackButton words={back.words} className="reader-control" onBack={() => openChapter(back.chapterKey, back.page, back.variant, 'way-back', back.share)} />}
          {!novel && <RemindMe series={series} />}
          {series.web && hasBackend() && <DownloadMenu series={series} next={next} read={read} />}
          <MenuButton id="work-more" focusKey="work-more" label={series.title} says="More" items={lone && hasBackend() ? [...partEntries(only), ...workEntries] : workEntries}><span className="more-dots" aria-hidden="true">&#183;&#183;&#183;</span></MenuButton>
        </div>
      </WorkHead>
      {missingSeries.has(series.id) && <MissingFolder series={series} />}
      {volume ? (
        <>
          {!only && <VolumeShelf series={series} volumes={volumes} chosen={volume.number} here={hereAt(volumes, next)} room={room} coversSet={coversSet} onChoose={choose} onDropCover={onDropCover} />}
          {ruler.chapters.length > 1 && (
            <ChapterRuler chapters={ruler.chapters} place={ruler.place} look="bar" volumes={only ? undefined : ruler.volumes} chosen={only ? null : volumes.indexOf(volume)} flags={flags}
              end={series.chaptersAt ? `${ruler.chapters[ruler.chapters.length - 1].name}, ${cameWords(series.chaptersAt, Date.now())}` : undefined} label="Chapters" onPick={only ? undefined : pick} />
          )}
          {error && <p className="dialog-error" role="alert" data-testid="upscale-error">{error}</p>}
          {!lone && <div className="volume-head">
            <h2 id="detail-title">{part!.long}</h2>
            {range && <span id="detail-sub">{range}</span>}
            {hasBackend() && (
              <MenuButton
                id="detail-more" focusKey="detail-more" label={part!.long} items={partEntries(volume)} says={`More for ${inSentence(part!.long)}`}
              >{part!.long} <span className="more-dots" aria-hidden="true">&#183;&#183;&#183;</span></MenuButton>
            )}
          </div>}
          {!lone && <VolumeChapters series={series} volume={volume} next={here?.step === 'done' ? null : here} left={back} reached={next!.chapter.key} anime={anime} upscaling={!novel} openChapter={openChapter} upscaleChapter={upscaleChapter} />}
          <VolumeBookmarks series={series} volume={volume} openChapter={openChapter} />
        </>
      ) : <p className="micro">This series has no chapters yet.</p>}
      {series.web && hasBackend() && <Elsewhere key={series.web.url} series={series} next={next} />}
      <NamesBook work={series.title} />
      <SeriesSettingsDialog series={series} open={settings} onClose={() => setSettings(false)} onRemoved={home} />
    </div>
  )
}
