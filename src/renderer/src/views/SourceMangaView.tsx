/**
 * The page of a work on a site: its name, what it is about, and what can be done with it; the ruler of all its chapters with the
 * place of the reader; the chapters around that place; and where else it is. What each part shows is worked out in site-work/.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { apart } from '../../../shared/apart'
import { unlocked } from '../../../shared/chapter-order'
import { kindOf } from '../../../shared/kinds'
import { seenMarks } from '../../../shared/new-chapters'
import type { SourceChapter, SourceId, SourceMangaDetails } from '../../../shared/sources'
import type { Series } from '../../../shared/types'
import { wayBack } from '../../../shared/way-back'
import { oldestFirst, siteChapters, withUnlisted } from '../../../shared/web-series'
import { afterAnime, flagsFor } from '../anime/anime-marks'
import { AfterAnime } from '../anime/AfterAnime'
import { useAnimeMarks, useFromTheStart } from '../anime/useAnimeMarks'
import { MenuButton } from '../components/MenuButton'
import { NamesBook } from '../components/NamesBook'
import { showNotice } from '../components/Notices'
import { SourceMangaDownloadMenu } from '../components/SourceMangaDownloadAll'
import { useChapterJobs, useFolderChapters, useQueueChapters, useSavedChapters } from '../components/SourceMangaDownloads'
import { namesOf } from '../library/work-facts'
import { WayBackButton } from '../reader/WayBackButton'
import { hasNumber, lastAnywhere, lastOf, lineOf, readUpTo, standingFrom, standingOf } from '../site-work/chapter-line'
import { headingOf, nextIndexOf } from '../site-work/chapter-rows'
import type { RowFacts } from '../site-work/ChapterRows'
import { FactsLine } from '../site-work/FactsLine'
import { LikeThis } from '../site-work/LikeThis'
import { hereWords, missingNote, placesWith, placeWords, silentWords } from '../site-work/page-words'
import { bestFor } from '../site-work/places'
import { plainStory } from '../site-work/story'
import { useChapterMenu } from '../site-work/useChapterMenu'
import { useOtherSite } from '../site-work/useOtherSite'
import { useReading } from '../site-work/useReading'
import { useSitePage } from '../site-work/useSitePage'
import { useWorkFacts } from '../site-work/useWorkFacts'
import { WhereElse } from '../site-work/WhereElse'
import { WhiteButton } from '../site-work/WhiteButton'
import { ChapterBones, PlateBones, RulerBone, StoryBones, WorkBones } from '../site-work/WorkBones'
import { WorkChapters } from '../site-work/WorkChapters'
import { edgeOf, Story, WorkHead } from '../site-work/WorkHead'
import { offerWords } from '../sites/list-words'
import { shortName, siteAt } from '../sites/names'
import { useKeepAhead } from '../state/keep-ahead'
import { hasBackend, readSet, useLibrary } from '../state/library'
import { useNav, type ListedWork } from '../state/nav'
import { useNetworkReturn } from '../state/network'
import { useOffers } from '../state/site-lists'
import { hostOf, sourceName, useFollow, useSourceList, webImageSrc } from '../state/sources'
import { readRoute, useOpenWebChapter } from '../state/web-library'
import { useWorkPlaces } from '../state/work-places'
import { ChapterRuler } from '../strips/ChapterRuler'
import { useRoom } from '../strips/useRoom'
import { useSiteEntries } from '../translation-files/menu'

/** What the library knows of a work whose site has not answered: enough to go on with what is saved. */
const fromLibrary = (series: Series): SourceMangaDetails => ({
  sourceId: series.web!.sourceId, url: series.web!.url, title: series.title, thumbnail: series.web!.thumbnail, latestChapter: null,
  description: null, author: null, artist: null, genres: [], status: series.web!.completed ? 'completed' : 'unknown', chapters: siteChapters(series),
  kind: kindOf(series)
})

/** A note over what is missing needs so much room in the ruler, and a picture there (strips/ChapterRuler.tsx). Under it, it would push the page down when it comes. */
const NOTE_ROOM = 340
/** With so many chapters more on another site this one has stopped, and is not only a few days behind. */
const STOPPED = 4

/** Some lists cut long names. The whole one comes with the page of the work, and would push everything about. */
const isCut = (title: string): boolean => /(?:…|\.\.\.)$/.test(title.trim())

/** `others`: somebody wants to read it on another site. `listed`: what the list it was opened from says of it. */
export function SourceMangaView({ sourceId, url, others = false, listed }: { sourceId: SourceId; url: string; others?: boolean; listed?: ListedWork }) {
  const { navigate } = useNav()
  const { sources } = useSourceList()
  const { library, saveWebWork, shelveWebWork } = useLibrary()
  const { isFollowed, follow, unfollow } = useFollow()
  const [ref, room] = useRoom<HTMLDivElement>()
  const { details, error, slow, asking, again } = useSitePage(sourceId, url)
  const now = useMemo(() => Date.now(), [details]) // eslint-disable-line react-hooks/exhaustive-deps

  const reading = useReading(url, details), { series, progress, own, there, reader, read, readOn } = reading
  const followed = library.followed.find((entry) => entry.url === url)
  const kept = useMemo(() => (!details && series?.chapters.length ? fromLibrary(series) : null), [details, series])
  const saved = useSavedChapters(url)
  /** The site's page, with the chapters it took down that are saved here. */
  const work = useMemo(() => {
    const chapters = details && series ? withUnlisted(details.chapters, series, saved) : null
    return chapters && chapters !== details!.chapters ? { ...details!, chapters } : details ?? kept
  }, [details, series, saved, kept])
  const source = sources.find((entry) => entry.id === sourceId) ?? null
  const nameOf = useCallback((id: string) => apart(shortName(sourceName(sources, id))), [sources]), site = source ? nameOf(sourceId) : apart(hostOf(url))
  const novel = (work?.kind ?? followed?.kind ?? listed?.kind) === 'novel' || !!source?.novels
  const name = series?.title ?? work?.title ?? followed?.title ?? (listed && !isCut(listed.title) ? listed.title : null)
  const isSilent = error !== null || (slow && !details)
  /** A list that is kept knows better where its site is, or how it is read. */
  const offer = useOffers().get(sourceId)

  const { facts, settled } = useWorkFacts({ url, title: name, work, series, novel })
  const names = [...new Set([...(work?.names ?? []), ...(series ? namesOf(series) : []), ...facts.names])]
  const language = work?.chapters.find((chapter) => chapter.language)?.language ?? work?.language ?? source?.language ?? 'multi'
  const places = useWorkPlaces(sources, {
    sourceId, url, title: name ?? '', names, language: source?.language, novel, before: series?.web?.before,
    work, isAnswer: details !== null, gone: others || error?.code === 'not-found' || error?.code === 'closed', ready: name !== null && navigator.onLine && (settled || others) && (!asking || slow)
  })
  const other = useMemo(() => places.places.filter((place) => place.url !== url), [places.places, url])
  // Opened without a connection: the other sites are asked once there is one.
  const [, setTurn] = useState(0)
  useNetworkReturn(!navigator.onLine, () => setTurn((turn) => turn + 1))

  /* ---------- the line of chapters, and the place in it ---------- */
  const inFolder = useFolderChapters(work), ahead = useKeepAhead(), jobs = useChapterJobs()
  const ready = useMemo(() => new Set(ahead?.ready), [ahead])
  const isHere = useCallback((chapter: string) => saved.has(chapter) || ready.has(chapter), [saved, ready])
  const ascending = useMemo(() => (work ? oldestFirst(work.chapters) : []), [work])
  const readable = useMemo(() => unlocked(ascending), [ascending]), first = readable[0] ?? null
  const last = useMemo(() => {
    const known = places.places.flatMap(({ has, count }) => (has ? [{ last: lastOf(has), count }] : []))
    // The library knows the site it is read on, also before anybody was asked.
    const mine = reading.elsewhere?.old.chapters, reads = mine?.findLast(({ number }) => Number.isInteger(number))?.number
    return lastAnywhere(reads === undefined ? known : [...known, { last: reads, count: mine!.length }])
  }, [places.places, reading.elsewhere])
  const bare = useMemo(() => lineOf(ascending, { last, read, opens: (chapter) => !chapter.locked && (!isSilent || isHere(chapter.url)) }), [ascending, last, read, isSilent, isHere])
  const standing = useMemo(() => (!reader ? null : there ? standingFrom(reader, bare, there.at.number) : standingOf(reader, bare)), [reader, bare, there])
  /** The ruler is filled up to the place. The list has a tick only where the library has one, so that it can be taken away. */
  const line = useMemo(() => readUpTo(bare, standing?.place ?? null), [bare, standing])
  const anime = useAnimeMarks({ series, site: work }), flags = useMemo(() => flagsFor(line.map(({ chapter }) => chapter?.url), anime), [line, anime])
  const listFacts = useMemo(() => ({ line: bare, standing, isElsewhere: there !== null, anime }), [bare, standing, there, anime])
  const next = standing && standing.next.step !== 'start' ? standing.next : null, nextIndex = nextIndexOf(listFacts), entry = line[nextIndex] ?? null
  /** All that is here was read, and another site goes on. */
  const isDone = next?.step === 'done', missing = isDone ? line.slice(nextIndex + 1).flatMap(({ chapter, number }) => (chapter === null && number !== null ? [number] : [])) : []
  const onward = missing.length >= (isSilent ? 1 : STOPPED) ? missing[0] : null
  const number = onward ?? (next ? entry?.number ?? null : first?.number ?? null)
  /** Read on another site, and this one has nothing after that place. */
  const isShort = there !== null && standing?.next.step === 'done'
  const here = ascending.filter((chapter) => isHere(chapter.url)).length
  /** One chapter without a number is a short story: there is nothing to count. */
  const isCounted = line.length > 1 || line.some(({ number: one }) => one !== null)

  /* ---------- what can be done ---------- */
  const openWebChapter = useOpenWebChapter()
  const { download, downloadOne } = useQueueChapters(work)
  const { busy, open: openPlace, choose, dialog } = useOtherSite(url, reading, sources, onward === null ? next : null)
  const chapterMenu = useChapterMenu(work, series, reading.elsewhere !== null)
  const translations = useSiteEntries(series, work, language)
  const [asked, setAsked] = useState<{ index: number } | null>(null)
  const back = series && progress?.other ? wayBack(series, progress.other, readSet(library, series.id)) : null
  const backIn = back && series!.chapters.find((chapter) => chapter.key === back.chapterKey)
  const goBack = (): void => { if (series && back) navigate(readRoute(series, back.chapterKey, back.page, back.variant, back.share)) }
  const goesOnHere = !isSilent || (next ? isHere(next.chapter.file) : first !== null && isHere(first.url))
  // An extra has no number: nobody can say whether another site has it.
  const best = (onward === null && (goesOnHere || isDone)) || isShort || !navigator.onLine || (next && number === null) ? null : bestFor(other, number, language)
  const openChapter = (chapter: SourceChapter): void => {
    if (backIn?.file === chapter.url && next?.chapter.file !== chapter.url) return goBack()
    // Its site is silent, and another one has it.
    const instead = isSilent && !isHere(chapter.url) && chapter.number !== null && navigator.onLine ? bestFor(other, chapter.number, language) : null
    if (instead) void openPlace(instead, chapter.number)
    else if (work) openWebChapter(work, chapter.url, own && next?.chapter.file === chapter.url ? next.page : 1)
  }
  /** Whoever has seen the anime goes on behind it. Not on the page of another site than the one it is read on: there it is asked first. */
  const behind = useMemo(() => {
    const to = isSilent || reading.elsewhere ? null : afterAnime(bare.map(({ chapter, number: own }) => ({ id: chapter?.url ?? '', number: own })), anime, standing?.place?.index ?? null), chapter = to && readable.find(({ url: id }) => id === to.id)
    return chapter ? { chapter, page: to!.page } : null
  }, [isSilent, reading.elsewhere, bare, anime, standing, readable])
  const after = useFromTheStart(behind, name !== null && settled && (!asking || work !== null))
  /** The first chapter that is still to be read: the menu of downloads begins there. */
  const start = ((at) => (at < 0 ? null : (readable.slice(at).find((chapter) => !read.has(chapter.url)) ?? readable[readable.length - 1]).url))(readable.findIndex((chapter) => chapter.url === next?.chapter.file))

  /* ---------- what the list knows ---------- */
  const latest = useRef({ openChapter, downloadOne, openPlace, openMenu: chapterMenu.open })
  latest.current = { openChapter, downloadOne, openPlace, openMenu: chapterMenu.open }
  // The same ones for as long as the page is open: a row is only drawn anew when it changes itself.
  const calls = useMemo((): Pick<RowFacts, 'onOpen' | 'onDownload' | 'onMore'> => ({
    onOpen: (chapter) => latest.current.openChapter(chapter), onDownload: (chapter) => latest.current.downloadOne(chapter), onMore: (chapter, at) => latest.current.openMenu(chapter, at)
  }), [])
  const rowFacts = useMemo((): Omit<RowFacts, 'asked'> => ({
    now, isSilent, isBegun: standing?.next.step === 'resume', left: backIn?.file && back?.inside ? { url: backIn.file, inside: back.inside } : null,
    placeWords: placeWords(line, standing, there && { at: there.at, site: apart(siteAt(sources, reading.elsewhere!.old.web!)) }),
    stateOf: ({ url: chapter }) => {
      const job = jobs.get(chapter)
      if (job?.status === 'queued' || job?.status === 'running') return job.status
      // A saved chapter whose folder was deleted since is not saved any more, whatever the list of downloads says.
      return saved.has(chapter) || inFolder.has(chapter) ? 'done' : (job?.status === 'done' && job.workUrl ? null : job?.status) ?? (ready.has(chapter) ? 'ready' : null)
    },
    jobOf: ({ url: chapter }) => jobs.get(chapter),
    elsewhere: ({ index, to }) => {
      const gone = line.slice(index, to).flatMap((one) => one.number ?? [])
      return placesWith(other, gone, { language, next: number }).slice(0, 4).map((place) => ({ key: place.url, name: nameOf(place.sourceId), go: () => void latest.current.openPlace(place, gone.find((one) => place.has && hasNumber(place.has, one)) ?? null) }))
    },
    ...calls
  }), [now, isSilent, standing, line, there, nameOf, back?.inside, backIn?.file, jobs, saved, inFolder, ready, other, language, number]) // eslint-disable-line react-hooks/exhaustive-deps
  /** The words over the list may say how many there are. */
  const total = `${ascending.length} chapter${ascending.length === 1 ? '' : 's'}`
  const countsBeside = (title: string): string => [
    ...(title === total ? [] : [total]), ...([['saved', ascending.filter(({ url: one }) => saved.has(one) || inFolder.has(one)).length], ['ready', ascending.filter(({ url: one }) => ready.has(one) && !saved.has(one)).length], ['locked', ascending.length - readable.length]] as const)
      .flatMap(([word, count]) => (count ? [`${count} ${word}`] : []))
  ].join(' · ')
  const heading = useMemo(() => {
    if (isSilent) return here ? { title: `${here} can be read now`, small: 'On this PC' } : { title: total, small: `Waiting for ${site}` }
    const fresh = new Set(series?.newChapters), news = new Set(series?.chapters.flatMap(({ key, file }) => (fresh.has(key) ? [file] : [])))
    const words = headingOf({ ...listFacts, news, readAt: reader?.progress?.updatedAt ?? 0, now })
    return isShort && Number.isFinite(there.at.number) && there.next.step !== 'done' ? { ...words, title: `Nothing after ${there.at.number} here` } : words
  }, [isSilent, here, ascending.length, site, series, listFacts, reader, now, isShort, there])
  const note = useMemo(() => {
    const found = facts.banner ? missingNote({ line, site, language, others: other, nameOf: (place) => nameOf(place.sourceId) }) : null
    return found && found.part * (room.wide - edgeOf(innerWidth)) >= NOTE_ROOM ? <>{found.title}<small>{found.small}</small></> : undefined
  }, [line, site, language, other, nameOf, room.wide, facts.banner])

  /** Its chapters are still on their way: the page stands already, with a place for them. */
  const isAwaited = asking && !work
  const isDrawn = name !== null && settled
  // Somebody came to read it elsewhere.
  useEffect(() => {
    if (!others || !isDrawn) return
    const title = document.getElementById('site-work-places-title')
    title?.scrollIntoView({ block: 'nearest' })
    title?.focus({ preventScroll: true })
  }, [others, isDrawn])
  /** Drawn before its site had answered. */
  const isEarly = useRef(false)
  if (isDrawn && isAwaited) isEarly.current = true
  /** What is told under the name keeps its room when the site turns out to be silent, and when it answers after all: somebody may be about to press what stands below. */
  const told = useRef<HTMLDivElement>(null), height = useRef({ told: 0, held: 0 })
  if (isDrawn && isSilent && height.current.told) height.current.held = height.current.told
  useLayoutEffect(() => { if (isDrawn && !isSilent) height.current.told = told.current?.offsetHeight ?? 0 })

  if (!hasBackend()) return <p className="boot-status">Sites need the desktop app.</p>
  const page = (children: ReactNode) => <div ref={ref} className="site-work">{children}</div>
  if (!isDrawn && (asking || name !== null)) return page(<WorkBones name={name} />)

  const isOff = error?.code === 'no-site' || error?.code === 'moved' || error?.code === 'closed' || (error !== null && offer !== undefined)
  const certificate = error?.code === 'certificate', offline = !navigator.onLine
  const tryAgain = error?.code === 'no-site' ? { label: `Add ${site}`, run: () => navigate({ name: 'sources', sourceId }) } : isOff ? { label: 'Open Sites', run: () => navigate(error.code === 'moved' || offer ? { name: 'sources', sourceId } : { name: 'sources' }) } : certificate || offline ? { label: 'Open in browser', run: () => window.open(url, '_blank', 'noreferrer') } : asking ? { label: `Asking ${site}…`, run: () => {} } : { label: `Try ${site} again`, run: again }
  if (name === null) {
    return page(
      <>
        <h1 className="sr-only" id="source-manga-title">This series could not be opened</h1>
        <div className="source-state" role="alert">
          <p className="source-state-title">This series could not be opened</p>
          <p className="source-state-text">{error?.message ?? 'The site sent nothing back.'}</p>
          <button type="button" className="reader-control" onClick={tryAgain.run}>{isOff || asking || certificate || offline ? tryAgain.label : 'Try again'}</button>
        </div>
      </>
    )
  }

  const shelved = series?.web?.shelved === true, isFollowing = isFollowed(url)
  const toLibrary = (): void => {
    if (shelved) return navigate({ name: 'shelf', seriesId: series!.id }, { focusKey: 'source-to-library' })
    if (!work) return
    shelveWebWork(saveWebWork(work).id)
    showNotice(`${apart(work.title)} is in your library.`)
  }
  const toggleFollow = (): void => {
    if (isFollowing) return unfollow(url)
    if (work) follow({
      sourceId, url, title: work.title, thumbnail: work.thumbnail, ...(work.kind ? { kind: work.kind } : {}),
      seen: seenMarks(work.chapters), checkedAt: Date.now(), ...(work.status === 'completed' ? { completed: true as const } : {})
    })
  }

  return page(
    <>
      <WorkHead
        name={name} room={room} cover={facts.banner ? null : work?.thumbnail ?? followed?.thumbnail ?? listed?.thumbnail ?? null} isEarly={isEarly.current}
        about={(
          <div ref={told} style={height.current.held ? { minHeight: height.current.held } : undefined}>
            {isSilent ? <p className="site-work-alert" role="alert" data-testid="site-silent">{silentWords(site, navigator.onLine ? error?.code ?? null : 'away', error?.message ?? '')} {error && offer && `${offerWords(offer)} `}{hereWords(line, isHere)}</p> : isAwaited ? <StoryBones isArabic={language === 'ar'} /> : (
              <>
                <Story text={(work?.description && plainStory(work.description)) || facts.story} genres={work?.genres ?? []} wide={room.wide} />
                <FactsLine work={work} made={facts} novel={novel} site={site} language={language} />
              </>
            )}
          </div>
        )}
        does={isAwaited && !isSilent ? <PlateBones /> : (
          <>
            <WhiteButton
              reading={reading} next={next} entry={entry} first={first} best={best} number={number} isShort={isShort} isStuck={!goesOnHere} language={language} sources={sources} busy={busy !== null} again={tryAgain}
              onBest={(place) => void openPlace(place, number, true)} onHere={() => { if (source && details) choose({ source, work: details }, null, true) }}
              onNext={() => openWebChapter(work!, next!.chapter.file, next!.page)} onFirst={() => openChapter(first!)}
            />
            {after && <AfterAnime where={`chapter ${after.chapter.number}`} wide={room.wide} onGo={() => openWebChapter(work!, after.chapter.url, after.page)} />}
            {back && backIn && <WayBackButton words={back.words} className="reader-control" onBack={goBack} />}
            {isSilent ? (best || goesOnHere) && <button type="button" className="reader-control" id="source-again" onClick={tryAgain.run}>{tryAgain.label}</button> : (
              <>
                <button type="button" className={`reader-control source-follow${isFollowing ? ' is-following' : ''}`} aria-pressed={isFollowing} onClick={toggleFollow}><span>{isFollowing ? '✓ Following' : 'Follow'}</span></button>
                {ascending.length > 0 && <button type="button" className="reader-control" id="source-to-library" data-focus-key="source-to-library" aria-label={shelved ? 'Open in library' : 'Add to library'} onClick={({ detail: presses }) => { if (presses < 2) toLibrary() }}><span>{shelved ? '✓' : '+'} Library</span></button>}
                <SourceMangaDownloadMenu ascending={readable} start={start} saved={saved} inFolder={inFolder} download={download} />
              </>
            )}
            <MenuButton id="work-more" testId="work-more" focusKey="work-more" label={name} says="More" items={[
              ...(isSilent && shelved ? [{ label: 'Open in library', run: toLibrary }] : []), ...(isSilent && isFollowing ? [{ label: 'Stop following', run: toggleFollow }] : []),
              ...translations, { label: `Open on ${site} ↗`, run: () => { window.open(url, '_blank', 'noreferrer') } }
            ]}><span aria-hidden="true">&#183;&#183;&#183;</span></MenuButton>
          </>
        )}
      />
      {isAwaited ? <RulerBone isLow={!facts.banner} /> : isCounted && (
        <div className="site-work-ruler">
          <ChapterRuler chapters={line} place={isSilent ? null : standing?.place ?? null} picture={facts.banner && webImageSrc(facts.banner)} note={note} flags={flags} label={`Chapters of ${name}`} onPick={(index) => setAsked({ index })} />
        </div>
      )}
      <div className="site-work-columns">
        {isAwaited ? <ChapterBones /> : (line.length > 0 || details) && (
          <WorkChapters url={url} facts={listFacts} heading={heading} counts={countsBeside(heading.title)} rows={rowFacts} asked={asked} firstHere={isSilent && !goesOnHere ? line.findIndex(({ chapter }) => chapter !== null && isHere(chapter.url)) : -1} />
        )}
        <WhereElse
          url={url} places={places} sources={sources} last={Math.max(last, line.at(-1)?.number ?? 0)} at={standing?.place && !isSilent ? line[standing.place.index].number : null} inside={standing?.place?.inside} wish={{ language, next: number }}
          readOn={readOn} before={series?.web?.before?.url} isSilent={isSilent} unknown={work ? null : { name: site, language: source || language !== 'multi' ? language : null }} busy={busy} isAsked={others} onChoose={(place) => void openPlace(place)} onAlike={({ id }, item) => void openPlace({ sourceId: id, url: item.url })}
        />
      </div>
      {!novel && <LikeThis alike={facts.alike} library={library.series} room={room} />}
      {/* One that stands on the shelf has them there. */}
      {series && !shelved && <NamesBook work={series.title} />}
      {chapterMenu.menu}
      {dialog}
    </>
  )
}
