import { useCallback, useEffect, useMemo, useState } from 'react'
import type { SourceChapter, SourceId, SourceMangaDetails } from '../../../shared/sources'
import type { Series } from '../../../shared/types'
import { apart } from '../../../shared/apart'
import { kindOf } from '../../../shared/kinds'
import { nextUp, nextUpWords } from '../../../shared/next-up'
import { unlocked } from '../../../shared/chapter-order'
import { seenMarks } from '../../../shared/new-chapters'
import { wayBack } from '../../../shared/way-back'
import { siteChapters, withUnlisted } from '../../../shared/web-series'
import { hasBackend, useLibrary } from '../state/library'
import { showNotice } from '../components/Notices'
import { useNav } from '../state/nav'
import { useFollow, useSourceList } from '../state/sources'
import { useNoteWork } from '../state/follow-checks'
import { useKeepAhead } from '../state/keep-ahead'
import { libraryChapter, readRoute, useOpenWebChapter } from '../state/web-library'
import { useMarking } from '../library/chapter-marks'
import { markEntries } from '../library/mark-entries'
import { PopMenu, type MenuPlace } from '../components/PopMenu'
import { SourceMangaHeader } from '../components/SourceMangaHeader'
import { SourceMangaChapters } from '../components/SourceMangaChapters'
import { SourceMangaDownloadMenu } from '../components/SourceMangaDownloadAll'
import { SourceMangaSkeleton } from '../components/SourceMangaSkeleton'
import { useFolderChapters, useQueueChapters, useSavedChapters } from '../components/SourceMangaDownloads'
import { oldestFirst } from '../components/SourceMangaOrder'
import { NamesBook } from '../components/NamesBook'
import { OtherSites } from '../components/OtherSites'
import { ReadElsewhere } from '../components/ReadElsewhere'
import { WayBackButton } from '../reader/WayBackButton'

/** What the library knows of a work whose site does not answer: enough to go on with what is saved. */
const fromLibrary = (series: Series): SourceMangaDetails => ({
  sourceId: series.web!.sourceId, url: series.web!.url, title: series.title, thumbnail: series.web!.thumbnail, latestChapter: null,
  description: null, author: null, artist: null, genres: [], status: series.web!.completed ? 'completed' : 'unknown', chapters: siteChapters(series),
  kind: kindOf(series)
})

/** What is said over the chapters the library knows when their site will not give the work: it was taken down there, or the site was removed here. */
const SILENT: Record<string, { title: string; others: string; chapters: string } | undefined> = {
  'not-found': {
    title: 'The site has no page for this work any more', others: '. The others may be on another site.',
    chapters: 'These are the chapters your library knows. They may be on another site.'
  },
  'no-site': { title: 'Its site is missing here', others: '.', chapters: 'These are the chapters your library knows.' },
  refused: { title: 'The site keeps Manga Shelf out', others: '.', chapters: 'These are the chapters your library knows.' },
  'human-check': { title: 'The site keeps Manga Shelf out', others: '.', chapters: 'These are the chapters your library knows.' },
  'other-page': { title: 'Its site is not there', others: '.', chapters: 'These are the chapters your library knows.' },
  moved: { title: 'Its site has moved', others: ', the others once the site has its new address.', chapters: 'These are the chapters your library knows.' }
}

/** A site that is silent for so long may not answer at all: what the library knows of the work is shown meanwhile. */
const SLOW_MS = 4000

/** One work from a web source: details panel, follow toggle and its chapter list. `others`: the other sites are asked for it at once. */
export function SourceMangaView({ sourceId, url, others = false }: { sourceId: SourceId; url: string; others?: boolean }) {
  const { navigate } = useNav()
  const { isFollowed, follow, unfollow } = useFollow()
  const { sources } = useSourceList()
  const [details, setDetails] = useState<SourceMangaDetails | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<{ code: string; message: string } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [slow, setSlow] = useState(false)
  /** Somebody looks for another site because this one is silent. Should it answer now, what they look at stays. */
  const [leaving, setLeaving] = useState(false)
  const noteWork = useNoteWork()

  useEffect(() => {
    if (!hasBackend()) return
    let cancelled = false
    setLoading(true)
    setError(null)
    const timer = window.setTimeout(() => setSlow(true), SLOW_MS)
    window.mangaShelf
      .sourceManga(sourceId, url)
      .then((result) => {
        if (cancelled) return
        if (result.ok) {
          setDetails(result.value)
          noteWork(result.value)
        } else {
          setDetails(null)
          setError({ code: result.error, message: result.message })
        }
      })
      .catch((cause) => {
        if (cancelled) return
        setDetails(null)
        setError({ code: 'offline', message: cause instanceof Error ? cause.message : 'The source could not be reached.' })
      })
      .finally(() => {
        window.clearTimeout(timer)
        if (!cancelled) { setLoading(false); setSlow(false) }
      })
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [sourceId, url, attempt, noteWork])

  const { library, saveWebWork, shelveWebWork } = useLibrary()
  const series = library.series.find((entry) => entry.web?.url === url)
  const kept = useMemo(() => ((error || slow || others) && series?.chapters.length ? fromLibrary(series) : null), [error, slow, others, series])
  const saved = useSavedChapters(url)
  /** The site's page, with the chapters it took down that are saved here. */
  const work = useMemo(() => {
    const chapters = details && series ? withUnlisted(details.chapters, series, saved) : null
    return chapters && chapters !== details!.chapters ? { ...details!, chapters } : details ?? kept
  }, [details, series, saved, kept])
  const ascending = useMemo(() => (work ? oldestFirst(work.chapters) : []), [work])
  /** Without the ones the site keeps locked. */
  const readable = useMemo(() => unlocked(ascending), [ascending])
  const inFolder = useFolderChapters(work)
  const onDisk = useMemo(() => (inFolder.size ? new Set([...saved, ...inFolder]) : saved), [saved, inFolder])
  const ahead = useKeepAhead()
  const ready = useMemo(() => new Set(ahead?.ready), [ahead])
  /** Chapters that open without their site: the saved ones, and the next ones that are here already. */
  const here = useMemo(() => ascending.filter((chapter) => saved.has(chapter.url) || ready.has(chapter.url)).length, [ascending, saved, ready])
  const { download, downloadOne } = useQueueChapters(work)
  const place = series && library.progress[series.id]
  const next = series ? nextUp(series, place, new Set(library.read[series.id])) : null
  /** Another place where they have read. */
  const back = series && place?.other ? wayBack(series, place.other, new Set(library.read[series.id])) : null
  const backIn = back && series!.chapters.find((chapter) => chapter.key === back.chapterKey)
  /** Where reading goes on, once it has begun. */
  const resume = next && next.step !== 'start' ? next : null
  /** Addresses of the chapters that were read to the end. */
  const read = useMemo(() => {
    const keys = new Set(series ? library.read[series.id] : [])
    return new Set(series?.chapters.flatMap((chapter) => (keys.has(chapter.key) ? [chapter.file] : [])))
  }, [series, library.read])
  const start = useMemo(() => {
    const at = readable.findIndex((chapter) => chapter.url === resume?.chapter.file)
    return at < 0 ? null : (readable.slice(at).find((chapter) => !read.has(chapter.url)) ?? readable[readable.length - 1]).url
  }, [readable, resume?.chapter.file, read])
  const openWebChapter = useOpenWebChapter()
  const mark = useMarking(series?.id ?? '')
  const [menu, setMenu] = useState<{ url: string; at: MenuPlace } | null>(null)
  const openMenu = useCallback((chapter: SourceChapter, at: MenuPlace) => setMenu({ url: chapter.url, at }), [])
  /** By its address: a look for new chapters may have brought a new list since the menu opened. */
  const marked = menu && series ? libraryChapter(series, ascending.find((chapter) => chapter.url === menu.url)) : undefined
  const goBack = () => { if (series && back) navigate(readRoute(series, back.chapterKey, back.page, back.variant, back.share)) }
  const openChapter = useCallback((chapter: SourceChapter) => {
    if (backIn?.file === chapter.url && resume?.chapter.file !== chapter.url) goBack()
    else if (work) openWebChapter(work, chapter.url, resume?.chapter.file === chapter.url ? resume.page : 1)
  }, [openWebChapter, work, resume?.chapter.file, resume?.page, backIn?.file, back?.page, back?.share]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!hasBackend()) return <p className="boot-status">Sources need the desktop app.</p>
  if (loading && !kept) return <SourceMangaSkeleton />

  /** The site itself says where it has moved; one that is missing has no page there. */
  const toSites = () => navigate(error?.code === 'moved' ? { name: 'sources', sourceId } : { name: 'sources' })
  const again = error?.code === 'no-site' || error?.code === 'moved'
    ? <button type="button" className="reader-control" onClick={toSites}>Open Sites</button>
    : <button type="button" className="reader-control" onClick={() => setAttempt((value) => value + 1)}>Try again</button>
  const elsewhere = (title: string, novel: boolean, onLook?: () => void) => <OtherSites sourceId={sourceId} url={url} title={title} names={work?.names} chapter={null} novel={novel} gone={error?.code === 'not-found'} start={others} onLook={onLook} />

  if (!work) {
    // Only followed: its name is known all the same.
    const follow = library.followed.find((entry) => entry.url === url)
    return (
      <>
        <h1 className="sr-only" id="source-manga-title">This work could not be opened</h1>
        <div className="source-state" role="alert">
          <p className="source-state-title">{follow ? <><bdi>{follow.title}</bdi> could not be opened</> : 'This work could not be opened'}</p>
          <p className="source-state-text">{error?.message ?? 'The site sent nothing back.'}</p>
          <div className="source-state-ways">{again}{follow && elsewhere(follow.title, follow.kind === 'novel')}</div>
        </div>
      </>
    )
  }

  const followed = isFollowed(url)
  const source = sources.find((item) => item.id === sourceId) ?? null
  const first = readable[0] ?? null
  const novel = work.kind === 'novel'

  const toLibrary = () => {
    if (series?.web?.shelved) { navigate({ name: 'shelf', seriesId: series.id }); return }
    shelveWebWork(saveWebWork(work).id)
    showNotice(`${apart(work.title)} is in your library.`)
  }

  const toggleFollow = () => {
    if (followed) { unfollow(url); return }
    follow({
      sourceId, url, title: work.title, thumbnail: work.thumbnail, ...(work.kind ? { kind: work.kind } : {}),
      seen: seenMarks(work.chapters), checkedAt: Date.now(), ...(work.status === 'completed' ? { completed: true as const } : {})
    })
  }

  return (
    <div className="source-work" key={url}>
      <SourceMangaHeader
        details={work}
        source={source}
        sourceName={source?.name ?? sourceId}
        actions={(
          <>
            {resume ? (
              <button type="button" className="button" id="source-resume" onClick={() => openWebChapter(work, resume.chapter.file, resume.page)}>
                {nextUpWords(resume)} <span aria-hidden="true">&#8594;</span>
              </button>
            ) : first && (
              <button type="button" className="button" onClick={() => openChapter(first)}>
                {first.number !== null ? `Read chapter ${first.number}` : 'Start reading'} <span aria-hidden="true">&#8594;</span>
              </button>
            )}
            {back && backIn && <WayBackButton words={back.words} className="reader-control" onBack={goBack} />}
            {ascending.length > 0 && (
              <button type="button" className="reader-control" id="source-to-library" onClick={toLibrary}>
                {series?.web?.shelved ? 'Open in library' : '+ Add to library'}
              </button>
            )}
            <button
              type="button"
              className={`reader-control source-follow${followed ? ' is-following' : ''}`}
              aria-pressed={followed}
              title={followed ? 'Stop following this work' : 'Look for new chapters'}
              onClick={toggleFollow}
            >
              <span className="source-follow-icon" aria-hidden="true">{followed ? '✓' : '+'}</span>
              {followed ? 'Following' : 'Follow'}
            </button>
            <SourceMangaDownloadMenu ascending={readable} start={start} saved={saved} inFolder={inFolder} download={download} />
            <a className="reader-control" href={url} target="_blank" rel="noreferrer">
              Open on the site <span aria-hidden="true">&#8599;</span>
            </a>
            {details && source && <ReadElsewhere work={details} source={source} />}
            {details && !others && !leaving && elsewhere(work.title, novel)}
          </>
        )}
      />
      {(leaving || (kept && !details && (error || slow))) && (
        <div className="source-state" role="alert" data-testid="site-silent">
          <p className="source-state-title">{details ? 'The site answers again' : error ? SILENT[error.code]?.title ?? 'The site did not answer' : 'The site has not answered yet'}</p>
          {!details && <p className="source-state-text">
            {error && error.code !== 'offline' && error.code !== 'timeout' && error.code !== 'not-found' && `${error.message} `}
            {here > 0
              ? `${here === 1 ? 'One chapter' : `${here} chapters`} can be read now${SILENT[error?.code ?? '']?.others ?? ', the others when it answers again.'}`
              : SILENT[error?.code ?? '']?.chapters ?? 'These are the chapters your library knows. They open when the site answers again.'}
          </p>}
          <div className="source-state-ways">{error && again}{!others && elsewhere(work.title, novel, () => setLeaving(true))}</div>
        </div>
      )}
      {others && <div className="source-state" data-testid="change-site"><p className="source-state-title">Where do you want to read it?</p><div className="source-state-ways">{elsewhere(work.title, novel)}</div></div>}
      <SourceMangaChapters ascending={ascending} read={read} current={resume?.chapter.file ?? null} left={backIn?.file && back!.inside ? { url: backIn.file, inside: back!.inside } : null} saved={onDisk} ready={ready} onOpen={openChapter} onDownload={downloadOne} onMore={series && openMenu} />
      {/* One that stands on the shelf has them there. */}
      {series && !series.web?.shelved && <NamesBook work={series.title} />}
      {series && menu && marked && <PopMenu label={marked.label} at={menu.at} items={markEntries(series, marked, new Set(library.read[series.id]), mark)} onClose={() => setMenu(null)} />}
    </div>
  )
}
