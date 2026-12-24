import { useEffect, useMemo, useState } from 'react'
import { nextUp, nextUpWords, pageWords } from '../../../shared/next-up'
import type { SourceMangaDetails } from '../../../shared/sources'
import type { Series } from '../../../shared/types'
import { isShelved } from '../../../shared/web-series'
import { plural, SeriesTitle } from '../components/common'
import { SeriesSettingsDialog } from '../components/Dialogs'
import { Glow } from '../components/Glow'
import { Icon } from '../components/icons'
import { MissingFolder } from '../components/MissingFolder'
import { showNotice } from '../components/Notices'
import { PopMenu, type MenuPlace } from '../components/PopMenu'
import { COVER } from '../components/SitePicture'
import { useMarking } from '../library/chapter-marks'
import { markEntries } from '../library/mark-entries'
import { customCoverUrl } from '../pdf/thumbnails'
import { hasBackend, readSet, useLibrary } from '../state/library'
import { useNav } from '../state/nav'
import { sourceName, useSourceList, webImageSrc } from '../state/sources'
import { useWebRefresh } from '../state/web-library'
import { ChapterSections } from './ChapterSections'
import { novelSections } from './contents'
import { NamesBook } from './NamesBook'

/** A novel's own page: its cover, how far along it is, its chapters by volume, and its names in Arabic. */
export function NovelWork({ seriesId }: { seriesId: string }) {
  const { library } = useLibrary()
  const series = library.series.find((entry) => entry.id === seriesId)
  return series ? <Work series={series} /> : <p className="micro">This novel is no longer in your library.</p>
}

/** What its site says about a novel that is read there, after a look for new chapters: the app has the answer then, and asks once. */
function useDetails(series: Series): SourceMangaDetails | null {
  const [details, setDetails] = useState<SourceMangaDetails | null>(null)
  const refresh = useWebRefresh()
  const { web } = series
  useEffect(() => {
    if (!web || !hasBackend()) return
    let gone = false
    void refresh(series).then(async (looked) => {
      // Nobody answered: asking again would only wait as long once more.
      const result = looked === null || gone ? null : await window.mangaShelf.sourceManga(web.sourceId, web.url)
      if (!gone && result?.ok) setDetails(result.value)
    }).catch(() => {})
    return () => { gone = true }
  }, [web?.sourceId, web?.url]) // eslint-disable-line react-hooks/exhaustive-deps
  return details
}

const LONG_TEXT = 320

function Work({ series }: { series: Series }) {
  const { library, removeSeries, removeBookmark, shelveWebWork, missingSeries } = useLibrary()
  const { navigate, home } = useNav()
  const { sources } = useSourceList()
  const [query, setQuery] = useState('')
  const [settings, setSettings] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [more, setMore] = useState(false)
  const [menu, setMenu] = useState<{ key: string; at: MenuPlace } | null>(null)
  const mark = useMarking(series.id)
  const details = useDetails(series)

  const { chapters } = series
  const read = useMemo(() => readSet(library, series.id), [library.read[series.id]]) // eslint-disable-line react-hooks/exhaustive-deps
  const fresh = useMemo(() => new Set(series.newChapters ?? []), [series.newChapters])
  const sections = useMemo(() => novelSections(series), [series.chapters, series.volumeMap, series.web]) // eslint-disable-line react-hooks/exhaustive-deps
  const next = nextUp(series, library.progress[series.id], read)
  const at = next ? chapters.indexOf(next.chapter) : -1
  const started = !!next && next.step !== 'start'
  // By chapters, with what was read of the one that is open.
  const within = next?.step === 'resume' && next.chapter.pageCount ? Math.min(1, next.page / next.chapter.pageCount) : next?.step === 'done' ? 1 : 0
  const percent = chapters.length ? Math.round(((at + within) / chapters.length) * 100) : 0
  const cover = series.customCovers?.['1'] ? customCoverUrl(series.customCovers['1']) : series.web?.thumbnail ? webImageSrc(series.web.thumbnail, COVER.large) : null
  /** By its key: a look for new chapters may have brought a new list since the menu opened. */
  const chosen = menu && chapters.find((chapter) => chapter.key === menu.key)
  const volumes = new Set(sections.flatMap((section) => section.volume ?? [])).size
  const bookmarks = (library.bookmarks[series.id] ?? []).flatMap((entry) => {
    const chapter = chapters.find((one) => one.key === entry.chapterKey)
    return chapter ? [{ entry, chapter }] : []
  }).sort((a, b) => chapters.indexOf(a.chapter) - chapters.indexOf(b.chapter) || a.entry.page - b.entry.page)
  const description = details?.description?.replace(/<br\s*\/?>|<\/p>/gi, '\n').replace(/<[^>]*>/g, '').trim() ?? ''

  const open = (key: string, paragraph: number, focusKey: string): void => navigate({ name: 'novel', seriesId: series.id, chapterKey: key, paragraph }, { focusKey })
  const shelve = (): void => {
    shelveWebWork(series.id)
    showNotice(`${series.title} is in your library.`)
  }
  return (
    <div className="series-page novel-work" data-testid="novel-work">
      <Glow image={cover} />
      <div className="novel-work-head">
        <Cover cover={cover} title={series.title} />
        <div className="novel-work-words">
          <h1 className="section-title" id="shelf-title"><SeriesTitle title={series.title} /></h1>
          <p className="series-meta" id="shelf-count">
            {details?.author && <><bdi>{details.author}</bdi> &#183; </>}
            {volumes > 1 && <>{plural(volumes, 'volume')} &#183; </>}{plural(chapters.length, 'chapter')}
            {fresh.size > 0 && <span className="shelf-new-count" data-testid="shelf-new-count"> &#183; {fresh.size} new</span>}
            {series.web && sources.length > 0 && <span data-testid="series-site"> &#183; read from <bdi>{sourceName(sources, series.web.sourceId)}</bdi></span>}
          </p>
          {started && next && (
            <div className="novel-far" data-testid="novel-progress">
              <span className="translate-progress" role="progressbar" aria-label="How far you are" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${Math.max(1, percent)}%` }} /></span>
              <p><b>{percent}%</b> &#183; {next.step === 'done' ? 'read to the end' : <><bdi>{next.chapter.label}</bdi>, {at + 1} of {chapters.length}{next.step === 'resume' && next.chapter.pageCount ? `, ${pageWords(next)}` : ''}</>}</p>
            </div>
          )}
          <div className="detail-actions">
            {next && <button type="button" className="button" id="read" data-focus-key="read" onClick={() => open(next.chapter.key, next.page, 'read')}>{nextUpWords(next)} <span aria-hidden="true">&#8594;</span></button>}
            {!isShelved(series) && <button type="button" className="reader-control" id="source-to-library" onClick={shelve}>+ Add to library</button>}
            {series.web && <button type="button" className="reader-control" data-focus-key="site-page" onClick={() => navigate({ name: 'source-manga', sourceId: series.web!.sourceId, url: series.web!.url })}>Site page</button>}
            <button type="button" className="reader-control" data-focus-key="series-settings" onClick={() => setSettings(true)}>Series settings</button>
            <button type="button" className="reader-control" id="remove-novel" aria-expanded={removing} onClick={() => setRemoving((on) => !on)}>Remove</button>
          </div>
          {removing && (
            <div className="missing-folder" role="alert">
              <p className="missing-folder-text">This takes the novel, your place in it and its bookmarks out of the library.{series.web ? '' : ' The book itself stays where it is.'}</p>
              <div className="missing-folder-actions">
                <button type="button" className="reader-control small danger" data-testid="remove-novel-yes" onClick={() => { home(); removeSeries(series.id) }}>Remove it</button>
                <button type="button" className="reader-control small" onClick={() => setRemoving(false)}>Keep it</button>
              </div>
            </div>
          )}
          {description && (
            <div className="novel-about">
              <p dir="auto">{more || description.length <= LONG_TEXT ? description : `${description.slice(0, LONG_TEXT).trimEnd()}…`}</p>
              {description.length > LONG_TEXT && <button type="button" className="link-button" aria-expanded={more} onClick={() => setMore((on) => !on)}>{more ? 'Less' : 'More'}</button>}
            </div>
          )}
        </div>
      </div>
      {missingSeries.has(series.id) && <MissingFolder series={series} />}

      <section className="section" aria-labelledby="chapters-title">
        <div className="section-top">
          <h3 id="chapters-title">Chapters</h3>
          {chapters.length > 8 && (
            <label className="field novel-search">
              <Icon name="find" size={18} />
              <input type="search" dir="auto" value={query} placeholder="Find a chapter" aria-label="Find a chapter" data-testid="chapter-search" onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.closest('section')?.querySelector<HTMLElement>('[data-testid=found-chapters] .chapter-button')?.click() }} />
            </label>
          )}
        </div>
        {chapters.length
          ? <ChapterSections sections={sections} chapters={chapters} query={query} current={started && next ? next.chapter.key : null} note={next?.step === 'resume' ? pageWords(next) : null}
            read={read} fresh={fresh} onMore={({ key }, place) => setMenu({ key, at: place })} onOpen={(key) => open(key, next?.step === 'resume' && key === next.chapter.key ? next.page : 1, `chapter-${key}`)} />
          : <p className="micro">This novel has no chapters yet.</p>}
        {menu && chosen && <PopMenu label={chosen.label} at={menu.at} items={markEntries(series, chosen, read, mark)} onClose={() => setMenu(null)} />}
      </section>

      {bookmarks.length > 0 && (
        <section className="section" aria-labelledby="bookmarks-title">
          <div className="section-top"><h3 id="bookmarks-title">Bookmarks</h3></div>
          <ol className="chapters bookmarks" id="bookmarks">
            {bookmarks.map(({ entry, chapter }) => {
              const place = chapter.pageCount ? `${Math.round((entry.page / chapter.pageCount) * 100)}%` : `paragraph ${entry.page}`
              return (
                <li key={entry.id} className="chapter-row">
                  <button type="button" className="chapter-button" data-focus-key={`bookmark-${entry.id}`} onClick={() => open(chapter.key, entry.page, `bookmark-${entry.id}`)}>
                    <span className="chapter-label"><bdi>{chapter.label}</bdi></span>
                    <span className="chapter-end"><span className="chapter-pages">{place}</span></span>
                  </button>
                  <button type="button" className="bookmark-remove" aria-label={`Remove the bookmark in ${chapter.label}, ${place}`} onClick={() => removeBookmark(series.id, entry.id)}>&#215;</button>
                </li>
              )
            })}
          </ol>
        </section>
      )}
      <NamesBook work={series.title} />
      <SeriesSettingsDialog series={series} open={settings} onClose={() => setSettings(false)} onRemoved={home} />
    </div>
  )
}

/** The cover, or a plain one with the title printed on it. */
function Cover({ cover, title }: { cover: string | null; title: string }) {
  const [broken, setBroken] = useState<string | null>(null)
  return (
    <span className="work-cover novel-cover" aria-hidden="true">
      {cover && broken !== cover
        ? <img src={cover} alt="" draggable={false} onError={() => setBroken(cover)} />
        : <span className="work-blank" dir="auto"><SeriesTitle title={title} /></span>}
    </span>
  )
}
